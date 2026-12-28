// Ambulances and hospitals are stored the same way: each has a unique name (or
// code) and is switched off instead of deleted, so old trips keep their meaning.

import { ObjectId } from 'mongodb';

const DUPLICATE_KEY = 11000;

export function createNamedRepository(db, collectionName, nameField) {
  const collection = db.collection(collectionName);
  const toPublic = ({ _id, ...rest }) => ({ id: String(_id), ...rest });

  return {
    async listActive() {
      return (await collection.find({ active: true }).sort({ [nameField]: 1 }).toArray()).map(toPublic);
    },

    /** Returns null if an active record already has this name. */
    async create(fields) {
      try {
        // Uses a switched-off record with this name again, or inserts a new one.
        // If an active one exists, the insert breaks the unique index.
        const document = await collection.findOneAndUpdate(
          { [nameField]: fields[nameField], active: false },
          { $set: { ...fields, active: true } },
          { upsert: true, returnDocument: 'after' },
        );
        return toPublic(document);
      } catch (error) {
        if (error.code === DUPLICATE_KEY) return null;
        throw error;
      }
    },

    async update(id, changes) {
      const document = await collection.findOneAndUpdate(
        { _id: new ObjectId(id) }, { $set: changes }, { returnDocument: 'after' },
      );
      return document && toPublic(document);
    },

    /** Adds missing records and resets existing ones with the same name. */
    async upsertMany(records) {
      await collection.bulkWrite(
        records.map((record) => ({
          updateOne: { filter: { [nameField]: record[nameField] }, update: { $set: record }, upsert: true },
        })),
      );
    },
  };
}

export const createAmbulanceRepository = (db) => createNamedRepository(db, 'ambulances', 'code');
export const createHospitalRepository = (db) => createNamedRepository(db, 'hospitals', 'name');
