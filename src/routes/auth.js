// Login, logout and "who am I".
import { Router } from 'express';
import { HOME_PAGE, requireRole } from '../middleware/auth.js';
import { loginLimits } from '../middleware/security.js';
import { logIn, ROLES } from '../services/users.js';

export const SESSION_COOKIE = 'cafe.sid';

// Waits for a function that calls "done" when it is ready.
const finished = (start) => new Promise((resolve, reject) => {
  start((error) => (error ? reject(error) : resolve()));
});

export function authRoutes(pool) {
  const router = Router();

  router.post('/login', loginLimits(), async (req, res) => {
    const user = await logIn(pool, req.body?.username, req.body?.password);
    if (!user) return res.status(401).json({ error: 'wrong_login' });

    // A new session for each login, so an old cookie cannot be reused.
    await finished((done) => req.session.regenerate(done));
    req.session.userId = user.id;
    // Save it before answering, so that the next page already finds the login.
    await finished((done) => req.session.save(done));
    res.json({ homePage: HOME_PAGE[user.role] });
  });

  router.post('/logout', (req, res, next) => {
    req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie(SESSION_COOKIE).json({ ok: true });
    });
  });

  router.get('/me', requireRole(...ROLES), (req, res) => {
    res.json({ displayName: req.user.displayName, role: req.user.role });
  });

  return router;
}
