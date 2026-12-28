/** Calls the backend and turns every failure into an Error with a clear message. */
async function request(path, options) {
  let response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch {
    throw new Error('Cannot reach the server. Is it running?');
  }
  if (response.status === 204) return null; // success, with nothing to read
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error?.message ?? `The server is not available (${response.status})`);
  }
  return body;
}

export const getNetwork = () => request('/network');
export const getHospitals = () => request('/hospitals');
export const getFinishedEmergencies = () => request('/emergencies?status=COMPLETED&limit=5');

export const getSignalDecisions = () => request('/signal-decisions?limit=5');

const send = (method, path, body) =>
  request(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const updateSimulation = (changes) => send('PATCH', '/simulation', changes);
export const createEmergency = (emergency) => send('POST', '/emergencies', emergency);
export const getTrafficLevels = () => request('/traffic/levels');
export const addCongestion = (area) => send('POST', '/traffic/congestion', area);
export const removeCongestion = (id) => request(`/traffic/congestion/${id}`, { method: 'DELETE' });
export const compareRoutes = (from, to) => send('POST', '/routes/compare', { from, to });
