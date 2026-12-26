// Checks who is logged in and what each role may open.

// The first page of each role after login.
export const HOME_PAGE = { owner: '/owner/', cashier: '/cashier/', kitchen: '/kitchen/' };

// Reads the user from the database on every request, so that a changed role
// or a closed account works at once. The result is in req.user.
export function loadUser(findUser) {
  return async (req, res, next) => {
    req.user = req.session.userId ? await findUser(req.session.userId) : null;
    next();
  };
}

// The owner can open everything.
function isAllowed(user, roles) {
  return user.role === 'owner' || roles.includes(user.role);
}

// For data (/api/...): answers with an error code.
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'login_required' });
    if (!isAllowed(req.user, roles)) return res.status(403).json({ error: 'not_allowed' });
    next();
  };
}

// For pages: sends the person to a page that they may open.
export function requirePageRole(...roles) {
  return (req, res, next) => {
    // Without this, the Back button could show the page after logout.
    res.set('Cache-Control', 'no-store');
    if (!req.user) return res.redirect('/login/');
    if (!isAllowed(req.user, roles)) return res.redirect(HOME_PAGE[req.user.role]);
    next();
  };
}
