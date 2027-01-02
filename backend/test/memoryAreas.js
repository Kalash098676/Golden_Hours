// Like db/repositories/areas.js and areaGraphs.js, but nothing is left afterwards.

import { gunzipSync } from 'node:zlib';

export function memoryAreas(list = []) {
  let lastId = 0;
  const change = (area, changes) => (area ? { ...Object.assign(area, changes) } : null);
  const outdated = (format) => list.filter(({ status, builtIn, mapFormat }) => status === 'READY' && !builtIn && !(mapFormat >= format));
  return {
    list,
    newId: () => (++lastId).toString(16).padStart(24, 'a'),
    listAll: async () => list.map((area) => ({ ...area })),
    findById: async (id) => { const area = list.find((each) => each.id === id); return area ? { ...area } : null; },
    async create(fields) {
      list.push({ ...fields, status: 'PENDING', error: null, roadCount: null, signalCount: null, tries: 0, nextTryAt: new Date(0), createdAt: new Date() });
      return { ...list.at(-1) };
    },
    async ensureDefault(fields) {
      const old = list.find(({ id }) => id === fields.id);
      if (!old) list.push({ createdAt: new Date() });
      return change(old ?? list.at(-1), { ...fields, status: 'READY', error: null });
    },
    update: async (id, changes) => change(list.find((area) => area.id === id), changes),
    move: async (id, from, changes) => change(list.find((area) => area.id === id && area.status === from), changes),
    takeNext: async (now) => change(list.filter(({ status, nextTryAt }) => status === 'PENDING' && nextTryAt <= now).sort((a, b) => a.nextTryAt - b.nextTryAt)[0], { status: 'BUILDING' }),
    takeWaiting: async (except) => change(list.find(({ id, status }) => !except.includes(id) && ['PENDING', 'FAILED'].includes(status)), { status: 'BUILDING' }),
    nextTryAt: async () => list.filter(({ status }) => status === 'PENDING').map(({ nextTryAt }) => nextTryAt).sort((a, b) => a - b)[0] ?? null,
    takeOutdated: async (format, now, untilTaken) => change(outdated(format).filter(({ renewAt }) => !renewAt || renewAt <= now)[0], { renewAt: untilTaken }),
    nextOutdatedAt: async (format) => outdated(format).map(({ renewAt }) => renewAt ?? new Date(0)).sort((a, b) => a - b)[0] ?? null,
    releaseUnfinished: async () => { for (const area of list) if (area.status === 'BUILDING') Object.assign(area, { status: 'PENDING', nextTryAt: new Date(0) }); },
  };
}

export function memoryGraphs() {
  const files = new Map();
  return {
    files,
    save: async (areaId, file) => { files.set(`file-${files.size}`, file); return `file-${files.size - 1}`; },
    loadFile: async (fileId) => files.get(fileId),
    remove: async (fileId) => { files.delete(fileId); },
    load: async (fileId) => JSON.parse(gunzipSync(files.get(fileId)).toString('utf8')),
  };
}
