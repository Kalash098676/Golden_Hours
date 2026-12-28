// Where the backend is. On your own computer it is empty, because Vite forwards
// requests. Online it is the backend's address, set when the site is built.

const BACKEND = (import.meta.env?.VITE_BACKEND_URL ?? '').trim().replace(/\/+$/, '');

export const apiUrl = (path, backend = BACKEND) => `${backend}/api${path}`;

/** http becomes ws, and https becomes wss. */
export const socketUrl = (backend = BACKEND || window.location.origin) => `${backend.replace(/^http/, 'ws')}/ws`;
