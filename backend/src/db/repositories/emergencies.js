// All database access for emergencies.

import { ObjectId } from 'mongodb';
import { DEFAULT_AREA } from '../../areas/geometry.js';
import { ReplacedError } from '../errors.js';
import { forgetBooking, withoutPatient } from '../../core/patientData.js';

const UNFINISHED = ['WAITING', 'TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL'];

const DUPLICATE_KEY = 11000;
export { ReplacedError };

/** The areas with a call that is still open. They have to run, also if nobody looks at them. */
export const listBusyAreas = (db) => db.collection('emergencies').distinct('areaId', { status: { $in: UNFINISHED } });

/**
 * The calls of one area. Those of another one do not exist here, also if somebody knows their id.
 * @param {number} [term]  only with a standby server, see lease.js
 */
export function createEmergencyRepository(db, term = null, areaId = DEFAULT_AREA) {
  const OLDER = { $or: [{ term: { $exists: false } }, { term: { $lt: term } }] };
  const NOT_NEWER = { $or: [{ term: { $exists: false } }, { term: { $lte: term } }] };
  const collection = db.collection('emergencies');
  const toPublic = ({ _id, ...rest }) => ({ id: String(_id), ...rest });

  // Only closed calls of real patients. Simulated ones and open ones are never touched.
  const ERASABLE = { areaId, realTime: true, status: { $nin: UNFINISHED } };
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
      try {
        await collection.updateOne(
          { _id: new ObjectId(id), areaId, ...(term !== null && NOT_NEWER) },
          { $set: { ...fields, areaId, runId, ...(term !== null && { term }) }, $setOnInsert: { createdAt } },
          { upsert: true },
        );
      } catch (error) {
        // The call exists with a newer term, so the update did not find it and tried to add it again.
        if (term !== null && error.code === DUPLICATE_KEY) throw new ReplacedError('another server leads now');
        throw error;
      }
    },

    /**
     * Newest first. Leaves out the long lists of road ids.
     * @param {{ hospitalId: string, ambulanceIds: string[] }} [query.scope]  only the calls of one hospital
     */
    async listRecent({ limit, status, scope }) {
      const documents = await collection
        .find({
          areaId,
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
          { areaId, $or: [{ hospitalId }, { ambulanceId: { $in: ambulanceIds } }], createdAt: { $gte: since }, 'severityLog.0': { $exists: true } },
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
        .find({ areaId, hospitalId, status: 'COMPLETED', createdAt: { $gte: since } }, { projection: { type: 1, severity: 1, ambulanceId: 1, times: 1, createdAt: 1 } })
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray();
      return documents.map(toPublic);
    },

    /** Only the severity logs of patients whose severity was set by one of these drivers since then. */
    async listLogsBy({ usernames, since }) {
      const documents = await collection
        .find({ areaId, severityLog: { $elemMatch: { by: { $in: usernames }, at: { $gte: since.toISOString() } } } }, { projection: { severityLog: 1 } })
        .toArray();
      return documents.map(toPublic);
    },

    async findById(id) {
      const document = await collection.findOne({ _id: new ObjectId(id), areaId });
      return document && toPublic(document);
    },

    /** The call that this request has already made, open or closed. */
    async findByRequestKey(requestKey) {
      const document = await collection.findOne({ areaId, requestKey });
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

    /**
     * Open calls that an older leader saved. From now on it can no longer change them. After the start this also finds
     * a call that the old leader was just saving when this server took over.
     */
    async takeOverOpen() {
      const old = await collection.find({ areaId, status: { $in: UNFINISHED }, ...OLDER }, { projection: { runId: 0, createdAt: 0, term: 0 } }).toArray();
      if (old.length > 0) await collection.updateMany({ _id: { $in: old.map(({ _id }) => _id) }, ...OLDER }, { $set: { term } });
      return old.map(toPublic);
    },

    /** For a restart: every open call, and those with these ids, whatever became of them. */
    async listForRestore(ids) {
      const documents = await collection
        .find({ areaId, $or: [{ status: { $in: UNFINISHED } }, { _id: { $in: ids.map((id) => new ObjectId(id)) } }] }, { projection: { runId: 0, createdAt: 0, term: 0 } })
        .toArray();
      return documents.map(toPublic);
    },

    /** Ends the open calls that a restart could not continue. @param {string[]} restored  ids that go on */
    async interruptUnfinished(restored = []) {
      const result = await collection.updateMany(
        { areaId, status: { $in: UNFINISHED }, _id: { $nin: restored.map((id) => new ObjectId(id)) } },
        { $set: { status: 'INTERRUPTED' } },
      );
      for (const call of await collection.find({ areaId, status: { $nin: UNFINISHED }, 'booking.phone': { $exists: true } }).toArray()) {
        const { _id, ...rest } = forgetBooking(call);
        await collection.updateOne({ _id }, { $set: rest });
      }
      return result.modifiedCount;
    },
  };
}
