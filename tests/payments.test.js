import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import sharp from 'sharp';
import { inflateRawSync } from 'node:zlib';
import { makeExcel } from '../src/services/excel.js';
import { startTestApp } from './helpers.js';

let cafe;
const people = {};
let cakeId;
let tables;
before(async () => {
  cafe = await startTestApp('payments');
  for (const role of ['owner', 'cashier', 'kitchen']) {
    people[role] = cafe.visitor();
    await people[role].logIn(role);
  }
  people.customer = cafe.visitor();
  const { id: categoryId } = await send('owner', 'POST', '/owner/categories', names('Food'));
  ({ id: cakeId } = await send('owner', 'POST', '/owner/items', { ...names('Cake'), categoryId, priceCents: 225, optionGroupIds: [] }));
  await send('owner', 'POST', '/owner/tables', { name: '1' });
  tables = await send('owner', 'GET', '/owner/tables');
});
after(() => cafe.stop());
// Reports are easier to check with only the orders of one test.
beforeEach(() => cafe.pool.query('DELETE FROM refunds; DELETE FROM orders; DELETE FROM payments'));

const names = (name) => ({ nameEn: name, nameKm: `ខ្មែរ ${name}` });
async function send(who, method, path, body, status = 200) {
  const response = await people[who].send(method, `/api${path}`, body);
  const answer = await response.json();
  assert.equal(response.status, status, `${who} ${method} ${path}: ${JSON.stringify(answer)}`);
  return answer;
}

let lastKey = 0;
// Each cake is $2.25.
async function newOrder(quantity = 1) {
  const { number } = await send('cashier', 'POST', '/staff/orders', {
    requestKey: (lastKey += 1).toString(16).padStart(32, '0'), tableId: tables.find((table) => !table.isTakeaway).id, note: '',
    lines: [{ itemId: cakeId, optionIds: [], quantity, note: '' }], shownTotalCents: 225 * quantity,
  });
  return (await send('cashier', 'GET', '/staff/orders')).find((order) => order.number === number);
}
const read = (order) => send('cashier', 'GET', `/staff/orders/${order.id}`);
const pay = (orders, body, status = 200, who = 'cashier') => send(who, 'POST', '/staff/payments', {
  orders: orders.map(({ id, version }) => ({ id, version })), ...body,
}, status);
const cash = { method: 'cash', usdCents: 500, riel: 0, changeInDollars: true };
const readPayments = async () => (await cafe.pool.query('SELECT * FROM payments ORDER BY id')).rows;
const day = async () => (await cafe.pool.query('SELECT current_date::text AS day')).rows[0].day;
const report = async (from, to = from) => send('owner', 'GET', `/owner/reports?from=${from}&to=${to}`);

test('cash: the server counts the change and saves everything', async () => {
  const order = await newOrder();
  assert.deepEqual(await pay([order], { ...cash, riel: 1000, changeUsdCents: 99_900 }), { changeUsdCents: 300, changeRiel: 0 });
  const [payment] = await readPayments();
  assert.deepEqual(
    [payment.method, payment.amount_cents, payment.received_usd_cents, payment.received_riel, payment.change_usd_cents, payment.change_riel, payment.taken_by],
    ['cash', 225, 500, 1000, 300, 0, 'Test cashier'],
  );
  const after = await read(order);
  assert.deepEqual([after.paidWith, after.paidTo], ['cash', 'Test cashier']);
});

test('cash: too little money or wrong numbers are refused', async () => {
  const order = await newOrder();
  assert.equal((await pay([order], { ...cash, usdCents: 200, riel: 900 }, 400)).error, 'not_enough_money');
  for (const bad of [{ usdCents: -1 }, { usdCents: 1.5 }, { usdCents: '500' }, { riel: 150 }, { riel: null }, { method: 'card' }, { orders: [] },
    { orders: [null] }, { orders: [{ id: 'x', version: 1 }] }, { orders: [{ id: order.id }] }]) {
    await pay([order], { ...cash, ...bad }, 400);
  }
  assert.equal((await read(order)).paidWith, null);
  assert.deepEqual(await readPayments(), []);
});

