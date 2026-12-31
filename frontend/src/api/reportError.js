// Tells the server about errors on this page, so that someone can fix them.

import { apiUrl } from './server.js';

const MAX_REPORTS = 5; // per visit, because a broken page can fail many times a second
const sent = new Set();

/** Only the first part of the address: what follows can be the secret code of a link. */
export const pageName = (hash) => hash.replace(/^#\/?/, '').split('/')[0] || 'home';

export function reportError(error) {
  const message = String(error?.message ?? error ?? '');
  if (!message || message === 'Script error.' || message.startsWith('ResizeObserver loop')) return;
  if (sent.has(message) || sent.size >= MAX_REPORTS) return;
  sent.add(message);
  const source = String(error?.stack ?? '').split('\n').find((line) => /\.jsx?/.test(line))?.trim().replace(/\?[^:)]*/g, '').replace(/#[^:)]*/g, '') ?? '';
  fetch(apiUrl('/client-errors'), {
    method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: message.slice(0, 300), page: pageName(window.location.hash), source: source.slice(0, 200) }),
  }).catch(() => {}); // the server may be the problem
}

export function watchErrors() {
  window.addEventListener('error', ({ error, message }) => reportError(error ?? message));
  window.addEventListener('unhandledrejection', ({ reason }) => reportError(reason));
}
