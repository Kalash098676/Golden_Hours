// Saves the whole database in one encrypted file. It only reads the database, and notes the time of the backup there.
//   npm run backup                     makes a file in BACKUP_FOLDER and deletes own files older than BACKUP_KEEP_DAYS
//   npm run backup -- --check <file>   reads a file completely, without a database

import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { readConfig } from '../src/config.js';
import { backupName, makeBackup, oldBackups, readBackup } from '../src/db/backup.js';
import { connectDb } from '../src/db/connect.js';
import { noteBackup } from '../src/db/databaseKind.js';

const password = process.env.BACKUP_PASSWORD?.trim() ?? '';
const show = (counts) => Object.entries(counts).map(([name, count]) => `${name}: ${count}`).join(', ');
let client;
try {
  const checkAt = process.argv.indexOf('--check');
  if (checkAt > 0) {
    const { counts, madeAt, database } = readBackup(await readFile(process.argv[checkAt + 1]), password);
    console.log(`The file is complete. Database "${database}", ${madeAt}. ${show(counts)}`);
  } else {
    const keepDays = Number(process.env.BACKUP_KEEP_DAYS?.trim() || 30);
    if (!Number.isInteger(keepDays) || keepDays < 1) throw new Error('BACKUP_KEEP_DAYS must be a whole number from 1');
    const folder = resolve(process.env.BACKUP_FOLDER?.trim() || 'backups');
    const connection = await connectDb(readConfig());
    client = connection.client;
    const file = await makeBackup(connection.db, password);
    const { counts } = readBackup(file, password); // a file that cannot be read is no backup
    await mkdir(folder, { recursive: true });
    const path = join(folder, backupName());
    await writeFile(`${path}.part`, file); // so that a cut file never looks like a finished one
    await rename(`${path}.part`, path);
    await noteBackup(connection.db);
    console.log(`Saved ${path} (${(file.length / 1e6).toFixed(1)} MB). ${show(counts)}`);
    for (const name of oldBackups(await readdir(folder), keepDays)) {
      await unlink(join(folder, name));
      console.log(`Deleted ${name}, older than ${keepDays} days.`);
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client?.close();
}
