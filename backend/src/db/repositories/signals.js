// Database access for signal settings and the log of signal decisions.

export function createSignalRepository(db) {
  const collection = db.collection('signals');
  return {
    list: () => collection.find({}, { projection: { _id: 0 } }).sort({ name: 1 }).toArray(),

    /** Adds missing signals and resets existing ones to the seeded timings. */
    async upsertMany(signals) {
      await collection.bulkWrite(
        signals.map((signal) => ({
          updateOne: { filter: { junctionId: signal.junctionId }, update: { $set: signal }, upsert: true },
        })),
      );
    },

    /** Returns the updated signal, or null if there is no such junction. */
    setTimings: (junctionId, timings) =>
      collection.findOneAndUpdate(
        { junctionId },
        { $set: { timings } },
        { returnDocument: 'after', projection: { _id: 0 } },
      ),
  };
}

export function createDecisionRepository(db, runId) {
  const collection = db.collection('signalDecisions');
  return {
    /** The id includes the run, so a repeated save cannot create a copy. */
    async save({ id, ...decision }) {
      await collection.updateOne(
        { _id: `${runId}:${id}` },
        { $set: { ...decision, decisionId: id, runId }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true },
      );
    },

    /** Newest first, from this server run only. */
    async listRecent(limit) {
      const documents = await collection.find({ runId }).sort({ simTime: -1 }).limit(limit).toArray();
      return documents.map(({ _id, decisionId, ...rest }) => ({ id: decisionId, ...rest }));
    },
  };
}
