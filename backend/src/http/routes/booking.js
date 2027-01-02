// A patient asks for an ambulance without a login. The link of the hospital says which area it is for, and the answer is
// a private link to this one trip. Codes and places come in the body, because addresses end up in logs.

import { createHash, createHmac } from 'node:crypto';
import { Router } from 'express';
import { isInArea } from '../../areas/geometry.js';
import { releaseAfter } from '../../areas/manager.js';
import { knownFreeBeds } from '../../core/beds.js';
import { SPECIALTY_FOR_TYPE } from '../../core/dispatch.js';
import { canDispatch, isLost } from '../../core/duty.js';
import { clientAddress } from '../clientAddress.js';
import { HttpError } from '../errors.js';
import { createLimiter } from '../rateLimit.js';
import { invalidInput, requireEmergencyDetails, requireNodeNear, requireObject, requirePosition } from '../validate.js';

/** Any "yes" makes the patient critical. */
export const QUESTIONS = ['unconscious', 'notBreathing', 'chestPain', 'heavyBleeding'];
const [CRITICAL, SERIOUS] = [1, 2];
const MOST_OPEN = 10; // booked calls of one area at a time
const KEEP_ENDED = 500;
const HELP = 'In a real emergency call 112 or 108.';

const hashOf = (code) => createHash('sha256').update(code).digest('hex');
/** The digits of a phone number. Ten for India, more with the code of a country. */
function requirePhone(value) {
  const digits = typeof value === 'string' && value.length <= 25 && /^\+?[\d ()-]+$/.test(value) ? value.replace(/\D/g, '') : '';
  if (digits.length < 10 || digits.length > 15) throw invalidInput('Write a phone number with at least 10 digits');
  return `${value.trim().startsWith('+') ? '+' : ''}${digits}`;
}
function requireCode(code) {
  if (typeof code !== 'string' || !/^[\w-]{10,60}$/.test(code)) throw new HttpError(404, 'NO_LINK', `This link does not work. ${HELP}`);
  return code;
}
/** What the hospitals of this area can treat right now. */
const typesOf = (world) => Object.keys(SPECIALTY_FOR_TYPE).filter((type) => (
  world.hospitals.some((hospital) => hospital.specialties.includes(SPECIALTY_FOR_TYPE[type]) && knownFreeBeds(world, hospital) !== 0)
));

/**
 * @param {object} [deps.bookings]  { find(code) => { areaId, hospitalName } | null, secret }. Without it there is no booking, such as with real ambulances
 * @param {object} [deps.bookingLimit]  { max, windowMs } for the bookings of one visitor
 */
