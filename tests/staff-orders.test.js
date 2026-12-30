import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestApp } from './helpers.js';

let cafe;
const people = {}; // owner, cashier, kitchen and customer
let menu;
before(async () => {
  cafe = await startTestApp('staff_orders');
  for (const role of ['owner', 'cashier', 'kitchen']) {
    people[role] = cafe.visitor();
    await people[role].logIn(role);
  }
  people.customer = cafe.visitor();
  menu = await makeMenu();
});
after(() => cafe.stop());

async function send(who, method, path, body, status = 200) {
  const response = await people[who].send(method, `/api${path}`, body);
  const answer = await response.json();
  assert.equal(response.status, status, `${who} ${method} ${path}: ${JSON.stringify(answer)}`);
  return answer;
}
const names = (name) => ({ nameEn: name, nameKm: `ខ្មែរ ${name}` });

async function makeMenu() {
  const { id: size } = await send('owner', 'POST', '/owner/option-groups', { ...names('Size'), minChoices: 1, maxChoices: 1,
    options: [{ ...names('Small'), extraCents: 0 }, { ...names('Large'), extraCents: 50 }] });
  const { id: categoryId } = await send('owner', 'POST', '/owner/categories', names('Coffee'));
  const latte = { ...names('Latte'), categoryId, priceCents: 250, optionGroupIds: [size] };
  const cake = { ...names('Cake'), categoryId, priceCents: 175, optionGroupIds: [] };
  const { id: latteId } = await send('owner', 'POST', '/owner/items', latte);
  const { id: cakeId } = await send('owner', 'POST', '/owner/items', cake);
  const { id: tableId } = await send('owner', 'POST', '/owner/tables', { name: '1' });
  const { id: otherTableId } = await send('owner', 'POST', '/owner/tables', { name: '2' });
  const { optionGroups } = await send('owner', 'GET', '/owner/menu');
  const { code } = (await send('owner', 'GET', '/owner/tables')).find((table) => table.id === tableId);
  return { latteId, cakeId, cake, tableId, otherTableId, code, large: optionGroups[0].options[1].id };
}

let lastKey = 0;
const newKey = () => (lastKey += 1).toString(16).padStart(32, '0');
const cakeLine = (quantity = 1) => ({ itemId: menu.cakeId, optionIds: [], quantity, note: '' });
const latteLine = (quantity = 1) => ({ itemId: menu.latteId, optionIds: [menu.large], quantity, note: 'hot' });

// One large latte and two cakes: 300 + 350.
const newOrder = () => ({ requestKey: newKey(), tableId: menu.tableId, note: '', lines: [latteLine(), cakeLine(2)], shownTotalCents: 650 });
const openOrders = (who = 'cashier') => send(who, 'GET', '/staff/orders/open');
const find = async (number) => (await send('cashier', 'GET', '/staff/orders')).find((order) => order.number === number);
const cashierOrder = async () => find((await send('cashier', 'POST', '/staff/orders', newOrder())).number);
async function customerOrder() {
  const { tableId, ...body } = newOrder();
  return find((await send('customer', 'POST', `/tables/${menu.code}/orders`, body)).number);
}
const move = (who, order, status, expected = 200) => (
  send(who, 'PUT', `/staff/orders/${order.id}/status`, { version: order.version, status }, expected)
);
const lastLog = async () => (await send('owner', 'GET', '/owner/log'))[0];

test('only staff can see orders, and the kitchen can only see and move open ones', async () => {
  const order = await cashierOrder();
  for (const path of ['/orders/open', '/orders', '/menu', `/orders/${order.id}`]) {
    await send('customer', 'GET', `/staff${path}`, undefined, 401);
  }
  await openOrders('kitchen');
  await send('kitchen', 'GET', '/staff/orders', undefined, 403);
  await send('kitchen', 'GET', '/staff/menu', undefined, 403);
  await send('kitchen', 'POST', '/staff/orders', newOrder(), 403);
  await send('kitchen', 'PUT', `/staff/orders/${order.id}`, {}, 403);
  await send('kitchen', 'PUT', `/staff/orders/${order.id}/discount`, { version: 1, percent: 5, reason: 'x' }, 403);
  await send('kitchen', 'PUT', `/staff/orders/${order.id}/cancel`, { version: 1, reason: 'x' }, 403);
});

test('the code of an order opens the page that its customer sees', async () => {
  const order = await customerOrder();
  const seen = await send('customer', 'GET', `/orders/${order.code}`);
  assert.equal(seen.number, order.number);
  assert.equal(seen.code, undefined); // The customer's page gets only what it needs.
  assert.equal((await openOrders()).find((one) => one.id === order.id).code, order.code);
});

