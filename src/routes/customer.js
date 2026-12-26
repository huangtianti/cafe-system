// Everything a customer uses: the menu of a table, and orders. No login.
import { Router } from 'express';
import { orderLimits } from '../middleware/security.js';
import { readCustomerMenu } from '../services/menu.js';
import { addOrder, findSentOrder, readCustomerOrder } from '../services/orders.js';
import { getSettings } from '../services/settings.js';
import { findTable } from '../services/tables.js';

export function customerRoutes(pool) {
  const router = Router();

  // The code from the QR link decides the table, for every address below.
  router.param('tableCode', async (req, res, next, code) => {
    req.table = await findTable(pool, code);
    next();
  });

  router.get('/tables/:tableCode/menu', async (req, res) => {
    const [menu, { exchangeRate }] = await Promise.all([readCustomerMenu(pool), getSettings(pool)]);
    const { name, isTakeaway } = req.table;
    res.json({ ...menu, exchangeRate, table: { name, isTakeaway } });
  });

  const { addressLimit, tableLimit } = orderLimits();
  router.post('/tables/:tableCode/orders', addressLimit, async (req, res, next) => {
    // A repeat is not a new order, so it does not count for the table's limit.
    const sentOrder = await findSentOrder(pool, req.body);
    if (sentOrder) return res.json(sentOrder);
    next();
  }, tableLimit, async (req, res) => {
    res.json(await addOrder(pool, req.table, req.body));
  });

  router.get('/orders/:orderCode', async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await readCustomerOrder(pool, req.params.orderCode));
  });

  return router;
}
