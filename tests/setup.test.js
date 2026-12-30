import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { centsToRiel, changeFor, discountOf, formatRiel, formatUsd, parseUsd } from '../public/shared/money.js';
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

test('old demo words are removed, but a name that somebody chose stays', async () => {
  const sql = await readFile(new URL('../db/migrations/008_remove_demo_words.sql', import.meta.url), 'utf8');
  const client = await cafe.pool.connect();
  const names = async (query) => (await client.query({ text: query, rowMode: 'array' })).rows.flat();
  try {
    await client.query('BEGIN');
    await client.query("UPDATE settings SET cafe_name_en = 'Krama Cup (SAMPLE)', cafe_name_km = 'My own name'");
    await client.query("UPDATE users SET username = 'demo-owner', display_name = 'Sample Owner' WHERE username = 'owner'");
    await client.query("UPDATE users SET display_name = 'Sample Cashier' WHERE username = 'cashier'"); // Not a demo account.
    await client.query("INSERT INTO audit_log (user_name, action, details) VALUES ('Sample Owner', 'test', '{}'), ('Dara', 'test', '{}')");
    await client.query(sql);
    assert.deepEqual(await names('SELECT cafe_name_en, cafe_name_km FROM settings'), ['Krama Cup', 'My own name']);
    assert.deepEqual(await names('SELECT display_name FROM users ORDER BY id'), ['Owner', 'Sample Cashier', 'Test kitchen']);
    assert.deepEqual(await names("SELECT user_name FROM audit_log WHERE action = 'test' ORDER BY id"), ['Owner', 'Dara']);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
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
    { PGPASSWORD: 'change-me-database-password' }, { COOKIE_SECURE: 'yes' }, { TRUST_PROXY: 'true' },
    { COOKIE_SECURE: 'true', SAMPLE_PASSWORD: 'demo-pass-2026' }, // Public, so not on an https site.
    { TELEGRAM_BOT_TOKEN: '123:short' }, { TELEGRAM_CHAT_ID: '@cafe' }, { TELEGRAM_LANGUAGE: 'fr' }]) {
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

test('money: a discount is rounded to a whole cent', () => {
  assert.equal(discountOf(225, 10), 23);
  assert.equal(discountOf(225, 0), 0);
  assert.equal(discountOf(225, 100), 225);
});

test('money: change in riel, or in dollars and riel', () => {
  // price, dollars given, riel given, rate, change in riel, change with dollars first
  for (const [totalCents, usdCents, riel, exchangeRate, inRiel, dollars, rest] of [
    [225, 500, 0, 4000, 11_000, 200, 3000],
    [225, 500, 0, 4100, 11_300, 200, 3100],
    [225, 0, 10_000, 4000, 1000, 0, 1000],
    [225, 200, 1000, 4000, 0, 0, 0],
    [225, 200, 2000, 4000, 1000, 0, 1000],
    [225, 0, 9200, 4100, 0, 0, 0], // $2.25 is 9,225 riel, shown as 9,200.
    [250, 0, 10_300, 4100, 0, 0, 0], // 10,250 riel, shown as 10,300.
    [100, 200, 0, 4110, 4100, 100, 0], // Exactly one dollar, also when riel is rounded down.
    [100, 200, 0, 4050, 4100, 100, 0],
    [225, 225, 0, 4000, 0, 0, 0],
    [0, 0, 0, 4000, 0, 0, 0],
  ]) {
    const money = { totalCents, usdCents, riel, exchangeRate };
    assert.deepEqual(changeFor({ ...money, useDollars: false }), { usdCents: 0, riel: inRiel }, JSON.stringify(money));
    assert.deepEqual(changeFor({ ...money, useDollars: true }), { usdCents: dollars, riel: rest }, JSON.stringify(money));
  }
  assert.equal(changeFor({ totalCents: 225, usdCents: 200, riel: 900, exchangeRate: 4000 }), null);
  assert.equal(changeFor({ totalCents: 250, usdCents: 0, riel: 10_200, exchangeRate: 4100 }), null);
});

test('money: the change is never more than 50 riel away from the exact amount', () => {
  for (const exchangeRate of [3999, 4000, 4050, 4100, 4123]) {
    for (let totalCents = 0; totalCents <= 1200; totalCents += 5) {
      for (const [usdCents, riel] of [[0, 20_000], [500, 0], [1000, 700], [2000, 0]]) {
        const exact = riel + ((usdCents - totalCents) * exchangeRate) / 100;
        for (const useDollars of [true, false]) {
          const change = changeFor({ totalCents, usdCents, riel, exchangeRate, useDollars });
          if (!change) { assert.ok(exact < 50); continue; }
          assert.ok(change.riel >= 0 && change.riel % 100 === 0 && change.usdCents % 100 === 0);
          assert.ok(Math.abs((change.usdCents / 100) * exchangeRate + change.riel - exact) <= 50.01);
        }
      }
    }
  }
});

test('the browser may show the preview of a new photo, but nothing from other sites', async () => {
  const rules = (await cafe.visitor().get('/login/')).headers.get('content-security-policy');
  assert.match(rules, /default-src 'self';/);
  assert.match(rules, /img-src 'self' blob:;/);
});