test('a customer order waits for the cashier, then goes through the kitchen', async () => {
  let order = await customerOrder();
  assert.equal(order.status, 'waiting');
  assert.equal(order.createdBy, null);
  await move('kitchen', order, 'new', 403);
  await move('cashier', order, 'preparing', 409); // No step may be skipped.

  for (const [who, status] of [['cashier', 'new'], ['kitchen', 'preparing'], ['kitchen', 'ready'], ['kitchen', 'served']]) {
    await move(who, order, status);
    order = await find(order.number);
    assert.equal(order.status, status);
  }
  // Served, but not paid yet: the cashier still has to see it.
  assert.ok((await openOrders()).some((one) => one.id === order.id));
  const { rows: [times] } = await cafe.pool.query(
    `SELECT accepted_at <= preparing_at AND preparing_at <= ready_at AND ready_at <= served_at AS "inOrder" FROM orders WHERE id = $1`, [order.id]);
  assert.equal(times.inOrder, true);
});

test('a wrong press can be taken back one step', async () => {
  const order = await cashierOrder();
  for (const status of ['preparing', 'ready', 'served', 'ready', 'preparing', 'new']) {
    await move('kitchen', await find(order.number), status);
  }
  await move('kitchen', await find(order.number), 'waiting', 409);
});

test("the cashier's own order goes to the kitchen at once, and a repeat is saved once", async () => {
  const body = newOrder();
  const first = await send('cashier', 'POST', '/staff/orders', body);
  assert.deepEqual(await send('cashier', 'POST', '/staff/orders', body), first);
  const order = await find(first.number);
  assert.equal(order.status, 'new');
  assert.equal(order.createdBy, 'Test cashier');
  assert.equal(order.totalCents, 650);
  assert.deepEqual(order.items[0].options, [{ ...names('Large'), group: names('Size') }]);
  for (const [bad, status] of [[{ tableId: 'x' }, 400], [{ tableId: null }, 400], [{ tableId: 999_999 }, 404], [{ shownTotalCents: 1 }, 409], [{ lines: [] }, 400]]) {
    await send('cashier', 'POST', '/staff/orders', { ...newOrder(), ...bad }, status);
  }
});

test('two people cannot change the same version of an order', async () => {
  const order = await cashierOrder();
  const results = await Promise.all(['cashier', 'owner', 'kitchen'].map((who) => (
    people[who].send('PUT', `/api/staff/orders/${order.id}/status`, { version: order.version, status: 'preparing' })
  )));
  assert.deepEqual(results.map((response) => response.status).sort(), [200, 409, 409]);
  assert.equal((await send('cashier', 'PUT', `/staff/orders/${order.id}/cancel`, { version: order.version, reason: 'x' }, 409)).error, 'order_changed');
});

test('editing: old lines keep their price, new lines get the price of now', async () => {
  const order = await cashierOrder();
  const [latte, cakes] = order.items;
  await send('owner', 'PUT', `/owner/items/${menu.cakeId}`, { ...menu.cake, priceCents: 200 });
  await send('owner', 'PUT', `/owner/items/${menu.latteId}/status`, { isHidden: false, isSoldOut: true });

  // The latte is sold out now, but this one was already ordered.
  const edit = {
    version: order.version, tableId: menu.otherTableId, note: 'window',
    lines: [{ id: latte.id, quantity: 2 }, { id: cakes.id, quantity: 1 }, cakeLine(1)],
    shownTotalCents: 600 + 175 + 200,
  };
  await send('cashier', 'PUT', `/staff/orders/${order.id}`, { ...edit, shownTotalCents: 1 }, 409);
  await send('cashier', 'PUT', `/staff/orders/${order.id}`, edit);
  const after = await find(order.number);
  assert.deepEqual(after.items.map((item) => [item.nameEn, item.quantity, item.totalCents]), [['Latte', 2, 600], ['Cake', 1, 175], ['Cake', 1, 200]]);
  assert.equal(after.totalCents, 975);
  assert.equal(after.tableName, '2');
  assert.equal(after.note, 'window');
  assert.equal(after.isChanged, true);
  assert.deepEqual(await lastLog().then((entry) => [entry.action, entry.details]), ['order_edited',
    { number: order.number, day: order.day, oldCents: 650, newCents: 975 }]);

  // The mark for the kitchen goes away with the next step.
  await move('kitchen', after, 'preparing');
  assert.equal((await find(order.number)).isChanged, false);

  await send('owner', 'PUT', `/owner/items/${menu.cakeId}`, menu.cake);
  await send('owner', 'PUT', `/owner/items/${menu.latteId}/status`, { isHidden: false, isSoldOut: false });
});

