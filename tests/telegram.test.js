// Uses a pretend Telegram on this computer. Nothing goes to the real one.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { callTelegram, orderMessage, sendNextOrder, startTelegram } from '../src/services/telegram.js';
import { startTestApp } from './helpers.js';

const settings = { token: '123:SECRET', chatId: '-100', language: 'en' };
let cafe;
let fake;
let site;
let received;
let answer;

before(async () => {
  cafe = await startTestApp('telegram');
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
afterEach(() => cafe.pool.query('DELETE FROM orders'));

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
