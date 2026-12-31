// All database access for emergencies.

import { ObjectId } from 'mongodb';
import { withoutPatient } from '../../core/patientData.js';

const UNFINISHED = ['WAITING', 'TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL'];

export function createEmergencyRepository(db) {
  const collection = db.collection('emergencies');
  const toPublic = ({ _id, ...rest }) => ({ id: String(_id), ...rest });

  // Only closed calls of real patients. Simulated ones and open ones are never touched.
  const ERASABLE = { realTime: true, status: { $nin: UNFINISHED } };
  const erase = (documents) => collection.bulkWrite(documents.map((document) => {
    const { set, unset } = withoutPatient(document);
    return { updateOne: { filter: { _id: document._id }, update: { $set: set, $unset: Object.fromEntries(unset.map((field) => [field, ''])) } } };
  }));

  return {
    newId: () => String(new ObjectId()),

    /**
     * Saves the whole emergency. Saving the same one twice does no harm. A real call gets the date on which it came in,
     * also when the database was down then. Simulated seconds are no date, so those calls get the moment of the first save.
     */
    async save({ id, ...fields }, runId) {
      const createdAt = fields.realTime && !fields.timesEstimated ? new Date(fields.times.created * 1000) : new Date();
      await collection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { ...fields, runId }, $setOnInsert: { createdAt } },
        { upsert: true },
      );
    },

    /**
     * Newest first. Leaves out the long lists of road ids.
     * @param {{ hospitalId: string, ambulanceIds: string[] }} [query.scope]  only the calls of one hospital
     */
    async listRecent({ limit, status, scope }) {
      const documents = await collection
        .find({
          ...(status && { status }),
          ...(scope && { $or: [{ forHospital: scope.hospitalId }, { ambulanceId: { $in: scope.ambulanceIds } }] }),
        }, { projection: { 'routes.edgeIds': 0 } })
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

    /** The call that this request has already made, open or closed. */
    async findByRequestKey(requestKey) {
      const document = await collection.findOne({ requestKey });
      return document && toPublic(document);
    },

    /** Deletes the exact places of patients from calls before this moment. Returns how many. */
    async erasePatients({ before }) {
      const documents = await collection.find({ ...ERASABLE, createdAt: { $lt: before }, patientErasedAt: { $exists: false } }).limit(500).toArray();
      if (documents.length > 0) await erase(documents);
      return documents.length;
    },

    /** The same for one call. False if there is no such closed call. */
    async erasePatient(id) {
      const document = await collection.findOne({ ...ERASABLE, _id: new ObjectId(id) });
      if (document) await erase([document]);
      return document !== null;
    },

    /** For a restart: every open call, and those with these ids, whatever became of them. */
    async listForRestore(ids) {
      const documents = await collection
        .find({ $or: [{ status: { $in: UNFINISHED } }, { _id: { $in: ids.map((id) => new ObjectId(id)) } }] }, { projection: { runId: 0, createdAt: 0 } })
        .toArray();
      return documents.map(toPublic);
    },

    /** Ends the open calls that a restart could not continue. @param {string[]} restored  ids that go on */
    async interruptUnfinished(restored = []) {
      const result = await collection.updateMany(
        { status: { $in: UNFINISHED }, _id: { $nin: restored.map((id) => new ObjectId(id)) } },
        { $set: { status: 'INTERRUPTED' } },
      );
      return result.modifiedCount;
    },
  };
}