test('editing with wrong lines is refused', async () => {
  const order = await cashierOrder();
  const other = await cashierOrder();
  const [latte] = order.items;
  const edit = { version: order.version, tableId: menu.tableId, note: '', shownTotalCents: 300 };
  for (const lines of [[], [{ id: other.items[0].id, quantity: 1 }], [{ id: latte.id, quantity: 0 }],
    [{ id: latte.id, quantity: 1 }, { id: latte.id, quantity: 1 }], [null]]) {
    await send('cashier', 'PUT', `/staff/orders/${order.id}`, { ...edit, lines }, 400);
  }
  assert.deepEqual(await find(order.number), order);

  for (const status of ['preparing', 'ready']) await move('kitchen', await find(order.number), status);
  const { version } = await find(order.number);
  await send('cashier', 'PUT', `/staff/orders/${order.id}`, { ...edit, version, lines: [{ id: latte.id, quantity: 1 }] }, 409);
});

test('a discount needs a reason, has a limit for the cashier, and is logged', async () => {
  const order = await cashierOrder();
  const discount = (who, body, status = 200) => (
    send(who, 'PUT', `/staff/orders/${order.id}/discount`, { reason: 'regular', ...body }, status)
  );
  assert.equal((await discount('cashier', { version: 1, percent: 11 }, 403)).error, 'discount_too_large');
  await discount('cashier', { version: 1, percent: 10, reason: ' ' }, 400);
  for (const percent of [-1, 101, 5.5, '10']) await discount('owner', { version: 1, percent }, 400);

  await discount('cashier', { version: 1, percent: 10 });
  let now = await find(order.number);
  assert.deepEqual([now.totalCents, now.discountCents, now.discountReason], [585, 65, 'regular']);
  assert.deepEqual((await lastLog()).details, { number: order.number, day: order.day, percent: 10, discountCents: 65, reason: 'regular' });

  // A larger one replaces it, and it follows when the order changes.
  await discount('owner', { version: 2, percent: 50 });
  await send('cashier', 'PUT', `/staff/orders/${order.id}`, {
    version: 3, tableId: menu.tableId, note: '', lines: [{ id: order.items[0].id, quantity: 1 }], shownTotalCents: 300,
  });
  now = await find(order.number);
  assert.deepEqual([now.totalCents, now.discountCents], [150, 150]);
  await discount('cashier', { version: 4, percent: 0 });
  assert.deepEqual([(await find(order.number)).totalCents, (await lastLog()).details.percent], [300, 0]);
});

test('the owner sets the discount limit', async () => {
  const settings = await send('owner', 'GET', '/owner/settings');
  await send('owner', 'PUT', '/owner/settings', { ...settings, maxDiscountPercent: 0 });
  const order = await cashierOrder();
  await send('cashier', 'PUT', `/staff/orders/${order.id}/discount`, { version: 1, percent: 1, reason: 'x' }, 403);
  await send('owner', 'PUT', '/owner/settings', settings);
});

test('cancelling needs a reason, is logged, and is the end of the order', async () => {
  const order = await customerOrder();
  const cancel = (body, status = 200) => send('cashier', 'PUT', `/staff/orders/${order.id}/cancel`, body, status);
  await cancel({ version: 1 }, 400);
  await cancel({ version: 1, reason: 'Nobody at the table' });
  const after = await find(order.number);
  assert.deepEqual([after.status, after.cancelReason], ['cancelled', 'Nobody at the table']);
  assert.deepEqual((await lastLog()).details, { number: order.number, day: order.day, totalCents: 650, reason: 'Nobody at the table', wasPaid: false });
  await move('cashier', after, 'new', 409);
  await cancel({ version: 2, reason: 'again' }, 409);

  // The customer sees the status, but not the reason or any staff name.
  const { rows: [{ code }] } = await cafe.pool.query('SELECT code FROM orders WHERE id = $1', [order.id]);
  const seen = await send('customer', 'GET', `/orders/${code}`);
  assert.equal(seen.status, 'cancelled');
  assert.ok(!JSON.stringify(seen).includes('Nobody') && !('createdBy' in seen) && !('discountReason' in seen));
});

test('only the owner can cancel a served order', async () => {
  const order = await cashierOrder();
  for (const status of ['preparing', 'ready', 'served']) await move('kitchen', await find(order.number), status);
  await send('cashier', 'PUT', `/staff/orders/${order.id}/cancel`, { version: 4, reason: 'x' }, 403);
  await send('owner', 'PUT', `/staff/orders/${order.id}/cancel`, { version: 4, reason: 'left without paying' });
  assert.equal((await find(order.number)).status, 'cancelled');
});

test('orders of another day', async () => {
  const order = await cashierOrder();
  await cafe.pool.query(`UPDATE orders SET day = '2026-01-15' WHERE id = $1`, [order.id]);
  assert.deepEqual((await send('cashier', 'GET', '/staff/orders?day=2026-01-15')).map((one) => one.id), [order.id]);
  assert.deepEqual(await send('cashier', 'GET', '/staff/orders?day=2026-01-16'), []);
  for (const day of ['2026-02-31', 'today', '', '2026-1-1', '2026-01-15&day=2026-01-16']) {
    await send('cashier', 'GET', `/staff/orders?day=${day}`, undefined, 400);
  }
});
