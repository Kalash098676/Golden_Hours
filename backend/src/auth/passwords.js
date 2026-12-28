// Passwords are never stored. We store a salted scrypt hash, which is slow on
// purpose, so that guessing from a stolen database is expensive.

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const KEY_BYTES = 64;

/** @returns {Promise<string>} "salt:hash", both in hex */
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex'); // makes equal passwords look different
  const key = await scryptAsync(password, salt, KEY_BYTES);
  return `${salt}:${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const key = await scryptAsync(password, salt, KEY_BYTES);
  // Always takes the same time, so timing reveals nothing about the hash.
  return timingSafeEqual(key, Buffer.from(hash, 'hex'));
}
