// Fills the database with a made-up cafe for demos.
// Use: docker compose exec app npm run sample-data
//
// It is safe to run again. It only fills parts that are still empty, and it
// never touches a real cafe: a database with a staff account that does not
// start with "demo-".
import { readFile } from 'node:fs/promises';
import { sampleMenu, sampleOptionGroups, sampleTables } from '../db/sample-menu.js';
import { connectDatabase } from '../src/db.js';
import * as menu from '../src/services/menu.js';
import { addTable } from '../src/services/tables.js';
import { addUser } from '../src/services/users.js';

const pool = connectDatabase();
const sampleUser = { displayName: 'Sample data' }; // The name in the activity log.

const isEmpty = async (query) => (await pool.query(`${query} LIMIT 1`)).rows.length === 0;

try {
  if (!await isEmpty(`SELECT 1 FROM users WHERE username NOT LIKE 'demo-%'`)) {
    console.log('This cafe has real staff accounts, so nothing was changed.');
  } else {
    if (await isEmpty('SELECT 1 FROM users')) await addStaff();
    if (await isEmpty('SELECT 1 FROM categories')
      && await isEmpty('SELECT 1 FROM option_groups')) await addMenu();
    if (await isEmpty('SELECT 1 FROM cafe_tables WHERE NOT is_takeaway')) {
      for (const name of sampleTables) await addTable(pool, { name });
    }
    console.log('Sample cafe is ready. Log in as demo-owner, demo-cashier or demo-kitchen.');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}

async function addStaff() {
  const password = process.env.SAMPLE_PASSWORD ?? '';
  if (!password || password.startsWith('change-me')) {
    throw new Error('Set SAMPLE_PASSWORD in .env first, then run: docker compose up -d');
  }
  await pool.query(
    'UPDATE settings SET cafe_name_en = $1, cafe_name_km = $2',
    ['Krama Cup (SAMPLE)', 'ក្រមាខាប់ (គំរូ)'],
  );
  await addUser(pool, { username: 'demo-owner', displayName: 'Sample Owner', password, role: 'owner' });
  await addUser(pool, { username: 'demo-cashier', displayName: 'Sample Cashier', password, role: 'cashier' });
  await addUser(pool, { username: 'demo-kitchen', displayName: 'Sample Kitchen', password, role: 'kitchen' });
}

async function addMenu() {
  const groupIds = {};
  for (const group of sampleOptionGroups) {
    groupIds[group.key] = (await menu.addOptionGroup(pool, sampleUser, group)).id;
  }
  for (const category of sampleMenu) {
    const { id: categoryId } = await menu.addCategory(pool, category);
    for (const item of category.items) {
      const optionGroupIds = item.groups.map((key) => groupIds[key]);
      const { id } = await menu.addItem(pool, { ...item, categoryId, optionGroupIds });
      const photo = await readFile(new URL(`../db/sample-photos/${item.photo}.webp`, import.meta.url));
      await menu.changeItemPhoto(pool, id, photo);
      if (item.isSoldOut) await menu.changeItemStatus(pool, id, { isHidden: false, isSoldOut: true });
    }
  }
}
