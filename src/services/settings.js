// The cafe's own details: name, color, exchange rate, logo and KHQR picture.
import { inTransaction } from '../db.js';
import { checkNumber, checkText, UserError } from './checks.js';
import { deleteImage, imageUrl, readImage, saveImage, whiteKhqr } from './images.js';
import { addToLog } from './log.js';

export async function getSettings(pool) {
  const { rows } = await pool.query(
    `SELECT cafe_name_en AS "nameEn", cafe_name_km AS "nameKm",
            brand_color AS "brandColor", exchange_rate AS "exchangeRate",
            max_discount_percent AS "maxDiscountPercent",
            logo_file AS "logoFile", khqr_file AS "khqrFile"
     FROM settings`,
  );
  const { logoFile, khqrFile, ...settings } = rows[0];
  return { ...settings, logoUrl: imageUrl(logoFile), khqrUrl: imageUrl(khqrFile) };
}

export function changeSettings(pool, user, data) {
  const nameEn = checkText(data, 'nameEn', 60);
  const nameKm = checkText(data, 'nameKm', 60);
  const brandColor = checkText(data, 'brandColor').toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(brandColor)) throw new UserError(400, 'bad_field', 'brandColor');
  const exchangeRate = checkNumber(data, 'exchangeRate', 1000, 10_000);
  const maxDiscountPercent = checkNumber(data, 'maxDiscountPercent', 0, 100);

  return inTransaction(pool, async (db) => {
    const { rows: [old] } = await db.query('SELECT exchange_rate FROM settings FOR UPDATE');
    await db.query(
      `UPDATE settings SET cafe_name_en = $1, cafe_name_km = $2, brand_color = $3, exchange_rate = $4,
                           max_discount_percent = $5`,
      [nameEn, nameKm, brandColor, exchangeRate, maxDiscountPercent],
    );
    if (old.exchange_rate !== exchangeRate) {
      await addToLog(db, user, 'exchange_rate_changed', { oldRate: old.exchange_rate, newRate: exchangeRate });
    }
  });
}

// "kind" is "logo" or "khqr". "picture" is the uploaded file, or null to remove it.
export async function changeCafePicture(pool, user, kind, picture) {
  const column = { logo: 'logo_file', khqr: 'khqr_file' }[kind];
  const newFile = picture && await saveImage(picture, kind);
  const oldFile = await inTransaction(pool, async (db) => {
    const { rows: [old] } = await db.query(`SELECT ${column} AS file FROM settings FOR UPDATE`);
    await db.query(`UPDATE settings SET ${column} = $1`, [newFile]);
    // Logged, because a changed KHQR picture could send money to another person.
    if (kind === 'khqr') await addToLog(db, user, 'khqr_changed', { removed: !newFile });
    return old.file;
  });
  await deleteImage(oldFile);
  return { url: imageUrl(newFile) };
}

// Older versions saved the KHQR picture without white around the code. This makes
// that picture again, once, when the app starts. The code itself stays the same.
// The old file stays in the uploads folder, in case somebody needs it.
export async function repairKhqrPicture(pool) {
  const { rows: [{ file }] } = await pool.query('SELECT khqr_file AS file FROM settings');
  if (!file || file.startsWith(whiteKhqr)) return;
  try {
    const newFile = await saveImage(await readImage(file), 'khqr');
    await pool.query('UPDATE settings SET khqr_file = $1 WHERE khqr_file = $2', [newFile, file]);
    console.log('The KHQR picture now has white around the code.');
  } catch (error) {
    // The cafe must still open. The owner can upload the picture again.
    console.error('Could not make the KHQR picture again:', error.message);
  }
}

// Picks black or white text, whichever is easier to read on the cafe's color.
export function textColorOn(hexColor) {
  const [r, g, b] = [1, 3, 5]
    .map((start) => parseInt(hexColor.slice(start, start + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const brightness = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return brightness > 0.179 ? '#000000' : '#ffffff';
}
