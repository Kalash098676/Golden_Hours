// A database belongs either to the demo or to real ambulances, and it knows
// which program version it fits. Both are checked before anything is written.

import { DEFAULT_AREA } from '../areas/geometry.js';
import { UNIQUE_IN_AREA } from './connect.js';

export const MARK = { _id: 'database' };

const WITH_AREA = ['ambulances', 'hospitals', 'signals', 'emergencies', 'signalDecisions', 'priorityRequests', 'congestionEvents', 'races', 'missedCalls', 'auditLog', 'liveState'];
const NO_AREA = { areaId: { $exists: false } };

/**
 * Everything that exists belongs to the area that was the only one. It deletes no record and changes no other field, and
 * running it twice does no harm.
 */
export async function giveAreas(db) {
  for (const name of WITH_AREA) await db.collection(name).updateMany(NO_AREA, { $set: { areaId: DEFAULT_AREA } });
  await db.collection('users').updateMany({ ...NO_AREA, role: { $ne: 'admin' } }, { $set: { areaId: DEFAULT_AREA } }); // an admin may see every area
  for (const [name, field] of UNIQUE_IN_AREA) {
    const collection = db.collection(name);
    await collection.createIndex({ areaId: 1, [field]: 1 }, { unique: true }); // before the old one goes
    const old = `${field}_1`;
    if (await collection.indexExists(old)) await collection.dropIndex(old);
  }
}

/**
 * Changes of saved data that a new program version needs, oldest first: { version, name, up(db) }.
 * They never run by themselves, see scripts/migrate.js. Make a backup first, because there is no way back.
 */
export const MIGRATIONS = [
  { version: 1, name: 'The first version with a number. Changes nothing.', async up() {} },
  { version: 2, name: 'Every record belongs to an area. What exists gets the built-in area, Indiranagar. Nothing is deleted.', up: giveAreas },
];

export const pendingMigrations = (version, list = MIGRATIONS) => list.filter((migration) => migration.version > version);
const newest = () => Math.max(...MIGRATIONS.map(({ version }) => version));

/** @returns {{ kind?: string, warn?: string, refuse?: string }} */
export function decideKind({ marker, simulatedCalls, realCalls, simulatedAmbulances }, realOnly) {
  const kind = realOnly ? 'real' : 'simulation';
  if (marker) {
    if (marker.kind === kind) return { kind };
    return { refuse: marker.kind === 'real' ? 'This database belongs to real ambulances. The demo must not use it.' : 'This database belongs to the demo. Real ambulances need their own one.' };
  }
  if (realOnly && (simulatedCalls > 0 || simulatedAmbulances > 0)) {
    return { refuse: 'This database holds simulated ambulances or calls. Real ambulances need an empty database of their own.' };
  }
  // The demo is never stopped here, because it ran for a long time before databases were marked.
  if (!realOnly && realCalls > 0) return { kind, warn: `This database of the demo also holds ${realCalls} real calls. Move them away.` };
  return { kind };
}

/** Checks the database, and marks it if it is new. Throws if this server must not use it. */
export async function claimDatabase(db, { realOnly }) {
  const meta = db.collection('meta');
  const calls = db.collection('emergencies');
  const marker = await meta.findOne(MARK);
  if (marker?.version > newest()) throw new Error('This database was changed by a newer version of GoldenHour. Start that version, or restore a backup from before the change.');
  const [simulatedCalls, realCalls, simulatedAmbulances] = marker ? [0, 0, 0] : await Promise.all([
    calls.countDocuments({ realTime: { $ne: true } }), calls.countDocuments({ realTime: true }), db.collection('ambulances').countDocuments({ active: true, duty: 'SIMULATED' }),
  ]);
  const { kind, warn, refuse } = decideKind({ marker, simulatedCalls, realCalls, simulatedAmbulances }, realOnly);
  if (refuse) throw new Error(refuse);
  if (warn) console.warn(warn);
  // A database that was filled before databases had a number.
  const isOld = !marker && (await db.collection('hospitals').countDocuments(NO_AREA)) > 0;
  const version = marker?.version ?? (isOld ? 1 : newest());
  if (!marker) await meta.updateOne(MARK, { $set: { kind, version } }, { upsert: true });
  const pending = pendingMigrations(version);
  if (pending.length > 0) throw new Error(`The database is older than this program. Make a backup, then run "npm run migrate". Open: ${pending.map(({ name }) => name).join(' ')}`);
  return kind;
}

const BACKUP = { _id: 'lastBackup' };

/** Written by scripts/backup.js once its file is complete, so that the server can say when a backup is missing. */
export const noteBackup = (db, at = new Date()) => db.collection('meta').updateOne(BACKUP, { $set: { at } }, { upsert: true });
/** @returns {Promise<Date | null>}  null: there was never one */
export const lastBackupAt = async (db) => (await db.collection('meta').findOne(BACKUP, { timeoutMS: 2000 }))?.at ?? null;
