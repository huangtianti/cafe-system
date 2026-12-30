// Data for the owner screens. app.js lets only owners reach this file.
import express, { Router } from 'express';
import { isId, UserError } from '../services/checks.js';
import { readLog } from '../services/log.js';
import * as menu from '../services/menu.js';
import { makeItemsFile, makeOrdersFile, readReport } from '../services/reports.js';
import { changeCafePicture, changeSettings, getSettings } from '../services/settings.js';
import * as tables from '../services/tables.js';
import * as users from '../services/users.js';

export function ownerRoutes(pool) {
  const router = Router();

  // Turns ":id" in an address into a number.
  router.param('id', (req, res, next, value) => {
    req.id = Number(value);
    next(isId(req.id) ? undefined : new UserError(404, 'not_found'));
  });

  // The browser sends a picture as the whole request.
  const picture = express.raw({ type: 'image/*', limit: '10mb' });

  // Menu
  router.get('/menu', async (req, res) => res.json(await menu.readMenu(pool)));

  router.post('/categories', async (req, res) => res.json(await menu.addCategory(pool, req.body)));
  router.put('/categories/order', async (req, res) => {
    await menu.sortRows(pool, 'categories', req.body);
    res.json({ ok: true });
  });
  router.put('/categories/:id', async (req, res) => res.json(await menu.changeCategory(pool, req.id, req.body)));
  router.delete('/categories/:id', async (req, res) => res.json(await menu.deleteCategory(pool, req.id)));

  router.post('/items', async (req, res) => res.json(await menu.addItem(pool, req.body)));
  router.put('/items/order', async (req, res) => {
    await menu.sortRows(pool, 'menu_items', req.body);
    res.json({ ok: true });
  });
  router.put('/items/:id', async (req, res) => res.json(await menu.changeItem(pool, req.user, req.id, req.body)));
  router.put('/items/:id/status', async (req, res) => res.json(await menu.changeItemStatus(pool, req.id, req.body)));
  router.delete('/items/:id', async (req, res) => res.json(await menu.deleteItem(pool, req.user, req.id)));
  router.put('/items/:id/photo', picture, async (req, res) => {
    res.json(await menu.changeItemPhoto(pool, req.id, req.body ?? Buffer.alloc(0)));
  });
  router.delete('/items/:id/photo', async (req, res) => res.json(await menu.changeItemPhoto(pool, req.id, null)));

  router.post('/option-groups', async (req, res) => res.json(await menu.addOptionGroup(pool, req.user, req.body)));
  router.put('/option-groups/:id', async (req, res) => {
    res.json(await menu.changeOptionGroup(pool, req.user, req.id, req.body));
  });
  router.delete('/option-groups/:id', async (req, res) => res.json(await menu.deleteOptionGroup(pool, req.id)));

  // Tables
  router.get('/tables', async (req, res) => res.json(await tables.readTables(pool)));
  router.post('/tables', async (req, res) => res.json(await tables.addTable(pool, req.body)));
  router.put('/tables/:id', async (req, res) => res.json(await tables.changeTable(pool, req.id, req.body)));
  router.delete('/tables/:id', async (req, res) => res.json(await tables.deleteTable(pool, req.id)));
  router.post('/tables/:id/new-code', async (req, res) => res.json(await tables.makeNewCode(pool, req.id)));
  router.get('/tables/:id/qr.svg', async (req, res) => {
    const svg = await tables.drawQrCode(pool, req.id, req.query.site);
    res.set('Cache-Control', 'no-store').type('svg').send(svg);
  });

  // Staff
  router.get('/staff', async (req, res) => res.json(await users.readStaff(pool)));
  router.post('/staff', async (req, res) => res.json(await users.addUser(pool, req.body, req.user)));
  router.put('/staff/:id', async (req, res) => res.json(await users.changeUser(pool, req.id, req.body, req.user)));
  router.put('/staff/:id/password', async (req, res) => {
    res.json(await users.changePassword(pool, req.id, req.body, {
      changedBy: req.user, keepSession: req.sessionID,
    }));
  });

  // Cafe details
  router.get('/settings', async (req, res) => res.json(await getSettings(pool)));
  router.put('/settings', async (req, res) => {
    await changeSettings(pool, req.user, req.body);
    res.json({ ok: true });
  });
  for (const kind of ['logo', 'khqr']) {
    router.put(`/settings/${kind}`, picture, async (req, res) => {
      res.json(await changeCafePicture(pool, req.user, kind, req.body ?? Buffer.alloc(0)));
    });
    router.delete(`/settings/${kind}`, async (req, res) => {
      res.json(await changeCafePicture(pool, req.user, kind, null));
    });
  }

  // Reports
  router.get('/reports', async (req, res) => res.json(await readReport(pool, req.query)));
  for (const [name, makeFile] of [['orders', makeOrdersFile], ['items', makeItemsFile]]) {
    router.get(`/reports/${name}.xlsx`, async (req, res) => {
      const file = await makeFile(pool, req.query);
      const { from, to } = req.query;
      res.attachment(`${name}-${from}${from === to ? '' : `-to-${to}`}.xlsx`).send(file);
    });
  }

  // Activity log
  router.get('/log', async (req, res) => {
    const before = Number(req.query.before);
    res.json(await readLog(pool, isId(before) ? before : null));
  });

  return router;
}
