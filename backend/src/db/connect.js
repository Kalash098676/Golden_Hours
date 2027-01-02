import { MongoClient } from 'mongodb';
import { KEEP_DAYS } from './repositories/audit.js';

/** [collection, field]. Before there were areas, each field was unique alone, see MIGRATIONS in databaseKind.js. */
export const UNIQUE_IN_AREA = [['ambulances', 'code'], ['hospitals', 'name'], ['signals', 'junctionId']];

/** Connects and checks that the database answers, or throws within 8 seconds. */
export async function connectDb({ mongoUri, mongoDb }) {
  const client = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 8000 });
  try {
    const db = client.db(mongoDb);
    await db.command({ ping: 1 });
    return { client, db };
  } catch (error) {
    await client.close();
    throw new Error(
      `Could not connect to MongoDB: ${error.message}\n` +
        'Check MONGODB_URI. On Atlas, also check that Network Access allows your IP address.',
      { cause: error },
    );
  }
}

/** Safe to run on every start: MongoDB ignores indexes that already exist. */
export async function ensureIndexes(db) {
  await Promise.all([
    db.collection('users').createIndex({ username: 1 }, { unique: true }),
    db.collection('auditLog').createIndex({ at: 1 }, { expireAfterSeconds: KEEP_DAYS * 24 * 3600 }),
    db.collection('priorityRequests').createIndex({ endedAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 }),
    db.collection('missedCalls').createIndex({ at: 1 }),
    db.collection('pushSubscriptions').createIndex({ ambulanceId: 1, at: -1 }),
    db.collection('endedLogins').createIndex({ until: 1 }, { expireAfterSeconds: 0 }),
    db.collection('registrations').createIndex({ codeHash: 1 }, { unique: true }),
    db.collection('registrations').createIndex({ status: 1, createdAt: 1 }),
    db.collection('races').createIndex({ areaId: 1, createdAt: -1 }),
    // Names and codes are unique in their area. Two areas that overlap hold the same junction of OpenStreetMap.
    ...UNIQUE_IN_AREA.map(([name, field]) => db.collection(name).createIndex({ areaId: 1, [field]: 1 }, { unique: true })),
    db.collection('hospitals').createIndex({ bookingCode: 1 }, { unique: true, partialFilterExpression: { bookingCode: { $exists: true } } }),
    db.collection('areas').createIndex({ status: 1, nextTryAt: 1 }),
    db.collection('auditLog').createIndex({ areaId: 1, _id: -1 }),
    db.collection('signalDecisions').createIndex({ junctionId: 1, createdAt: -1 }),
    db.collection('signalDecisions').createIndex({ runId: 1, simTime: -1 }),
    db.collection('congestionEvents').createIndex({ runId: 1, startsAt: 1 }),
    db.collection('segmentPredictions').createIndex({ modelVersion: 1, edgeId: 1 }, { unique: true }),
    db.collection('modelMetrics').createIndex({ modelVersion: 1 }, { unique: true }),
    db.collection('emergencies').createIndex({ areaId: 1, status: 1, severity: 1, createdAt: 1 }),
    db.collection('emergencies').createIndex({ ambulanceId: 1, createdAt: -1 }),
    db.collection('emergencies').createIndex({ hospitalId: 1, status: 1 }),
    db.collection('emergencies').createIndex({ areaId: 1, createdAt: -1 }),
    db.collection('emergencies').createIndex({ requestKey: 1 }, { sparse: true }),
    db.collection('emergencies').createIndex({ 'severityLog.by': 1 }),
  ]);
}
