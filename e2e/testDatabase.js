export const TEST_DB = `goldenhour_e2e${process.env.E2E_SLOT ? `_${process.env.E2E_SLOT}` : ''}`;

const LOCAL = /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/;

/** The test empties its database first, so it accepts only one on this computer and without a login. */
export function requireTestDatabase(uri) {
  if (!LOCAL.test(uri)) throw new Error('E2E_MONGODB_URI must look like mongodb://127.0.0.1:27017. The browser test never uses another computer.');
  return uri;
}
