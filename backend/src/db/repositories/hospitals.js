// All database access for hospitals.

export function createHospitalRepository(db) {
  const collection = db.collection('hospitals');
  return {
    async list() {
      const documents = await collection.find().sort({ name: 1 }).toArray();
      return documents.map(({ _id, ...rest }) => ({ id: String(_id), ...rest }));
    },

    /** Adds missing hospitals and resets existing ones with the same name. */
    async upsertMany(hospitals) {
      await collection.bulkWrite(
        hospitals.map((hospital) => ({
          updateOne: { filter: { name: hospital.name }, update: { $set: hospital }, upsert: true },
        })),
      );
    },
  };
}