test('KHQR is paid only when the cashier confirms, and the customer sees it', async () => {
  const picture = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#cc0000' } }).png().toBuffer();
  await people.owner.send('PUT', '/api/owner/settings/khqr', picture, { 'Content-Type': 'image/png' });
  const order = await newOrder();
  const { rows: [{ code }] } = await cafe.pool.query('SELECT code FROM orders WHERE id = $1', [order.id]);
  const before = await send('customer', 'GET', `/orders/${code}`);
  assert.equal(before.isPaid, false);
  assert.equal(before.khqrUrl, (await send('cashier', 'GET', '/staff/khqr')).khqrUrl);

  await pay([order], { method: 'khqr' }, 401, 'customer');
  await pay([order], { method: 'khqr' }, 403, 'kitchen');
  await pay([order], { method: 'khqr' });
  const after = await send('customer', 'GET', `/orders/${code}`);
  assert.equal(after.isPaid, true);
  assert.ok(!JSON.stringify(after).includes('Test cashier'));
});

test('several orders of a table can be paid together', async () => {
  const orders = [await newOrder(), await newOrder(2)];
  assert.deepEqual(await pay(orders, { ...cash, usdCents: 1000, changeInDollars: false }), { changeUsdCents: 0, changeRiel: 13_000 });
  assert.equal((await readPayments())[0].amount_cents, 675);
  for (const order of orders) assert.equal((await read(order)).paidWith, 'cash');
  await pay([orders[0], orders[0]], cash, 409);
});

test('an order cannot be paid twice, also not at the same moment', async () => {
  const order = await newOrder();
  const other = await newOrder();
  const send3 = await Promise.all([[order], [order, other], [other, order]].map((orders) => people.cashier.send('POST', '/api/staff/payments', {
    ...cash, orders: orders.map(({ id, version }) => ({ id, version })),
  })));
  assert.equal(send3.filter((response) => response.status === 200).length, 1);
  assert.equal((await pay([await read(order)], cash, 409)).error, 'order_paid');
  assert.equal((await readPayments()).length, 1);
});

test('the price on the screen must still be right', async () => {
  const order = await newOrder();
  await send('cashier', 'PUT', `/staff/orders/${order.id}/discount`, { version: 1, percent: 10, reason: 'x' });
  assert.equal((await pay([order], cash, 409)).error, 'order_changed');
  await pay([await read(order)], cash);
  assert.equal((await readPayments())[0].amount_cents, 202);
});

test('waiting and cancelled orders cannot be paid', async () => {
  const order = await newOrder();
  for (const status of ['waiting', 'cancelled']) {
    await cafe.pool.query('UPDATE orders SET status = $2 WHERE id = $1', [order.id, status]);
    await pay([order], cash, 409);
  }
});

test('a paid order cannot be edited, discounted or cancelled by the cashier', async () => {
  const order = await newOrder();
  await pay([order], cash);
  const { version, items: [line], tableId } = await read(order);
  const put = (path, body, status) => send('cashier', 'PUT', `/staff/orders/${order.id}${path}`, { version, ...body }, status);
  const edit = { tableId, note: '', lines: [{ id: line.id, quantity: 2 }], shownTotalCents: 450 };
  assert.equal((await put('', edit, 409)).error, 'order_paid');
  assert.equal((await put('/discount', { percent: 5, reason: 'x' }, 409)).error, 'order_paid');
  assert.equal((await put('/cancel', { reason: 'x' }, 403)).error, 'owner_only');
  await put('/undo-payment', { reason: 'x' }, 403);
  await put('/status', { status: 'preparing' }, 200); // The kitchen goes on as usual.
});

test('the owner cancels a paid order: the refund is saved and logged', async () => {
  const order = await newOrder();
  await pay([order], cash);
  await send('owner', 'PUT', `/staff/orders/${order.id}/cancel`, { version: 2, reason: 'bad milk' });
  const after = await read(order);
  assert.deepEqual([after.status, after.paidWith], ['cancelled', null]);
  const { rows: [refund] } = await cafe.pool.query('SELECT * FROM refunds');
  assert.deepEqual([refund.order_id, refund.amount_cents, refund.reason, refund.refunded_by], [order.id, 225, 'bad milk', 'Test owner']);
  const [entry] = await send('owner', 'GET', '/owner/log');
  assert.deepEqual([entry.action, entry.details.wasPaid], ['order_cancelled', true]);
});

test('the owner can undo a wrong payment, then it is paid again', async () => {
  const order = await newOrder();
  await pay([order], { method: 'khqr' });
  await send('owner', 'PUT', `/staff/orders/${order.id}/undo-payment`, { version: 2 }, 400);
  await send('owner', 'PUT', `/staff/orders/${order.id}/undo-payment`, { version: 2, reason: 'was cash' });
  await send('owner', 'PUT', `/staff/orders/${order.id}/undo-payment`, { version: 3, reason: 'again' }, 409);
  await pay([await read(order)], cash);
  const { totals, methods } = await report(await day());
  assert.deepEqual(totals, { orders: 1, salesCents: 450, refundCents: 225 });
  assert.deepEqual(methods, [{ method: 'cash', salesCents: 225, refundCents: 0 }, { method: 'khqr', salesCents: 225, refundCents: 225 }]);
});

