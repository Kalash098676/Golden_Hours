// What the shadow pilot has shown: how wrong our estimates were, and how often people decided the same. Pure.
// It never says how much time could be saved: nobody drove where the program wanted.

import { quantile } from './experiment.js';

export const FEW = 10; // below this, the worst tenth is one or two trips
export const ENOUGH = 30; // below this, a page has to warn. A rule of thumb, not a proof
const VERY_SHORT_SECONDS = 60; // the vehicle was nearly there, so the estimate could not be wrong

function countBy(values) {
  const counts = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

const wasSilent = ({ silences = [] }, from, to) => silences.some((gap) => gap.from < to && (gap.to ?? Infinity) > from);

/** Seconds later than estimated (negative: earlier), or why this drive is no measurement. */
function measure(call, { leg, start, end, decision, changes }) {
  const estimate = call.routes?.find((route) => route.leg === leg && !route.reroute)?.seconds;
  const [from, to] = [call.times[start], call.times[end]];
  if (from == null || to == null) return 'not_reached';
  if (call.timesEstimated) return 'times_guessed';
  if (decision?.late) return 'recorded_late';
  if (changes) return 'changed';
  if (estimate == null) return 'no_estimate';
  if (wasSilent(call, from, to)) return 'silent';
  if (estimate < VERY_SHORT_SECONDS) return 'very_short';
  return to - from - estimate;
}

function errors(results) {
  const measured = results.filter((result) => typeof result === 'number').sort((a, b) => a - b);
  const sizes = measured.map(Math.abs).sort((a, b) => a - b);
  const at = (list, share) => Math.round(quantile(list, share));
  return {
    count: measured.length,
    medianError: measured.length > 0 ? at(measured, 0.5) : null, // above 0: later than estimated
    medianSize: measured.length > 0 ? at(sizes, 0.5) : null,
    p90Size: measured.length >= FEW ? at(sizes, 0.9) : null,
    enough: measured.length >= ENOUGH,
    left: countBy(results.filter((result) => typeof result === 'string')),
  };
}

function agreement(calls, part) {
  const decisions = calls.map(({ decision }) => decision?.[part]).filter(Boolean);
  const known = decisions.filter(({ id }) => id !== 'outside');
  const compared = known.filter(({ same }) => typeof same === 'boolean');
  const different = compared.filter(({ same }) => !same);
  const same = compared.length - different.length;
  return {
    count: compared.length, same, share: compared.length > 0 ? same / compared.length : null, enough: compared.length >= ENOUGH,
    reasons: countBy(different.filter(({ reason }) => reason).map(({ reason }) => reason)),
    noReason: different.filter(({ reason }) => !reason).length,
    noSuggestion: known.length - compared.length,
    ...(part === 'ambulance' && { outside: decisions.length - known.length }),
  };
}

/** How long the place of a vehicle was unknown during trips. */
function gapsOf(calls) {
  const trips = calls
    .map(({ times, closed, silences = [] }) => ({ from: times.assigned, to: times.atHospital ?? closed?.simTime, silences }))
    .filter(({ from, to }) => from != null && to != null && to > from);
  const lengths = trips.flatMap(({ to, silences }) => silences.map((gap) => Math.min(gap.to ?? to, to) - gap.from));
  const sum = (list) => list.reduce((total, value) => total + value, 0);
  return {
    trips: trips.length, withGap: trips.filter(({ silences }) => silences.length > 0).length, gaps: lengths.length,
    longestSeconds: lengths.length > 0 ? Math.round(Math.max(...lengths)) : null,
    share: trips.length > 0 ? sum(lengths) / sum(trips.map(({ from, to }) => to - from)) : null,
  };
}

const patientDrive = (call) => measure(call, {
  leg: 'TO_PATIENT', start: 'assigned', end: 'atPatient', decision: call.decision.ambulance, changes: (call.reassigned?.length ?? 0) > 1,
});

/** The rule for leaving shadow mode asks for enough critical calls, so each urgency is counted for itself. */
function urgencyRow(severity, calls, seen) {
  const of = (list) => list.filter((call) => call.severity === severity);
  const { count: trips, medianSize, enough: enoughTrips } = errors(of(seen).map(patientDrive));
  const { count: compared, share, enough: enoughCompared } = agreement(of(calls), 'ambulance');
  return { severity, calls: of(calls).length, trips, medianSize, enoughTrips, compared, share, enoughCompared };
}

/** @param {object[]} data.calls  saved calls with a suggestion  @param {{ reason: string }[]} data.missed */
export function shadowReport({ calls, missed }) {
  const decided = calls.filter(({ decision }) => decision?.ambulance);
  const cancelled = calls.filter(({ status, decision }) => status === 'CANCELLED' && !decision?.ambulance).length;
  const seen = decided.filter(({ decision }) => decision.ambulance.id !== 'outside');
  return {
    calls: { entered: calls.length, decided: decided.length, cancelled, open: calls.length - decided.length - cancelled },
    eta: {
      toPatient: errors(seen.map(patientDrive)),
      toHospital: errors(seen.filter(({ decision }) => decision.hospital).map((call) => measure(call, {
        leg: 'TO_HOSPITAL', start: 'leftScene', end: 'atHospital', decision: call.decision.hospital, changes: call.routes.filter(({ leg, reroute }) => leg === 'TO_HOSPITAL' && !reroute).length > 1,
      }))),
    },
    ambulance: agreement(calls, 'ambulance'),
    hospital: agreement(calls, 'hospital'),
    bySeverity: [1, 2, 3].map((severity) => urgencyRow(severity, calls, seen)),
    gaps: gapsOf(seen),
    missed: { count: missed.length, reasons: countBy(missed.map(({ reason }) => reason)) },
  };
}
