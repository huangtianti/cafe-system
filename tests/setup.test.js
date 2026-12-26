import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { centsToRiel, formatRiel, formatUsd, parseUsd } from '../public/shared/money.js';
import { words } from '../public/shared/words.js';
import { readConfig } from '../src/config.js';
import { runMigrations } from '../src/services/migrations.js';
import { hashPassword, makeRandomPassword } from '../src/services/passwords.js';
import { textColorOn } from '../src/services/settings.js';
import { addUser } from '../src/services/users.js';
import { startTestApp } from './helpers.js';

let cafe;
before(async () => { cafe = await startTestApp('setup'); });
after(() => cafe.stop());

test('migrations run only once', async () => {
  assert.deepEqual(await runMigrations(cafe.pool), []);
});

test('the database works in Phnom Penh time', async () => {
  const { rows } = await cafe.pool.query('SHOW timezone');
  assert.equal(rows[0].TimeZone, 'Asia/Phnom_Penh');
});

test('passwords are saved as different hashes, never as text', async () => {
  const [first, second] = await Promise.all([hashPassword('same password'), hashPassword('same password')]);
  assert.notEqual(first, second);
  assert.ok(!first.includes('same password'));
});

test('random passwords are long enough and different', () => {
  assert.match(makeRandomPassword(), /^([a-z2-9]{4}-){3}[a-z2-9]{4}$/);
  assert.notEqual(makeRandomPassword(), makeRandomPassword());
});

test('bad staff details are refused', async () => {
  const good = { username: 'dara', displayName: 'Dara', password: 'long enough 1', role: 'cashier' };
  for (const bad of [{ username: 'a b' }, { username: '' }, { displayName: ' ' }, { password: 'short' }, { role: 'boss' }]) {
    await assert.rejects(addUser(cafe.pool, { ...good, ...bad }));
  }
});

test('the app refuses to start with unsafe settings', () => {
  const good = { SESSION_SECRET: 'x'.repeat(32), PGPASSWORD: 'secret', COOKIE_SECURE: 'false', TRUST_PROXY: '0' };
  assert.equal(readConfig(good).cookieSecure, false);
  for (const bad of [{ SESSION_SECRET: 'short' }, { SESSION_SECRET: 'change-me-session-secret-that-is-long' },
    { PGPASSWORD: 'change-me-database-password' }, { COOKIE_SECURE: 'yes' }, { TRUST_PROXY: 'true' }]) {
    assert.throws(() => readConfig({ ...good, ...bad }));
  }
});

test('public pages work without a login', async () => {
  const visitor = cafe.visitor();
  assert.deepEqual(await (await visitor.get('/health')).json(), { ok: true });
  assert.equal((await (await visitor.get('/api/cafe')).json()).nameEn, 'My Cafe');
  assert.match(await (await visitor.get('/theme.css')).text(), /--brand: #9f1d35; --on-brand: #ffffff/);
  assert.equal((await visitor.get('/login/')).status, 200);
  assert.equal((await visitor.get('/api/nothing-here')).status, 404);
});

test('text on a light cafe color is black, on a dark one white', () => {
  assert.equal(textColorOn('#ffd400'), '#000000');
  assert.equal(textColorOn('#0b3d2e'), '#ffffff');
});

test('every text exists in English and Khmer', () => {
  assert.deepEqual(Object.keys(words.km), Object.keys(words.en));
  for (const [key, value] of Object.entries(words.km)) assert.match(value, /[\u1780-\u17ff]/, key);
});

test('both languages use the same {placeholders}', () => {
  const placeholders = (value) => (value.match(/\{\w+\}/g) ?? []).sort();
  for (const key of Object.keys(words.en)) assert.deepEqual(placeholders(words.km[key]), placeholders(words.en[key]), key);
});

test('money: riel is rounded to the nearest 100', () => {
  assert.equal(centsToRiel(250, 4100), 10_300); // Exactly 10,250.
  assert.equal(centsToRiel(225, 4100), 9_200); // Exactly 9,225.
  assert.equal(centsToRiel(0, 4100), 0);
  assert.equal(formatRiel(10_300), '10,300 ៛');
  assert.equal(formatUsd(5), '$0.05');
});

test('money: typed prices become whole cents', () => {
  for (const [typed, cents] of [['2.5', 250], ['2.50', 250], [' $3 ', 300], ['0.05', 5], ['19.99', 1999]]) {
    assert.equal(parseUsd(typed), cents, typed);
  }
  for (const typed of ['', 'abc', '-1', '1.234', '1,5', '1e3', '.5']) assert.equal(parseUsd(typed), null, typed);
});
