import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestApp } from './helpers.js';

let cafe;
let owner;
let menu; // Ids of the test menu.
before(async () => {
  cafe = await startTestApp('orders');
  owner = cafe.visitor();
  await owner.logIn('owner');
  menu = await makeMenu();
});
after(() => cafe.stop());

const names = (name) => ({ nameEn: name, nameKm: `ខ្មែរ ${name}` });
async function asOwner(method, path, body) {
  const response = await owner.send(method, `/api/owner${path}`, body);
  const answer = await response.json();
  assert.equal(response.status, 200, `${method} ${path}: ${JSON.stringify(answer)}`);
  return answer;
}

async function makeMenu() {
  await asOwner('PUT', '/settings', { ...names('Cafe'), brandColor: '#9f1d35', maxDiscountPercent: 10, exchangeRate: 4100 });
  const { id: size } = await asOwner('POST', '/option-groups', { ...names('Size'), minChoices: 1, maxChoices: 1,
    options: [{ ...names('Small'), extraCents: 0 }, { ...names('Large'), extraCents: 50 }] });
  const { id: extras } = await asOwner('POST', '/option-groups', { ...names('Extras'), minChoices: 0, maxChoices: 2,
    options: [40, 30, 20].map((extraCents) => ({ ...names(`Extra ${extraCents}`), extraCents })) });
  const { id: categoryId } = await asOwner('POST', '/categories', names('Coffee'));
  const latte = { ...names('Latte'), categoryId, priceCents: 250, optionGroupIds: [size, extras] };
  const cake = { ...names('Cake'), categoryId, priceCents: 175, optionGroupIds: [] };
  const { id: latteId } = await asOwner('POST', '/items', latte);
  const { id: cakeId } = await asOwner('POST', '/items', cake);
  const { optionGroups } = await asOwner('GET', '/menu');
  const optionIds = (id) => optionGroups.find((group) => group.id === id).options.map((option) => option.id);
  const [small, large] = optionIds(size);
  return { latte, cake, latteId, cakeId, categoryId, small, large, extras: optionIds(extras) };
}

// Each test uses its own table, so the order limits do not mix.
async function newTable(name) {
  const { id } = await asOwner('POST', '/tables', { name });
  return (await asOwner('GET', '/tables')).find((table) => table.id === id);
}
const takeaway = async () => (await asOwner('GET', '/tables')).find((table) => table.isTakeaway);

let lastKey = 0;
const newKey = () => (lastKey += 1).toString(16).padStart(32, '0');
const cakeLine = (more) => ({ itemId: menu.cakeId, optionIds: [], quantity: 1, note: '', ...more });
const latteLine = (more) => ({ itemId: menu.latteId, optionIds: [menu.small], quantity: 1, note: '', ...more });

async function order(table, body, status = 200, visitor = cafe.visitor()) {
  const response = await visitor.send('POST', `/api/tables/${table.code}/orders`, {
    requestKey: newKey(), note: '', lines: [cakeLine()], shownTotalCents: 175, ...body,
  });
  const answer = await response.json();
  assert.equal(response.status, status, JSON.stringify(answer));
  return answer;
}
const read = async ({ code }) => (await cafe.visitor().get(`/api/orders/${code}`)).json();
const countOrders = async () => (await cafe.pool.query('SELECT count(*)::int AS count FROM orders')).rows[0].count;

test('a customer sees the menu without a login or a cookie, and without hidden items', async () => {
  const table = await newTable('Menu');
  const { id } = await asOwner('POST', '/items', { ...menu.cake, ...names('Secret') });
  await asOwner('PUT', `/items/${id}/status`, { isHidden: true, isSoldOut: false });
  await asOwner('POST', '/categories', names('Empty'));

  const response = await cafe.visitor().get(`/api/tables/${table.code}/menu`);
  assert.equal(response.headers.get('set-cookie'), null);
  const answer = await response.json();
  assert.deepEqual(answer.table, { name: 'Menu', isTakeaway: false });
  assert.equal(answer.exchangeRate, 4100);
  assert.deepEqual(answer.categories.map((category) => category.nameEn), ['Coffee']);
  assert.deepEqual(answer.items.map((item) => item.nameEn), ['Latte', 'Cake']);
  await order(table, { lines: [cakeLine({ itemId: id })] }, 409);
});

