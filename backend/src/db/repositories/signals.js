// Database access for signal settings and the log of signal decisions. Two areas that overlap can hold the same junction.

import { DEFAULT_AREA } from '../../areas/geometry.js';

export function createSignalRepository(db, areaId = DEFAULT_AREA) {
  const collection = db.collection('signals');
  return {
    list: () => collection.find({ areaId }, { projection: { _id: 0 } }).sort({ name: 1 }).toArray(),

    /** Adds missing signals and resets existing ones to the seeded timings. */
    async upsertMany(signals) {
      await collection.bulkWrite(
        signals.map((signal) => ({
          updateOne: { filter: { areaId, junctionId: signal.junctionId }, update: { $set: { ...signal, areaId } }, upsert: true },
        })),
      );
    },

    /** Returns the updated signal, or null if there is no such junction. */
    setTimings: (junctionId, timings) =>
      collection.findOneAndUpdate(
        { areaId, junctionId },
        { $set: { timings } },
        { returnDocument: 'after', projection: { _id: 0 } },
      ),
  };
}

export function createDecisionRepository(db, runId, areaId = DEFAULT_AREA) {
  const collection = db.collection('signalDecisions');
  return {
    /** The id includes the run, so a repeated save cannot create a copy. */
    async save({ id, ...decision }) {
      await collection.updateOne(
        { _id: `${runId}:${id}` },
        { $set: { ...decision, decisionId: id, runId, areaId }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true },
      );
    },

    /** Newest first, from this server run only. */
    async listRecent(limit) {
      const documents = await collection.find({ runId, areaId }).sort({ simTime: -1 }).limit(limit).toArray();
      return documents.map(({ _id, decisionId, ...rest }) => ({ id: decisionId, ...rest }));
    },
  };
}
