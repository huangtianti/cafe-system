// Orders: count the price, save the order, and read it back.
// What staff do with an order later is in staff-orders.js.
import { MAX_LINES, MAX_NOTE, MAX_QUANTITY, readLine } from '../../public/shared/order-line.js';
import { inTransaction } from '../db.js';
import { checkId, checkIds, checkList, checkNote, checkNumber, firstRow, isCode, isId, UserError } from './checks.js';
import { readCustomerMenu } from './menu.js';
import { getSettings } from './settings.js';

const MAX_TOTAL_CENTS = 1_000_000; // $10,000. More than this is a mistake or a joke.

// A phone or tablet sends the same order again when it did not hear the first
// answer. Gives back the saved order, or undefined when this order is new.
export const findSentOrder = async (pool, data) => findByRequestKey(pool, checkRequestKey(data));

function checkRequestKey(data) {
  const key = data?.requestKey;
  if (typeof key !== 'string' || !/^[0-9a-f]{32}$/.test(key)) throw new UserError(400, 'bad_field', 'requestKey');
  return key;
}

async function findByRequestKey(db, requestKey) {
  const { rows } = await db.query('SELECT code, number FROM orders WHERE request_key = $1', [requestKey]);
  return rows[0];
}

// The browser sends only choices. Names and prices come from the database.
// "cashier" is empty when a customer orders. A customer's order waits until
// the cashier accepts it. A cashier's own order goes to the kitchen at once.
export async function addOrder(pool, table, data, cashier = null) {
  const requestKey = checkRequestKey(data);
  const note = checkNote(data, 'note', MAX_NOTE);
  const lines = await priceNewLines(pool, checkList(data, 'lines', MAX_LINES));
  const totalCents = checkTotal(lines, data);
  const { exchangeRate } = await getSettings(pool);

  return inTransaction(pool, async (db) => {
    // Two orders at the same moment wait for each other here, so each one
    // gets its own number.
    const { last_number: number } = firstRow(await db.query(
      `INSERT INTO order_days (day, last_number) VALUES (current_date, 1)
       ON CONFLICT (day) DO UPDATE SET last_number = order_days.last_number + 1
       RETURNING last_number`,
    ));
    const { rows: [order] } = await db.query(
      `INSERT INTO orders (request_key, number, table_id, table_name, is_takeaway, note, exchange_rate,
                           total_cents, created_by, status, accepted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CASE WHEN $10 = 'new' THEN now() END)
       ON CONFLICT (request_key) DO NOTHING
       RETURNING id, code, number`,
      [requestKey, number, table.id, table.name, table.isTakeaway, note, exchangeRate,
        totalCents, cashier?.displayName, cashier ? 'new' : 'waiting'],
    );
    // The same order came twice at the same moment, and the other one was first.
    if (!order) return findByRequestKey(db, requestKey);

    for (const line of lines) await addOrderItem(db, order.id, line);
    return { code: order.code, number: order.number };
  });
}

// Finds the price of each new line in the menu of this moment.
export async function priceNewLines(pool, lines) {
  const checked = lines.map((line) => ({
    itemId: checkId(line, 'itemId'),
    optionIds: checkIds(line, 'optionIds'),
    quantity: checkNumber(line, 'quantity', 1, MAX_QUANTITY),
    note: checkNote(line, 'note', MAX_NOTE),
  }));
  const menu = await readCustomerMenu(pool);
  return checked.map((line) => {
    const priced = readLine(menu, line);
    if (!priced) throw new UserError(409, 'menu_changed'); // Sold out, gone, or with other options.
    return { ...line, ...priced };
  });
}

// Adds up the lines. The total from the screen is only compared, never saved.
// It is different when a price changed while somebody was choosing.
export function checkTotal(lines, data) {
  if (lines.length === 0) throw new UserError(400, 'bad_field', 'lines');
  const totalCents = lines.reduce((sum, line) => sum + line.totalCents, 0);
  if (totalCents !== data.shownTotalCents) throw new UserError(409, 'menu_changed');
  if (totalCents > MAX_TOTAL_CENTS) throw new UserError(400, 'order_too_large');
  return totalCents;
}

