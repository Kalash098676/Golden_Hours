// For an admin who has lost the phone with the codes. Run on a computer that
// has backend/.env: npm run reset:two-factor -- <username>
// The password stays. Restart the server afterwards, so that open logins end too.

import { readConfig } from '../src/config.js';
import { connectDb } from '../src/db/connect.js';
import { createUserRepository } from '../src/db/repositories/users.js';

const username = process.argv[2]?.trim().toLowerCase();
let client;
try {
  if (!username) throw new Error('Which user? Run: npm run reset:two-factor -- <username>');
  const connection = await connectDb(readConfig());
  client = connection.client;
  const users = createUserRepository(connection.db);
  const user = await users.findByUsername(username);
  if (!user) throw new Error(`There is no user "${username}"`);
  await users.setTwoFactor(user.id, null);
  console.log(`${username} can log in with the password alone, or sets up a new app. Restart the server now.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client?.close();
}