test('the pages behind the links open', async () => {
  for (const path of ['/t/0123456789abcdef', '/o/0123456789abcdef', '/customer/menu.js', '/customer/customer.css']) {
    assert.equal((await cafe.visitor().get(path)).status, 200, path);
  }
});

test('an unknown or old table code does not work', async () => {
  const table = await newTable('Old');
  await asOwner('POST', `/tables/${table.id}/new-code`);
  for (const code of [table.code, '0123456789abcdef', 'x', '%00', `'--`]) {
    const response = await cafe.visitor().get(`/api/tables/${code}/menu`);
    assert.equal(response.status, 404, code);
    assert.equal((await response.json()).error, 'old_qr_code');
  }
  assert.equal((await order(table, {}, 404)).error, 'old_qr_code');
});

test('the server counts the total and copies names, prices and rate', async () => {
  const table = await newTable('7');
  const lines = [
    latteLine({ optionIds: [menu.large, menu.extras[0], menu.extras[2]], quantity: 2, note: ' not too hot ' }),
    cakeLine({ quantity: 3 }),
  ];
  // (250 + 50 + 40 + 20) × 2 + 175 × 3
  const sent = await order(table, { lines, shownTotalCents: 1245, note: 'tissues' });
  assert.match(sent.code, /^[0-9a-f]{32}$/);

  const saved = await read(sent);
  const { createdAt, ...rest } = structuredClone(saved);
  assert.ok(Math.abs(Date.now() - new Date(createdAt)) < 60_000);
  for (const item of rest.items) {
    delete item.id;
    for (const option of item.options) delete option.group;
  }
  assert.deepEqual(rest, {
    number: sent.number, tableName: '7', isTakeaway: false, status: 'waiting', note: 'tissues',
    exchangeRate: 4100, totalCents: 1245, discountCents: 0, isPaid: false, khqrUrl: null,
    items: [
      { ...names('Latte'), quantity: 2, totalCents: 720, note: 'not too hot',
        options: [names('Large'), names('Extra 40'), names('Extra 20')] },
      { ...names('Cake'), quantity: 3, totalCents: 525, note: '', options: [] },
    ],
  });

  // Later changes by the owner do not change the old order.
  await asOwner('PUT', `/items/${menu.cakeId}`, { ...menu.cake, ...names('New cake'), priceCents: 999 });
  await asOwner('PUT', '/settings', { ...names('Cafe'), brandColor: '#9f1d35', maxDiscountPercent: 10, exchangeRate: 4000 });
  await asOwner('DELETE', `/tables/${table.id}`);
  assert.deepEqual(await read(sent), saved);
  await asOwner('PUT', `/items/${menu.cakeId}`, menu.cake);
});

test('prices from the browser are never used', async () => {
  const table = await newTable('Cheat');
  const before = await countOrders();
  const cheap = [cakeLine({ priceCents: 1, totalCents: 1 })];
  assert.equal((await order(table, { lines: cheap, shownTotalCents: 1 }, 409)).error, 'menu_changed');
  assert.equal(await countOrders(), before);
  assert.equal((await read(await order(table, { lines: cheap, totalCents: 1 }))).totalCents, 175);
});

test('a price change or a sold-out item stops an old cart', async () => {
  const table = await newTable('Slow');
  await asOwner('PUT', `/items/${menu.cakeId}`, { ...menu.cake, priceCents: 200 });
  assert.equal((await order(table, {}, 409)).error, 'menu_changed');
  await asOwner('PUT', `/items/${menu.cakeId}`, menu.cake);
  await asOwner('PUT', `/items/${menu.cakeId}/status`, { isHidden: false, isSoldOut: true });
  assert.equal((await order(table, {}, 409)).error, 'menu_changed');
  await asOwner('PUT', `/items/${menu.cakeId}/status`, { isHidden: false, isSoldOut: false });
  await order(table, {});
});

