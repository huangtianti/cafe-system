// Starts the app: read settings, update the database, then listen.
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { connectDatabase } from './db.js';
import { runMigrations } from './services/migrations.js';

const config = readConfig();
const pool = connectDatabase();
await runMigrations(pool);

const { app, close } = createApp(pool, config);
const server = app.listen(config.port, (error) => {
  if (error) throw error;
  console.log('Cafe system is ready.');
});

// Docker sends SIGTERM to stop the app. Finish open requests first.
process.on('SIGTERM', () => {
  server.close(async () => {
    await close();
    await pool.end();
  });
  server.closeIdleConnections();
});
