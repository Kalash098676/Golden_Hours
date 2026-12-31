// Calls that people handled without entering them here. Only a time and a reason from a list, nothing about the patient.

export function createMissedCallRepository(db) {
  const collection = db.collection('missedCalls');
  return {
    add: ({ at, reason, by }) => collection.insertOne({ at, reason, by, createdAt: new Date() }),
    list: ({ from, to }) => collection.find({ at: { ...(from && { $gte: from }), $lt: to } }, { projection: { _id: 0, at: 1, reason: 1 } }).toArray(),
  };
}