test('options must follow the rules of the item', async () => {
  const table = await newTable('Options');
  const [a, b, c] = menu.extras;
  for (const optionIds of [[], [menu.small, menu.large], [menu.small, a, b, c], [menu.small, 999_999]]) {
    assert.equal((await order(table, { lines: [latteLine({ optionIds })], shownTotalCents: 250 }, 409)).error, 'menu_changed');
  }
  await order(table, { lines: [cakeLine({ optionIds: [menu.small] })] }, 409);
});

test('wrong order data is refused', async () => {
  const table = await newTable('Bad data');
  const before = await countOrders();
  for (const bad of [{ lines: [] }, { lines: 'all' }, { lines: [null] }, { lines: Array(31).fill(cakeLine()) },
    { requestKey: 'abc' }, { requestKey: undefined }, { note: 5 }, { note: 'x'.repeat(201) }, { note: 'a\0b' },
    ...[{ quantity: 0 }, { quantity: 21 }, { quantity: 1.5 }, { quantity: '1' }, { itemId: 'x' }, { note: {} },
      { optionIds: null }, { optionIds: [menu.small, menu.small] }].map((more) => ({ lines: [cakeLine(more)] }))]) {
    assert.equal((await order(table, bad, 400)).error, 'bad_field', JSON.stringify(bad));
  }
  assert.equal(await countOrders(), before);
});

test('a very large order is refused', async () => {
  const table = await newTable('Large');
  const { id } = await asOwner('POST', '/items', { ...menu.cake, ...names('Gold cake'), priceCents: 100_000 });
  const lines = [cakeLine({ itemId: id, quantity: 11 })];
  assert.equal((await order(table, { lines, shownTotalCents: 1_100_000 }, 400)).error, 'order_too_large');
  await asOwner('DELETE', `/items/${id}`);
});

test('the same order sent twice is saved once', async () => {
  const table = await newTable('Twice');
  const before = await countOrders();
  const requestKey = newKey();
  const answers = await Promise.all([1, 2, 3].map(() => order(table, { requestKey })));
  answers.push(await order(table, { requestKey }));
  assert.equal(new Set(answers.map((answer) => answer.code)).size, 1);

  // Trying again also works when the table has reached its limit.
  for (let i = 0; i < 3; i += 1) await order(table, {});
  await order(table, {}, 429);
  assert.equal((await order(table, { requestKey })).code, answers[0].code);
  assert.equal(await countOrders(), before + 4);
});

test('orders at the same moment get different numbers, and each day starts at 1', async () => {
  const table = await takeaway();
  const sent = await Promise.all(Array.from({ length: 10 }, () => order(table, {})));
  assert.equal(new Set(sent.map((one) => one.number)).size, 10);
  assert.equal((await read(sent[0])).isTakeaway, true);

  await cafe.pool.query(`UPDATE orders SET day = day - 1; UPDATE order_days SET day = day - 1`);
  assert.equal((await order(table, {})).number, 1);
});

test('one table can send 6 orders in 10 minutes, and other tables still work', async () => {
  const table = await newTable('Joker');
  await order(table, { lines: [] }, 400); // Refused orders do not count.
  for (let i = 0; i < 6; i += 1) await order(table, {});
  // Another phone does not help.
  assert.equal((await order(table, {}, 429, cafe.visitor('10.0.0.9'))).error, 'too_many_orders');
  await order(await newTable('Friend'), {});
});

test('one address cannot send without end', async () => {
  const table = await newTable('Flood');
  const visitor = cafe.visitor('10.0.0.50');
  for (let i = 0; i < 100; i += 1) await order(table, { lines: [] }, 400, visitor);
  await order(table, {}, 429, visitor);
});

test('a status page needs the right code, and shows new statuses', async () => {
  const sent = await order(await newTable('Status'), {});
  await cafe.pool.query(`UPDATE orders SET status = 'ready' WHERE code = $1`, [sent.code]);
  assert.equal((await read(sent)).status, 'ready');
  for (const code of ['0'.repeat(32), '1', '%00']) {
    assert.equal((await cafe.visitor().get(`/api/orders/${code}`)).status, 404, code);
  }
});

test('another website cannot send an order', async () => {
  const table = await newTable('Other site');
  const response = await cafe.visitor().send('POST', `/api/tables/${table.code}/orders`, {}, { Origin: 'https://bad.example' });
  assert.equal(response.status, 403);
});
