import { getChosenArea } from './area.js';
import { apiUrl, servers } from './server.js';
import { endSession, getSession } from './session.js';

/** Calls the backend and turns every failure into an Error with a clear message. */
async function request(method, path, body, token = getSession()?.token, isRetry = false) {
  const server = servers.get();
  let response;
  try {
    response = await fetch(apiUrl(path), {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': body instanceof Blob ? body.type : 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(token && getChosenArea() && { 'X-Area': getChosenArea() }),
      },
      body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    // Reading again does no harm. Whether a change arrived is unknown, so only a person may send it again.
    if (servers.switchFrom(server) && method === 'GET' && !isRetry) return request(method, path, body, token, true);
    throw new Error('Cannot reach the server. If it was asleep, it needs about a minute to start. Please try again.');
  }
  if (response.status === 204) return null; // success, with nothing to read
  const answer = await response.json().catch(() => null);
  if (!response.ok) {
    // This server refused without doing anything, so the other one can be asked.
    if (answer?.error?.code === 'STANDBY' && servers.switchFrom(server) && !isRetry) return request(method, path, body, token, true);
    if (response.status === 401 && token) endSession('Your login has expired. Please log in again.');
    throw Object.assign(new Error(answer?.error?.message ?? `The server is not available (${response.status})`), { status: response.status, code: answer?.error?.code, nearby: answer?.error?.nearby });
  }
  return answer;
}

const get = (path) => request('GET', path);

/** keep: stay logged in on this phone. The server allows it only for drivers. */
export const logIn = (username, password, keep = false, code = undefined) => request('POST', '/auth/login', { username, password, ...(keep && { keep }), code });
/** Ends this login on the server too. Logging out here works without an answer. */
export const logOutOnServer = () => fetch(apiUrl('/auth/logout'), { method: 'POST', keepalive: true, headers: { Authorization: `Bearer ${getSession()?.token}` } }).catch(() => {});
/** token: of a login that has to set up its second step first. */
export const startTwoFactor = (password, token) => request('POST', '/auth/two-factor/start', { password }, token);
export const confirmTwoFactor = (code, token) => request('POST', '/auth/two-factor/confirm', { code }, token);

/** The service area of this login: where its map is, and if the map is ready. */
export const getArea = () => get('/area');
export const getAreas = () => get('/areas');
export const retryArea = (id) => request('POST', `/areas/${id}/retry`, {});
/** This browser downloads the roads of a map. @returns {Promise<{ code: string, box: object, query: string }>} */
export const borrowMap = (id) => request('POST', `/areas/${id}/roads`, {});
/** @param {Blob} roads  compressed. The answer comes when the map is built */
export const uploadRoads = (id, code, roads) => request('POST', `/areas/${id}/roads/${code}`, roads);
export const giveMapBack = (id, code) => request('DELETE', `/areas/${id}/roads/${code}`);
export const getNetwork = () => get('/network');
export const getFinishedEmergencies = () => get('/emergencies?status=COMPLETED&limit=5');
export const getSignalPriority = () => get('/signal-priority');
export const getSignalDecisions = () => get('/signal-decisions?limit=5');
export const getTrafficLevels = () => get('/traffic/levels');
export const getCoverage = () => get('/coverage');
export const getExpectedCalls = () => get('/coverage/expected');
export const repositionAmbulance = (id, nodeId) => request('POST', `/ambulances/${id}/reposition`, { nodeId });
export const createEmergency = (emergency) => request('POST', '/emergencies', emergency);
/** The ambulances that could take a call, fastest first. */
export const getAssignmentOptions = (id) => get(`/emergencies/${id}/options`);
export const assignAmbulance = (id, change) => request('POST', `/emergencies/${id}/assign`, change);
/** The exact place of a real patient. The server writes down who asked. */
export const getPatientPlace = (id) => get(`/emergencies/${id}/patient`);
export const erasePatientPlace = (id) => request('DELETE', `/emergencies/${id}/patient`);
/** Every hospital for a call, the current one first. */
export const getHospitalOptions = (id) => get(`/emergencies/${id}/hospitals`);
/** Shadow mode: why people decided differently, a call that was not entered, and the report. */
export const explainDecision = (id, change) => request('POST', `/emergencies/${id}/reason`, change);
export const reportMissedCall = (call) => request('POST', '/emergencies/missed', call);
export const getShadowReport = (from) => get(`/analytics/shadow?from=${from}`);
export const changeHospital = (id, change) => request('POST', `/emergencies/${id}/hospital`, change);
/** The route of its ambulance and other ways, with their shapes. */
export const getRouteOptions = (id) => get(`/emergencies/${id}/routes`);
export const chooseRoute = (id, via) => request('POST', `/emergencies/${id}/route`, { via });
export const correctPlace = (id, place) => request('POST', `/emergencies/${id}/place`, place);
export const cancelSignalRequest = (id) => request('POST', `/signal-priority/${id}/cancel`, {});
export const cancelEmergency = (id, reason) => request('POST', `/emergencies/${id}/cancel`, { reason });
/** Ends a trip by hand. See CLOSE_OUTCOMES and CLOSE_REASONS in labels.js. A reason is needed if the trip seems normal. */
export const closeTrip = (id, outcome, reason) => request('POST', `/emergencies/${id}/close`, { outcome, reason });
export const getInterrupted = () => get('/emergencies?status=INTERRUPTED&limit=5');
/** The driver's own ambulance: its number and hospital. */
export const getOwnAmbulance = () => get('/driver/ambulance');
export const confirmAmbulance = () => request('POST', '/driver/confirm', {});
export const setDriverLocation = (location) => request('POST', '/driver/location', location);
export const stopDriverLocation = () => request('POST', '/driver/location/stop', {});
export const setDuty = (onDuty) => request('POST', '/driver/duty', { onDuty });
/** From the driver of the ambulance. The server takes the ambulance from the login. */
export const setCondition = (change) => request('POST', '/driver/condition', change);
/** The driver of a phone says that the current step is done. */
export const finishStep = (step) => request('POST', '/driver/step', step);
/** Whom to phone, and the key for alerts to a locked phone. */
export const getCrewContact = () => get('/driver/contact');
export const savePush = (endpoint) => request('POST', '/driver/push', { endpoint });
export const answerCall = (answer) => request('POST', '/driver/answer', answer);
export const enterAccepted = (id, ambulanceId) => request('POST', `/emergencies/${id}/accepted`, { ambulanceId });
export const startFoundPatient = (patient) => request('POST', '/driver/found-patient', patient);
export const compareRoutes = (from, to) => request('POST', '/routes/compare', { from, to });

export const updateSimulation = (changes) => request('PATCH', '/simulation', changes);
export const addCongestion = (area) => request('POST', '/traffic/congestion', area);
export const removeCongestion = (id) => request('DELETE', `/traffic/congestion/${id}`);

/** Which map the phone of an invitation appears on. */
export const getPhoneArea = (code) => request('POST', '/phone/area', { code });
export const getPhones = () => get('/phones');
export const invitePhone = () => request('POST', '/phones', {});
export const stopPhones = () => request('DELETE', '/phones');
/** From the phone itself: the secret code of the link replaces a login. */
export const sendPhonePosition = (code, position) => request('POST', '/phone/position', { code, position });
export const pausePhone = (code) => request('POST', '/phone/pause', { code });

export const startRace = (race) => request('POST', '/races', race);
export const getRaces = (limit) => get(`/races?limit=${limit}`);
export const getSummary = () => get('/analytics/summary');
/** Saved trips in numbers, and one by one. query: from, to, type, severity, area, offset */
export const getReport = (query) => get(`/analytics/report?${new URLSearchParams(query)}`);
export const getReportTrips = (query) => get(`/analytics/trips?${new URLSearchParams(query)}`);
export const getModel = () => get('/analytics/model');

export const getAmbulances = () => get('/ambulances');
export const addAmbulance = (ambulance) => request('POST', '/ambulances', ambulance);
export const moveAmbulance = (id, position) => request('PATCH', `/ambulances/${id}`, { position });
export const getTrackers = () => get('/trackers');
export const pairTracker = (id, trackerId) => request('POST', `/ambulances/${id}/tracker`, { trackerId });
export const setAlertPhone = (id, number) => request('POST', `/ambulances/${id}/phone`, { number });
export const setAmbulanceLevel = (id, level) => request('POST', `/ambulances/${id}/level`, { level });
export const setAmbulanceDuty = (id, onDuty) => request('POST', `/ambulances/${id}/duty`, { onDuty });
export const removeAmbulance = (id) => request('DELETE', `/ambulances/${id}`);
export const getHospitals = () => get('/hospitals');
export const addHospital = (hospital) => request('POST', '/hospitals', hospital);
export const updateHospital = (id, changes) => request('PATCH', `/hospitals/${id}`, changes);
export const removeHospital = (id) => request('DELETE', `/hospitals/${id}`);
/** Answers with the username and a new password, once. */
export const resetHospitalPassword = (id) => request('POST', `/hospitals/${id}/password`, {});
/** For a hospital account. The server knows which hospital it is from the login. */
export const getOwnHospital = () => get('/hospital');
export const getHospitalAccount = () => get('/hospital/account');
/** How many beds are free for new patients. Only with real ambulances. */
export const reportBeds = (freeBeds, freeIcuBeds) => request('POST', '/hospital/beds', { freeBeds, freeIcuBeds });
/** reason: see REFUSAL_REASONS in labels.js, only for a refusal */
export const answerPatient = (id, accept, reason) => request('POST', `/hospital/patients/${id}/answer`, { accept, reason });
export const choosePlan = (plan) => request('POST', '/hospital/plan', { plan });
export const addOwnAmbulance = (position) => request('POST', '/hospital/ambulances', { position });
export const addDriver = (ambulanceId) => request('POST', '/hospital/drivers', { ambulanceId });
export const setDriverDisabled = (id, disabled) => request('PATCH', `/hospital/drivers/${id}`, { disabled });
export const resetDriverPassword = (id) => request('POST', `/hospital/drivers/${id}/password`, {});
/** Junctions to choose from, for visitors without a login. */
/** For patients, without a login. The codes are the secret parts of the addresses. */
const publicRequest = (path, body) => request('POST', path, body, null);
export const openBooking = (code) => publicRequest('/booking/open', { code });
export const bookAmbulance = (booking) => publicRequest('/booking', booking);
export const trackBooking = (code) => publicRequest('/booking/track', { code });
export const getBookingLink = () => get('/hospital/booking');
export const renewBookingLink = () => request('POST', '/hospital/booking', {});
export const makeBookingLink = (hospitalId) => request('POST', `/hospitals/${hospitalId}/booking`, {});
/** The ambulances on the way to the hospital of this login. */
export const getHospitalMap = () => get('/hospital/map');
export const getRegistrationOptions = () => get('/registrations/options');
export const getPlaces = () => get('/registrations/places');
export const registerHospital = (registration) => request('POST', '/registrations', registration);
export const getRegistrationStatus = (code) => request('POST', '/registrations/status', { code });
export const getRegistrations = () => get('/registrations');
export const approveRegistration = (id) => request('POST', `/registrations/${id}/approve`, {});
export const rejectRegistration = (id) => request('POST', `/registrations/${id}/reject`, {});
/** Who changed what. before: the id of the oldest entry that is already shown. */
export const getAudit = (limit, before) => get(`/audit?limit=${limit}${before ? `&before=${before}` : ''}`);
/** For an admin: the city, the saved emergencies and the server. */
export const getOverview = () => get('/overview');
export const getUsers = () => get('/users');
/** role: dispatcher, admin or hospital. A dispatcher with a hospitalId sees only the calls and ambulances of that hospital. */
export const addLogin = (login) => request('POST', '/users', login);
export const resetTwoFactor = (id) => request('DELETE', `/users/${id}/two-factor`);
export const setLoginDisabled = (id, disabled) => request('PATCH', `/users/${id}`, { disabled });
export const resetLoginPassword = (id) => request('POST', `/users/${id}/password`, {});
export const getSignals = () => get('/signals');
export const updateSignal = (id, timings) => request('PATCH', `/signals/${id}`, timings);
