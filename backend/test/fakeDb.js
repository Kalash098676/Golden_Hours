// Enough of a MongoDB database for tests about whole collections. realMongo.test.js runs the same code on a real one.

import { isDeepStrictEqual } from 'node:util';

function matches(document, filter) {
  return Object.entries(filter).every(([field, wanted]) => {
    const value = document[field];
    if (wanted && typeof wanted === 'object' && '$exists' in wanted) return (value !== undefined) === wanted.$exists;
    if (wanted && typeof wanted === 'object' && '$ne' in wanted) return value !== wanted.$ne;
    return isDeepStrictEqual(value, wanted);
  });
}

export function fakeDb(data = {}) {
  const collection = (name) => {
    const list = () => data[name] ?? [];
    return {
      find: (filter = {}) => {
        const found = list().filter((document) => matches(document, filter));
        return { toArray: async () => found, async* [Symbol.asyncIterator]() { yield* found; } };
      },
      findOne: async (filter) => list().find((document) => matches(document, filter)) ?? null,
      countDocuments: async (filter = {}) => list().filter((document) => matches(document, filter)).length,
      async insertMany(documents) { data[name] = [...list(), ...documents]; },
      async updateOne(filter, { $set = {} }, { upsert = false } = {}) {
        const found = list().find((document) => matches(document, filter));
        if (found) Object.assign(found, $set);
        else if (upsert) data[name] = [...list(), { ...filter, ...$set }];
      },
    };
  };
  return { data, databaseName: 'fake', collection, listCollections: () => ({ toArray: async () => Object.keys(data).map((name) => ({ name, type: 'collection' })) }) };
}
