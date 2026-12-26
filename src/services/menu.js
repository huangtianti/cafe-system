// The menu: categories, items, and the option groups that items use.
import { inTransaction } from '../db.js';
import {
  checkId, checkIds, checkList, checkNumber, checkPrice, checkText, checkYesNo, firstRow, isId, UserError,
} from './checks.js';
import { deleteImage, imageUrl, saveImage } from './images.js';
import { addToLog } from './log.js';

// Everything the owner's menu screen needs, in one answer.
export async function readMenu(pool) {
  const [categories, items, groups] = await Promise.all([
    pool.query(`
      SELECT id, name_en AS "nameEn", name_km AS "nameKm"
      FROM categories ORDER BY sort_order, id`),
    pool.query(`
      SELECT i.id, i.category_id AS "categoryId", i.name_en AS "nameEn", i.name_km AS "nameKm",
             i.price_cents AS "priceCents", i.photo_file AS "photoFile",
             i.is_hidden AS "isHidden", i.is_sold_out AS "isSoldOut",
             ARRAY(SELECT option_group_id FROM menu_item_option_groups
                   WHERE menu_item_id = i.id ORDER BY option_group_id) AS "optionGroupIds"
      FROM menu_items i ORDER BY i.sort_order, i.id`),
    pool.query(`
      SELECT g.id, g.name_en AS "nameEn", g.name_km AS "nameKm",
             g.min_choices AS "minChoices", g.max_choices AS "maxChoices",
             COALESCE((
               SELECT json_agg(json_build_object(
                 'id', o.id, 'nameEn', o.name_en, 'nameKm', o.name_km, 'extraCents', o.extra_cents
               ) ORDER BY o.sort_order, o.id)
               FROM options o WHERE o.group_id = g.id
             ), '[]') AS options
      FROM option_groups g ORDER BY g.id`),
  ]);
  return {
    categories: categories.rows,
    items: items.rows.map(({ photoFile, ...item }) => ({ ...item, photoUrl: imageUrl(photoFile) })),
    optionGroups: groups.rows,
  };
}

// The menu without hidden items, and without categories that would be empty.
export async function readCustomerMenu(pool) {
  const { categories, items, optionGroups } = await readMenu(pool);
  const shown = items.filter((item) => !item.isHidden);
  return {
    categories: categories.filter((category) => shown.some((item) => item.categoryId === category.id)),
    items: shown.map(({ isHidden, ...item }) => item),
    optionGroups,
  };
}

// ---- Categories ----

export async function addCategory(pool, data) {
  return firstRow(await pool.query(
    `INSERT INTO categories (name_en, name_km, sort_order)
     VALUES ($1, $2, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM categories))
     RETURNING id`,
    [checkText(data, 'nameEn'), checkText(data, 'nameKm')],
  ));
}

export async function changeCategory(pool, id, data) {
  return firstRow(await pool.query(
    'UPDATE categories SET name_en = $2, name_km = $3 WHERE id = $1 RETURNING id',
    [id, checkText(data, 'nameEn'), checkText(data, 'nameKm')],
  ));
}

export async function deleteCategory(pool, id) {
  try {
    return firstRow(await pool.query('DELETE FROM categories WHERE id = $1 RETURNING id', [id]));
  } catch (error) {
    if (error.code === '23503') throw new UserError(409, 'category_not_empty'); // It still has items.
    throw error;
  }
}

// Saves a new order. "ids" are all ids in the order that the owner wants.
export async function sortRows(pool, table, data) {
  if (!['categories', 'menu_items'].includes(table)) throw new Error(`Cannot sort ${table}`);
  await pool.query(
    `UPDATE ${table} SET sort_order = wanted.position
     FROM unnest($1::int[]) WITH ORDINALITY AS wanted (id, position)
     WHERE ${table}.id = wanted.id`,
    [checkIds(data, 'ids')],
  );
}

// ---- Items ----

function checkItem(data) {
  return {
    categoryId: checkId(data, 'categoryId'),
    nameKm: checkText(data, 'nameKm'),
    nameEn: checkText(data, 'nameEn'),
    priceCents: checkPrice(data, 'priceCents'),
    optionGroupIds: checkIds(data, 'optionGroupIds'),
  };
}

async function saveItemGroups(db, itemId, groupIds) {
  await db.query('DELETE FROM menu_item_option_groups WHERE menu_item_id = $1', [itemId]);
  await db.query(
    'INSERT INTO menu_item_option_groups SELECT $1, unnest($2::int[])',
    [itemId, groupIds],
  );
}

export function addItem(pool, data) {
  const item = checkItem(data);
  return inTransaction(pool, async (db) => {
    const { id } = firstRow(await db.query(
      `INSERT INTO menu_items (category_id, name_en, name_km, price_cents, sort_order)
       VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM menu_items))
       RETURNING id`,
      [item.categoryId, item.nameEn, item.nameKm, item.priceCents],
    ));
    await saveItemGroups(db, id, item.optionGroupIds);
    return { id };
  });
}

