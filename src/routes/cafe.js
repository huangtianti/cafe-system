// Public details of the cafe. Every screen uses them, also before login.
import { Router } from 'express';
import { getSettings, textColorOn } from '../services/settings.js';

export function cafeRoutes(pool) {
  const router = Router();

  router.get('/api/cafe', async (req, res) => {
    const { nameEn, nameKm, exchangeRate, logoUrl } = await getSettings(pool);
    res.json({ nameEn, nameKm, exchangeRate, logoUrl });
  });

  // The cafe's color, as CSS. The other style files use var(--brand).
  router.get('/theme.css', async (req, res) => {
    const { brandColor } = await getSettings(pool);
    const onBrand = textColorOn(brandColor);
    // Colored words on a white page. A light color, such as yellow, would be hard to read.
    const brandText = onBrand === '#ffffff' ? brandColor : 'var(--ink)';
    res.set('Cache-Control', 'no-cache').type('css').send(
      `:root { --brand: ${brandColor}; --on-brand: ${onBrand}; --brand-text: ${brandText}; }\n`,
    );
  });

  return router;
}
