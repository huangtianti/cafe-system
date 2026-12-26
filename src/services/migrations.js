// Runs the .sql files in db/migrations, in number order, each one only once.
//
// Rule: never edit a file that has already run on a cafe's database.
// Add a new file with the next number instead.
import { readdir, readFile } from 'node:fs/promises';
import { inTransaction } from '../db.js';

const folder = new URL('../../db/migrations/', import.meta.url);

export async function runMigrations(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      file_name text PRIMARY KEY,
      run_at    timestamptz NOT NULL DEFAULT now()
    )`);
  const { rows } = await pool.query('SELECT file_name FROM schema_migrations');
  const alreadyRun = new Set(rows.map((row) => row.file_name));

  const files = (await readdir(folder)).filter((name) => name.endsWith('.sql')).sort();
  const newFiles = files.filter((name) => !alreadyRun.has(name));

  for (const name of newFiles) {
    const sql = await readFile(new URL(name, folder), 'utf8');
    // If a file fails halfway, nothing from that file is kept.
    await inTransaction(pool, async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (file_name) VALUES ($1)', [name]);
    });
    console.log(`Database updated: ${name}`);
  }
  return newFiles;
}
