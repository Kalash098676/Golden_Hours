// The servers that the browser tests start besides the demo: the complete program for real ambulances, with made-up data.

export const TRACKER_SECRET = 'made-up-secret-only-for-the-browser-test';
export const FLEETS = {
  send: { port: 4101, site: 'http://localhost:5175' }, // GoldenHour sends crews
  shadow: { port: 4102, site: 'http://localhost:5176' }, // it only watches
};
