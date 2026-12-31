// Sends one test message to ALERT_WEBHOOK_URL, to see that alerts arrive.

import { createSender } from '../src/monitor.js';

const url = process.env.ALERT_WEBHOOK_URL?.trim();
if (!url) {
  console.error('ALERT_WEBHOOK_URL is empty. Set it in backend/.env first.');
  process.exit(1);
}
await createSender(url)('This is a test. Alerts arrive here.').then(
  () => console.log('Sent. Look at your chat.'),
  (error) => { console.error(`Not sent: ${error.message}`); process.exitCode = 1; },
);
