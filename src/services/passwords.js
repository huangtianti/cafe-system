// Turns passwords into hashes. The real password is never saved.
import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const cost = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 200;

// The result looks like "salt:hash". The random salt makes two equal
// passwords look different in the database.
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64, cost);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function checkPassword(password, savedHash) {
  const [salt, hash] = savedHash.split(':').map((part) => Buffer.from(part, 'hex'));
  const attempt = await scryptAsync(password, salt, 64, cost);
  return timingSafeEqual(attempt, hash);
}

// Makes a password that is easy to read aloud: no 0/o or 1/l/i.
export function makeRandomPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const group = () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join('');
  return [group(), group(), group(), group()].join('-');
}
