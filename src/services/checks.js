// Checks the data that a browser sends before it reaches the database.

// An error that the person can fix. The browser shows the text for the code,
// and marks the field if there is one.
export class UserError extends Error {
  constructor(status, code, field) {
    super(code);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

// PostgreSQL cannot store this invisible character. Only attackers send it.
const hasBadCharacter = (value) => value.includes('\0');

const badField = (field) => new UserError(400, 'bad_field', field);

export function checkText(data, field, maxLength = 80) {
  const value = data?.[field];
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength
    || hasBadCharacter(value)) throw badField(field);
  return value.trim();
}

// Text that may be empty, such as "less spicy please".
export function checkNote(data, field, maxLength) {
  const value = data?.[field] ?? '';
  if (typeof value !== 'string' || value.trim().length > maxLength || hasBadCharacter(value)) throw badField(field);
  return value.trim();
}

export function checkNumber(data, field, min, max) {
  const value = data?.[field];
  if (!Number.isInteger(value) || value < min || value > max) throw badField(field);
  return value;
}

export function checkYesNo(data, field) {
  const value = data?.[field];
  if (typeof value !== 'boolean') throw badField(field);
  return value;
}

export function checkList(data, field, maxLength = 500) {
  const value = data?.[field];
  if (!Array.isArray(value) || value.length > maxLength) throw badField(field);
  return value;
}

export function checkIds(data, field) {
  const ids = checkList(data, field);
  if (!ids.every(isId) || new Set(ids).size !== ids.length) throw badField(field);
  return ids;
}

// The random codes in the links of tables and orders.
export const isCode = (value) => /^[0-9a-f]{16,32}$/.test(value);

export const checkId = (data, field) => checkNumber(data, field, 1, 2_147_483_647);

export const isId = (value) => Number.isInteger(value) && value > 0 && value <= 2_147_483_647;

// Every price in the system: from $0 to $1,000.
export const checkPrice = (data, field) => checkNumber(data, field, 0, 100_000);

// A day such as 2026-12-31.
export function checkDate(value, field) {
  if (typeof value !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(value)) throw badField(field);
  const date = new Date(`${value}T00:00:00Z`);
  // JavaScript turns February 31 into March 3.
  if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(value)) throw badField(field);
  return value;
}

// Gives back the first row, or stops with "not found".
export function firstRow({ rows }) {
  if (rows.length === 0) throw new UserError(404, 'not_found');
  return rows[0];
}
