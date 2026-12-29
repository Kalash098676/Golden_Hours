// Hospitals that asked to join. A request waits here until an admin decides.
// Status: PENDING, then APPROVING for a moment, then APPROVED or REJECTED.

import { ObjectId } from 'mongodb';

const SECRETS = { codeHash: 0, passwordHash: 0 };
const toPublic = ({ _id, ...rest }) => ({ id: String(_id), ...rest });

export function createRegistrationRepository(db) {
  const collection = db.collection('registrations');
  return {
    async create(fields) {
      await collection.insertOne({ ...fields, status: 'PENDING', createdAt: new Date() });
    },

    async findByCodeHash(codeHash) {
      const document = await collection.findOne({ codeHash }, { projection: SECRETS });
      return document && toPublic(document);
    },

    /** Without the secret fields, oldest first. */
    async listPending() {
      return (await collection.find({ status: 'PENDING' }, { projection: SECRETS }).sort({ createdAt: 1 }).toArray()).map(toPublic);
    },

    /** Changes the status only if it is still `from`, so two admins cannot both decide. Null otherwise. */
    async move(id, from, to, changes = {}) {
      if (!ObjectId.isValid(id)) return null;
      const document = await collection.findOneAndUpdate(
        { _id: new ObjectId(id), status: from },
        { $set: { ...changes, status: to } },
        { returnDocument: 'after' },
      );
      return document && toPublic(document);
    },

    /** After a crash in the middle of an approval, the admin can decide again. */
    async releaseUnfinished() {
      await collection.updateMany({ status: 'APPROVING' }, { $set: { status: 'PENDING' } });
    },
  };
}
