// Sends each new order to the cafe's Telegram chat.
//
// It looks for new orders in the database every few seconds. A customer never
// waits for Telegram, and an order is never lost when Telegram does not answer.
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

// Plain text, without HTML or Markdown, so a customer's note cannot change it.
export function orderMessage(order, language) {
  const say = (key, value) => words[language][key].replace(/\{\w+\}/, () => value);
  const nameOf = (thing) => (language === 'km' ? thing.nameKm : thing.nameEn);
  const lines = order.items.flatMap((item) => {
    const options = item.options.map(nameOf).join(', ');
    return [
      `${item.quantity} × ${nameOf(item)}${options && ` (${options})`}`,
      ...(item.note ? [`   ${say('note')}: ${item.note}`] : []),
    ];
  });
  const text = [
    `${say('newOrder')} #${order.number}`,
    order.isTakeaway ? say('takeaway') : say('tableNumber', order.tableName),
    '',
    ...lines,
    ...(order.note ? ['', `${say('note')}: ${order.note}`] : []),
    '',
    `${say('total')}: ${formatUsd(order.totalCents)} (${formatRiel(centsToRiel(order.totalCents, order.exchangeRate))})`,
    ...(order.status === 'waiting' ? [say('telegramWaiting')] : []),
  ].join('\n');
  return text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE)}…` : text;
}

// Sends the oldest order that was not sent yet. Gives back its number, if any.
// Orders older than 30 minutes are left out: when the internet comes back, or
// when Telegram is turned on, nobody needs messages about finished orders.
export async function sendNextOrder(pool, { token, chatId, language }, site) {
  const { rows: [next] } = await pool.query(
    `SELECT id FROM orders
     WHERE NOT is_announced AND status <> 'cancelled'
       AND created_at > now() - interval '30 minutes' AND day >= current_date - 1
     ORDER BY id LIMIT 1`,
  );
  if (!next) return null;
  const [order] = await readOrders(pool, 'o.id = $1', [next.id]);
  await callTelegram(token, 'sendMessage', {
    chat_id: chatId,
    text: orderMessage(order, language),
    link_preview_options: { is_disabled: true },
  }, site);
  await pool.query('UPDATE orders SET is_announced = true WHERE id = $1', [order.id]);
  return order.number;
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
      await sendNextOrder(pool, telegram, site);
      if (lastProblem) console.log('Telegram works again.');
      lastProblem = '';
    } catch (error) {
      // The order stays in the list and is tried again. The same problem is logged once.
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
