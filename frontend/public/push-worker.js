/* global self */
// Shows a message when a new call comes in, also on a locked phone. The server sends no data with it, so nothing about
// the patient can be read on the lock screen. This file stores nothing and answers no requests.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  event.waitUntil(self.registration.showNotification('GoldenHour: new call', {
    body: 'Open and answer now. खोलें और अभी जवाब दें। ತೆರೆದು ಈಗಲೇ ಉತ್ತರಿಸಿ.',
    tag: 'call', renotify: true, requireInteraction: true, vibrate: [500, 200, 500, 200, 500], icon: '/icon-192.png',
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (page) await page.focus();
    else await self.clients.openWindow('/#/job');
  })());
});
