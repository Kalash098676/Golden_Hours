// All database access for emergencies.

import { ObjectId } from 'mongodb';

const UNFINISHED = ['WAITING', 'TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL'];

export function createEmergencyRepository(db) {
  const collection = db.collection('emergencies');
  const toPublic = ({ _id, ...rest }) => ({ id: String(_id), ...rest });

  return {
    newId: () => String(new ObjectId()),

    /** Saves the whole emergency. Saving the same one twice does no harm. */
    async save({ id, ...fields }, runId) {
      await collection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { ...fields, runId }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true },
      );
    },

    /** Newest first. Leaves out the long lists of road ids. */
    async listRecent({ limit, status }) {
      const documents = await collection
        .find(status ? { status } : {}, { projection: { 'routes.edgeIds': 0 } })
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray();
      return documents.map(toPublic);
    },

    /** Trips to a hospital or by its ambulances on which a driver set the severity. Newest first. */
    async listAssessed({ hospitalId, ambulanceIds, since, limit }) {
      const documents = await collection
        .find(
          { $or: [{ hospitalId }, { ambulanceId: { $in: ambulanceIds } }], createdAt: { $gte: since }, 'severityLog.0': { $exists: true } },
          { projection: { type: 1, ambulanceId: 1, severityLog: 1 } },
        )
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray();
      return documents.map(toPublic);
    },

    /** Patients who reached this hospital. Newest first. */
    async listArrived({ hospitalId, since, limit }) {
      const documents = await collection
        .find({ hospitalId, status: 'COMPLETED', createdAt: { $gte: since } }, { projection: { type: 1, severity: 1, ambulanceId: 1, times: 1, createdAt: 1 } })
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray();
      return documents.map(toPublic);
    },

    /** Only the severity logs of patients whose severity was set by one of these drivers since then. */
    async listLogsBy({ usernames, since }) {
      const documents = await collection
        .find({ severityLog: { $elemMatch: { by: { $in: usernames }, at: { $gte: since.toISOString() } } } }, { projection: { severityLog: 1 } })
        .toArray();
      return documents.map(toPublic);
    },

    async findById(id) {
      const document = await collection.findOne({ _id: new ObjectId(id) });
      return document && toPublic(document);
    },

    /** Live trips exist only in memory, so a restart ends them. */
    async interruptUnfinished() {
      const result = await collection.updateMany(
        { status: { $in: UNFINISHED } },
        { $set: { status: 'INTERRUPTED' } },
      );
      return result.modifiedCount;
    },
  };
}
