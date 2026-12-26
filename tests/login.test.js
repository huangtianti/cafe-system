import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { addUser, changePassword } from '../src/services/users.js';
import { PASSWORD, startTestApp } from './helpers.js';

let cafe;
before(async () => { cafe = await startTestApp('login'); });
after(() => cafe.stop());

test('each role logs in and gets its own screen', async () => {
  for (const role of ['owner', 'cashier', 'kitchen']) {
    const visitor = cafe.visitor();
    const response = await visitor.logIn(role);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { homePage: `/${role}/` });
    assert.equal((await visitor.get(`/${role}/`)).status, 200);
    assert.deepEqual(await (await visitor.get('/api/auth/me')).json(), { displayName: `Test ${role}`, role });
  }
});

test('the username ignores capital letters and spaces', async () => {
  assert.equal((await cafe.visitor().logIn(' Owner ')).status, 200);
});

test('a wrong password and an unknown username get the same answer', async () => {
  const wrongPassword = await cafe.visitor().logIn('owner', 'not the password');
  const unknownUser = await cafe.visitor().logIn('nobody', PASSWORD);
  assert.equal(wrongPassword.status, 401);
  assert.equal(unknownUser.status, 401);
  assert.deepEqual(await wrongPassword.json(), await unknownUser.json());
});

test('strange login data is refused and does not break the app', async () => {
  const visitor = cafe.visitor('10.0.0.9');
  for (const body of [undefined, {}, { username: 'owner' }, { username: ['owner'], password: {} },
    { username: "owner' OR '1'='1", password: PASSWORD }, { username: 'owner', password: 'x'.repeat(5000) }]) {
    assert.equal((await visitor.send('POST', '/api/auth/login', body)).status, 401);
  }
});

test('people without a login are sent to the login page', async () => {
  const visitor = cafe.visitor();
  for (const page of ['/owner/', '/cashier/', '/kitchen/']) {
    const response = await visitor.get(page);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/login/');
  }
  assert.equal((await visitor.get('/api/auth/me')).status, 401);
});

test('cashier and kitchen cannot open other screens, the owner can', async () => {
  const allowed = { owner: ['owner', 'cashier', 'kitchen'], cashier: ['cashier'], kitchen: ['kitchen'] };
  for (const [role, screens] of Object.entries(allowed)) {
    const visitor = cafe.visitor();
    await visitor.logIn(role);
    for (const screen of ['owner', 'cashier', 'kitchen']) {
      const response = await visitor.get(`/${screen}/`);
      if (screens.includes(screen)) assert.equal(response.status, 200, `${role} opens ${screen}`);
      else assert.equal(response.headers.get('location'), `/${role}/`, `${role} is kept out of ${screen}`);
    }
  }
});

test('after logout the old cookie does not work', async () => {
  const visitor = cafe.visitor();
  await visitor.logIn('owner');
  const oldCookie = visitor.cookie;
  assert.equal((await visitor.send('POST', '/api/auth/logout')).status, 200);
  visitor.cookie = oldCookie;
  assert.equal((await visitor.get('/api/auth/me')).status, 401);
});

test('login gives a new session, so a planted cookie is useless', async () => {
  const visitor = cafe.visitor();
  await visitor.logIn('cashier');
  const first = visitor.cookie;
  await visitor.logIn('cashier');
  assert.notEqual(visitor.cookie, first);
});

test('a closed account stops working at once', async () => {
  await addUser(cafe.pool, { username: 'leaver', displayName: 'Leaver', password: PASSWORD, role: 'cashier' });
  const visitor = cafe.visitor();
  await visitor.logIn('leaver');
  await cafe.pool.query(`UPDATE users SET is_active = false WHERE username = 'leaver'`);
  assert.equal((await visitor.get('/api/auth/me')).status, 401);
  assert.equal((await cafe.visitor().logIn('leaver')).status, 401);
});

test('a new password logs out the devices that used the old one', async () => {
  const account = { username: 'changer', displayName: 'Changer', role: 'cashier' };
  const { id } = await addUser(cafe.pool, { ...account, password: PASSWORD });
  const visitor = cafe.visitor();
  await visitor.logIn('changer');
  await changePassword(cafe.pool, id, { password: 'a different one 2' });
  assert.equal((await visitor.get('/api/auth/me')).status, 401);
});

test('10 wrong tries block that username, but not the rest of the cafe', async () => {
  const visitor = cafe.visitor('10.0.0.2');
  for (let i = 0; i < 10; i += 1) {
    assert.equal((await visitor.logIn('cashier', 'wrong password')).status, 401);
  }
  const blocked = await visitor.logIn('cashier');
  assert.equal(blocked.status, 429);
  assert.deepEqual(await blocked.json(), { error: 'too_many_attempts' });
  assert.equal((await visitor.logIn('kitchen')).status, 200);
});

test('trying many different usernames blocks the address', async () => {
  const visitor = cafe.visitor('10.0.0.3');
  const tries = await Promise.all(
    Array.from({ length: 50 }, (_, i) => visitor.logIn(`guess${i}`, 'wrong password')),
  );
  assert.ok(tries.every((response) => response.status === 401));
  assert.equal((await visitor.logIn('guess-again', 'wrong password')).status, 429);
});

test('another website cannot log in or log out for a staff member', async () => {
  const visitor = cafe.visitor();
  await visitor.logIn('owner');
  const response = await visitor.send('POST', '/api/auth/logout', undefined, { Origin: 'https://bad.example' });
  assert.equal(response.status, 403);
  assert.equal((await visitor.get('/api/auth/me')).status, 200);
  const same = await visitor.send('POST', '/api/auth/logout', undefined, { Origin: cafe.address });
  assert.equal(same.status, 200);
});

test('the browser header decides, also when a proxy changes the address', async () => {
  const visitor = cafe.visitor();
  await visitor.logIn('owner');
  const logOutWith = (headers) => visitor.send('POST', '/api/auth/logout', undefined, headers);
  const proxied = { Origin: 'https://cafe.example' };
  assert.equal((await logOutWith({ ...proxied, 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await logOutWith({ ...proxied, 'Sec-Fetch-Site': 'same-site' })).status, 403);
  assert.equal((await logOutWith({ ...proxied, 'Sec-Fetch-Site': 'same-origin' })).status, 200);
});
