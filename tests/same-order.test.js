import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSameOrder } from '../public/cashier/same-order.js';

const order = {
  id: 1, version: 2, status: 'new', minutes: 1, isChanged: false, tableId: 3, note: '', totalCents: 225,
  discountPercent: 0, paidWith: null, items: [{ id: 5, quantity: 1, totalCents: 225, note: '' }],
};

test('a kitchen step does not change the order for the cashier', () => {
  assert.ok(isSameOrder(order, { ...order, version: 4, status: 'ready', minutes: 9, isChanged: true }));
});

test('new items, prices, notes, payments and cancelling do change it', () => {
  for (const change of [
    { items: [{ ...order.items[0], quantity: 2, totalCents: 450 }], totalCents: 450 },
    { items: [{ ...order.items[0], id: 6 }] }, // Another item with the same price.
    { totalCents: 202, discountPercent: 10 }, { note: 'no sugar' }, { tableId: 4 },
    { paidWith: 'cash' }, { status: 'cancelled' },
  ]) assert.ok(!isSameOrder(order, { ...order, version: 3, ...change }), JSON.stringify(change));
});
