// Wakes the phone of a crew through the push service of its browser, also when the phone is locked. The message is EMPTY:
// Google, Mozilla, Apple or Microsoft learn that something was sent, but never a call, a place or a name. The text
// that the phone shows is in frontend/public/push-worker.js. Standards: RFC 8030 (push) and RFC 8292 (who sends it).

import { createECDH, createPrivateKey, randomBytes, sign } from 'node:crypto';

const CURVE = 'prime256v1';
const HOSTS = /^(fcm\.googleapis\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*notify\.windows\.com)$/;
const LIVES_SECONDS = 30; // later the call belongs to somebody else
const LOGIN_SECONDS = 3600;

/** The address comes from a browser, so the server calls only the known services. */
export function isPushAddress(text) {
  if (typeof text !== 'string' || text.length > 1000 || !URL.canParse(text)) return false;
  const { protocol, hostname, port, username, password } = new URL(text);
  return protocol === 'https:' && !port && !username && !password && HOSTS.test(hostname);
}

export const isPushKey = (text) => /^[\w-]{43}$/.test(text) && Buffer.from(text, 'base64url').some((byte) => byte !== 0);
export const newPushKey = () => randomBytes(32).toString('base64url');

function publicPoint(privateKey) {
  const curve = createECDH(CURVE);
  curve.setPrivateKey(Buffer.from(privateKey, 'base64url'));
  return curve.getPublicKey(); // 0x04, x, y
}
export const publicPushKey = (privateKey) => publicPoint(privateKey).toString('base64url');

/**
 * @param {string} options.privateKey  PUSH_PRIVATE_KEY
 * @param {string} options.site        an https address that says who sends it
 * @returns {(endpoint: string) => Promise<boolean>}  false: this phone does not want messages any more
 */
export function createPush({ privateKey, site, ask = fetch, now = Date.now }) {
  const point = publicPoint(privateKey);
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: privateKey, x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } });
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return async (endpoint) => {
    if (!isPushAddress(endpoint)) return false;
    const content = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode({ aud: new URL(endpoint).origin, exp: Math.floor(now() / 1000) + LOGIN_SECONDS, sub: site })}`;
    const signature = sign('sha256', Buffer.from(content), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    let response;
    try {
      response = await ask(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { TTL: String(LIVES_SECONDS), Urgency: 'high', Authorization: `vapid t=${content}.${signature}, k=${point.toString('base64url')}` },
      });
    } catch {
      throw new Error('the push service does not answer'); // without the address: whoever has it can send there
    }
    if (response.status === 404 || response.status === 410) return false;
    if (!response.ok) throw new Error(`the push service answered ${response.status}`);
    return true;
  };
}
