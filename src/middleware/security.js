// Protection that applies to the whole app.
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { cleanUsername } from '../services/users.js';

// Browser rules. The main one: only run scripts that come from this app.
// This stops XSS, where an attacker puts a script inside a name or a note.
export function browserRules({ cookieSecure }) {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    // Tells browsers to always use https. Only right when the site has https.
    strictTransportSecurity: cookieSecure,
  });
}

// Refuses changes that another website tries to make with a staff member's login.
export function sameSiteOnly(req, res, next) {
  if (['GET', 'HEAD'].includes(req.method)) return next();
  if (!comesFromThisSite(req)) return res.status(403).json({ error: 'not_allowed' });
  next();
}

function comesFromThisSite(req) {
  // On https sites and on localhost, the browser itself says where a request
  // comes from. A web page cannot change this header.
  const fetchSite = req.get('Sec-Fetch-Site');
  if (fetchSite) return fetchSite === 'same-origin';

  // On plain http, compare the two addresses instead.
  const origin = req.get('Origin');
  if (!origin) return true; // Not a browser, for example a test.
  return URL.canParse(origin) && new URL(origin).host === req.get('Host');
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;

// Counts wrong logins only. All staff in a cafe share one internet address,
// so one person's mistakes must not lock out everybody else quickly.
export function loginLimits() {
  const shared = {
    windowMs: FIFTEEN_MINUTES,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: 'too_many_attempts' }),
  };
  return [
    // 10 wrong tries for one username from one address.
    rateLimit({
      ...shared,
      limit: 10,
      keyGenerator: (req) => `${ipKeyGenerator(req.ip)} ${cleanUsername(req.body?.username)}`,
    }),
    // 50 wrong tries in total from one address.
    rateLimit({ ...shared, limit: 50 }),
  ];
}
