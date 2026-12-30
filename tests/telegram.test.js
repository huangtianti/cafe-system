// Uses a pretend Telegram on this computer. Nothing goes to the real one.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { words } from '../public/shared/words.js';
import { callTelegram, orderMessage, paymentMessage, sendNextOrder, sendNextPayment, startTelegram } from '../src/services/telegram.js';
import { startTestApp } from './helpers.js';

const settings = { token: '123:SECRET', chatId: '-100', language: 'en' };
let cafe;
let fake;
let site;
let received;
let answer;
let cashier;
let owner;

before(async () => {
  cafe = await startTestApp('telegram');
  cashier = cafe.visitor();
  await cashier.logIn('cashier');
  owner = cafe.visitor();
  await owner.logIn('owner');
  fake = createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    received.push({ path: req.url, ...JSON.parse(body) });
    res.end(JSON.stringify(answer));
  }).listen(0);
  await new Promise((resolve) => fake.once('listening', resolve));
  site = `http://127.0.0.1:${fake.address().port}`;
});
after(async () => {
  fake.closeAllConnections();
  fake.close();
  await cafe.stop();
});
beforeEach(() => { received = []; answer = { ok: true, result: {} }; });
afterEach(() => cafe.pool.query('DELETE FROM refunds; DELETE FROM orders; DELETE FROM payments'));

let number = 0;
async function addOrder({ status = 'waiting', minutesAgo = 0 } = {}) {
  number += 1;
  const { rows: [{ id }] } = await cafe.pool.query(
    `INSERT INTO orders (number, table_name, is_takeaway, status, exchange_rate, total_cents, note, created_at)
     VALUES ($1, '3', false, $2, 4100, 500, 'For Dara', now() - make_interval(mins => $3)) RETURNING id`,
    [number, status, minutesAgo],
  );
  await cafe.pool.query(
    `INSERT INTO order_items (order_id, name_en, name_km, price_cents, quantity, total_cents, note)
     VALUES ($1, 'Latte', 'ឡាតេ', 250, 2, 500, '<b>hot</b>')`, [id],
  );
  return number;
}
const send = () => sendNextOrder(cafe.pool, settings, site);

test('a new order is sent once', async () => {
  const first = await addOrder();
  assert.equal(await send(), first);
  assert.equal(await send(), null);
  assert.equal(received.length, 1);
  assert.equal(received[0].path, '/bot123:SECRET/sendMessage');
  assert.equal(received[0].chat_id, '-100');
  assert.equal(received[0].parse_mode, undefined); // So "<b>" stays plain text.
  assert.equal(received[0].text, [
    `New order #${first}`, 'Table 3', '', '2 × Latte', '   Note: <b>hot</b>', '', 'Note: For Dara', '',
    'Total: $5.00 (20,500 ៛)', 'Waiting for the cashier to accept it.',
  ].join('\n'));
});

test('orders are sent in order. Cancelled and old ones are left out', async () => {
  await addOrder({ status: 'cancelled' });
  await addOrder({ minutesAgo: 31 });
  const second = await addOrder({ status: 'new' });
  const third = await addOrder();
  assert.deepEqual([await send(), await send(), await send()], [second, third, null]);
});

test('when Telegram has a problem, the order is sent later', async () => {
  const waiting = await addOrder();
  answer = { ok: false, description: 'Too Many Requests', parameters: { retry_after: 7 } };
  await assert.rejects(send(), (error) => error.waitSeconds === 7);
  answer = { ok: true, result: {} };
  assert.equal(await send(), waiting);
});

test('the secret token is never in an error message', async () => {
  await assert.rejects(callTelegram(settings.token, 'getMe', {}, 'http://127.0.0.1:1'), (error) => (
    !JSON.stringify([error.message, error.stack, String(error.cause)]).includes('SECRET')
  ));
});

test('it keeps trying in the background, and stops with the app', async () => {
  const { error, log } = console;
  const lines = [];
  console.error = (...text) => lines.push(text.join(' '));
  console.log = console.error;
  try {
    answer = { ok: false, description: 'chat not found' };
    await addOrder();
    const telegram = startTelegram(cafe.pool, settings, { site, pause: 5, pauseAfterProblem: 5 });
    while (received.length < 3) await new Promise((resolve) => setTimeout(resolve, 5));
    answer = { ok: true, result: {} };
    const isSent = async () => (await cafe.pool.query('SELECT 1 FROM orders WHERE is_announced')).rows.length === 1;
    while (!await isSent()) await new Promise((resolve) => setTimeout(resolve, 5));
    await telegram.stop();
  } finally {
    Object.assign(console, { error, log });
  }
  assert.deepEqual(lines, ['Telegram message failed: Telegram refused: chat not found', 'Telegram works again.']);
});

// Pays through the cashier's own screen address, like in the cafe.
async function pay(numbers, method = 'khqr', money = {}) {
  const { rows: orders } = await cafe.pool.query('SELECT id, version FROM orders WHERE number = ANY ($1::int[])', [numbers]);
  const response = await cashier.send('POST', '/api/staff/payments', { orders, method, ...money });
  assert.equal(response.status, 200);
}
async function undo(orderNumber) {
  const { rows: [{ id, version }] } = await cafe.pool.query('SELECT id, version FROM orders WHERE number = $1', [orderNumber]);
  const response = await owner.send('PUT', `/api/staff/orders/${id}/undo-payment`, { version, reason: 'Mistake' });
  assert.equal(response.status, 200);
}
const sendPayment = () => sendNextPayment(cafe.pool, settings, site);

