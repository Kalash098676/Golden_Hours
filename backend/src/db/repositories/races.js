// Database access for finished races and the analytics built from saved data.

export function createRaceRepository(db) {
  const collection = db.collection('races');
  const toPublic = ({ _id, ...rest }) => ({ id: _id, ...rest });
  return {
    async save({ id, ...race }) {
      await collection.updateOne(
        { _id: id },
        { $set: race, $setOnInsert: { createdAt: new Date() } },
        { upsert: true },
      );
    },
    async findById(id) {
      const document = await collection.findOne({ _id: id });
      return document && toPublic(document);
    },
    async listRecent(limit) {
      return (await collection.find().sort({ createdAt: -1 }).limit(limit).toArray()).map(toPublic);
    },
  };
}

export function createAnalyticsRepository(db) {
  return {
    /** The database does the averaging, so we never load every trip into Node. */
    async tripSummary() {
      const [result] = await db.collection('emergencies').aggregate([
        { $match: { status: 'COMPLETED' } },
        {
          $facet: {
            totals: [{
              $group: {
                _id: null,
                trips: { $sum: 1 },
                averageResponseSeconds: { $avg: { $subtract: ['$times.atPatient', '$times.created'] } },
                averageTotalSeconds: { $avg: { $subtract: ['$times.atHospital', '$times.created'] } },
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

    async raceSummary() {
      const [result] = await db.collection('races').aggregate([
        { $group: { _id: null, races: { $sum: 1 }, averageSavedSeconds: { $avg: '$savedSeconds' } } },
        { $project: { _id: 0 } },
      ]).toArray();
      return result ?? { races: 0, averageSavedSeconds: null };
    },

    latestModel: () =>
      db.collection('modelMetrics').find({}, { projection: { _id: 0 } }).sort({ loadedAt: -1 }).limit(1).next(),
  };
}
