// Where the backend is. On your own computer it is empty, because Vite forwards
// requests. Online it is the backend's address, set when the site is built.

const clean = (address) => (address ?? '').trim().replace(/\/+$/, '');
const MAIN = clean(import.meta.env?.VITE_BACKEND_URL);
const STANDBY = clean(import.meta.env?.VITE_STANDBY_URL);

/** Two servers can run, and only one of them leads. createServers() remembers which one answered. */
export function createServers(addresses) {
  let current = 0;
  return {
    get: () => addresses[current],
    /** @param {string} from  the one that failed, so that two failures at once do not switch back */
    switchFrom(from) {
      if (addresses.length < 2 || addresses[current] !== from) return false;
      current = (current + 1) % addresses.length;
      return true;
    },
  };
}
export const servers = createServers(STANDBY ? [MAIN, STANDBY] : [MAIN]);

export const apiUrl = (path, backend = servers.get()) => `${backend}/api${path}`;

/** http becomes ws, and https becomes wss. */
export const socketUrl = (backend = servers.get() || window.location.origin) => `${backend.replace(/^http/, 'ws')}/ws`;
