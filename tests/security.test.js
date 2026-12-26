// Checks every address that needs a login, also the ones that are added later:
// the list comes from the route files themselves.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { startTestApp } from './helpers.js';

let cafe;
const people = {};
before(async () => {
  cafe = await startTestApp('security');
  for (const role of ['cashier', 'kitchen']) {
    people[role] = cafe.visitor();
    await people[role].logIn(role);
  }
  people.nobody = cafe.visitor();
});
after(() => cafe.stop());

async function addressesOf(name) {
  const code = await readFile(new URL(`../src/routes/${name}.js`, import.meta.url), 'utf8');
  return [...code.matchAll(/router\.(get|post|put|delete)\(['`]([^'`]+)['`]/g)]
    .map(([, method, path]) => ({ method: method.toUpperCase(), path }));
}

// The id does not exist, so a request that is let through changes nothing.
async function statusFor(person, { method, path }, area) {
  const address = `/api/${area}${path.replace(':id', '999999').replace(/\$\{\w+\}/, 'x')}`;
  const body = ['POST', 'PUT'].includes(method) ? {} : undefined;
  return (await people[person].send(method, address, body)).status;
}

test('every owner address refuses everybody else', async () => {
  const addresses = await addressesOf('owner');
  assert.ok(addresses.length > 30);
  for (const address of addresses) {
    const name = `${address.method} ${address.path}`;
    assert.equal(await statusFor('nobody', address, 'owner'), 401, name);
    assert.equal(await statusFor('cashier', address, 'owner'), 403, name);
    assert.equal(await statusFor('kitchen', address, 'owner'), 403, name);
  }
});

test('every staff address needs the right role', async () => {
  const forKitchen = ['GET /orders/open', 'PUT /orders/:id/status'];
  const onlyOwner = ['PUT /orders/:id/undo-payment'];
  const addresses = await addressesOf('staff');
  assert.ok(addresses.length > 8);
  for (const address of addresses) {
    const name = `${address.method} ${address.path}`;
    assert.equal(await statusFor('nobody', address, 'staff'), 401, name);
    assert.equal(await statusFor('kitchen', address, 'staff') === 403, !forKitchen.includes(name), name);
    assert.equal(await statusFor('cashier', address, 'staff') === 403, onlyOwner.includes(name), name);
  }
});

test('one address cannot keep the server busy', async () => {
  const visitor = cafe.visitor('10.0.0.66');
  const statuses = await Promise.all(Array.from({ length: 1001 }, async () => (
    (await visitor.get('/api/orders/0000000000000000')).status
  )));
  assert.equal(statuses.filter((status) => status === 429).length, 1);
  assert.equal((await cafe.visitor('10.0.0.67').get('/api/cafe')).status, 200);
});
