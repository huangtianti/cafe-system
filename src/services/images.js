// Saves uploaded pictures. Every picture is made again as a new, small file,
// so the menu loads fast and nothing hidden in the original file is kept.
import { randomUUID } from 'node:crypto';
import { mkdir, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { UserError } from './checks.js';

export const uploadsFolder = process.env.UPLOADS_FOLDER
  ?? fileURLToPath(new URL('../../uploads', import.meta.url));

// Use little memory: the server may be small.
sharp.concurrency(1);
sharp.cache(false);

const shapes = {
  photo: (image) => image.resize(800, 600, { fit: 'cover' }).webp({ quality: 78 }),
  logo: (image) => image.resize(400, 400, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }),
  // A KHQR code must stay sharp and complete, or bank apps cannot read it.
  // Customers save it on their phones, and every phone can open a PNG.
  khqr: (image) => image.resize(1000, 1400, { fit: 'inside', withoutEnlargement: true }).png(),
};

// Returns the name of the new file.
export async function saveImage(data, shape) {
  if (!Buffer.isBuffer(data) || data.length === 0) throw new UserError(400, 'bad_picture');
  await mkdir(uploadsFolder, { recursive: true });
  const fileName = `${randomUUID()}.${shape === 'khqr' ? 'png' : 'webp'}`;
  try {
    const image = sharp(data, { limitInputPixels: 60_000_000 }).autoOrient();
    const { format } = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(format)) throw new Error(`Format ${format} is not allowed`);
    await shapes[shape](image).toFile(`${uploadsFolder}/${fileName}`);
  } catch (error) {
    await deleteImage(fileName);
    if (error.code) throw error; // A disk problem, not a problem with the picture.
    throw new UserError(400, 'bad_picture');
  }
  return fileName;
}

export async function deleteImage(fileName) {
  if (!fileName) return;
  await unlink(`${uploadsFolder}/${fileName}`).catch((error) => {
    if (error.code !== 'ENOENT') console.error('Could not delete a picture:', error.message);
  });
}

export const imageUrl = (fileName) => (fileName ? `/uploads/${fileName}` : null);
