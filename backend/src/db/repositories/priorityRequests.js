// The log of requests to signal controllers. Only ended ones, with every step. Deleted after 30 days, see db/connect.js.

export const createPriorityRequestRepository = (db) => ({
  async save({ id, ...request }) {
    await db.collection('priorityRequests').updateOne({ _id: id }, { $setOnInsert: { ...request, endedAt: new Date() } }, { upsert: true });
  },
});
