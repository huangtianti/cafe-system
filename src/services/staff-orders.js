// What the cashier and the kitchen do with orders: see them, move them on,
// edit them, give a discount and cancel.
import { MAX_LINES, MAX_NOTE, MAX_QUANTITY } from '../../public/shared/order-line.js';
import { discountOf } from '../../public/shared/money.js';
import { inTransaction } from '../db.js';
import { checkId, checkList, checkNote, checkNumber, checkText, firstRow, isId, UserError } from './checks.js';
import { addToLog } from './log.js';
import { addOrderItem, checkTotal, priceNewLines, readOrders } from './orders.js';
import { getSettings } from './settings.js';
import { findTableById } from './tables.js';

// Which status can follow which: one step on, or one step back after a mistake.
const NEXT_STATUS = {
  waiting: ['new'],
  new: ['preparing'],
  preparing: ['ready', 'new'],
  ready: ['served', 'preparing'],
  served: ['ready'],
  cancelled: [],
};
const TIME_COLUMN = { new: 'accepted_at', preparing: 'preparing_at', ready: 'ready_at', served: 'served_at' };

export const readOpenOrders = (pool) => (
  readOrders(pool, `o.status IN ('waiting', 'new', 'preparing', 'ready')`, [])
);

// "day" is a date such as 2026-12-31. Without it: today.
export async function readOrdersOfDay(pool, day = null) {
  if (day !== null && !isDate(day)) throw new UserError(400, 'bad_field', 'day');
  return readOrders(pool, 'o.day = COALESCE($1::date, current_date)', [day]);
}

function isDate(value) {
  if (typeof value !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value); // Not February 31.
}

export async function readOrderById(pool, id) {
  const [order] = await readOrders(pool, 'o.id = $1', [id]);
  if (!order) throw new UserError(404, 'not_found');
  return order;
}

// Every change goes through here. It locks the order, so two people cannot
// change it at the same moment, and refuses when the screen showed an old version.
function changeOrder(pool, id, data, work) {
  const version = checkNumber(data, 'version', 1, 2_147_483_647);
  return inTransaction(pool, async (db) => {
    const order = firstRow(await db.query(
      `SELECT id, version, number, day::text, status, total_cents AS "totalCents",
              discount_cents AS "discountCents", discount_percent AS "discountPercent"
       FROM orders WHERE id = $1 FOR UPDATE`,
      [id],
    ));
    if (order.version !== version) throw new UserError(409, 'order_changed');
    await work(db, order);
    await db.query('UPDATE orders SET version = version + 1 WHERE id = $1', [id]);
    return { id };
  });
}

export function changeStatus(pool, user, id, data) {
  return changeOrder(pool, id, data, async (db, order) => {
    const { status } = data;
    if (!NEXT_STATUS[order.status].includes(status)) throw new UserError(409, 'order_changed');
    // Only the cashier may let a customer's order into the kitchen.
    if (order.status === 'waiting' && user.role === 'kitchen') throw new UserError(403, 'not_allowed');

    const steps = Object.keys(TIME_COLUMN);
    const isStepBack = steps.indexOf(status) < steps.indexOf(order.status);
    await db.query(
      `UPDATE orders SET status = $2 ${isStepBack ? '' : `, ${TIME_COLUMN[status]} = now()`} WHERE id = $1`,
      [id, status],
    );
  });
}

// data.lines holds lines that stay, { id, quantity }, and new ones,
// { itemId, optionIds, quantity, note }. Lines that are missing are removed.
export async function editOrder(pool, user, id, data) {
  const note = checkNote(data, 'note', MAX_NOTE);
  const lines = checkList(data, 'lines', MAX_LINES);
  const newLines = await priceNewLines(pool, lines.filter((line) => !isId(line?.id)));
  const keptLines = lines.filter((line) => isId(line?.id)).map((line) => ({
    id: line.id, quantity: checkNumber(line, 'quantity', 1, MAX_QUANTITY),
  }));
  const table = await findTableById(pool, checkId(data, 'tableId'));

  return changeOrder(pool, id, data, async (db, order) => {
    if (!['waiting', 'new', 'preparing'].includes(order.status)) throw new UserError(409, 'order_changed');

    // Lines that stay keep their old price, also when the menu has changed.
    const { rows: oldItems } = await db.query(
      'SELECT id, quantity, total_cents FROM order_items WHERE order_id = $1', [id],
    );
    const kept = keptLines.map((line) => {
      const old = oldItems.find((one) => one.id === line.id);
      if (!old) throw new UserError(400, 'bad_field', 'lines');
      return { ...line, totalCents: (old.total_cents / old.quantity) * line.quantity };
    });
    if (new Set(kept.map((line) => line.id)).size !== kept.length) throw new UserError(400, 'bad_field', 'lines');
    const fullCents = checkTotal([...kept, ...newLines], data);

    await db.query('DELETE FROM order_items WHERE order_id = $1 AND id <> ALL ($2::int[])', [id, kept.map((line) => line.id)]);
    for (const line of kept) {
      await db.query('UPDATE order_items SET quantity = $2, total_cents = $3 WHERE id = $1', [line.id, line.quantity, line.totalCents]);
    }
    for (const line of newLines) await addOrderItem(db, id, line);

    const discountCents = discountOf(fullCents, order.discountPercent);
    const totalCents = fullCents - discountCents;
    await db.query(
      `UPDATE orders SET note = $2, table_id = $3, table_name = $4, is_takeaway = $5,
              discount_cents = $6, total_cents = $7, edited_at = now() WHERE id = $1`,
      [id, note, table.id, table.name, table.isTakeaway, discountCents, totalCents],
    );
    await addToLog(db, user, 'order_edited', {
      number: order.number, day: order.day, oldCents: order.totalCents, newCents: totalCents,
    });
  });
}

// 0 percent takes the discount away.
export function giveDiscount(pool, user, id, data) {
  const percent = checkNumber(data, 'percent', 0, 100);
  const reason = percent === 0 ? '' : checkText(data, 'reason', MAX_NOTE);

  return changeOrder(pool, id, data, async (db, order) => {
    if (order.status === 'cancelled') throw new UserError(409, 'order_changed');
    const { maxDiscountPercent } = await getSettings(db);
    if (user.role !== 'owner' && percent > maxDiscountPercent) {
      throw new UserError(403, 'discount_too_large', 'percent');
    }
    const fullCents = order.totalCents + order.discountCents;
    const discountCents = discountOf(fullCents, percent);
    await db.query(
      `UPDATE orders SET discount_percent = $2, discount_cents = $3, discount_reason = $4, total_cents = $5
       WHERE id = $1`,
      [id, percent, discountCents, reason, fullCents - discountCents],
    );
    await addToLog(db, user, 'discount_given', {
      number: order.number, day: order.day, percent, discountCents, reason,
    });
  });
}

export function cancelOrder(pool, user, id, data) {
  const reason = checkText(data, 'reason', MAX_NOTE);
  return changeOrder(pool, id, data, async (db, order) => {
    if (['served', 'cancelled'].includes(order.status)) throw new UserError(409, 'order_changed');
    await db.query(
      `UPDATE orders SET status = 'cancelled', cancel_reason = $2, cancelled_at = now() WHERE id = $1`,
      [id, reason],
    );
    await addToLog(db, user, 'order_cancelled', {
      number: order.number, day: order.day, totalCents: order.totalCents, reason,
    });
  });
}
