// Reads a backup into a NEW, empty database. It never changes the database that is in use.
//   npm run restore -- <file> <name of the new database>
// Afterwards, set MONGODB_DB to the new name and restart the server.

import { readFile } from 'node:fs/promises';
import { readConfig } from '../src/config.js';
import { restoreBackup } from '../src/db/backup.js';
import { connectDb, ensureIndexes } from '../src/db/connect.js';

const [path, name] = process.argv.slice(2);
let client;
try {
  if (!path || !/^[\w-]{1,38}$/.test(name ?? '')) throw new Error('Run: npm run restore -- <file> <name of a new database>');
  const config = readConfig();
  if (name === config.mongoDb) throw new Error(`"${name}" is the database in use. Choose a new name.`);
  const file = await readFile(path);
  const connection = await connectDb({ ...config, mongoDb: name });
  client = connection.client;
  const counts = await restoreBackup(connection.db, file, process.env.BACKUP_PASSWORD?.trim() ?? '');
  await ensureIndexes(connection.db);
  console.log(`Restored into "${name}": ${Object.entries(counts).map(([collection, count]) => `${collection}: ${count}`).join(', ')}`);
  console.log(`Now set MONGODB_DB=${name} and restart the server.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client?.close();
}