export function changeItem(pool, user, id, data) {
  const item = checkItem(data);
  return inTransaction(pool, async (db) => {
    // FOR UPDATE: if two people save at once, the log still shows the right old price.
    const old = firstRow(await db.query('SELECT price_cents FROM menu_items WHERE id = $1 FOR UPDATE', [id]));
    await db.query(
      'UPDATE menu_items SET category_id = $2, name_en = $3, name_km = $4, price_cents = $5 WHERE id = $1',
      [id, item.categoryId, item.nameEn, item.nameKm, item.priceCents],
    );
    await saveItemGroups(db, id, item.optionGroupIds);
    if (old.price_cents !== item.priceCents) {
      await addToLog(db, user, 'price_changed', {
        nameEn: item.nameEn, nameKm: item.nameKm, oldCents: old.price_cents, newCents: item.priceCents,
      });
    }
    return { id };
  });
}

// The quick buttons in the list: hidden and sold out.
export async function changeItemStatus(pool, id, data) {
  return firstRow(await pool.query(
    'UPDATE menu_items SET is_hidden = $2, is_sold_out = $3 WHERE id = $1 RETURNING id',
    [id, checkYesNo(data, 'isHidden'), checkYesNo(data, 'isSoldOut')],
  ));
}

export async function deleteItem(pool, user, id) {
  const item = await inTransaction(pool, async (db) => {
    const row = firstRow(await db.query(
      'DELETE FROM menu_items WHERE id = $1 RETURNING id, name_en, name_km, price_cents, photo_file', [id],
    ));
    await addToLog(db, user, 'item_deleted', {
      nameEn: row.name_en, nameKm: row.name_km, oldCents: row.price_cents,
    });
    return row;
  });
  await deleteImage(item.photo_file);
  return { id };
}

// "picture" is the uploaded file, or null to remove the photo.
export async function changeItemPhoto(pool, id, picture) {
  firstRow(await pool.query('SELECT id FROM menu_items WHERE id = $1', [id]));
  const newFile = picture && await saveImage(picture, 'photo');
  const oldFile = await inTransaction(pool, async (db) => {
    const row = firstRow(await db.query('SELECT photo_file FROM menu_items WHERE id = $1 FOR UPDATE', [id]));
    await db.query('UPDATE menu_items SET photo_file = $2 WHERE id = $1', [id, newFile]);
    return row.photo_file;
  });
  await deleteImage(oldFile);
  return { photoUrl: imageUrl(newFile) };
}

// ---- Option groups ----

function checkOptionGroup(data) {
  const options = checkList(data, 'options', 30).map((option) => ({
    id: isId(option?.id) ? option.id : null,
    nameEn: checkText(option, 'nameEn'),
    nameKm: checkText(option, 'nameKm'),
    extraCents: checkPrice(option, 'extraCents'),
  }));
  if (options.length === 0) throw new UserError(400, 'bad_field', 'options');
  const maxChoices = checkNumber(data, 'maxChoices', 1, options.length);
  return {
    nameKm: checkText(data, 'nameKm'),
    nameEn: checkText(data, 'nameEn'),
    maxChoices,
    minChoices: checkNumber(data, 'minChoices', 0, maxChoices),
    options,
  };
}

export function addOptionGroup(pool, user, data) {
  const group = checkOptionGroup(data);
  return inTransaction(pool, async (db) => {
    const { id } = firstRow(await db.query(
      `INSERT INTO option_groups (name_en, name_km, min_choices, max_choices)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [group.nameEn, group.nameKm, group.minChoices, group.maxChoices],
    ));
    await saveOptions(db, user, id, group.options);
    return { id };
  });
}

export function changeOptionGroup(pool, user, id, data) {
  const group = checkOptionGroup(data);
  return inTransaction(pool, async (db) => {
    firstRow(await db.query(
      `UPDATE option_groups SET name_en = $2, name_km = $3, min_choices = $4, max_choices = $5
       WHERE id = $1 RETURNING id`,
      [id, group.nameEn, group.nameKm, group.minChoices, group.maxChoices],
    ));
    await saveOptions(db, user, id, group.options);
    return { id };
  });
}

// Keeps the id of options that stay, so a customer's open cart still works.
async function saveOptions(db, user, groupId, options) {
  const { rows: oldOptions } = await db.query('SELECT id, extra_cents FROM options WHERE group_id = $1', [groupId]);
  const oldPrices = new Map(oldOptions.map((option) => [option.id, option.extra_cents]));

  const keptIds = options.map((option) => option.id).filter((id) => oldPrices.has(id));
  if (new Set(keptIds).size !== keptIds.length) throw new UserError(400, 'bad_field', 'options');
  await db.query('DELETE FROM options WHERE group_id = $1 AND id <> ALL ($2::int[])', [groupId, keptIds]);

  for (const [position, option] of options.entries()) {
    const values = [option.nameEn, option.nameKm, option.extraCents, position];
    if (!oldPrices.has(option.id)) {
      await db.query(
        `INSERT INTO options (name_en, name_km, extra_cents, sort_order, group_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [...values, groupId],
      );
      continue;
    }
    await db.query(
      'UPDATE options SET name_en = $1, name_km = $2, extra_cents = $3, sort_order = $4 WHERE id = $5',
      [...values, option.id],
    );
    if (oldPrices.get(option.id) !== option.extraCents) {
      await addToLog(db, user, 'price_changed', {
        nameEn: option.nameEn, nameKm: option.nameKm,
        oldCents: oldPrices.get(option.id), newCents: option.extraCents,
      });
    }
  }
}

export async function deleteOptionGroup(pool, id) {
  return firstRow(await pool.query('DELETE FROM option_groups WHERE id = $1 RETURNING id', [id]));
}
