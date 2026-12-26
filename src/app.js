// Builds the web app. A request passes through these steps from top to bottom.
import connectPgSimple from 'connect-pg-simple';
import express from 'express';
import session from 'express-session';
import { loadUser, requireRole } from './middleware/auth.js';
import { handleError, notFound } from './middleware/errors.js';
import { browserRules, requestLimit, sameSiteOnly } from './middleware/security.js';
import { authRoutes, SESSION_COOKIE } from './routes/auth.js';
import { cafeRoutes } from './routes/cafe.js';
import { customerRoutes } from './routes/customer.js';
import { ownerRoutes } from './routes/owner.js';
import { customerPages, pageRoutes, sharedFiles } from './routes/pages.js';
import { staffRoutes } from './routes/staff.js';
import { uploadsFolder } from './services/images.js';
import { findActiveUser } from './services/users.js';

const TWELVE_HOURS = 12 * 60 * 60 * 1000;

export function createApp(pool, config) {
  const app = express();
  app.set('trust proxy', config.trustProxy);

  // 1. Safety rules, and reading the data that the browser sends.
  app.use(browserRules(config));
  app.use(sameSiteOnly);
  app.use('/api', requestLimit());
  app.use(express.json({ limit: '100kb' }));

  // 2. Things that do not need a login.
  app.get('/health', async (req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  });
  app.use('/shared', sharedFiles());
  // A new picture always gets a new file name, so browsers may keep the old ones.
  app.use('/uploads', express.static(uploadsFolder, { immutable: true, maxAge: '30d', index: false }));
  app.use(cafeRoutes(pool));
  app.use('/api', customerRoutes(pool));
  app.use(customerPages());

  // 3. Find out who is logged in.
  const PgStore = connectPgSimple(session);
  const store = new PgStore({ pool, tableName: 'sessions' });
  app.use(session({
    name: SESSION_COOKIE,
    store,
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: true, // The 12 hours start again each time the person uses the app.
    cookie: {
      httpOnly: true, // Scripts in the page cannot read the cookie.
      sameSite: 'lax',
      secure: config.cookieSecure,
      maxAge: TWELVE_HOURS,
    },
  }));
  app.use(loadUser((id) => findActiveUser(pool, id)));

  // 4. Data and pages.
  app.use('/api/auth', authRoutes(pool));
  app.use('/api/owner', requireRole('owner'), ownerRoutes(pool));
  app.use('/api/staff', staffRoutes(pool));
  app.use(pageRoutes());

  // 5. Nothing above answered, or something failed.
  app.use(notFound);
  app.use(handleError);

  return { app, close: () => store.close() };
}
