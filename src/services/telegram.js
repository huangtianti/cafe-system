// Sends each new order and each payment to the cafe's Telegram chat.
//
// It looks for them in the database every few seconds. Nobody waits for
// Telegram, and no message is lost when Telegram does not answer for a moment.
import { centsToRiel, formatRiel, formatUsd } from '../../public/shared/money.js';
import { words } from '../../public/shared/words.js';
import { readOrders } from './orders.js';

const TELEGRAM = 'https://api.telegram.org';
const PAUSE = 3_100; // Telegram allows 20 messages in one minute for a group.
const PAUSE_AFTER_PROBLEM = 30_000;
const MAX_MESSAGE = 4_000; // Telegram allows 4,096 characters.

// Calls one method of the Telegram Bot API and gives back its answer.
// "site" is only different in the tests.
export async function callTelegram(token, method, data = {}, site = TELEGRAM) {
  let answer;
  try {
    const response = await fetch(`${site}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(10_000),
    });
    answer = await response.json();
  } catch {
    // The original error is left out: it could show the secret token in the log.
    throw new Error('Telegram did not answer. Check the internet connection.');
  }
  if (answer.ok) return answer.result;
  const error = new Error(`Telegram refused: ${answer.description}`);
  error.waitSeconds = answer.parameters?.retry_after;
  throw error;
}

// Gives back say(), which finds a word in the language of the messages.
const wordsIn = (language) => (key, value) => words[language][key].replace(/\{\w+\}/, () => value);

const placeOf = (order, say) => (order.isTakeaway ? say('takeaway') : say('tableNumber', order.tableName));

const formatTotal = (cents, exchangeRate, say) => (
  `${say('total')}: ${formatUsd(cents)} (${formatRiel(centsToRiel(cents, exchangeRate))})`
);

const shorten = (text) => (text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE)}…` : text);

// Plain text, without HTML or Markdown, so a customer's note cannot change it.
export function orderMessage(order, language) {
  const say = wordsIn(language);
  const nameOf = (thing) => (language === 'km' ? thing.nameKm : thing.nameEn);
  const lines = order.items.flatMap((item) => {
    const options = item.options.map(nameOf).join(', ');
    return [
      `${item.quantity} × ${nameOf(item)}${options && ` (${options})`}`,
      ...(item.note ? [`   ${say('note')}: ${item.note}`] : []),
    ];
  });
  return shorten([
    `${say('newOrder')} #${order.number}`,
    placeOf(order, say),
    '',
    ...lines,
    ...(order.note ? ['', `${say('note')}: ${order.note}`] : []),
    '',
    formatTotal(order.totalCents, order.exchangeRate, say),
    ...(order.status === 'waiting' ? [say('telegramWaiting')] : []),
  ].join('\n'));
}

// One payment can be for several orders of a table.
export function paymentMessage(payment, orders, language) {
  const say = wordsIn(language);
  const places = new Set(orders.map((order) => placeOf(order, say)));
  const totalCents = orders.reduce((sum, order) => sum + order.totalCents, 0);
  return shorten([
    `${say('paid')}: ${orders.map((order) => `#${order.number}`).join(', ')}`,
    [...places].join(', '),
    '',
    formatTotal(totalCents, payment.exchangeRate, say),
    `${say('payment')}: ${say(payment.method)}`,
    `${say('takenBy')}: ${payment.takenBy}`,
  ].join('\n'));
}

const sendMessage = (telegram, text, site) => callTelegram(telegram.token, 'sendMessage', {
  chat_id: telegram.chatId,
  text,
  link_preview_options: { is_disabled: true },
}, site);

// Sends the oldest order that was not sent yet. Gives back its number, if any.
// Orders older than 30 minutes are left out: when the internet comes back, or
// when Telegram is turned on, nobody needs messages about finished orders.
export async function sendNextOrder(pool, telegram, site) {
  const { rows: [next] } = await pool.query(
    `SELECT id FROM orders
     WHERE NOT is_announced AND status <> 'cancelled'
       AND created_at > now() - interval '30 minutes' AND day >= current_date - 1
     ORDER BY id LIMIT 1`,
  );
  if (!next) return null;
  const [order] = await readOrders(pool, 'o.id = $1', [next.id]);
  await sendMessage(telegram, orderMessage(order, telegram.language), site);
  await pool.query('UPDATE orders SET is_announced = true WHERE id = $1', [order.id]);
  return order.number;
}

// Sends the oldest payment that was not sent yet. Gives back true if there was one.
// Like orders, payments older than 30 minutes are left out. So is a payment
// that was undone before it was sent, because then no order belongs to it.
export async function sendNextPayment(pool, telegram, site) {
  const { rows: [payment] } = await pool.query(
    `SELECT id, method, exchange_rate AS "exchangeRate", taken_by AS "takenBy" FROM payments p
     WHERE NOT is_announced
       AND created_at > now() - interval '30 minutes' AND day >= current_date - 1
       AND EXISTS (SELECT 1 FROM orders WHERE payment_id = p.id)
     ORDER BY id LIMIT 1`,
  );
  if (!payment) return false;
  const orders = await readOrders(pool, 'o.payment_id = $1', [payment.id]);
  // Undone a moment ago, between the two questions to the database.
  if (orders.length === 0) return false;
  await sendMessage(telegram, paymentMessage(payment, orders, telegram.language), site);
  await pool.query('UPDATE payments SET is_announced = true WHERE id = $1', [payment.id]);
  return true;
}

// Runs until stop() is called. "telegram" is empty when the cafe does not use it.
export function startTelegram(pool, telegram, { site, pause = PAUSE, pauseAfterProblem = PAUSE_AFTER_PROBLEM } = {}) {
  if (!telegram) return { stop: async () => {} };
  let isStopped = false;
  let lastProblem = '';
  let timer;
  let running;

  async function work() {
    let wait = pause;
    try {
      // One message at a time. New orders go first, because the staff must act on them.
      const orderNumber = await sendNextOrder(pool, telegram, site);
      if (orderNumber === null) await sendNextPayment(pool, telegram, site);
      if (lastProblem) console.log('Telegram works again.');
      lastProblem = '';
    } catch (error) {
      // The message stays in the list and is tried again. The same problem is logged once.
      if (error.message !== lastProblem) console.error('Telegram message failed:', error.message);
      lastProblem = error.message;
      wait = error.waitSeconds ? error.waitSeconds * 1000 : pauseAfterProblem;
    }
    if (!isStopped) timer = setTimeout(() => { running = work(); }, wait);
  }
  running = work();

  return {
    async stop() {
      isStopped = true;
      clearTimeout(timer);
      await running;
    },
  };
}
