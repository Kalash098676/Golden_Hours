/** Calls the backend and turns every failure into an Error with a clear message. */
async function request(path, options) {
  let response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch {
    throw new Error('Cannot reach the server. Is it running?');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error?.message ?? `The server is not available (${response.status})`);
  }
  return body;
}

export const getNetwork = () => request('/network');
export const getHospitals = () => request('/hospitals');
export const updateSimulation = (changes) =>
  request('/simulation', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes),
  });
