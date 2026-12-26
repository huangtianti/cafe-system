// Connects web addresses to the folders in public/.
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';
import { HOME_PAGE, requirePageRole } from '../middleware/auth.js';

const folder = (name) => express.static(fileURLToPath(new URL(`../../public/${name}`, import.meta.url)));

export function pageRoutes() {
  const router = Router();

  router.get('/', (req, res) => res.redirect('/login/'));

  router.use('/login', (req, res, next) => {
    if (req.user) return res.redirect(HOME_PAGE[req.user.role]);
    next();
  }, folder('login'));

  // Everything in these folders needs a login with the right role.
  router.use('/owner', requirePageRole('owner'), folder('owner'));
  router.use('/cashier', requirePageRole('cashier'), folder('cashier'));
  router.use('/kitchen', requirePageRole('kitchen'), folder('kitchen'));

  return router;
}

// The pages that customers open. "/t/..." comes from a table's QR code, and
// "/o/..." shows one order. The page itself asks the server for the data.
export function customerPages() {
  const router = Router();
  const page = (name) => fileURLToPath(new URL(`../../public/customer/${name}`, import.meta.url));

  router.get('/t/:tableCode', (req, res) => res.sendFile(page('menu.html')));
  router.get('/o/:orderCode', (req, res) => res.sendFile(page('order.html')));
  router.use('/customer', folder('customer'));
  return router;
}

// Styles, fonts and helpers that every screen shares.
export const sharedFiles = () => folder('shared');
