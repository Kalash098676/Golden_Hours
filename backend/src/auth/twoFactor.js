// The second step of a login: a code of 6 digits from an app such as Google
// Authenticator or Aegis. Phone and server share a secret, and both work out
// the same code from it every 30 seconds (RFC 6238, "TOTP").

import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

const STEP_MS = 30_000;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; // base32, which these apps expect

/** 160 random bits, as the standard recommends. */
export const newSecret = () => Array.from(randomBytes(32), (byte) => ALPHABET[byte % 32]).join('');

function fromBase32(text) {
  const bits = Array.from(text, (letter) => ALPHABET.indexOf(letter).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
}

/** The code of one time step. */
export function codeAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const number = hash.readUInt32BE(hash.at(-1) & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, '0');
}

/** The time step of a code, or null if it is wrong. One step earlier or later is fine, because clocks differ. */
export function findStep(secret, code, now = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / STEP_MS);
  return [current, current - 1, current + 1].find((step) => timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code))) ?? null;
}

/** Opens the app when it is tapped on the phone. */
export const setupLink = (username, secret) => `otpauth://totp/GoldenHour:${encodeURIComponent(username)}?secret=${secret}&issuer=GoldenHour`;

/** Encrypts the secrets for the database, so that a stolen copy of it gives nobody the codes. */
export function createVault(serverSecret) {
  const key = Buffer.from(hkdfSync('sha256', serverSecret, '', 'goldenhour two-factor', 32));
  return {
    seal(text) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const sealed = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return [iv, cipher.getAuthTag(), sealed].map((part) => part.toString('base64url')).join('.');
    },
    /** Throws if the server secret has changed since then. */
    open(text) {
      const [iv, tag, sealed] = text.split('.').map((part) => Buffer.from(part, 'base64url'));
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(sealed), decipher.final()]).toString('utf8');
    },
  };
}
