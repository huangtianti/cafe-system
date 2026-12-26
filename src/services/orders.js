// Customer orders: count the price, save the order, and read it back.
import { MAX_LINES, MAX_NOTE, MAX_QUANTITY, readLine } from '../../public/shared/order-line.js';
import { inTransaction } from '../db.js';
import { checkId, checkIds, checkList, checkNote, checkNumber, firstRow, isCode, UserError } from './checks.js';
import { readCustomerMenu } from './menu.js';
import { getSettings } from './settings.js';

const MAX_TOTAL_CENTS = 1_000_000; // $10,000. More than this is a mistake or a joke.

// The phone sends the same order again when it did not hear the first answer.
// Gives back the saved order, or undefined when this order is new.
export const findSentOrder = async (pool, data) => findByRequestKey(pool, checkRequestKey(data));

function checkRequestKey(data) {
  const key = data?.requestKey;
  if (typeof key !== 'string' || !/^[0-9a-f]{32}$/.test(key)) throw new UserError(400, 'bad_field', 'requestKey');
  return key;
}

// The phone sends only choices. Names and prices come from the database.
export async function addOrder(pool, table, data) {
  const requestKey = checkRequestKey(data);
  const note = checkNote(data, 'note', MAX_NOTE);
  const lines = checkList(data, 'lines', MAX_LINES).map((line) => ({
    itemId: checkId(line, 'itemId'),
    optionIds: checkIds(line, 'optionIds'),
    quantity: checkNumber(line, 'quantity', 1, MAX_QUANTITY),
    note: checkNote(line, 'note', MAX_NOTE),
  }));
  if (lines.length === 0) throw new UserError(400, 'bad_field', 'lines');

  const [menu, { exchangeRate }] = await Promise.all([readCustomerMenu(pool), getSettings(pool)]);
  const priced = lines.map((line) => ({ ...line, ...readLine(menu, line) }));
  const totalCents = priced.reduce((sum, line) => sum + (line.totalCents ?? 0), 0);

  // Something sold out or got a new price while the customer was choosing. The
  // total from the phone is only compared, never saved.
  if (priced.some((line) => !line.item) || totalCents !== data.shownTotalCents) {
    throw new UserError(409, 'menu_changed');
  }
  if (totalCents > MAX_TOTAL_CENTS) throw new UserError(400, 'order_too_large');

  return inTransaction(pool, async (db) => {
    // Two orders at the same moment wait for each other here, so each one
    // gets its own number.
    const { last_number: number } = firstRow(await db.query(
      `INSERT INTO order_days (day, last_number) VALUES (current_date, 1)
       ON CONFLICT (day) DO UPDATE SET last_number = order_days.last_number + 1
       RETURNING last_number`,
    ));
    const { rows: [order] } = await db.query(
      `INSERT INTO orders (request_key, number, table_id, table_name, is_takeaway, note, exchange_rate, total_cents)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (request_key) DO NOTHING
       RETURNING id, code, number`,
      [requestKey, number, table.id, table.name, table.isTakeaway, note, exchangeRate, totalCents],
    );
    // The same order came twice at the same moment, and the other one was first.
    if (!order) return findByRequestKey(db, requestKey);

    for (const line of priced) await addOrderItem(db, order.id, line);
    return { code: order.code, number: order.number };
  });
}

async function findByRequestKey(db, requestKey) {
  const { rows } = await db.query('SELECT code, number FROM orders WHERE request_key = $1', [requestKey]);
  return rows[0];
}

async function addOrderItem(db, orderId, { item, choices, quantity, totalCents, note }) {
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

// What the customer's status page shows.
export async function readOrder(pool, code) {
  if (!isCode(code)) throw new UserError(404, 'not_found');
  return firstRow(await pool.query(
    `SELECT o.number, o.table_name AS "tableName", o.is_takeaway AS "isTakeaway", o.status, o.note,
            o.exchange_rate AS "exchangeRate", o.total_cents AS "totalCents", o.created_at AS "createdAt",
            (SELECT json_agg(json_build_object(
               'nameEn', i.name_en, 'nameKm', i.name_km, 'quantity', i.quantity,
               'totalCents', i.total_cents, 'note', i.note,
               'options', COALESCE((
                 SELECT json_agg(json_build_object('nameEn', p.name_en, 'nameKm', p.name_km) ORDER BY p.id)
                 FROM order_item_options p WHERE p.order_item_id = i.id
               ), '[]')
             ) ORDER BY i.id)
             FROM order_items i WHERE i.order_id = o.id) AS items
     FROM orders o WHERE o.code = $1`,
    [code],
  ));
}
