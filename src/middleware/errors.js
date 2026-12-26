// The last stop for anything that went wrong or was not found.

export function notFound(req, res) {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'not_found' });
  res.status(404).type('text').send('Page not found / រកមិនឃើញទំព័រនេះទេ');
}

// Express knows this is the error handler because it has four parameters.
export function handleError(error, req, res, next) {
  if (res.headersSent) return next(error);
  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  // Details go to the log, never to the browser.
  if (status === 500) console.error(`${req.method} ${req.path} failed:`, error);
  res.status(status).json({ error: status === 500 ? 'server_error' : 'bad_request' });
}
