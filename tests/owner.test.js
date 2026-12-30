import assert from 'node:assert/strict';
import { readdir, writeFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { PASSWORD, startTestApp } from './helpers.js';

let cafe;
let owner;
before(async () => {
  cafe = await startTestApp('owner');
  owner = cafe.visitor();
  await owner.logIn('owner');
});
after(() => cafe.stop());

// Sends a request as the owner, checks the status, and gives back the answer.
async function send(method, path, body, status = 200, headers = {}) {
  const response = await owner.send(method, `/api/owner${path}`, body, headers);
  const answer = await response.json();
  assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(answer)}`);
  return answer;
}
const names = (name) => ({ nameEn: name, nameKm: `ខ្មែរ ${name}` });
const newCategory = async (name) => (await send('POST', '/categories', names(name))).id;
const newItem = (categoryId, name, more = {}) => (
  send('POST', '/items', { ...names(name), categoryId, priceCents: 200, optionGroupIds: [], ...more })
);
const findItem = async (id) => (await send('GET', '/menu')).items.find((item) => item.id === id);
const lastLog = async () => (await send('GET', '/log'))[0];
const picture = (format = 'png', width = 1200) => (
  sharp({ create: { width, height: 900, channels: 3, background: '#aa3322' } }).toFormat(format).toBuffer()
);
const upload = (path, data, status = 200, type = 'image/png') => send('PUT', path, data, status, { 'Content-Type': type });

test('only owners can use the owner data', async () => {
  for (const role of ['cashier', 'kitchen']) {
    const visitor = cafe.visitor();
    await visitor.logIn(role);
    assert.equal((await visitor.get('/api/owner/menu')).status, 403);
    assert.equal((await visitor.send('POST', '/api/owner/categories', names('No'))).status, 403);
  }
  assert.equal((await cafe.visitor().get('/api/owner/menu')).status, 401);
});

test('an item can be added, changed, hidden and deleted', async () => {
  const categoryId = await newCategory('Coffee');
  const { id } = await newItem(categoryId, 'Latte');
  await send('PUT', `/items/${id}`, { ...names('Big latte'), categoryId, priceCents: 250, optionGroupIds: [] });
  await send('PUT', `/items/${id}/status`, { isHidden: true, isSoldOut: true });
  assert.deepEqual(await findItem(id), {
    id, categoryId, ...names('Big latte'), priceCents: 250, isHidden: true, isSoldOut: true, optionGroupIds: [], photoUrl: null,
  });
  await send('DELETE', `/items/${id}`);
  assert.equal(await findItem(id), undefined);
  await send('DELETE', `/items/${id}`, undefined, 404);
});

test('a price change is written in the activity log, other changes are not', async () => {
  const categoryId = await newCategory('Logged');
  const { id } = await newItem(categoryId, 'Mocha');
  const change = (more) => send('PUT', `/items/${id}`, { ...names('Mocha'), categoryId, priceCents: 200, optionGroupIds: [], ...more });
  const before = await lastLog();
  await change({ nameEn: 'Mocha 2' });
  assert.deepEqual(await lastLog(), before);
  await change({ priceCents: 275 });
  const entry = await lastLog();
  assert.equal(entry.action, 'price_changed');
  assert.equal(entry.userName, 'Test owner');
  assert.deepEqual(entry.details, { ...names('Mocha'), oldCents: 200, newCents: 275 });
});

test('wrong item data is refused and names the field', async () => {
  const categoryId = await newCategory('Checks');
  const good = { ...names('Good'), categoryId, priceCents: 100, optionGroupIds: [] };
  for (const [field, value] of [['nameEn', ''], ['nameKm', 5], ['nameEn', 'x'.repeat(81)], ['priceCents', -1], ['priceCents', 1.5],
    ['priceCents', '100'], ['priceCents', 100_001], ['optionGroupIds', 'all'], ['optionGroupIds', [1, 1]]]) {
    assert.deepEqual(await send('POST', '/items', { ...good, [field]: value }, 400), { error: 'bad_field', field });
  }
  await send('POST', '/items', { ...good, categoryId: 999_999 }, 409);
  await send('POST', '/items', { ...good, optionGroupIds: [999_999] }, 409);
  await send('PUT', '/items/abc/status', { isHidden: true, isSoldOut: true }, 404);
  assert.equal((await send('GET', '/menu')).items.filter((item) => item.categoryId === categoryId).length, 0);
});

test('a name with HTML or SQL in it is only text', async () => {
  const nasty = `<script>alert(1)</script>'; DROP TABLE users; --`;
  const id = await newCategory(nasty);
  assert.equal((await send('GET', '/menu')).categories.find((one) => one.id === id).nameEn, nasty);
});

