// Calls that people handled without entering them here. Only a time and a reason from a list, nothing about the patient.

import { DEFAULT_AREA } from '../../areas/geometry.js';

export function createMissedCallRepository(db, areaId = DEFAULT_AREA) {
  const collection = db.collection('missedCalls');
  return {
    add: ({ at, reason, by }) => collection.insertOne({ areaId, at, reason, by, createdAt: new Date() }),
    list: ({ from, to }) => collection.find({ areaId, at: { ...(from && { $gte: from }), $lt: to } }, { projection: { _id: 0, at: 1, reason: 1 } }).toArray(),
  };
}
