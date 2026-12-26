// Everything about staff accounts: finding them, logging in, changing them.
import { inTransaction } from '../db.js';
import { checkText, checkYesNo, firstRow, UserError } from './checks.js';
import { addToLog } from './log.js';
import {
  checkPassword, hashPassword, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH,
} from './passwords.js';

export const ROLES = ['owner', 'cashier', 'kitchen'];

// Checked when the username does not exist, so that a wrong username takes
// as long as a wrong password. Attackers then cannot find real usernames.
const fakeHash = await hashPassword('no account has this password');

export function cleanUsername(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

// Returns the user, or null when the username, password or account is not valid.
export async function logIn(pool, username, password) {
  if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) return null;

  const { rows } = await pool.query(
    'SELECT id, password_hash, is_active FROM users WHERE username = $1',
    [cleanUsername(username)],
  );
  const user = rows[0];
  const passwordIsRight = await checkPassword(password, user?.password_hash ?? fakeHash);
  if (!user || !passwordIsRight || !user.is_active) return null;
  return findActiveUser(pool, user.id);
}

export async function findActiveUser(pool, id) {
  const { rows } = await pool.query(
    `SELECT id, username, display_name AS "displayName", role
     FROM users WHERE id = $1 AND is_active`,
    [id],
  );
  return rows[0] ?? null;
}

// ---- Managing accounts ----

function checkPasswordRules(data) {
  const password = data?.password;
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new UserError(400, 'bad_password', 'password');
  }
  return password;
}

function checkRole(data) {
  if (!ROLES.includes(data?.role)) throw new UserError(400, 'bad_field', 'role');
  return data.role;
}

export async function readStaff(pool) {
  const { rows } = await pool.query(`
    SELECT id, username, display_name AS "displayName", role, is_active AS "isActive"
    FROM users ORDER BY is_active DESC, id`);
  return rows;
}

// "changedBy" is the owner who does this. Scripts leave it out.
export async function addUser(pool, data, changedBy) {
  const username = cleanUsername(data?.username);
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new UserError(400, 'bad_username', 'username');
  const displayName = checkText(data, 'displayName', 60);
  const role = checkRole(data);
  const passwordHash = await hashPassword(checkPasswordRules(data));

  return inTransaction(pool, async (db) => {
    const { rows } = await db.query(
      `INSERT INTO users (username, display_name, password_hash, role)
       VALUES ($1, $2, $3, $4) ON CONFLICT (username) DO NOTHING RETURNING id`,
      [username, displayName, passwordHash, role],
    );
    if (rows.length === 0) throw new UserError(409, 'username_taken', 'username');
    if (changedBy) await addToLog(db, changedBy, 'staff_added', { displayName, role });
    return { id: rows[0].id };
  });
}

export function changeUser(pool, id, data, changedBy) {
  const displayName = checkText(data, 'displayName', 60);
  const role = checkRole(data);
  const isActive = checkYesNo(data, 'isActive');

  return inTransaction(pool, async (db) => {
    // Lock all owners first, so that two owners cannot close each other's account at once.
    await db.query(`SELECT id FROM users WHERE role = 'owner' ORDER BY id FOR UPDATE`);
    const old = firstRow(await db.query('SELECT role, is_active FROM users WHERE id = $1 FOR UPDATE', [id]));
    await db.query(
      'UPDATE users SET display_name = $2, role = $3, is_active = $4 WHERE id = $1',
      [id, displayName, role, isActive],
    );
    const { rows } = await db.query(`SELECT 1 FROM users WHERE role = 'owner' AND is_active LIMIT 1`);
    if (rows.length === 0) throw new UserError(409, 'last_owner');

    if (old.role !== role || old.is_active !== isActive) {
      await addToLog(db, changedBy, 'staff_changed', {
        displayName, oldRole: old.role, newRole: role, wasActive: old.is_active, isActive,
      });
    }
    return { id };
  });
}

// Logs the account out on every device, except the one in "keepSession".
export async function changePassword(pool, id, data, { changedBy, keepSession = '' } = {}) {
  const passwordHash = await hashPassword(checkPasswordRules(data));
  return inTransaction(pool, async (db) => {
    const { display_name: displayName } = firstRow(await db.query(
      'UPDATE users SET password_hash = $2 WHERE id = $1 RETURNING display_name', [id, passwordHash],
    ));
    await db.query(`DELETE FROM sessions WHERE sess->>'userId' = $1 AND sid <> $2`, [String(id), keepSession]);
    if (changedBy) await addToLog(db, changedBy, 'password_changed', { displayName });
    return { id };
  });
}