test('a category with items cannot be deleted', async () => {
  const categoryId = await newCategory('Full');
  const { id } = await newItem(categoryId, 'Thing');
  assert.equal((await send('DELETE', `/categories/${categoryId}`, undefined, 409)).error, 'category_not_empty');
  await send('DELETE', `/items/${id}`);
  await send('DELETE', `/categories/${categoryId}`);
});

test('items keep the order that the owner chose', async () => {
  const categoryId = await newCategory('Order');
  const ids = [];
  for (const name of ['a', 'b', 'c']) ids.push((await newItem(categoryId, name)).id);
  const wanted = [ids[2], ids[0], ids[1]];
  await send('PUT', '/items/order', { ids: wanted });
  const { items } = await send('GET', '/menu');
  assert.deepEqual(items.filter((item) => item.categoryId === categoryId).map((item) => item.id), wanted);
});

test('option groups: change keeps ids, logs prices, and delete removes them from items', async () => {
  const group = { ...names('Size'), minChoices: 1, maxChoices: 1,
    options: [{ ...names('Small'), extraCents: 0 }, { ...names('Large'), extraCents: 50 }] };
  const { id } = await send('POST', '/option-groups', group);
  const read = async () => (await send('GET', '/menu')).optionGroups.find((one) => one.id === id);
  const [small, large] = (await read()).options;

  // Large first and more expensive, Small removed, Medium new.
  await send('PUT', `/option-groups/${id}`, { ...group, options: [{ ...large, extraCents: 75 }, { ...names('Medium'), extraCents: 25 }] });
  const after = (await read()).options;
  assert.deepEqual(after.map((option) => [option.nameEn, option.extraCents]), [['Large', 75], ['Medium', 25]]);
  assert.equal(after[0].id, large.id);
  assert.ok(!after.some((option) => option.id === small.id));
  assert.deepEqual((await lastLog()).details, { ...names('Large'), oldCents: 50, newCents: 75 });

  const item = await newItem(await newCategory('With options'), 'Tea', { optionGroupIds: [id] });
  assert.deepEqual((await findItem(item.id)).optionGroupIds, [id]);
  await send('DELETE', `/option-groups/${id}`);
  assert.deepEqual((await findItem(item.id)).optionGroupIds, []);
});

test('option groups with impossible rules are refused', async () => {
  const good = { ...names('Ice'), minChoices: 0, maxChoices: 1, options: [{ ...names('Yes'), extraCents: 0 }] };
  for (const bad of [{ options: [] }, { maxChoices: 2 }, { maxChoices: 0 }, { minChoices: 2 }, { options: [null] }]) {
    await send('POST', '/option-groups', { ...good, ...bad }, 400);
  }
});

test('a photo becomes a small WebP file, and old files are deleted', async () => {
  const { id } = await newItem(await newCategory('Photos'), 'Cake');
  const countFiles = async () => (await readdir(process.env.UPLOADS_FOLDER)).length;
  const filesBefore = await countFiles();

  const { photoUrl } = await upload(`/items/${id}/photo`, await picture('jpeg', 3000), 200, 'image/jpeg');
  const response = await cafe.visitor().get(photoUrl); // Customers can see it without a login.
  assert.equal(response.headers.get('content-type'), 'image/webp');
  const { width, height, format } = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
  assert.deepEqual({ width, height, format }, { width: 800, height: 600, format: 'webp' });

  await upload(`/items/${id}/photo`, await picture());
  assert.equal((await cafe.visitor().get(photoUrl)).status, 404);
  assert.equal(await countFiles(), filesBefore + 1);
  await send('DELETE', `/items/${id}`);
  assert.equal(await countFiles(), filesBefore);
});

