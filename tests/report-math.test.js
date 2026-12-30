import assert from 'node:assert/strict';
import { test } from 'node:test';
import { axisFor, fillDays, periodOf } from '../public/owner/report-math.js';
import { formatUsd } from '../public/shared/money.js';

test('a week is Monday to Sunday, also over the new year', () => {
  for (const day of ['2026-12-28', '2026-12-30', '2027-01-03']) {
    assert.deepEqual(periodOf('week', day), { from: '2026-12-28', to: '2027-01-03' });
  }
  assert.equal(periodOf('week', '2027-01-04').from, '2027-01-04');
});

test('a month ends on its own last day', () => {
  assert.deepEqual(periodOf('month', '2026-12-31'), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(periodOf('month', '2027-02-10'), { from: '2027-02-01', to: '2027-02-28' });
  assert.deepEqual(periodOf('month', '2028-02-29'), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(periodOf('day', '2026-12-31'), { from: '2026-12-31', to: '2026-12-31' });
});

test('the chart has every day, and its bars add up to the sales of the period', () => {
  const days = fillDays({ from: '2026-12-28', to: '2027-01-03' }, [
    { day: '2026-12-29', orders: 3, salesCents: 1300, refundCents: 675 },
    { day: '2027-01-01', orders: 0, salesCents: 0, refundCents: 200 },
  ]);
  assert.deepEqual(days.map((one) => one.cents), [0, 625, 0, 0, -200, 0, 0]);
  assert.deepEqual(days[1], { day: '2026-12-29', orders: 3, cents: 625 });
});

test('the amounts beside the chart are easy numbers around all bars', () => {
  assert.deepEqual(axisFor([0, 6250]), [8000, 6000, 4000, 2000, 0]);
  assert.deepEqual(axisFor([625]), [800, 600, 400, 200, 0]);
  assert.deepEqual(axisFor([50]), [100, 0]);
  assert.deepEqual(axisFor([0]), [100, 0]);
  assert.deepEqual(axisFor([-450, 0]), [0, -200, -400, -600]);
  assert.deepEqual(axisFor([300, -200]), [400, 200, 0, -200]);
});

test('an amount below zero has the minus before the dollar sign', () => {
  assert.equal(formatUsd(-450), '−$4.50');
  assert.equal(formatUsd(225), '$2.25');
});