test('a report counts sales, cash, best sellers, discounts and cancelled orders', async () => {
  const [a, b, c, unpaid] = [await newOrder(1), await newOrder(3), await newOrder(1), await newOrder(9)];
  await pay([a], { ...cash, riel: 1000 }); // $5 and 1,000 riel in, $3 out.
  await send('owner', 'PUT', `/staff/orders/${b.id}/discount`, { version: 1, percent: 50, reason: 'party' });
  await pay([await read(b)], { method: 'khqr' });
  await send('cashier', 'PUT', `/staff/orders/${c.id}/cancel`, { version: 1, reason: 'left' });

  const today = await day();
  const answer = await report(today);
  assert.deepEqual(answer.totals, { orders: 2, salesCents: 225 + 337, refundCents: 0 });
  assert.deepEqual(answer.days, [{ day: today, orders: 2, salesCents: 562, refundCents: 0 }]);
  assert.deepEqual(answer.cash, { usdCents: 200, riel: 1000 });
  assert.deepEqual(answer.bestSellers, [{ ...names('Cake'), quantity: 4, totalCents: 900 }]);
  assert.deepEqual(answer.discounts, { count: 1, totalCents: 338 });
  assert.deepEqual(answer.cancelled.map((order) => [order.number, order.totalCents, order.reason]), [[c.number, 225, 'left']]);
  assert.ok(!answer.bestSellers.some((item) => item.quantity > 4), `${unpaid.number} is not paid`);
});

test('a refund on a later day does not change the sales of the old day', async () => {
  const order = await newOrder();
  await pay([order], cash);
  await cafe.pool.query(`UPDATE payments SET day = '2026-01-31'`);
  await send('owner', 'PUT', `/staff/orders/${order.id}/cancel`, { version: 2, reason: 'x' });
  await cafe.pool.query(`UPDATE refunds SET day = '2026-02-01'`);
  assert.equal((await report('2026-01-01', '2026-01-31')).totals.salesCents, 225);
  assert.deepEqual((await report('2026-02-01', '2026-02-28')).totals, { orders: 0, salesCents: 0, refundCents: 225 });
});

test('an empty report works, and wrong days are refused', async () => {
  assert.deepEqual((await report('2026-03-01')).totals, { orders: 0, salesCents: 0, refundCents: 0 });
  for (const query of ['', 'from=2026-03-01', 'from=2026-03-02&to=2026-03-01', 'from=2026-02-30&to=2026-03-01', 'from=2025-01-01&to=2026-12-31', `from=2026-01-01'&to=x`]) {
    await send('owner', 'GET', `/owner/reports?${query}`, undefined, 400);
    await send('owner', 'GET', `/owner/reports/orders.xlsx?${query}`, undefined, 400);
  }
  await send('cashier', 'GET', '/owner/reports?from=2026-03-01&to=2026-03-01', undefined, 403);
  await send('cashier', 'GET', '/owner/reports/orders.xlsx?from=2026-03-01&to=2026-03-01', undefined, 403);
});

// Reads one file out of a zip, such as an Excel file.
function unzip(file, name) {
  let place = 0;
  while (file.readUInt32LE(place) === 0x04034b50) {
    const [size, nameLength] = [file.readUInt32LE(place + 18), file.readUInt16LE(place + 26)];
    const start = place + 30 + nameLength;
    if (file.toString('utf8', place + 30, start) === name) return inflateRawSync(file.subarray(start, start + size)).toString();
    place = start + size;
  }
  throw new Error(`${name} is not in the zip`);
}

