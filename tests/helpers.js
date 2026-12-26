// Makes an empty test database and starts the real app on a free port.
// The tests never touch the cafe's own database or pictures.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { connectDatabase } from '../src/db.js';
import { runMigrations } from '../src/services/migrations.js';
import { addUser } from '../src/services/users.js';

// Must be set before the app is loaded.
process.env.UPLOADS_FOLDER = await mkdtemp(`${tmpdir()}/cafe-test-`);
const { createApp } = await import('../src/app.js');

export const PASSWORD = 'correct horse 1';

export async function startTestApp(name, config = {}) {
  const database = `test_${name}`;
  const admin = new pg.Client({ database: 'postgres' });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${database}`);

  const pool = connectDatabase({ database });
  await runMigrations(pool);
  for (const role of ['owner', 'cashier', 'kitchen']) {
    await addUser(pool, { username: role, displayName: `Test ${role}`, password: PASSWORD, role });
  }

  const { app, close } = createApp(pool, {
    sessionSecret: 'a secret that is only for the tests',
    cookieSecure: false,
    trustProxy: 1,
    ...config,
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const address = `http://127.0.0.1:${server.address().port}`;

  return {
    pool,
    address,
    stop: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await close();
      await pool.end();
      await admin.query(`DROP DATABASE ${database}`);
      await admin.end();
      await rm(process.env.UPLOADS_FOLDER, { recursive: true });
    },
    // A person with their own browser cookie and internet address.
    visitor(ip = '10.0.0.1') {
      let cookie = '';
      const visitor = {
        get cookie() { return cookie; },
        set cookie(value) { cookie = value; },
        async send(method, path, body, headers = {}) {
          const response = await fetch(address + path, {
            method,
            redirect: 'manual',
            headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, Cookie: cookie, ...headers },
            body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body),
          });
          const newCookie = response.headers.get('set-cookie');
          if (newCookie) cookie = newCookie.split(';')[0];
          return response;
        },
        get: (path) => visitor.send('GET', path),
        logIn: (username, password = PASSWORD) => (
          visitor.send('POST', '/api/auth/login', { username, password })
        ),
      };
      return visitor;
    },
  };
}
