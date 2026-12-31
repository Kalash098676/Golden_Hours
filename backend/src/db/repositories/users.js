// All database access for users.

import { ObjectId } from 'mongodb';

const DUPLICATE_KEY = 11000;

export function createUserRepository(db) {
  const collection = db.collection('users');
  const toPublic = ({ _id, passwordHash, twoFactor, ...rest }) => ({ id: String(_id), ...rest, ...(twoFactor && { twoFactor: true }) });
  const NO_HASH = { passwordHash: 0, 'twoFactor.secret': 0 };
  return {
    async findByUsername(username) {
      const document = await collection.findOne({ username });
      if (!document) return null;
      const { _id, ...rest } = document;
      return { id: String(_id), ...rest };
    },

    /** Returns null if the username is taken. */
    async insert(user) {
      try {
        const { insertedId } = await collection.insertOne({ ...user });
        return { ...toPublic(user), id: String(insertedId) };
      } catch (error) {
        if (error.code === DUPLICATE_KEY) return null;
        throw error;
      }
    },

    /** Turns the second step on, or off with null, and ends the logins. @param {{ secret: string, lastStep: number }|null} twoFactor */
    async setTwoFactor(id, twoFactor) {
      const document = await collection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        { ...(twoFactor ? { $set: { twoFactor } } : { $unset: { twoFactor: '' } }), $inc: { version: 1 } },
        { returnDocument: 'after', projection: NO_HASH },
      );
      return document && toPublic(document);
    },

    /** Marks a code as used. False if this one or a later one was used before. */
    async useStep(id, step) {
      const result = await collection.updateOne({ _id: new ObjectId(id), 'twoFactor.lastStep': { $lt: step } }, { $set: { 'twoFactor.lastStep': step } });
      return result.modifiedCount === 1;
    },

    async remove(id) {
      await collection.deleteOne({ _id: new ObjectId(id) });
    },

    async listAll() {
      return (await collection.find({}, { projection: NO_HASH }).sort({ username: 1 }).toArray()).map(toPublic);
    },

    /** Changes a login that admins manage, and ends it where it is open. Null if there is none with that id. */
    async updateStaff(id, changes) {
      if (!ObjectId.isValid(id)) return null;
      const document = await collection.findOneAndUpdate(
        { _id: new ObjectId(id), $or: [{ role: { $in: ['admin', 'dispatcher'] } }, { role: 'hospital', staff: true }] },
        { $set: changes, $inc: { version: 1 } },
        { returnDocument: 'after', projection: NO_HASH },
      );
      return document && toPublic(document);
    },

    async listDrivers(hospitalId) {
      return (await collection.find({ hospitalId, role: 'driver' }, { projection: NO_HASH }).sort({ username: 1 }).toArray()).map(toPublic);
    },

    /** Changes a driver of this hospital, and ends its logins. Null if this hospital has no such driver. */
    async updateDriver(id, hospitalId, changes) {
      if (!ObjectId.isValid(id)) return null;
      const document = await collection.findOneAndUpdate(
        { _id: new ObjectId(id), hospitalId, role: 'driver' },
        { $set: changes, $inc: { version: 1 } },
        { returnDocument: 'after', projection: NO_HASH },
      );
      return document && toPublic(document);
    },

    /** Gives the main login of a hospital a new password, and ends its open pages. Null if it has no login. */
    async updateHospitalAccount(hospitalId, changes) {
      const document = await collection.findOneAndUpdate(
        { hospitalId, role: 'hospital', staff: { $ne: true }, disabled: { $ne: true } }, // a reused record can still have disabled ones
        { $set: changes, $inc: { version: 1 } },
        { returnDocument: 'after', projection: NO_HASH },
      );
      return document && toPublic(document);
    },

    /** Disables everyone who still belongs to a hospital or an ambulance whose record is used again. */
    async disableFor({ hospitalId = null, ambulanceIds }) {
      const filter = { $or: [{ ambulanceId: { $in: ambulanceIds } }, ...(hospitalId ? [{ hospitalId }] : [])] };
      const found = await collection.find(filter, { projection: { _id: 1 } }).toArray();
      const ids = { _id: { $in: found.map(({ _id }) => _id) } };
      await collection.updateMany(ids, { $set: { disabled: true }, $inc: { version: 1 } });
      return (await collection.find(ids, { projection: NO_HASH }).toArray()).map(toPublic);
    },

    /** [user id, version] of everyone whose logins were ended before, see auth/sessions.js. */
    async tokenVersions() {
      return (await collection.find({ version: { $gt: 0 } }, { projection: { version: 1 } }).toArray())
        .map(({ _id, version }) => [String(_id), version]);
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
