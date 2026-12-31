// The numbers of the shadow pilot. All calls are made up.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENOUGH, FEW, shadowReport } from '../src/core/shadowReport.js';

/** A finished call. `late`: how many seconds after our estimate the patient was reached. */
function call({ late = 0, estimate = 300, same = true, reason, hospitalSame = true, ...more } = {}) {
  const decision = (value, why) => ({ id: 'x', same: value, late: false, ...(why && { reason: why }) });
  return {
    status: 'COMPLETED', reassigned: [{}], times: { created: 1000, assigned: 1060, atPatient: 1060 + estimate + late, leftScene: 2000, atHospital: 2000 + 400 + late },
    routes: [{ leg: 'TO_PATIENT', seconds: estimate }, { leg: 'TO_PATIENT', seconds: 5, reroute: true }, { leg: 'TO_HOSPITAL', seconds: 400 }],
    suggestion: { ambulance: { id: 'x' }, hospital: { id: 'x' } }, decision: { ambulance: decision(same, reason), hospital: decision(hospitalSame) }, ...more,
  };
}

test('the error of the estimates: median and the worst tenth, with the number of trips', () => {
  const { eta } = shadowReport({ calls: [-60, 0, 30, 60, 90, 120, 150, 180, 240, 600].map((late) => call({ late })), missed: [] });
  assert.deepEqual(eta.toPatient, { count: 10, medianError: 105, medianSize: 105, p90Size: 276, enough: false, left: {} });
  assert.equal(eta.toHospital.count, 10);
});

test('a trip that cannot be measured is left out, and the report says how many and why', () => {
  const base = call();
  const calls = [
    call(), call({ estimate: 40 }), call({ timesEstimated: true }), call({ reassigned: [{}, {}] }),
    { ...base, decision: { ...base.decision, ambulance: { ...base.decision.ambulance, late: true } } },
    { ...base, routes: [{ leg: 'TO_PATIENT', seconds: null }] },
    { ...base, silences: [{ from: 1100, to: 1200 }] },
    { ...base, status: 'INTERRUPTED', times: { ...base.times, atPatient: null } },
  ];
  const { toPatient } = shadowReport({ calls, missed: [] }).eta;
  assert.equal(toPatient.count, 1);
  assert.deepEqual(toPatient.left, { very_short: 1, times_guessed: 1, changed: 1, recorded_late: 1, no_estimate: 1, silent: 1, not_reached: 1 });
});

test('agreement, with the reasons for each difference', () => {
  const calls = [
    call(), call(), call({ same: false, reason: 'crew_busy' }), call({ same: false, reason: 'crew_busy' }), call({ same: false }), call({ same: null }),
    { ...call(), decision: { ambulance: { id: 'outside', same: false } }, status: 'INTERRUPTED' },
  ];
  const { ambulance, hospital } = shadowReport({ calls, missed: [] });
  assert.deepEqual(ambulance, { count: 5, same: 2, share: 0.4, enough: false, reasons: { crew_busy: 2 }, noReason: 1, noSuggestion: 1, outside: 1 });
  assert.deepEqual([hospital.count, hospital.share], [6, 1]);
});

test('calls without a decision, missed calls and gaps are counted too', () => {
  const calls = [
    call({ silences: [{ from: 1100, to: 1160 }, { from: 1200, to: 1320 }] }), call(),
    { status: 'WAITING', suggestion: {}, times: { created: 0 } }, { status: 'CANCELLED', suggestion: {}, times: { created: 0 } },
    call({ status: 'INTERRUPTED', times: { assigned: 1000, atPatient: 1500, atHospital: null }, closed: { simTime: 3000 }, silences: [{ from: 2000, to: null }] }),
  ];
  const report = shadowReport({ calls, missed: [{ reason: 'too_busy' }, { reason: 'too_busy' }, { reason: 'forgotten' }] });
  assert.deepEqual(report.calls, { entered: 5, decided: 3, cancelled: 1, open: 1 });
  assert.deepEqual(report.missed, { count: 3, reasons: { too_busy: 2, forgotten: 1 } });
  assert.deepEqual([report.gaps.trips, report.gaps.withGap, report.gaps.gaps, report.gaps.longestSeconds], [3, 2, 3, 1000]);
  assert.ok(report.gaps.share > 0.2 && report.gaps.share < 0.3);
});

test('nothing gives no numbers, and no number comes without its sample size', () => {
  const empty = shadowReport({ calls: [], missed: [] });
  assert.deepEqual([empty.eta.toPatient.medianError, empty.eta.toPatient.p90Size, empty.ambulance.share, empty.gaps.share], [null, null, null, null]);
  const few = shadowReport({ calls: Array.from({ length: FEW - 1 }, () => call()), missed: [] });
  assert.equal(few.eta.toPatient.p90Size, null, 'the worst tenth of so few trips is chance');
  assert.equal(shadowReport({ calls: Array.from({ length: ENOUGH }, () => call()), missed: [] }).ambulance.enough, true);
  for (const part of [few.eta.toPatient, few.eta.toHospital, few.ambulance, few.hospital]) assert.ok(Number.isInteger(part.count) && 'enough' in part);
  assert.doesNotMatch(JSON.stringify(few), /sav|faster|better/i, 'no claim about time saved');
});

test('each urgency has its own row, with its own sample size', () => {
  const calls = [
    ...Array.from({ length: ENOUGH }, () => ({ ...call({ late: 60 }), severity: 1 })), { ...call({ late: -30, same: false }), severity: 2 },
  ];
  const { bySeverity } = shadowReport({ calls, missed: [] });
  assert.deepEqual(bySeverity.map(({ severity }) => severity), [1, 2, 3]);
  assert.deepEqual(bySeverity[0], { severity: 1, calls: ENOUGH, trips: ENOUGH, medianSize: 60, enoughTrips: true, compared: ENOUGH, share: 1, enoughCompared: true });
  assert.deepEqual([bySeverity[1].trips, bySeverity[1].share, bySeverity[1].enoughCompared], [1, 0, false]);
  assert.deepEqual([bySeverity[2].calls, bySeverity[2].medianSize, bySeverity[2].share], [0, null, null]);
});
