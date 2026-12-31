// Which server may decide. Only the clock of the database counts, so the clocks of two servers may differ.
// Each new leader gets a higher term. What an older one still writes about a call is refused, see emergencies.js.

const ID = 'server';
const DUPLICATE_KEY = 11000;

export function createLeaseRepository(db, owner, ttlMs) {
  const collection = db.collection('serverLease');
  const until = { $add: ['$$NOW', ttlMs] };
  let exists = false;
  return {
    /** @returns {Promise<number | null>}  the new term, or null while another server leads */
    async take() {
      if (!exists) {
        await collection.insertOne({ _id: ID, owner: null, term: 0, until: new Date(0) }).catch((error) => { if (error.code !== DUPLICATE_KEY) throw error; });
        exists = true;
      }
      const document = await collection.findOneAndUpdate(
        { _id: ID, $expr: { $lt: ['$until', '$$NOW'] } },
        [{ $set: { owner: { $literal: owner }, term: { $add: ['$term', 1] }, until } }],
        { returnDocument: 'after' },
      );
      return document?.term ?? null;
    },
    /** @returns {Promise<boolean>}  false: another server has taken over */
    async renew(term) {
      const { matchedCount } = await collection.updateOne({ _id: ID, owner, term }, [{ $set: { until } }]);
      return matchedCount === 1;
    },
    /** The other server can take over at once. */
    async release(term) {
      await collection.updateOne({ _id: ID, owner, term }, { $set: { until: new Date(0) } });
    },
  };
}