test('files that are not real pictures are refused', async () => {
  const { id } = await newItem(await newCategory('Bad photos'), 'Pie');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>');
  for (const bad of [Buffer.from('not a picture'), svg, Buffer.alloc(0)]) {
    assert.equal((await upload(`/items/${id}/photo`, bad, 400)).error, 'bad_picture');
  }
  await upload(`/items/${id}/photo`, await picture(), 400, 'text/plain');
  assert.equal((await upload(`/items/${id}/photo`, Buffer.alloc(10 * 1024 * 1024 + 1), 413)).error, 'too_large');
  assert.equal((await findItem(id)).photoUrl, null);
  await upload('/items/999999/photo', await picture(), 404);
});

test('tables: names are unique, and the takeaway code stays', async () => {
  const { id } = await send('POST', '/tables', { name: 'A1' });
  assert.equal((await send('POST', '/tables', { name: 'a1' }, 409)).error, 'name_taken');
  await send('PUT', `/tables/${id}`, { name: 'A1' });
  const tables = await send('GET', '/tables');
  const takeaway = tables.find((table) => table.isTakeaway);
  assert.ok(tables.every((table) => /^[0-9a-f]{16}$/.test(table.code)));
  await send('DELETE', `/tables/${takeaway.id}`, undefined, 404);
  await send('PUT', `/tables/${takeaway.id}`, { name: 'x' }, 404);

  const { code } = await send('POST', `/tables/${id}/new-code`);
  assert.notEqual(code, tables.find((table) => table.id === id).code);
  await send('DELETE', `/tables/${id}`);
});

test('a QR code is an SVG picture, and only for a normal web address', async () => {
  const { id } = await send('POST', '/tables', { name: 'QR' });
  const get = (site) => owner.get(`/api/owner/tables/${id}/qr.svg?site=${encodeURIComponent(site)}`);
  const response = await get('https://cafe.example');
  assert.match(response.headers.get('content-type'), /image\/svg/);
  assert.match(await response.text(), /^<svg/);
  for (const bad of ['', 'javascript:alert(1)', 'https://cafe.example/other', 'cafe.example']) {
    assert.equal((await get(bad)).status, 400, bad);
  }
});

test('staff: add, change role, turn off, and new password', async () => {
  const person = { username: 'Dara', displayName: 'Dara', password: PASSWORD, role: 'cashier' };
  const { id } = await send('POST', '/staff', person);
  assert.equal((await send('POST', '/staff', person, 409)).error, 'username_taken');
  assert.equal((await send('POST', '/staff', { ...person, username: 'a b' }, 400)).error, 'bad_username');
  assert.equal((await send('POST', '/staff', { ...person, username: 'dara2', password: 'short' }, 400)).error, 'bad_password');
  assert.ok(!JSON.stringify(await send('GET', '/staff')).includes('password'));

  const dara = cafe.visitor();
  await dara.logIn('dara');
  await send('PUT', `/staff/${id}`, { displayName: 'Dara', role: 'kitchen', isActive: true });
  assert.equal((await dara.get('/kitchen/')).status, 200);
  assert.deepEqual((await lastLog()).details, { displayName: 'Dara', oldRole: 'cashier', newRole: 'kitchen', wasActive: true, isActive: true });

  await send('PUT', `/staff/${id}/password`, { password: 'another one 22' });
  assert.equal((await dara.get('/api/auth/me')).status, 401);
  assert.equal((await dara.logIn('dara', 'another one 22')).status, 200);
  await send('PUT', `/staff/${id}`, { displayName: 'Dara', role: 'kitchen', isActive: false });
  assert.equal((await dara.get('/api/auth/me')).status, 401);
});

test('the last owner cannot be turned off or get another role', async () => {
  const me = (await send('GET', '/staff')).find((person) => person.username === 'owner');
  for (const change of [{ role: 'owner', isActive: false }, { role: 'cashier', isActive: true }]) {
    assert.equal((await send('PUT', `/staff/${me.id}`, { displayName: 'Me', ...change }, 409)).error, 'last_owner');
  }
  assert.equal((await owner.get('/api/owner/menu')).status, 200);
});

