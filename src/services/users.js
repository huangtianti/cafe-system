// Everything about staff accounts: finding them, logging in, saving them.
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

// Creates an account. If the username exists, it gets the new details.
export async function saveUser(pool, { username, displayName, password, role }) {
  const name = cleanUsername(username);
  if (!/^[a-z0-9._-]{3,30}$/.test(name)) {
    throw new Error('Username must be 3 to 30 characters: a-z, 0-9, dot, dash or underscore.');
  }
  if (!displayName?.trim()) throw new Error('Display name is empty.');
  if (!ROLES.includes(role)) throw new Error(`Role must be one of: ${ROLES.join(', ')}.`);
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(`Password must have at least ${MIN_PASSWORD_LENGTH} characters.`);
  }

  const { rows } = await pool.query(
    `INSERT INTO users (username, display_name, password_hash, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (username) DO UPDATE
       SET display_name = $2, password_hash = $3, role = $4, is_active = true
     RETURNING id`,
    [name, displayName.trim(), await hashPassword(password), role],
  );
  // A new password logs the account out on every device.
  await pool.query(`DELETE FROM sessions WHERE sess->>'userId' = $1`, [String(rows[0].id)]);
  return name;
}
