// Creates an owner account for a real cafe, or gives an owner a new password.
// Use: docker compose exec app npm run create-owner -- sokha "Sokha Chan"
import { connectDatabase } from '../src/db.js';
import { makeRandomPassword } from '../src/services/passwords.js';
import { saveUser } from '../src/services/users.js';

const [username, displayName] = process.argv.slice(2);
if (!username || !displayName) {
  console.error('Use: npm run create-owner -- username "Display name"');
  process.exit(1);
}

const pool = connectDatabase();
try {
  const password = makeRandomPassword();
  const savedName = await saveUser(pool, { username, displayName, password, role: 'owner' });
  console.log(`Owner account is ready.\n  Username: ${savedName}\n  Password: ${password}`);
  console.log('Write the password down now. It is not shown again.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
