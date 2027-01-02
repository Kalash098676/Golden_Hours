// Database access for traffic predictions and injected congestion.

import { DEFAULT_AREA } from '../../areas/geometry.js';

const BATCH_SIZE = 1000;

export function createPredictionRepository(db) {
  const segments = db.collection('segmentPredictions');
  const metrics = db.collection('modelMetrics');
  return {
    /** Metrics are written last, so a half-finished load is never used as the latest. */
    async save({ modelVersion, segments: rows, ...details }) {
      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        await segments.bulkWrite(
          rows.slice(i, i + BATCH_SIZE).map(({ edgeId, weekday, weekend }) => ({
            updateOne: {
              filter: { modelVersion, edgeId },
              update: { $set: { weekday, weekend } },
              upsert: true,
            },
          })),
          { ordered: false },
        );
      }
      await metrics.updateOne({ modelVersion }, { $set: { ...details, loadedAt: new Date() } }, { upsert: true });
    },

    /** Edge id -> { weekday, weekend }. Empty if nothing has been loaded. */
    async loadLatest() {
      const latest = await metrics.find().sort({ loadedAt: -1 }).limit(1).next();
      if (!latest) return new Map();
      const rows = await segments
        .find({ modelVersion: latest.modelVersion }, { projection: { _id: 0, modelVersion: 0 } })
        .batchSize(BATCH_SIZE)
        .toArray();
      return new Map(rows.map(({ edgeId, ...hours }) => [edgeId, hours]));
    },
  };
}

export function createCongestionRepository(db, runId, areaId = DEFAULT_AREA) {
  const collection = db.collection('congestionEvents');
  return {
    async save({ id, ...congestion }) {
      await collection.updateOne(
        { _id: id },
        { $set: { ...congestion, runId, areaId }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true },
      );
    },
  };
}
