// The phones that want to be woken for the calls of an ambulance. The address of a phone is a secret of its driver.

export function createPushSubscriptionRepository(db) {
  const collection = db.collection('pushSubscriptions');
  return {
    /** One phone belongs to the driver who logged in last. */
    async save({ endpoint, userId, ambulanceId }) {
      await collection.updateOne({ _id: endpoint }, { $set: { userId, ambulanceId, at: new Date() } }, { upsert: true });
    },
    listFor: async (ambulanceId) => (await collection.find({ ambulanceId }).sort({ at: -1 }).limit(5).toArray()).map(({ _id }) => ({ endpoint: _id })),
    async remove(endpoint) { await collection.deleteOne({ _id: endpoint }); },
    async removeUsers(userIds) { await collection.deleteMany({ userId: { $in: userIds } }); },
  };
}
