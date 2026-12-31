import { moveByGps } from '../src/core/engine.js';
import { createGraph } from '../src/core/routing/graph.js';

// A small one-way square: a -> b -> c -> d -> a.
// Each side is about 111 m at 36 km/h (10 m/s), so about 11.1 seconds.
const corners = { a: [0, 0], b: [0, 0.001], c: [0.001, 0.001], d: [0.001, 0] };
export const makeEdge = (from, to, speedKmh = 36) => ({
  id: `${from}${to}`, from, to, length: 111, speedKmh, roadType: 'primary', name: '',
  geometry: [corners[from], corners[to]],
});

export const squareData = () => ({
  nodes: Object.entries(corners).map(([id, [lat, lon]]) => ({ id, lat, lon, signal: false })),
  edges: [makeEdge('a', 'b'), makeEdge('b', 'c'), makeEdge('c', 'd'), makeEdge('d', 'a')],
});
export const squareGraph = () => createGraph(squareData());

/** A phone that stays at a place long enough to finish a step of a trip: three readings. */
export function stayAt(graph, world, id, position) {
  for (let i = 0; i < 3; i++) ({ world } = moveByGps(graph, world, id, position));
  return world;
}
export const LOOP = ['ab', 'bc', 'cd', 'da'];

/** Storage in memory that behaves like the real one: unique names, and switched off instead of deleted. */
export function memoryNamed(field, start) {
  const list = start.map((item) => ({ ...item, active: true }));
  return {
    list,
    listActive: async () => list.filter(({ active }) => active),
    async create(fields) {
      const old = list.find((item) => item[field] === fields[field]);
      if (old?.active) return null;
      if (old) return Object.assign(old, fields, { active: true });
      const item = { ...fields, id: `${field}${list.length}`, active: true };
      list.push(item);
      return item;
    },
    update: async (id, changes) => Object.assign(list.find((item) => item.id === id), changes),
  };
}

/** Like db/repositories/users.js. */
export function memoryUsers(list = []) {
  const isDriverOf = (hospitalId) => (user) => user.role === 'driver' && user.hospitalId === hospitalId;
  return {
    list,
    findByUsername: async (username) => list.find((user) => user.username === username) ?? null,
    async insert(user) {
      if (list.some(({ username }) => username === user.username)) return null;
      list.push({ ...user, id: `user${list.length}` });
      return list.at(-1);
    },
    async setTwoFactor(id, twoFactor) {
      const user = list.find((item) => item.id === id);
      Object.assign(user, { twoFactor: twoFactor ?? undefined, version: (user.version ?? 0) + 1 });
      return { ...user, twoFactor: Boolean(twoFactor) };
    },
    async useStep(id, step) {
      const { twoFactor } = list.find((item) => item.id === id);
      if (twoFactor.lastStep >= step) return false;
      twoFactor.lastStep = step;
      return true;
    },
    remove: async (id) => { list.splice(list.findIndex((user) => user.id === id), 1); },
    listAll: async () => list,
    async updateStaff(id, changes) {
      const user = list.find((item) => item.id === id && (['admin', 'dispatcher'].includes(item.role) || item.staff));
      return user ? Object.assign(user, changes, { version: (user.version ?? 0) + 1 }) : null;
    },
    listDrivers: async (hospitalId) => list.filter(isDriverOf(hospitalId)),
    async updateDriver(id, hospitalId, changes) {
      const user = list.filter(isDriverOf(hospitalId)).find((item) => item.id === id);
      return user ? Object.assign(user, changes, { version: (user.version ?? 0) + 1 }) : null;
    },
    async updateHospitalAccount(hospitalId, changes) {
      const user = list.find((item) => item.role === 'hospital' && !item.staff && item.hospitalId === hospitalId && !item.disabled);
      return user ? Object.assign(user, changes, { version: (user.version ?? 0) + 1 }) : null;
    },
    async disableFor({ hospitalId = null, ambulanceIds }) {
      const found = list.filter((user) => ambulanceIds.includes(user.ambulanceId) || (hospitalId && user.hospitalId === hospitalId));
      return found.map((user) => Object.assign(user, { disabled: true, version: (user.version ?? 0) + 1 }));
    },
  };
}
