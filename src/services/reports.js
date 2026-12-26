// Sales reports for the owner.
//
// Money belongs to the day it was paid. A refund belongs to the day it was
// given back, so the money of an old day never changes.
import { checkDate, UserError } from './checks.js';

const MAX_DAYS = 366;

function checkPeriod(query) {
  const from = checkDate(query.from, 'from');
  const to = checkDate(query.to, 'to');
  const days = (new Date(to) - new Date(from)) / (24 * 60 * 60 * 1000) + 1;
  if (days < 1 || days > MAX_DAYS) throw new UserError(400, 'bad_field', 'to');
  return [from, to];
}

export async function readReport(pool, query) {
  const period = checkPeriod(query);
  const [days, methods, cash, bestSellers, discounts, cancelled] = await Promise.all([
    readDays(pool, period), readMethods(pool, period), readCash(pool, period),
    readItems(pool, period), readDiscounts(pool, period), readCancelled(pool, period),
  ]);
  const add = (key) => days.reduce((sum, day) => sum + day[key], 0);
  return {
    totals: { orders: add('orders'), salesCents: add('salesCents'), refundCents: add('refundCents') },
    days, methods, cash, discounts, cancelled,
    bestSellers: bestSellers.slice(0, 10),
  };
}

// One row for each day with sales or refunds.
async function readDays(pool, period) {
  const { rows } = await pool.query(
    `SELECT day::text, sum(orders)::int AS orders, sum(sales)::bigint::float8 AS "salesCents",
            sum(refunds)::bigint::float8 AS "refundCents"
     FROM (
       SELECT day, 0 AS orders, amount_cents AS sales, 0 AS refunds FROM payments
       UNION ALL
       SELECT day, 0, 0, amount_cents FROM refunds
       UNION ALL
       SELECT p.day, 1, 0, 0 FROM orders o JOIN payments p ON p.id = o.payment_id
     ) AS moves
     WHERE day BETWEEN $1 AND $2
     GROUP BY day ORDER BY day`,
    period,
  );
  return rows;
}

async function readMethods(pool, period) {
  const { rows } = await pool.query(
    `SELECT method, sum(sales)::bigint::float8 AS "salesCents", sum(refunds)::bigint::float8 AS "refundCents"
     FROM (
       SELECT day, method, amount_cents AS sales, 0 AS refunds FROM payments
       UNION ALL
       SELECT r.day, p.method, 0, r.amount_cents FROM refunds r JOIN payments p ON p.id = r.payment_id
     ) AS moves
     WHERE day BETWEEN $1 AND $2
     GROUP BY method ORDER BY method`,
    period,
  );
  return rows;
}

// The notes that came into the cash drawer, after the change went out.
async function readCash(pool, period) {
  const { rows } = await pool.query(
    `SELECT COALESCE(sum(received_usd_cents - change_usd_cents), 0)::bigint::float8 AS "usdCents",
            COALESCE(sum(received_riel::bigint - change_riel), 0)::bigint::float8 AS riel
     FROM payments WHERE method = 'cash' AND day BETWEEN $1 AND $2`,
    period,
  );
  return rows[0];
}

// Items in paid orders, the most sold first. Prices are before discounts.
async function readItems(pool, period) {
  const { rows } = await pool.query(
    `SELECT i.name_en AS "nameEn", i.name_km AS "nameKm", sum(i.quantity)::int AS quantity,
            sum(i.total_cents)::bigint::float8 AS "totalCents"
     FROM order_items i
     JOIN orders o ON o.id = i.order_id
     JOIN payments p ON p.id = o.payment_id
     WHERE p.day BETWEEN $1 AND $2
     GROUP BY i.name_en, i.name_km
     ORDER BY quantity DESC, "totalCents" DESC, i.name_en`,
    period,
  );
  return rows;
}

async function readDiscounts(pool, period) {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS count, COALESCE(sum(o.discount_cents), 0)::bigint::float8 AS "totalCents"
     FROM orders o JOIN payments p ON p.id = o.payment_id
     WHERE o.discount_cents > 0 AND p.day BETWEEN $1 AND $2`,
    period,
  );
  return rows[0];
}

async function readCancelled(pool, period) {
  const { rows } = await pool.query(
    `SELECT day::text, number, table_name AS "tableName", is_takeaway AS "isTakeaway",
            total_cents AS "totalCents", cancel_reason AS reason
     FROM orders WHERE status = 'cancelled' AND cancelled_at::date BETWEEN $1 AND $2
     ORDER BY cancelled_at DESC`,
    period,
  );
  return rows;
}

// ---- CSV files for Excel ----

const dollars = (cents) => (cents / 100).toFixed(2);

export async function makeOrdersCsv(pool, query) {
  const { rows } = await pool.query(
    `SELECT o.day::text, o.number, to_char(o.created_at, 'HH24:MI') AS time, o.table_name, o.status,
            o.total_cents, o.discount_cents, o.discount_reason, o.exchange_rate, o.cancel_reason,
            p.method, p.day::text AS paid_day, p.taken_by,
            (SELECT COALESCE(sum(r.amount_cents), 0)::int FROM refunds r WHERE r.order_id = o.id) AS refund_cents
     FROM orders o LEFT JOIN payments p ON p.id = o.payment_id
     WHERE o.day BETWEEN $1 AND $2 ORDER BY o.id`,
    checkPeriod(query),
  );
  return toCsv([
    ['Day', 'Order', 'Time', 'Table', 'Status', 'Price USD', 'Discount USD', 'Total USD', 'Riel for 1 USD', 'Paid',
      'Paid on', 'Taken by', 'Refunded USD', 'Discount reason', 'Cancel reason'],
    ...rows.map((order) => [
      order.day, order.number, order.time, order.table_name, order.status,
      dollars(order.total_cents + order.discount_cents), dollars(order.discount_cents), dollars(order.total_cents),
      order.exchange_rate, order.method ?? 'no', order.paid_day ?? '', order.taken_by ?? '',
      dollars(order.refund_cents), order.discount_reason, order.cancel_reason,
    ]),
  ]);
}

export async function makeItemsCsv(pool, query) {
  const items = await readItems(pool, checkPeriod(query));
  return toCsv([
    ['Item', 'Item in Khmer', 'Sold', 'Sales USD before discounts'],
    ...items.map((item) => [item.nameEn, item.nameKm, item.quantity, dollars(item.totalCents)]),
  ]);
}

export function toCsv(rows) {
  const cell = (value) => {
    let text = String(value);
    // Excel runs a text that starts with one of these as a formula. The ' stops it.
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  // The first character tells Excel that the file has Khmer letters (UTF-8).
  return `\uFEFF${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}
