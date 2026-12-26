// Taking money for orders, and giving it back.
//
// KHQR in this version: the customer scans the cafe's own QR picture, and the
// cashier presses Confirm after the money is in the bank app. Nothing here
// marks an order as paid by itself. To add a payment API later: check the
// bank's message in a new file, then call savePayment() from there.
import { changeFor } from '../../public/shared/money.js';
import { inTransaction } from '../db.js';
import { checkList, checkNumber, checkText, firstRow, UserError } from './checks.js';
import { addToLog } from './log.js';
import { changeOrder, lockOrder } from './orders.js';

const MAX_USD_CENTS = 10_000_000;
const MAX_RIEL = 500_000_000;

// data.orders is a list of { id, version }, so that the cashier can take the
// money for all orders of a table together.
export function takePayment(pool, user, data) {
  const wanted = checkList(data, 'orders', 50);
  if (wanted.length === 0) throw new UserError(400, 'bad_field', 'orders');
  const { method } = data;
  if (!['cash', 'khqr'].includes(method)) throw new UserError(400, 'bad_field', 'method');

  return inTransaction(pool, async (db) => {
    const orders = [];
    // Always lock in the same order, so two payments cannot wait for each other forever.
    for (const one of wanted.toSorted((a, b) => a?.id - b?.id)) orders.push(await lockOrder(db, one?.id, one));
    if (new Set(orders.map((order) => order.id)).size !== orders.length) throw new UserError(400, 'bad_field', 'orders');
    for (const order of orders) {
      if (order.paymentId) throw new UserError(409, 'order_paid');
      if (['waiting', 'cancelled'].includes(order.status)) throw new UserError(409, 'order_changed');
    }

    const totalCents = orders.reduce((sum, order) => sum + order.totalCents, 0);
    const { exchangeRate } = orders.at(-1); // Of the newest order.
    const cash = method === 'cash' ? countCash(data, totalCents, exchangeRate) : {};
    await savePayment(db, orders, { method, totalCents, exchangeRate, takenBy: user.displayName, ...cash });
    return { changeUsdCents: cash.changeUsdCents ?? 0, changeRiel: cash.changeRiel ?? 0 };
  });
}

// The change is counted here again. The screen only shows it earlier.
function countCash(data, totalCents, exchangeRate) {
  const usdCents = checkNumber(data, 'usdCents', 0, MAX_USD_CENTS);
  const riel = checkNumber(data, 'riel', 0, MAX_RIEL);
  if (riel % 100 !== 0) throw new UserError(400, 'bad_field', 'riel');
  const change = changeFor({ totalCents, usdCents, riel, exchangeRate, useDollars: data.changeInDollars === true });
  if (!change) throw new UserError(400, 'not_enough_money');
  return { usdCents, riel, changeUsdCents: change.usdCents, changeRiel: change.riel };
}

export async function savePayment(db, orders, payment) {
  const { id } = firstRow(await db.query(
    `INSERT INTO payments (method, amount_cents, exchange_rate, received_usd_cents, received_riel,
                           change_usd_cents, change_riel, taken_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [payment.method, payment.totalCents, payment.exchangeRate, payment.usdCents ?? 0, payment.riel ?? 0,
      payment.changeUsdCents ?? 0, payment.changeRiel ?? 0, payment.takenBy],
  ));
  await db.query(
    'UPDATE orders SET payment_id = $1, version = version + 1 WHERE id = ANY ($2::int[])',
    [id, orders.map((order) => order.id)],
  );
}

// For a mistake, such as KHQR instead of cash. The order is unpaid again.
// Only the owner can do this, because it is also a way to steal.
export function undoPayment(pool, owner, id, data) {
  const reason = checkText(data, 'reason', 200);
  return changeOrder(pool, id, data, async (db, order) => {
    if (!order.paymentId) throw new UserError(409, 'order_changed');
    await saveRefund(db, owner, order, reason);
    await addToLog(db, owner, 'payment_undone', {
      number: order.number, day: order.day, totalCents: order.totalCents, reason,
    });
  });
}

// "order" must be locked and paid.
export async function saveRefund(db, owner, order, reason) {
  await db.query(
    `INSERT INTO refunds (order_id, payment_id, amount_cents, reason, refunded_by)
     VALUES ($1, $2, $3, $4, $5)`,
    [order.id, order.paymentId, order.totalCents, reason, owner.displayName],
  );
  await db.query('UPDATE orders SET payment_id = NULL WHERE id = $1', [order.id]);
}
