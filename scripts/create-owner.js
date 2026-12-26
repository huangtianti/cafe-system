// Creates an owner account for a real cafe, or gives an owner a new password.
// Use: docker compose exec app npm run create-owner -- sokha "Sokha Chan"
import { connectDatabase } from '../src/db.js';
import { makeRandomPassword } from '../src/services/passwords.js';
import { addUser, changePassword, cleanUsername } from '../src/services/users.js';

const [username, displayName] = process.argv.slice(2);
if (!username || !displayName) {
  console.error('Use: npm run create-owner -- username "Display name"');
  process.exit(1);
}

const pool = connectDatabase();
try {
  const password = makeRandomPassword();
  const name = cleanUsername(username);
  const { rows } = await pool.query('SELECT id, role FROM users WHERE username = $1', [name]);
  if (rows.length === 0) {
    await addUser(pool, { username, displayName, password, role: 'owner' });
  } else if (rows[0].role === 'owner') {
    await changePassword(pool, rows[0].id, { password });
    await pool.query('UPDATE users SET is_active = true WHERE id = $1', [rows[0].id]);
  } else {
    throw new Error('This username belongs to a cashier or kitchen account. Choose another one.');
  }
  console.log(`Owner account is ready.\n  Username: ${name}\n  Password: ${password}`);
  console.log('Write the password down now. It is not shown again.');
} catch (error) {
  console.error(error.code === 'bad_username'
    ? 'Username must be 3 to 30 characters: a-z, 0-9, dot, dash or underscore.' : error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
