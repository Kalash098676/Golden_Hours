// The newest snapshot of each running area, so that a restart loses no call. There
// is one record for each. It belongs to the server that started last, and an older one
// that is still running can no longer overwrite it.

import { DEFAULT_AREA } from '../../areas/geometry.js';

export function createLiveStateRepository(db, owner, areaId = DEFAULT_AREA) {
  const ID = areaId === DEFAULT_AREA ? 'current' : areaId; // the name from before there were areas
  const collection = db.collection('liveState');
  let previous = null;
  return {
    /** Takes the record over. @returns {Promise<{ state: object, runId: string, realOnly: boolean, crashes: number } | null>} */
    async claim() {
      const document = await collection.findOneAndUpdate({ _id: ID }, { $set: { owner, areaId } }, { upsert: true, returnDocument: 'before' });
      previous = document?.owner ?? null;
      return document?.state ? { state: document.state, runId: document.runId, realOnly: document.realOnly === true, crashes: document.crashes ?? 0 } : null;
    },
    /** Gives the record back, when this server could not start because another one is running. */
    async release() {
      await collection.updateOne({ _id: ID, owner }, { $set: { owner: previous } });
    },
    /** @returns {Promise<boolean>}  false when another server has taken over */
    async save({ state, runId, realOnly, crashes = 0 }) {
      const { matchedCount } = await collection.updateOne({ _id: ID, owner }, { $set: { state, runId, realOnly, crashes, savedAt: new Date() } });
      return matchedCount === 1;
    },
  };
}
