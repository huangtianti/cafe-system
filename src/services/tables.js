// Cafe tables and their QR codes.
import QRCode from 'qrcode';
import { checkText, firstRow, isCode, isId, UserError } from './checks.js';

export async function readTables(pool) {
  const { rows } = await pool.query(`
    SELECT id, name, code, is_takeaway AS "isTakeaway"
    FROM cafe_tables ORDER BY is_takeaway DESC, id`);
  return rows;
}

// Finds the table that a customer's QR code belongs to.
export async function findTable(pool, code) {
  if (!isCode(code)) throw new UserError(404, 'old_qr_code');
  const { rows: [table] } = await pool.query(
    'SELECT id, name, is_takeaway AS "isTakeaway" FROM cafe_tables WHERE code = $1', [code],
  );
  if (!table) throw new UserError(404, 'old_qr_code');
  return table;
}

// For the cashier, who picks a table from a list.
export async function findTableById(pool, id) {
  if (!isId(id)) throw new UserError(400, 'bad_field', 'tableId');
  return firstRow(await pool.query(
    'SELECT id, name, is_takeaway AS "isTakeaway" FROM cafe_tables WHERE id = $1', [id],
  ));
}

// Two tables with the same name would confuse the staff.
async function checkName(pool, data, ownId) {
  const name = checkText(data, 'name', 30);
  const { rows } = await pool.query(
    'SELECT 1 FROM cafe_tables WHERE lower(name) = lower($1) AND id IS DISTINCT FROM $2', [name, ownId],
  );
  if (rows.length > 0) throw new UserError(409, 'name_taken', 'name');
  return name;
}

export async function addTable(pool, data) {
  const name = await checkName(pool, data, null);
  return firstRow(await pool.query('INSERT INTO cafe_tables (name) VALUES ($1) RETURNING id', [name]));
}

export async function changeTable(pool, id, data) {
  const name = await checkName(pool, data, id);
  return firstRow(await pool.query(
    'UPDATE cafe_tables SET name = $2 WHERE id = $1 AND NOT is_takeaway RETURNING id', [id, name],
  ));
}

export async function deleteTable(pool, id) {
  return firstRow(await pool.query(
    'DELETE FROM cafe_tables WHERE id = $1 AND NOT is_takeaway RETURNING id', [id],
  ));
}

// The old printed QR code stops working.
export async function makeNewCode(pool, id) {
  return firstRow(await pool.query(
    'UPDATE cafe_tables SET code = DEFAULT WHERE id = $1 RETURNING id, code', [id],
  ));
}

// "siteAddress" is the address in the owner's browser, such as https://cafe.example
export async function drawQrCode(pool, id, siteAddress) {
  if (typeof siteAddress !== 'string' || !/^https?:\/\/[^/?#\s]{1,200}$/.test(siteAddress)) {
    throw new UserError(400, 'bad_field', 'site');
  }
  const { code } = firstRow(await pool.query('SELECT code FROM cafe_tables WHERE id = $1', [id]));
  return QRCode.toString(`${siteAddress}/t/${code}`, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
}
