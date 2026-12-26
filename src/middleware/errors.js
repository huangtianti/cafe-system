// The last stop for anything that went wrong or was not found.
import { UserError } from '../services/checks.js';

export function notFound(req, res) {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'not_found' });
  res.status(404).type('text').send('Page not found / រកមិនឃើញទំព័រនេះទេ');
}

// Express knows this is the error handler because it has four parameters.
export function handleError(error, req, res, next) {
  if (res.headersSent) return next(error);
  // Errors that the person can fix, such as a wrong price.
  if (error instanceof UserError) return res.status(error.status).json({ error: error.code, field: error.field });

  // PostgreSQL: a linked row is gone, for example a category deleted by someone else.
  if (error.code === '23503') return res.status(409).json({ error: 'changed_elsewhere' });

  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  // Details go to the log, never to the browser.
  if (status === 500) console.error(`${req.method} ${req.path} failed:`, error);
  const code = { 413: 'too_large', 500: 'server_error' }[status] ?? 'bad_request';
  res.status(status).json({ error: code });
}
