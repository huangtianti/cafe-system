// Fills the database with a made-up cafe for demos.
// Use: docker compose exec app npm run sample-data
import { connectDatabase } from '../src/db.js';
import { saveUser } from '../src/services/users.js';

const password = process.env.SAMPLE_PASSWORD ?? '';
const pool = connectDatabase();
try {
  // Never touch a cafe that is already in use.
  const { rows } = await pool.query('SELECT 1 FROM users LIMIT 1');
  if (rows.length > 0) {
    console.log('Staff accounts already exist, so nothing was changed.');
  } else {
    if (!password || password.startsWith('change-me')) {
      throw new Error('Set SAMPLE_PASSWORD in .env first, then run: docker compose up -d');
    }
    await addSampleCafe();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}

async function addSampleCafe() {
  await pool.query(
    'UPDATE settings SET cafe_name_en = $1, cafe_name_km = $2',
    ['Krama Cup (SAMPLE)', 'ក្រមាខាប់ (គំរូ)'],
  );
  await saveUser(pool, { username: 'demo-owner', displayName: 'Sample Owner', password, role: 'owner' });
  await saveUser(pool, { username: 'demo-cashier', displayName: 'Sample Cashier', password, role: 'cashier' });
  await saveUser(pool, { username: 'demo-kitchen', displayName: 'Sample Kitchen', password, role: 'kitchen' });
  console.log('Sample cafe is ready. Log in as demo-owner, demo-cashier or demo-kitchen.');
}
