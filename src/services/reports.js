// Sales reports for the owner.
//
// Money belongs to the day it was paid. A refund belongs to the day it was
// given back, so the money of an old day never changes.
import { words } from '../../public/shared/words.js';
import { checkDate, UserError } from './checks.js';
import { makeExcel } from './excel.js';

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

// ---- Files for Excel, in the language of the owner's screen ----

const wordsFor = (query) => words[query.lang === 'km' ? 'km' : 'en'];
const usdOrEmpty = (cents) => (cents === 0 ? null : { usd: cents });

// The orders of the period, and older orders that were paid or refunded in it.
// "sales" is the money of the period: payments, without refunds. So the total
// is the same as "Sales" on the reports screen.
export async function makeOrdersFile(pool, query) {
  const word = wordsFor(query);
  const { rows } = await pool.query(
    `SELECT * FROM (
       SELECT o.id, o.day::text, o.number, to_char(o.created_at, 'HH24:MI') AS time, o.table_name, o.is_takeaway,
              o.status, o.total_cents, o.discount_cents, o.discount_reason, o.exchange_rate, o.cancel_reason,
              p.method, p.day::text AS paid_day, p.taken_by, o.day BETWEEN $1 AND $2 AS is_new,
              COALESCE(p.day BETWEEN $1 AND $2, false) AS is_paid_now, r.paid_cents, r.refund_cents, r.is_moved
       FROM orders o LEFT JOIN payments p ON p.id = o.payment_id
       CROSS JOIN LATERAL (
         -- A refund takes back an older payment, so that payment counts here too.
         SELECT COALESCE(sum(f.amount_cents) FILTER (WHERE q.day BETWEEN $1 AND $2), 0)::int AS paid_cents,
                COALESCE(sum(f.amount_cents) FILTER (WHERE f.day BETWEEN $1 AND $2), 0)::int AS refund_cents,
                COALESCE(bool_or(q.day BETWEEN $1 AND $2 OR f.day BETWEEN $1 AND $2), false) AS is_moved
         FROM refunds f JOIN payments q ON q.id = f.payment_id WHERE f.order_id = o.id
       ) AS r
     ) AS all_orders
     WHERE is_new OR is_paid_now OR is_moved ORDER BY id`,
    checkPeriod(query),
  );
  const isUnpaid = (order) => !order.method && order.status !== 'cancelled';
  return makeExcel({
    name: word.fileOrders,
    columns: [word.day, word.order, word.time, word.table, word.status, word.priceUsd, word.discount, word.sales,
      word.notPaid, word.payment, word.paidOn, word.takenBy, word.refundsTakenOff, word.discountReason,
      word.cancelReason, word.rielForDollar],
    rows: rows.map((order) => [
      { date: order.day }, order.number, { time: order.time },
      order.is_takeaway ? word.takeaway : word.tableNumber.replace('{name}', () => order.table_name),
      word[order.status === 'waiting' ? 'status_waiting_staff' : `status_${order.status}`],
      { usd: order.total_cents + order.discount_cents }, usdOrEmpty(-order.discount_cents),
      { usd: (order.is_paid_now ? order.total_cents : 0) + order.paid_cents - order.refund_cents },
      isUnpaid(order) ? { usd: order.total_cents } : null,
      order.method && word[order.method], order.paid_day && { date: order.paid_day }, order.taken_by,
      usdOrEmpty(order.refund_cents), order.discount_reason, order.cancel_reason, order.exchange_rate,
    ]),
    totals: [[word.total, null, null, null, null, null, null, { sum: true }, { sum: true },
      null, null, null, { sum: true }, null, null, null]],
  });
}

export async function makeItemsFile(pool, query) {
  const word = wordsFor(query);
  const period = checkPeriod(query);
  const [items, discounts] = await Promise.all([readItems(pool, period), readDiscounts(pool, period)]);
  const allCents = items.reduce((sum, item) => sum + item.totalCents, 0);
  return makeExcel({
    name: word.fileItems,
    columns: [word.nameKm, word.nameEn, word.sold, word.priceUsd],
    rows: items.map((item) => [item.nameKm, item.nameEn, item.quantity, { usd: item.totalCents }]),
    totals: [
      [word.total, null, { sum: true }, { sum: true }],
      ...(discounts.totalCents > 0 ? [
        [word.discounts, null, null, { usd: -discounts.totalCents }],
        [word.afterDiscounts, null, null, { usd: allCents - discounts.totalCents }],
      ] : []),
    ],
  });
}
