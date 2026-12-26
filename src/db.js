// Connects to PostgreSQL.
// The address and password come from the PGHOST, PGUSER, PGPASSWORD and
// PGDATABASE settings, which docker-compose.yml fills in from .env.
import pg from 'pg';

export function connectDatabase(options = {}) {
  const pool = new pg.Pool({
    max: 10,
    // Reports use the cafe's day, not the server's day.
    options: '-c timezone=Asia/Phnom_Penh',
    ...options,
  });
  // Without this, a lost database connection would stop the whole app.
  pool.on('error', (error) => console.error('Database connection lost:', error.message));
  return pool;
}

// Runs several queries as one unit: all of them are saved, or none of them.
export async function inTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
