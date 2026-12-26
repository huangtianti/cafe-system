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
        imgSrc: ["'self'", 'blob:'], // "blob:" is the preview of a photo before it is saved.
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    // Tells browsers to always use https. Only right when the site has https.
    strictTransportSecurity: cookieSecure && { includeSubDomains: false },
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

// Stops one address from keeping the server busy. All phones on the cafe's Wi-Fi
// share one address. A phone or tablet asks for news 12 to 20 times in a minute,
// so this is enough for about 50 of them.
export const requestLimit = () => rateLimit({
  windowMs: 60 * 1000,
  limit: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ error: 'too_many_requests' }),
});

const TEN_MINUTES = 10 * 60 * 1000;

// Stops somebody from sending joke orders all day. Goes after the table is known.
// All phones on the cafe's Wi-Fi share one internet address, so the main limit
// is for each table. Many people share the takeaway code, so it gets more.
export function orderLimits() {
  const shared = {
    windowMs: TEN_MINUTES,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: 'too_many_orders' }),
  };
  return {
    // From one internet address. Refused orders count too.
    addressLimit: rateLimit({ ...shared, limit: 100 }),
    tableLimit: rateLimit({
      ...shared,
      limit: (req) => (req.table.isTakeaway ? 30 : 6),
      keyGenerator: (req) => String(req.table.id),
      skipFailedRequests: true,
    }),
  };
}
