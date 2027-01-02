// Like the repositories in src/db, but in memory. Each area has lists of its own, and what is in them stays after the
// area stops, so a test can start it again. The browser tests use it too.

import { DEFAULT_AREA } from '../src/areas/geometry.js';
import { memoryNamed } from './helpers.js';
import { memoryAreas, memoryGraphs } from './memoryAreas.js';

const OPEN = ({ status }) => ['WAITING', 'TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL'].includes(status);
let lastId = 0;
const newId = () => (++lastId).toString(16).padStart(24, '0');
const copy = (value) => structuredClone(value);

/** Names are only unique in their own area, but ids are unique everywhere, like in the database. */
function named(field, start) {
  const list = memoryNamed(field, start);
  return {
    ...list,
    async create(fields) {
      const item = await list.create(fields);
      return item && Object.assign(item, { id: item.id.length === 24 ? item.id : newId() });
    },
  };
}

function memoryCalls() {
  const calls = new Map();
  const newest = () => [...calls.values()].reverse();
  const assessed = (isWanted) => newest().filter((call) => call.severityLog?.length > 0 && isWanted(call));
  return {
    calls, newId,
    async save(emergency, runId) { calls.set(emergency.id, copy({ createdAt: calls.get(emergency.id)?.createdAt ?? new Date(), runId, ...emergency })); },
    listRecent: async ({ limit, status }) => newest().filter((call) => !status || call.status === status).slice(0, limit),
    findById: async (id) => calls.get(id) ?? null,
    findByRequestKey: async (key) => newest().find(({ requestKey }) => requestKey && requestKey === key) ?? null,
    listAssessed: async ({ hospitalId, ambulanceIds }) => assessed((call) => call.hospitalId === hospitalId || ambulanceIds.includes(call.ambulanceId)),
    listArrived: async ({ hospitalId, limit }) => newest().filter((call) => call.hospitalId === hospitalId && call.status === 'COMPLETED').slice(0, limit).map((call) => ({ ...call, createdAt: new Date() })),
    listLogsBy: async ({ usernames }) => assessed(({ severityLog }) => severityLog.some(({ by }) => usernames.includes(by))),
    listForRestore: async (ids) => copy([...calls.values()].filter((call) => OPEN(call) || ids.includes(call.id))),
    takeOverOpen: async () => [],
    async interruptUnfinished(goingOn) {
      const lost = [...calls.values()].filter((call) => OPEN(call) && !goingOn.includes(call.id));
      for (const call of lost) call.status = 'INTERRUPTED';
      return lost.length;
    },
  };
}

function memoryLog() {
  const list = [];
  return {
    list, newId,
    save: async (entry) => { list.unshift(copy(entry)); },
    page: async ({ limit, before }) => list.slice(before ? list.findIndex(({ id }) => id === before) + 1 : 0).slice(0, limit),
  };
}

/** @param {object} [start]  { ambulances, hospitals, signals } of the built-in area */
export function memoryRepos(start = {}) {
  const all = new Map();
  function of(areaId) {
    if (!all.has(areaId)) {
      const { ambulances = [], hospitals = [], signals = [] } = areaId === DEFAULT_AREA ? start : {};
      const emergencies = memoryCalls();
      const log = memoryLog();
      const signalList = copy(signals);
      const races = new Map();
      let state = null;
      const count = (status) => [...emergencies.calls.values()].filter((call) => call.status === status).length;
      all.set(areaId, {
        log, emergencies,
        ambulances: named('code', ambulances),
        hospitals: named('name', hospitals),
        signals: {
          list: async () => copy(signalList),
          async upsertMany(items) { for (const item of items) { const old = signalList.find(({ junctionId }) => junctionId === item.junctionId); if (old) Object.assign(old, item); else signalList.push(copy(item)); } },
          setTimings: async (junctionId, timings) => { const signal = signalList.find((each) => each.junctionId === junctionId); return signal ? copy(Object.assign(signal, { timings })) : null; },
        },
        liveState: { claim: async () => copy(state), save: async (item) => { state = copy(item); return true; }, release: async () => {} },
        decisionsOf: () => ({ save: async () => {}, listRecent: async () => [] }),
        congestionOf: () => ({ save: async () => {} }),
        races: { save: async (race) => { races.set(race.id, race); }, findById: async (id) => races.get(id) ?? null, listRecent: async () => [...races.values()] },
        analytics: {
          raceSummary: async () => ({ races: 0, averageSavedSeconds: null }),
          listShadowCalls: async () => [],
          latestModel: async () => null,
          listTrips: async ({ from, to, limit }) => [...emergencies.calls.values()].reverse().filter(({ createdAt }) => (!from || createdAt >= from) && createdAt < to).slice(0, limit),
          emergencyCounts: async () => ({ total: emergencies.calls.size, completed: count('COMPLETED'), cancelled: count('CANCELLED'), interrupted: count('INTERRUPTED') }),
          tripSummary: async () => ({ trips: count('COMPLETED'), averageResponseSeconds: null, averageTotalSeconds: null, perHospital: [] }),
        },
        missedCalls: { add: async () => {}, list: async () => [] },
        priorityLog: { save: async () => {} },
        audit: { newId, save: log.save, list: log.page },
      });
    }
    return all.get(areaId);
  }
  /** Like db/repositories/bookingLinks.js. */
  const findBookingLink = async (code) => {
    for (const [areaId, { hospitals }] of all) {
      const found = hospitals.list.find(({ bookingCode, active }) => active && bookingCode === code);
      if (found) return { areaId, hospitalName: found.name };
    }
    return null;
  };
  return { areas: memoryAreas(), graphs: memoryGraphs(), of, findBookingLink };
}

/** Like db/repositories/registrations.js. */
export function memoryRegistrations(requests = []) {
  return {
    requests,
    create: async (fields) => { requests.push({ ...fields, id: newId(), status: 'PENDING' }); },
    findByCodeHash: async (hash) => requests.find(({ codeHash }) => codeHash === hash) ?? null,
    listPending: async () => requests.filter(({ status }) => status === 'PENDING').map(({ codeHash, passwordHash, ...rest }) => rest),
    async move(id, from, to, changes) {
      const request = requests.find((each) => each.id === id && each.status === from);
      return request ? { ...Object.assign(request, changes, { status: to }) } : null;
    },
  };
}
