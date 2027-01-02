// Ambulances and hospitals are stored the same way: each has a unique name (or
// code) in its area and is switched off instead of deleted, so old trips keep their meaning.

import { ObjectId } from 'mongodb';
import { DEFAULT_AREA } from '../../areas/geometry.js';

const DUPLICATE_KEY = 11000;

export function createNamedRepository(db, collectionName, nameField, areaId = DEFAULT_AREA) {
  const collection = db.collection(collectionName);
  const toPublic = ({ _id, ...rest }) => ({ id: String(_id), ...rest });

  return {
    async listActive() {
      return (await collection.find({ areaId, active: true }).sort({ [nameField]: 1 }).toArray()).map(toPublic);
    },

    /** Returns null if an active record already has this name. */
    async create(fields) {
      try {
        // Uses a switched-off record with this name again, or inserts a new one.
        // If an active one exists, the insert breaks the unique index.
        const document = await collection.findOneAndUpdate(
          { areaId, [nameField]: fields[nameField], active: false },
          { $set: { ...fields, areaId, active: true } },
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
        { _id: new ObjectId(id), areaId }, { $set: changes }, { returnDocument: 'after' },
      );
      return document && toPublic(document);
    },

    /** Adds missing records and resets existing ones with the same name. */
    async upsertMany(records) {
      await collection.bulkWrite(
        records.map((record) => ({
          updateOne: { filter: { areaId, [nameField]: record[nameField] }, update: { $set: { ...record, areaId } }, upsert: true },
        })),
      );
    },
  };
}

export const createAmbulanceRepository = (db, areaId) => createNamedRepository(db, 'ambulances', 'code', areaId);
export const createHospitalRepository = (db, areaId) => createNamedRepository(db, 'hospitals', 'name', areaId);
