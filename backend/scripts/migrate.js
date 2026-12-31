// Changes saved data for a new version of the program. Without --yes it only
// says what it would do. Make a backup first, because there is no way back.

import { readConfig } from '../src/config.js';
import { connectDb } from '../src/db/connect.js';
import { MARK, pendingMigrations } from '../src/db/databaseKind.js';

let client;
try {
  const connection = await connectDb(readConfig());
  client = connection.client;
  const meta = connection.db.collection('meta');
  const marker = await meta.findOne(MARK);
  if (!marker) throw new Error('This database has no version yet. Start the server once, it adds one.');
  const pending = pendingMigrations(marker.version);
  if (pending.length === 0) console.log(`Nothing to do. The database "${connection.db.databaseName}" has version ${marker.version}.`);
  for (const { version, name, up } of pending) {
    if (!process.argv.includes('--yes')) {
      console.log(`Would change "${connection.db.databaseName}" to version ${version}: ${name}`);
      continue;
    }
    await up(connection.db);
    await meta.updateOne(MARK, { $set: { version } });
    console.log(`Version ${version}: ${name}`);
  }
  if (pending.length > 0 && !process.argv.includes('--yes')) console.log('Make a backup, stop the server, then run: npm run migrate -- --yes');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client?.close();
}
