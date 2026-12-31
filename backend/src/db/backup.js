// Makes and reads backups without any extra program. One file holds every
// collection, packed and encrypted, because it contains places of patients.

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { BSON } from 'mongodb';

const { EJSON } = BSON; // JSON that keeps dates and ids
const MAGIC = Buffer.from('GHBACKUP1');
const [SALT, IV, TAG] = [16, 12, 16];
const MIN_PASSWORD = 12;
const BATCH = 1000;

const keyOf = (password, salt) => scryptSync(password, salt, 32);

/**
 * The whole database is held in memory, which is fine up to some hundred MB. The collections are read one after the
 * other. A call that changes in the meantime is sorted out at the next start, like after a crash.
 * @returns {Promise<Buffer>}
 */
export async function makeBackup(db, password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) throw new Error(`BACKUP_PASSWORD needs at least ${MIN_PASSWORD} characters`);
  const names = (await db.listCollections().toArray()).filter(({ name, type }) => type === 'collection' && !name.startsWith('system.')).map(({ name }) => name).sort();
  const lines = [];
  const counts = {};
  for (const name of names) {
    for await (const document of db.collection(name).find()) {
      lines.push(EJSON.stringify({ name, document }, { relaxed: false }));
      counts[name] = (counts[name] ?? 0) + 1;
    }
  }
  lines.push(JSON.stringify({ end: true, counts, madeAt: new Date().toISOString(), database: db.databaseName }));
  const [salt, iv] = [randomBytes(SALT), randomBytes(IV)];
  const cipher = createCipheriv('aes-256-gcm', keyOf(password, salt), iv);
  const body = Buffer.concat([cipher.update(gzipSync(lines.join('\n'))), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

/** Checks every byte before anything is used. @returns {{ documents: Map<string, object[]>, counts: object, madeAt: string, database: string }} */
export function readBackup(file, password) {
  if (file.length < MAGIC.length + SALT + IV + TAG || !file.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('This is not a backup of GoldenHour');
  let at = MAGIC.length;
  const take = (length) => file.subarray(at, at += length);
  const [salt, iv, tag] = [take(SALT), take(IV), take(TAG)];
  const decipher = createDecipheriv('aes-256-gcm', keyOf(password, salt), iv);
  decipher.setAuthTag(tag);
  let text;
  try {
    text = gunzipSync(Buffer.concat([decipher.update(file.subarray(at)), decipher.final()])).toString('utf8');
  } catch {
    throw new Error('The password is wrong, or the file is damaged');
  }
  const lines = text.split('\n');
  const { counts, madeAt, database } = JSON.parse(lines.pop());
  const documents = new Map();
  for (const line of lines) {
    const { name, document } = EJSON.parse(line);
    if (!documents.has(name)) documents.set(name, []);
    documents.get(name).push(document);
  }
  return { documents, counts, madeAt, database };
}

/** Writes a backup into an EMPTY database, and counts afterwards. It never overwrites or deletes anything. */
export async function restoreBackup(db, file, password) {
  const { documents, counts } = readBackup(file, password);
  for (const { name } of await db.listCollections().toArray()) {
    if (await db.collection(name).countDocuments() > 0) throw new Error(`The database "${db.databaseName}" is not empty (${name}). Choose a new one.`);
  }
  for (const [name, list] of documents) {
    for (let i = 0; i < list.length; i += BATCH) await db.collection(name).insertMany(list.slice(i, i + BATCH));
  }
  for (const [name, count] of Object.entries(counts)) {
    const found = await db.collection(name).countDocuments();
    if (found !== count) throw new Error(`${name} has ${found} records instead of ${count}. Do not use this database.`);
  }
  return counts;
}

export const backupName = (now = new Date()) => `goldenhour-${now.toISOString().slice(0, 19).replaceAll(':', '-')}Z.backup`;

/** The files of this script that are older than so many days. Other files are never touched. */
export function oldBackups(names, days, now = new Date()) {
  return names.filter((name) => {
    const match = /^goldenhour-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)Z\.backup$/.exec(name);
    return match && now - new Date(`${match[1]}T${match[2]}:${match[3]}:${match[4]}Z`) > days * 86_400_000;
  });
}