export function bookingRoutes({ areas, bookings = null, behindProxy = false, bookingLimit = { max: 3, windowMs: 10 * 60_000 } }) {
  const router = Router();
  const limiter = createLimiter(bookingLimit);
  const ended = new Map(); // hash of a private link -> how the trip ended, so that the page can say it once more
  const watched = new WeakSet();

  /** Starts the area of this link, and keeps it running until the answer is sent. */
  async function enter(code, res) {
    const found = bookings && await bookings.find(requireCode(code));
    if (!found) throw new HttpError(404, 'NO_LINK', `This link does not work. ${HELP}`);
    const { runtime, release } = await areas.enter(found.areaId);
    releaseAfter(res, release);
    if (!watched.has(runtime)) {
      watched.add(runtime);
      runtime.onCall(({ status }, track) => {
        if (!track || !['COMPLETED', 'CANCELLED', 'INTERRUPTED'].includes(status)) return;
        ended.set(track, status);
        if (ended.size > KEEP_ENDED) ended.delete(ended.keys().next().value);
      });
    }
    return { runtime, hospitalName: found.hospitalName };
  }

  router.post('/open', async (req, res) => {
    const { code } = requireObject(req.body, ['code']);
    const { runtime, hospitalName } = await enter(code, res);
    const { centre, bbox, radiusKm = null } = runtime.area;
    res.json({ hospitalName, centre, bbox, radiusKm, types: typesOf(runtime.runner.getWorld()) });
  });

  router.post('/', async (req, res) => {
    const body = requireObject(req.body, ['code', 'position', 'phone', 'type', 'answers', 'requestKey']);
    const { runtime } = await enter(body.code, res);
    const { runner, graph, area, emergencies } = runtime;
    const answers = requireObject(body.answers, QUESTIONS);
    if (QUESTIONS.some((question) => typeof answers[question] !== 'boolean')) throw invalidInput(`answers must say true or false for ${QUESTIONS.join(', ')}`);
    const yes = QUESTIONS.filter((question) => answers[question]);
    const { type, severity } = requireEmergencyDetails({ type: body.type, severity: yes.length > 0 ? CRITICAL : SERIOUS });
    const phone = requirePhone(body.phone);
    if (typeof body.requestKey !== 'string' || !/^[\w-]{16,100}$/.test(body.requestKey)) throw invalidInput('requestKey must have 16 to 100 letters, digits or - and _');
    const outside = () => new HttpError(400, 'OUTSIDE_AREA', 'This place is outside the area of this hospital. Call 112 or 108.');
    if (!isInArea(area, requirePosition(body.position, 'position'))) throw outside();
    let node;
    try { node = requireNodeNear(graph, body.position, 'position'); } catch { throw outside(); }

    // The link can be made again from the same request, so a second press of the button gives the same answer.
    const requestKey = `booking-${hashOf(body.requestKey).slice(0, 40)}`;
    const code = createHmac('sha256', bookings.secret).update(`booking ${requestKey}`).digest('base64url');
    const track = hashOf(code);
    const world = runner.getWorld();
    if (ended.has(track)) throw new HttpError(409, 'KEY_USED', 'This trip is over. Open the link again for a new one.');
    if (world.emergencies.some(({ booking }) => booking?.track === track)) { res.status(200).json({ code }); return; }

    const visitor = clientAddress(req, behindProxy);
    if (limiter.isBlocked(visitor)) throw new HttpError(429, 'TOO_MANY', `Too many requests from here. Wait ${Math.ceil(limiter.retryAfter(visitor) / 60)} minutes. ${HELP}`);
    const open = world.emergencies.filter(({ booking }) => booking);
    if (open.some(({ booking }) => booking.phone === phone)) throw new HttpError(409, 'ALREADY_BOOKED', `An ambulance was already requested with this phone number. ${HELP}`);
    if (open.length >= MOST_OPEN) throw new HttpError(503, 'TOO_BUSY', `Too many people are waiting here. ${HELP}`);
    if (!typesOf(world).includes(type)) throw new HttpError(409, 'NO_BED', `No hospital here can take this patient now. Call 112 or 108.`);
    limiter.add(visitor);
    const { id } = runner.createEmergency({ id: emergencies.newId(), type, severity, nodeId: node.id, pin: body.position, requestKey, createdBy: 'booking page', booking: { phone, answers: yes, track } });
    res.status(201).json({ code, saved: await runtime.waitUntilSaved(id) });
  });

  // The private link of one patient. It shows this trip and nothing else, and ends with it.
  router.post('/track', (req, res) => {
    const code = requireCode(requireObject(req.body, ['code']).code);
    const track = hashOf(code);
    for (const { runner, getSnapshot, getTrip } of bookings ? areas.list() : []) {
      const call = runner.getWorld().emergencies.find(({ booking }) => booking?.track === track);
      if (!call) continue;
      const { ambulances } = getSnapshot().payload;
      res.json(trackView(call, ambulances.find(({ id }) => id === call.ambulanceId), runner.getWorld(), getTrip(call.ambulanceId)));
      return;
    }
    if (ended.has(track)) throw new HttpError(410, 'TRIP_ENDED', ended.get(track) === 'COMPLETED' ? 'The patient has arrived at the hospital. This link has ended.' : 'This trip was cancelled. This link has ended.');
    throw new HttpError(404, 'NO_LINK', `This link does not work any more. ${HELP}`);
  });
  return router;
}

/** Only what the patient needs. Nothing about other calls, and no name of a driver. */
export function trackView(call, ambulance, world, trip) {
  const { status, severity, type, pin, hospitalName, noRoute = false } = call;
  const lost = ambulance && isLost(world.ambulances.find(({ id }) => id === ambulance.id));
  return {
    status, severity, type, patient: pin, hospitalName,
    noneFree: status === 'WAITING' && (noRoute || !world.ambulances.some(canDispatch)),
    ambulance: ambulance ? {
      code: ambulance.code, source: ambulance.location === 'DEMO' ? 'SIMULATOR' : 'GPS', // LOST: it was a phone
      // An old place is never shown as if it was the current one.
      position: lost ? null : ambulance.position, lost, ageSeconds: ambulance.gps?.ageSeconds ?? null,
      metersLeft: lost ? null : ambulance.metersLeft, etaSeconds: lost ? null : ambulance.etaSeconds, route: lost ? null : ambulance.route,
    } : null,
    toHospital: trip?.toHospital ? { meters: trip.toHospital.meters, seconds: trip.toHospital.seconds } : null,
  };
}
