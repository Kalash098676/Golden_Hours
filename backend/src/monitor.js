// Finds problems that an operator has to know about and sends them to a chat.
// The texts never contain a patient, a place or a name, because they leave the system.

import { isLost } from './core/duty.js';
import { isStuck } from './core/isolate.js';
import { isUnanswered } from './core/offers.js';
import { equipmentDoubt } from './core/suitability.js';
import { logLine } from './http/requestLog.js';

const WAITING_TOO_LONG = 5 * 60; // seconds
const MANY_ERRORS = 5;
export const MANY_LOGINS = 30; // in 5 minutes. People who mistype need far fewer
const BACKUP_HOURS = 26; // one a day, with two hours to spare
const ERROR_WINDOW_MS = 5 * 60_000;
const MAX_UNSENT = 20;

/** With real ambulances: how long until a problem that stays is told again. Nobody can make a backup in 10 minutes at night. */
export const remindAfter = (key) => (key === 'backup' ? 24 * 3600_000 : 10 * 60_000);

/** Counts failed requests or logins of the last minutes. */
export function createErrorCounter(now = Date.now) {
  let times = [];
  const recent = () => { times = times.filter((time) => now() - time < ERROR_WINDOW_MS); return times.length; };
  return { add() { recent(); times.push(now()); }, recent };
}

/**
 * @param {Date | null} [now.backupAt]  the last backup, null if there was never one, undefined if nobody knows
 * @returns {Map<string, string>}  what is wrong now: a fixed key and a text
 */
export function findProblems({ world, realOnly, databaseOk, savingLate, errors, failedLogins = 0, backupAt, now = Date.now() }) {
  const problems = new Map();
  if (!databaseOk) problems.set('database', 'The database does not answer.');
  if (savingLate) problems.set('saving', `Calls are not being saved. A restart could lose them.${realOnly ? ' Use the paper process until this is solved.' : ''}`);
  if (errors >= MANY_ERRORS) problems.set('errors', 'Many requests fail because of an error in the server. See its log.');
  if (failedLogins >= MANY_LOGINS) problems.set('logins', 'Many logins fail. Somebody may be guessing passwords. Look at Manage > Activity.');
  if (realOnly) { // simulated patients wait without anybody being in danger
    const waiting = world.emergencies.filter(({ status, times }) => status === 'WAITING' && world.simTime - times.created > WAITING_TOO_LONG);
    if (waiting.length > 0) problems.set('waiting', world.shadow ? 'The real ambulance of a call has not been recorded for more than 5 minutes.' : 'A call has been waiting for an ambulance for more than 5 minutes.');
    if ([...world.emergencies, ...world.ambulances].some(isStuck)) problems.set('stuck', 'The system cannot go on with a call by itself. A dispatcher has to decide.');
    const onTrip = world.ambulances.filter(({ emergencyId }) => emergencyId);
    if (onTrip.some(isLost)) problems.set('lost', 'An ambulance on a trip sends no location.');
    if (world.emergencies.some((call) => isUnanswered(call) && call.offer.late)) problems.set('answer', 'The crew of an ambulance has not accepted its call. Somebody has to phone them.');
    if (world.emergencies.some(({ askPerson }) => askPerson)) problems.set('nobody', 'No crew has accepted a call. A dispatcher has to decide.');
    if (backupAt === null || (backupAt && now - backupAt > BACKUP_HOURS * 3600_000)) problems.set('backup', `There is no backup of the last ${BACKUP_HOURS} hours. Run "npm run backup".`);
    // In shadow mode people have chosen the ambulance, and they know what is on board.
    if (!world.shadow && world.emergencies.some(({ severity, ambulanceId }) => ambulanceId && equipmentDoubt(severity, world.ambulances.find(({ id }) => id === ambulanceId)?.level) === 'BASIC')) {
      problems.set('equipment', 'A critical patient has an ambulance with basic life support only. A dispatcher has to check it.');
    }
    if (world.emergencies.some(({ noOwnAmbulance }) => noOwnAmbulance)) {
      problems.set('sharing', 'A call has no ambulance of its own hospital. A dispatcher has to decide.');
    }
    if (world.emergencies.some(({ hospitalAnswer }) => hospitalAnswer?.accepted === false)) {
      problems.set('refused', 'A hospital refused a patient who is on the way to it. A dispatcher has to decide.');
    }
    if (world.emergencies.some(({ status, hospitalId }) => status === 'ON_SCENE' && !hospitalId)) {
      problems.set('hospital', world.shadow ? 'The hospital of a patient has not been recorded.' : 'An ambulance with a patient has no suitable hospital.');
    }
  }
  return problems;
}

/**
 * Tells once when a problem begins and once when it ends. A problem has to be there in two checks in a row, so a
 * short hiccup stays quiet. What could not be sent is tried again at the next check.
 * With remindMs, a problem that stays is told again after that time, because one message is easily missed. It can be a
 * function of the key.
 * @param {() => Promise<Map<string, string>>} look
 * @param {(text: string) => Promise<void>} send
 */
export function createMonitor({ look, send, remindMs = Infinity, now = Date.now, onError = console.error }) {
  const waitOf = typeof remindMs === 'function' ? remindMs : () => remindMs;
  const seen = new Map(); // key -> { text, told: when it was told, or null }
  const unsent = [];
  let checking = false;

  const tell = (text) => {
    unsent.push(text);
    if (unsent.length > MAX_UNSENT) unsent.shift();
  };

  return {
    tell,
    async check() {
      if (checking) return;
      checking = true;
      try {
        const problems = await look();
        for (const [key, text] of problems) {
          const known = seen.get(key);
          if (!known) seen.set(key, { text, told: null });
          else if (known.told === null || now() - known.told >= waitOf(key)) {
            tell(`${known.told === null ? 'Problem' : 'Still a problem'}: ${text}`);
            known.told = now();
          }
        }
        for (const [key, { text, told }] of seen) {
          if (problems.has(key)) continue;
          seen.delete(key);
          if (told !== null) tell(`Solved: ${text}`);
        }
        while (unsent.length > 0) {
          await send(unsent[0]);
          unsent.shift();
        }
      } catch (error) {
        onError(`Could not send an alert: ${error.message}`);
      } finally {
        checking = false;
      }
    },
  };
}

/**
 * Sends a text to a chat. The address is a secret: whoever has it can write there. So it never appears in an error.
 * @param {string | null} url  a webhook of Slack, Discord or Google Chat, or a topic of ntfy. Null only writes the log.
 */
export function createSender(url, { ask = fetch, log = (message) => logLine('warn', 'ALERT', { message }) } = {}) {
  return async (text) => {
    const message = `GoldenHour: ${text}`;
    log(message);
    if (!url) return;
    const { hostname } = new URL(url);
    const isPlain = hostname === 'ntfy.sh';
    const body = isPlain ? message : JSON.stringify(/(^|\.)discord(app)?\.com$/.test(hostname) ? { content: message } : { text: message });
    let response;
    try {
      response = await ask(url, { method: 'POST', headers: { 'Content-Type': isPlain ? 'text/plain' : 'application/json' }, body, signal: AbortSignal.timeout(5000) });
    } catch {
      throw new Error('the alert address does not answer');
    }
    if (!response.ok) throw new Error(`the alert address answered ${response.status}`);
  };
}