test('a payment is sent once, after the cashier confirms it', async () => {
  const order = await addOrder({ status: 'new' });
  assert.equal(await sendPayment(), false);
  await pay([order]);
  assert.equal(await sendPayment(), true);
  assert.equal(await sendPayment(), false);
  assert.equal(received.length, 1);
  assert.equal(received[0].chat_id, '-100');
  assert.equal(received[0].text, [
    `Paid: #${order}`, 'Table 3', '', 'Total: $5.00 (20,500 ៛)', 'Payment: KHQR', 'Taken by: Test cashier',
  ].join('\n'));
});

test('orders that are paid together come in one message', async () => {
  const orders = [await addOrder({ status: 'new' }), await addOrder({ status: 'served' })];
  await pay(orders, 'cash', { usdCents: 1000, riel: 0 });
  assert.equal(await sendPayment(), true);
  assert.equal(await sendPayment(), false);
  assert.match(received[0].text, new RegExp(`^Paid: #${orders[0]}, #${orders[1]}\nTable 3\n`));
  assert.match(received[0].text, /Total: \$10\.00 .*\nPayment: Cash\n/);
});

test('an undone payment is not sent, and the new payment is', async () => {
  const order = await addOrder({ status: 'new' });
  await pay([order]);
  await undo(order);
  assert.equal(await sendPayment(), false);
  await pay([order], 'cash', { usdCents: 500, riel: 0 });
  assert.equal(await sendPayment(), true);
  assert.equal(await sendPayment(), false);
  assert.match(received[0].text, /Payment: Cash/);
});

test('when one of two paid orders is undone, only the other one is in the message', async () => {
  const [first, second] = [await addOrder({ status: 'new' }), await addOrder({ status: 'new' })];
  await pay([first, second]);
  await undo(first);
  assert.equal(await sendPayment(), true);
  assert.match(received[0].text, new RegExp(`^Paid: #${second}\n`));
  assert.match(received[0].text, /Total: \$5\.00/);
});

test('a payment from more than 30 minutes ago is not sent', async () => {
  await pay([await addOrder({ status: 'new' })]);
  await cafe.pool.query("UPDATE payments SET created_at = now() - interval '31 minutes'");
  assert.equal(await sendPayment(), false);
});

test('when Telegram has a problem, the payment is sent later', async () => {
  await pay([await addOrder({ status: 'new' })]);
  answer = { ok: false, description: 'Bad Gateway' };
  await assert.rejects(sendPayment());
  answer = { ok: true, result: {} };
  assert.equal(await sendPayment(), true);
});

test('payments from before the update are never sent', async () => {
  const sql = await readFile(new URL('../db/migrations/007_telegram_payments.sql', import.meta.url), 'utf8');
  await cafe.pool.query('ALTER TABLE payments DROP COLUMN is_announced');
  await pay([await addOrder({ status: 'new' })]);
  await cafe.pool.query(sql);
  assert.equal(await sendPayment(), false);
  await pay([await addOrder({ status: 'new' })]);
  assert.equal(await sendPayment(), true);
});

test('in the background, the new order comes before its payment', async () => {
  const order = await addOrder({ status: 'new' });
  await pay([order]);
  const telegram = startTelegram(cafe.pool, settings, { site, pause: 5 });
  while (received.length < 2) await new Promise((resolve) => setTimeout(resolve, 5));
  await telegram.stop();
  assert.deepEqual(received.map(({ text }) => text.split('\n')[0]), [`New order #${order}`, `Paid: #${order}`]);
});

test('a payment message in Khmer, for takeaway', () => {
  const payment = { method: 'cash', exchangeRate: 4000, takenBy: '$& Dara' };
  const orders = [{ number: 5, isTakeaway: true, totalCents: 250 }];
  assert.equal(paymentMessage(payment, orders, 'km'), [
    'បានបង់: #5', 'ខ្ចប់យកទៅ', '', 'សរុប: $2.50 (10,000 ៛)', 'ការបង់ប្រាក់: សាច់ប្រាក់',
    `${words.km.takenBy}: $& Dara`,
  ].join('\n'));
});

test('without settings nothing runs', async () => {
  await addOrder();
  await startTelegram(cafe.pool, null, { site, pause: 5 }).stop();
  assert.equal(received.length, 0);
});

test('a message in Khmer, with options, takeaway and a very long note', () => {
  const order = {
    number: 5, isTakeaway: true, status: 'new', totalCents: 250, exchangeRate: 4000, note: '',
    items: [{ nameEn: 'Latte', nameKm: 'ឡាតេ', quantity: 1, note: '', options: [{ nameEn: 'Large', nameKm: 'ធំ' }] }],
  };
  assert.equal(orderMessage(order, 'km'), 'ការកម្មង់ថ្មី #5\nខ្ចប់យកទៅ\n\n1 × ឡាតេ (ធំ)\n\nសរុប: $2.50 (10,000 ៛)');
  assert.ok(orderMessage({ ...order, note: 'x'.repeat(9000) }, 'en').length < 4096);
});
