// All database access for users.

export function createUserRepository(db) {
  const collection = db.collection('users');
  return {
    async findByUsername(username) {
      const document = await collection.findOne({ username });
      if (!document) return null;
      const { _id, ...rest } = document;
      return { id: String(_id), ...rest };
    },

    async upsertMany(users) {
      await collection.bulkWrite(
        users.map((user) => ({
          updateOne: { filter: { username: user.username }, update: { $set: user }, upsert: true },
        })),
      );
    },
  };
}