export async function addOrderItem(db, orderId, { item, choices, quantity, totalCents, note }) {
  const { id } = firstRow(await db.query(
    `INSERT INTO order_items (order_id, menu_item_id, name_en, name_km, price_cents, quantity, total_cents, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [orderId, item.id, item.nameEn, item.nameKm, item.priceCents, quantity, totalCents, note],
  ));
  for (const { group, option } of choices) {
    await db.query(
      `INSERT INTO order_item_options (order_item_id, group_name_en, group_name_km, name_en, name_km, extra_cents)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, group.nameEn, group.nameKm, option.nameEn, option.nameKm, option.extraCents],
    );
  }
}

// ---- Changing ----

// Locks an order, so two people cannot change it at the same moment. Refuses
// when the screen showed an old version. "data" holds the version on the screen.
export async function lockOrder(db, id, data) {
  if (!isId(id)) throw new UserError(400, 'bad_field', 'id');
  const version = checkNumber(data, 'version', 1, 2_147_483_647);
  const order = firstRow(await db.query(
    `SELECT id, version, number, day::text, status, total_cents AS "totalCents",
            discount_cents AS "discountCents", discount_percent AS "discountPercent",
            exchange_rate AS "exchangeRate", payment_id AS "paymentId"
     FROM orders WHERE id = $1 FOR UPDATE`,
    [id],
  ));
  if (order.version !== version) throw new UserError(409, 'order_changed');
  return order;
}

// Every change to one order goes through here.
export function changeOrder(pool, id, data, work) {
  return inTransaction(pool, async (db) => {
    const order = await lockOrder(db, id, data);
    await work(db, order);
    await db.query('UPDATE orders SET version = version + 1 WHERE id = $1', [id]);
    return { id };
  });
}

// ---- Reading ----

// Everything about some orders. "condition" is fixed SQL from our own code.
// Values from a browser go only into "values".
export async function readOrders(db, condition, values) {
  const { rows } = await db.query(
    `SELECT o.id, o.code, o.version, o.number, o.day::text, o.status, o.note, o.created_by AS "createdBy",
            o.table_id AS "tableId", o.table_name AS "tableName", o.is_takeaway AS "isTakeaway",
            o.exchange_rate AS "exchangeRate", o.total_cents AS "totalCents",
            o.discount_percent AS "discountPercent", o.discount_cents AS "discountCents",
            o.discount_reason AS "discountReason", o.cancel_reason AS "cancelReason",
            o.created_at AS "createdAt",
            p.method AS "paidWith", p.taken_by AS "paidTo", -- Both are empty when the order is not paid.
            -- How long the staff have had this order. Counted here, because the clock of a tablet can be wrong.
            floor(extract(epoch FROM now() - COALESCE(o.accepted_at, o.created_at)) / 60)::int AS minutes,
            -- The cashier changed it after the kitchen last touched it.
            COALESCE(o.edited_at > CASE o.status WHEN 'new' THEN o.accepted_at
                                                 WHEN 'preparing' THEN o.preparing_at END, false) AS "isChanged",
            (SELECT json_agg(json_build_object(
               'id', i.id, 'nameEn', i.name_en, 'nameKm', i.name_km, 'quantity', i.quantity,
               'totalCents', i.total_cents, 'note', i.note,
               'options', COALESCE((
                 SELECT json_agg(json_build_object(
                   'nameEn', c.name_en, 'nameKm', c.name_km,
                   'group', json_build_object('nameEn', c.group_name_en, 'nameKm', c.group_name_km)
                 ) ORDER BY c.id)
                 FROM order_item_options c WHERE c.order_item_id = i.id
               ), '[]')
             ) ORDER BY i.id)
             FROM order_items i WHERE i.order_id = o.id) AS items
     FROM orders o LEFT JOIN payments p ON p.id = o.payment_id
     WHERE ${condition} ORDER BY o.id`,
    values,
  );
  return rows;
}

// What the customer's status page shows. Reasons and staff names stay inside the cafe.
export async function readCustomerOrder(pool, code) {
  if (!isCode(code)) throw new UserError(404, 'not_found');
  const [order] = await readOrders(pool, 'o.code = $1', [code]);
  if (!order) throw new UserError(404, 'not_found');
  const { khqrUrl } = await getSettings(pool);
  const isPaid = Boolean(order.paidWith);
  const { number, tableName, isTakeaway, status, note, exchangeRate, totalCents, discountCents, createdAt, items } = order;
  return {
    number, tableName, isTakeaway, status, note, exchangeRate, totalCents, discountCents, createdAt, items, isPaid, khqrUrl,
  };
}
