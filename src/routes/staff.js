// Data for the cashier and kitchen screens.
import { Router } from 'express';
import { requireRole } from '../middleware/auth.js';
import { isId, UserError } from '../services/checks.js';
import { readCustomerMenu } from '../services/menu.js';
import { addOrder, findSentOrder } from '../services/orders.js';
import { takePayment, undoPayment } from '../services/payments.js';
import { getSettings } from '../services/settings.js';
import * as orders from '../services/staff-orders.js';
import { findTableById, readTables } from '../services/tables.js';

export function staffRoutes(pool) {
  const router = Router();

  router.param('id', (req, res, next, value) => {
    req.id = Number(value);
    next(isId(req.id) ? undefined : new UserError(404, 'not_found'));
  });

  // The kitchen may see open orders and move them on.
  router.use(requireRole('cashier', 'kitchen'));
  router.get('/orders/open', async (req, res) => res.json(await orders.readOpenOrders(pool)));
  router.put('/orders/:id/status', async (req, res) => {
    res.json(await orders.changeStatus(pool, req.user, req.id, req.body));
  });

  // Everything below is only for the cashier.
  router.use(requireRole('cashier'));
  router.get('/orders', async (req, res) => res.json(await orders.readOrdersOfDay(pool, req.query.day)));
  router.get('/orders/:id', async (req, res) => res.json(await orders.readOrderById(pool, req.id)));

  // What the page for a new order needs.
  router.get('/menu', async (req, res) => {
    const [menu, tables, { exchangeRate }] = await Promise.all([
      readCustomerMenu(pool), readTables(pool), getSettings(pool),
    ]);
    res.json({ ...menu, exchangeRate, tables: tables.map(({ code, ...table }) => table) });
  });

  router.post('/orders', async (req, res) => {
    const sentOrder = await findSentOrder(pool, req.body);
    if (sentOrder) return res.json(sentOrder);
    const table = await findTableById(pool, req.body.tableId);
    res.json(await addOrder(pool, table, req.body, req.user));
  });
  router.put('/orders/:id', async (req, res) => res.json(await orders.editOrder(pool, req.user, req.id, req.body)));
  router.put('/orders/:id/discount', async (req, res) => {
    res.json(await orders.giveDiscount(pool, req.user, req.id, req.body));
  });
  router.put('/orders/:id/cancel', async (req, res) => {
    res.json(await orders.cancelOrder(pool, req.user, req.id, req.body));
  });


  // Money
  router.get('/khqr', async (req, res) => {
    const { khqrUrl } = await getSettings(pool);
    res.json({ khqrUrl });
  });
  router.post('/payments', async (req, res) => res.json(await takePayment(pool, req.user, req.body)));
  router.put('/orders/:id/undo-payment', requireRole('owner'), async (req, res) => {
    res.json(await undoPayment(pool, req.user, req.id, req.body));
  });

  return router;
}
