// Database access for the audit log. Entries are only added, never changed.

import { ObjectId } from 'mongodb';
import { DEFAULT_AREA } from '../../areas/geometry.js';

/** After this time MongoDB deletes an entry by itself. */
export const KEEP_DAYS = 180;

export function createAuditRepository(db, areaId = DEFAULT_AREA) {
  const collection = db.collection('auditLog');
  return {
    newId: () => String(new ObjectId()),

    /** Saving the same entry twice does no harm. */
    async save({ id, ...entry }) {
      await collection.updateOne({ _id: new ObjectId(id) }, { $setOnInsert: { ...entry, areaId } }, { upsert: true });
    },

    /** Newest first. "before" is the last id of the previous page. */
    async list({ limit, before }) {
      const documents = await collection
        .find({ areaId, ...(before && { _id: { $lt: new ObjectId(before) } }) })
        .sort({ _id: -1 })
        .limit(limit)
        .toArray();
      return documents.map(({ _id, ...rest }) => ({ id: String(_id), ...rest }));
    },
  };
}