// Gives back the lines of the table: texts, and numbers as numbers.
function readExcel(file) {
  const plain = (text) => text.replace(/&#(\d+);/g, (all, code) => String.fromCharCode(code));
  return [...unzip(file, 'xl/sheet.xml').matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map(([, row]) => (
    [...row.matchAll(/<c [^>]*?(?:\/>|>(.*?)<\/c>)/gs)].map(([, inside]) => {
      if (!inside) return null;
      const words = inside.match(/<t [^>]*>(.*?)<\/t>/s);
      return words ? plain(words[1]) : Number(inside.match(/<v>(.*?)<\/v>/)[1]);
    })));
}

async function download(name, from, to = from, lang = 'en') {
  const response = await people.owner.get(`/api/owner/reports/${name}.xlsx?from=${from}&to=${to}&lang=${lang}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /spreadsheetml/);
  assert.match(response.headers.get('content-disposition'), new RegExp(`${name}-${from}.*\\.xlsx`));
  return readExcel(Buffer.from(await response.arrayBuffer()));
}
const excelDay = (date) => (Date.parse(date) - Date.parse('1899-12-30')) / 86_400_000;

test('the Excel files use the words of the screens', async () => {
  const order = await newOrder(2);
  await pay([order], cash);
  const today = await day();
  const [titles, row, total] = await download('orders', today);
  const get = (title) => row[titles.indexOf(title)];
  assert.equal(get('Day'), excelDay(today));
  assert.equal(get('Order'), order.number);
  assert.deepEqual(['Table', 'Status', 'Price', 'Sales', 'Not paid', 'Payment', 'Taken by'].map(get),
    ['Table 1', 'Accepted', 4.5, 4.5, null, 'Cash', 'Test cashier']);
  assert.equal(get('Paid on'), excelDay(today));
  assert.equal(total[titles.indexOf('Sales')], 4.5);

  const khmer = await download('orders', today, today, 'km');
  assert.equal(khmer[1][3], 'តុលេខ 1');
  assert.equal(khmer[1][4], 'បានទទួលហើយ');
  assert.deepEqual(await download('items', today), [
    ['Name in Khmer', 'Name in English', 'Sold', 'Price'], ['ខ្មែរ Cake', 'Cake', 2, 4.5], ['Total', null, 2, 4.5]]);
  assert.equal((await download('orders', '2026-03-01')).length, 2); // Only the titles and the total.
});

test('the sales in the orders file are the same as in the report', async () => {
  const today = await day();
  const oldDay = new Date(Date.parse(today) - 40 * 86_400_000).toISOString().slice(0, 10);
  const [a, cancelled, wrong, unpaid, old] = [await newOrder(1), await newOrder(2), await newOrder(3), await newOrder(4), await newOrder(5)];
  await pay([a, cancelled], { ...cash, usdCents: 1000 });
  await send('owner', 'PUT', `/staff/orders/${cancelled.id}/cancel`, { version: 2, reason: 'left' });
  // Paid three times, because two payments were a mistake.
  for (const method of ['khqr', 'khqr']) {
    await pay([await read(wrong)], { method });
    await send('owner', 'PUT', `/staff/orders/${wrong.id}/undo-payment`, { version: (await read(wrong)).version, reason: 'was cash' });
  }
  await pay([await read(wrong)], { method: 'khqr' });
  // An old order. It was paid on that day, and the money went back today.
  await pay([old], { method: 'khqr' });
  await cafe.pool.query(`UPDATE payments SET day = $2 WHERE id = (SELECT payment_id FROM orders WHERE id = $1)`, [old.id, oldDay]);
  await cafe.pool.query(`UPDATE orders SET day = $2 WHERE id = $1`, [old.id, oldDay]);
  await send('owner', 'PUT', `/staff/orders/${old.id}/cancel`, { version: 2, reason: 'bad' });

  for (const [from, to, sales, notPaid] of [
    [today, today, 2.25 + 6.75 - 11.25, 9], [oldDay, oldDay, 11.25, null], [oldDay, today, 9, 9],
  ]) {
    const { totals } = await report(from, to);
    const rows = await download('orders', from, to);
    const column = (title) => rows.map((row) => row[rows[0].indexOf(title)]);
    assert.equal(column('Sales').at(-1), sales);
    assert.equal(column('Sales').at(-1), (totals.salesCents - totals.refundCents) / 100);
    assert.equal(column('Refunds (already taken off sales)').at(-1) ?? 0, totals.refundCents / 100);
    assert.equal(column('Not paid').at(-1) || null, notPaid);
  }
  const rows = await download('orders', today);
  assert.equal(rows.find((row) => row[1] === cancelled.number)[7], 0);
  assert.equal(rows.find((row) => row[1] === unpaid.number)[8], 9);
});

test('a text in an Excel file is never a formula, and strange signs do not break it', () => {
  const strange = ['=1+1', '<b>&"\'', 'two\nlines', 'bad\u0000\uD800sign', '😀'];
  const file = makeExcel({ name: 'A & B', columns: ['a', 'b', 'c', 'd', 'e'], rows: [strange] });
  assert.deepEqual(readExcel(file)[1], ['=1+1', '<b>&"\'', 'two\nlines', 'badsign', '😀']);
  assert.ok(!unzip(file, 'xl/sheet.xml').includes('<f>'));
});
