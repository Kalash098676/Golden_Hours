// The service areas of the hospitals. Status: PENDING, then BUILDING, then READY or FAILED.

import { ObjectId } from 'mongodb';

const toPublic = ({ _id, ...rest }) => ({ id: _id, ...rest });

const outdated = (format) => ({ status: 'READY', builtIn: { $ne: true }, mapFormat: { $not: { $gte: format } } }); // also those without a version
const WAITS = { status: { $in: ['PENDING', 'FAILED'] }, builtIn: { $ne: true } };

export function createAreaRepository(db) {
  const collection = db.collection('areas');
  const change = async (filter, update, options) => {
    const document = await collection.findOneAndUpdate(filter, update, { returnDocument: 'after', ...options });
    return document && toPublic(document);
  };
  return {
    newId: () => String(new ObjectId()),

    async listAll() {
      return (await collection.find().sort({ createdAt: 1 }).toArray()).map(toPublic);
    },
    async findById(id) {
      const document = await collection.findOne({ _id: id });
      return document && toPublic(document);
    },

    async create({ id, ...fields }) {
      const area = { ...fields, status: 'PENDING', error: null, roadCount: null, signalCount: null, tries: 0, nextTryAt: new Date(), createdAt: new Date() };
      await collection.insertOne({ _id: id, ...area });
      return { id, ...area };
    },

    /** The area that is part of the program. Its map comes from a file. */
    async ensureDefault({ id, ...fields }) {
      return change({ _id: id }, { $set: { ...fields, status: 'READY', error: null }, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
    },

    update: (id, changes) => change({ _id: id }, { $set: changes }),

    /** Only if the area still has this status, so two people cannot decide at once. */
    move: (id, from, changes) => change({ _id: id, status: from }, { $set: changes }),

    /** The next map to build. It is BUILDING from now on. */
    takeNext: (now) => change({ status: 'PENDING', nextTryAt: { $lte: now } }, { $set: { status: 'BUILDING', takenBy: null } }, { sort: { nextTryAt: 1 } }),

    /** Like takeNext(), but also before its time and after it failed. @param {string[]} except  ids */
    takeWaiting: (except) => change({ _id: { $nin: except }, status: { $in: ['PENDING', 'FAILED'] } }, { $set: { status: 'BUILDING', takenBy: null } }, { sort: { createdAt: 1 } }),

    /** When the next one may be tried again. Null: nothing is waiting. */
    async nextTryAt() {
      const next = await collection.find({ status: 'PENDING' }, { projection: { nextTryAt: 1 } }).sort({ nextTryAt: 1 }).limit(1).next();
      return next?.nextTryAt ?? null;
    },

    /**
     * The next map of an older version. The area stays READY with it. Nobody else takes it for a while.
     * @param {number} format  the version of today, see areas/mapFormat.js
     */
    takeOutdated: (format, now, untilTaken) => change({ ...outdated(format), $or: [{ renewAt: null }, { renewAt: { $lte: now } }] }, { $set: { renewAt: untilTaken, takenUntil: untilTaken, takenBy: null } }, { sort: { renewAt: 1 } }),

    /**
     * Lends a map that waits, has failed or is outdated to the browser of an admin. Null: somebody else has it.
     * @param {string} code  who brings the same one back may build the map
     */
    lend: (id, code, format, now, until) => change(
      { _id: id, $and: [{ $or: [WAITS, outdated(format)] }, { $or: [{ takenUntil: null }, { takenUntil: { $lte: now } }] }] },
      { $set: { takenBy: code, takenUntil: until }, $max: { nextTryAt: until, renewAt: until } }, // the queue of the server leaves it alone too
    ),
    /** The roads are here. A new map is BUILDING from now on, an outdated one stays READY. */
    async takeLent(id, code, format, until) {
      const taken = { takenBy: null, takenUntil: until };
      return await change({ _id: id, takenBy: code, ...WAITS }, { $set: { ...taken, status: 'BUILDING' } })
        ?? change({ _id: id, takenBy: code, ...outdated(format) }, { $set: { ...taken, renewAt: until } });
    },
    giveBack: (id, code) => change({ _id: id, takenBy: code }, { $set: { takenBy: null, takenUntil: null } }),

    /** When the next one may be tried. Null: every map is new. */
    async nextOutdatedAt(format) {
      const next = await collection.find(outdated(format), { projection: { renewAt: 1 } }).sort({ renewAt: 1 }).limit(1).next();
      return next && (next.renewAt ?? new Date(0));
    },

    async releaseUnfinished() {
      await collection.updateMany({ status: 'BUILDING' }, { $set: { status: 'PENDING', nextTryAt: new Date(), takenUntil: null } });
    },
  };
}
