// The log of requests to signal controllers. Only ended ones, with every step. Deleted after 30 days, see db/connect.js.

import { DEFAULT_AREA } from '../../areas/geometry.js';

export const createPriorityRequestRepository = (db, areaId = DEFAULT_AREA) => ({
  async save({ id, ...request }) {
    await db.collection('priorityRequests').updateOne({ _id: id }, { $setOnInsert: { ...request, areaId, endedAt: new Date() } }, { upsert: true });
  },
});
