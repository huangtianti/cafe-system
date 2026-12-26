// The cafe's own details: name, color and exchange rate.

export async function getSettings(pool) {
  const { rows } = await pool.query(
    `SELECT cafe_name_en AS "nameEn", cafe_name_km AS "nameKm",
            brand_color AS "brandColor", exchange_rate AS "exchangeRate"
     FROM settings`,
  );
  return rows[0];
}

// Picks black or white text, whichever is easier to read on the cafe's color.
export function textColorOn(hexColor) {
  const [r, g, b] = [1, 3, 5]
    .map((start) => parseInt(hexColor.slice(start, start + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const brightness = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return brightness > 0.179 ? '#000000' : '#ffffff';
}
