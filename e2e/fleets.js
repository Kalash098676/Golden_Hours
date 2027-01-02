// The servers that the browser tests start besides the demo: the complete program for real ambulances, with made-up data.

export const TRACKER_SECRET = 'made-up-secret-only-for-the-browser-test';
const SLOT = Number(process.env.E2E_SLOT ?? 0); // see playwright.config.js
export const FLEETS = {
  send: { port: 4101 + SLOT, site: `http://localhost:${5175 + SLOT}` }, // GoldenHour sends crews
  shadow: { port: 4102 + SLOT, site: `http://localhost:${5176 + SLOT}` }, // it only watches
};