test('an owner who changes their own password stays logged in here only', async () => {
  const me = (await send('GET', '/staff')).find((person) => person.username === 'owner');
  const otherDevice = cafe.visitor();
  await otherDevice.logIn('owner');
  await send('PUT', `/staff/${me.id}/password`, { password: 'my new password' });
  assert.equal((await otherDevice.get('/api/auth/me')).status, 401);
  await send('PUT', `/staff/${me.id}/password`, { password: PASSWORD });
});

test('cafe details: color, exchange rate, logo and KHQR picture', async () => {
  const details = { ...names('New cafe'), brandColor: '#FFD400', exchangeRate: 4100, maxDiscountPercent: 10 };
  await send('PUT', '/settings', details);
  assert.match(await (await cafe.visitor().get('/theme.css')).text(), /--brand: #ffd400; --on-brand: #000000/);
  assert.deepEqual((await lastLog()).details, { oldRate: 4000, newRate: 4100 });
  for (const bad of [{ brandColor: 'red; } body { display: none' }, { exchangeRate: 0 }, { exchangeRate: 4100.5 }, { maxDiscountPercent: 101 }]) {
    await send('PUT', '/settings', { ...details, ...bad }, 400);
  }

  await upload('/settings/logo', await picture());
  const { url } = await upload('/settings/khqr', await picture());
  assert.equal((await lastLog()).action, 'khqr_changed');
  const settings = await send('GET', '/settings');
  assert.equal(settings.khqrUrl, url);
  assert.equal((await (await cafe.visitor().get('/api/cafe')).json()).logoUrl, settings.logoUrl);
  await send('DELETE', '/settings/khqr');
  assert.equal((await send('GET', '/settings')).khqrUrl, null);
});

// A black square on nothing: the way that some bank apps save a KHQR picture.
const clearPicture = () => sharp({ create: { width: 400, height: 400, channels: 4, background: '#00000000' } })
  .composite([{ input: { create: { width: 200, height: 400, channels: 3, background: '#000000' } }, left: 0, top: 0 }])
  .png().toBuffer();

async function checkWhiteKhqr(url) {
  const file = Buffer.from(await (await cafe.visitor().get(url)).arrayBuffer());
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const color = (x, y) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
  assert.deepEqual([info.width, info.height, info.channels], [480, 480, 3]);
  assert.deepEqual(color(5, 240), [255, 255, 255], 'white around the code');
  assert.deepEqual(color(60, 240), [0, 0, 0], 'the code itself');
  assert.deepEqual(color(400, 240), [255, 255, 255], 'white behind the code');
}

test('a KHQR picture always gets white behind and around the code', async () => {
  // Loaded here, after helpers.js has chosen the test folder for pictures.
  const { repairKhqrPicture } = await import('../src/services/settings.js');
  const { url } = await upload('/settings/khqr', await clearPicture());
  await checkWhiteKhqr(url);
  await repairKhqrPicture(cafe.pool); // Already good: nothing changes.
  assert.equal((await send('GET', '/settings')).khqrUrl, url);

  // A picture from an older version is made again when the app starts.
  await writeFile(`${process.env.UPLOADS_FOLDER}/old.png`, await clearPicture());
  await cafe.pool.query(`UPDATE settings SET khqr_file = 'old.png'`);
  await repairKhqrPicture(cafe.pool);
  const repaired = (await send('GET', '/settings')).khqrUrl;
  assert.notEqual(repaired, '/uploads/old.png');
  await checkWhiteKhqr(repaired);

  // The app also starts when the file is lost, or when there is no picture.
  await cafe.pool.query(`UPDATE settings SET khqr_file = 'lost.png'`);
  await repairKhqrPicture(cafe.pool);
  assert.equal((await send('GET', '/settings')).khqrUrl, '/uploads/lost.png');
  await send('DELETE', '/settings/khqr');
  await repairKhqrPicture(cafe.pool);
});

test('the activity log gives older entries page by page', async () => {
  await cafe.pool.query(`INSERT INTO audit_log (user_name, action, details) SELECT 'x', 'khqr_changed', '{}' FROM generate_series(1, 60)`);
  const first = await send('GET', '/log');
  assert.equal(first.length, 50);
  const second = await send('GET', `/log?before=${first.at(-1).id}`);
  assert.ok(second[0].id < first.at(-1).id);
});
