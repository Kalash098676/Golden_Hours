// Database access for finished races and the analytics built from saved data, each for one area.

import { DEFAULT_AREA } from '../../areas/geometry.js';

export function createRaceRepository(db, areaId = DEFAULT_AREA) {
  const collection = db.collection('races');
  const toPublic = ({ _id, ...rest }) => ({ id: _id, ...rest });
  return {
    async save({ id, ...race }) {
      await collection.updateOne(
        { _id: id },
        { $set: { ...race, areaId }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true },
      );
    },
    async findById(id) {
      const document = await collection.findOne({ _id: id, areaId });
      return document && toPublic(document);
    },
    async listRecent(limit) {
      return (await collection.find({ areaId }).sort({ createdAt: -1 }).limit(limit).toArray()).map(toPublic);
    },
  };
}

// A patient whom a driver finds has no call to wait for, so these trips would make the averages look too good.
// A trip that the simulator finished for a failed phone was not measured at all.
const averageSinceCall = (time) => (
  { $avg: { $cond: [{ $or: ['$foundByDriver', '$finishedBySimulator', '$timesEstimated'] }, null, { $subtract: [time, '$times.created'] }] } } // null is not counted
);

export function createAnalyticsRepository(db, areaId = DEFAULT_AREA) {
  return {
    /** The database does the averaging, so we never load every trip into Node. */
    async tripSummary() {
      const [result] = await db.collection('emergencies').aggregate([
        { $match: { areaId, status: 'COMPLETED' } },
        {
          $facet: {
            totals: [{
              $group: {
                _id: null,
                trips: { $sum: 1 },
                averageResponseSeconds: averageSinceCall('$times.atPatient'),
                averageTotalSeconds: averageSinceCall('$times.atHospital'),
              },
            }],
            perHospital: [
              { $group: { _id: { $ifNull: ['$hospitalName', 'Unknown'] }, trips: { $sum: 1 } } },
              { $sort: { trips: -1, _id: 1 } },
              { $project: { _id: 0, hospital: '$_id', trips: 1 } },
            ],
          },
        },
      ]).toArray();
      const { _id, ...totals } = result.totals[0] ?? { trips: 0, averageResponseSeconds: null, averageTotalSeconds: null };
      return { ...totals, perHospital: result.perHospital };
    },

    /** The trips saved from a time (null: from the beginning) until another one. Newest first. */
    listTrips: ({ from, to, limit }) => db.collection('emergencies')
      .find({ areaId, createdAt: { ...(from && { $gte: from }), $lt: to } }, {
        projection: { _id: 0, type: 1, severity: 1, status: 1, nodeId: 1, position: 1, times: 1, foundByDriver: 1, finishedBySimulator: 1, timesEstimated: 1, ambulanceId: 1, hospitalName: 1, runId: 1, createdAt: 1 },
      })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray(),

    /** The calls that were compared with a suggestion. No place and nothing about the patient. */
    listShadowCalls: ({ from, to, limit }) => db.collection('emergencies')
      .find({ areaId, createdAt: { ...(from && { $gte: from }), $lt: to }, suggestion: { $exists: true } }, {
        projection: { _id: 0, status: 1, severity: 1, times: 1, timesEstimated: 1, suggestion: 1, decision: 1, silences: 1, closed: 1, reassigned: 1, 'routes.leg': 1, 'routes.seconds': 1, 'routes.reroute': 1 },
      })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray(),

    /** How many emergencies ended in which way. */
    async emergencyCounts() {
      const groups = await db.collection('emergencies').aggregate([{ $match: { areaId } }, { $group: { _id: '$status', count: { $sum: 1 } } }]).toArray();
      const of = (status) => groups.find(({ _id }) => _id === status)?.count ?? 0;
      return {
        total: groups.reduce((sum, { count }) => sum + count, 0),
        completed: of('COMPLETED'), cancelled: of('CANCELLED'), interrupted: of('INTERRUPTED'),
      };
    },

    async raceSummary() {
      const [result] = await db.collection('races').aggregate([
        { $match: { areaId } },
        { $group: { _id: null, races: { $sum: 1 }, averageSavedSeconds: { $avg: '$savedSeconds' } } },
        { $project: { _id: 0 } },
      ]).toArray();
      return result ?? { races: 0, averageSavedSeconds: null };
    },

    /** The prediction was made for the roads of the built-in area only. */
    latestModel: async () => (areaId !== DEFAULT_AREA ? null :
      db.collection('modelMetrics').find({}, { projection: { _id: 0 } }).sort({ loadedAt: -1 }).limit(1).next()),
  };
}
