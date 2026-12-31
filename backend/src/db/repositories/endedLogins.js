// Database access for logins that ended by logging out. MongoDB deletes an
// entry by itself once the token would have expired anyway.

export function createEndedLoginRepository(db) {
  const collection = db.collection('endedLogins');
  return {
    async save({ id, until }) {
      await collection.updateOne({ _id: id }, { $set: { until } }, { upsert: true });
    },
    async list() {
      return (await collection.find({ until: { $gt: new Date() } }).toArray()).map(({ _id, until }) => ({ id: _id, until }));
    },
  };
}
