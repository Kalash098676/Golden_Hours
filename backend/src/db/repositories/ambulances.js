// All database access for ambulances. Other code never sees MongoDB's _id.

export function createAmbulanceRepository(db) {
  const collection = db.collection('ambulances');
  return {
    async listActive() {
      const documents = await collection.find({ active: true }).sort({ code: 1 }).toArray();
      return documents.map(({ _id, ...rest }) => ({ id: String(_id), ...rest }));
    },

    /** Adds missing ambulances and resets existing ones with the same code. */
    async upsertMany(ambulances) {
      await collection.bulkWrite(
        ambulances.map((ambulance) => ({
          updateOne: { filter: { code: ambulance.code }, update: { $set: ambulance }, upsert: true },
        })),
      );
    },
  };
}
