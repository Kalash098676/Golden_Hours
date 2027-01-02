// Reads settings from environment variables and checks them once at startup,
// so a bad setting fails immediately with a clear message.

import { isPushKey } from './sim/push.js';
import { SMS_PROVIDERS } from './sim/sms.js';

export const ALLOWED_SPEEDS = [1, 5, 10];

export const isPhoneNumber = (text) => typeof text === 'string' && /^\+?[\d -]{3,20}$/.test(text) && /\d{3}/.test(text.replace(/[ -]/g, ''));

/** @param {Record<string, string | undefined>} env */
export function readConfig(env = process.env) {
  const problems = [];

  const mongoUri = env.MONGODB_URI?.trim() ?? '';
  if (!/^mongodb(\+srv)?:\/\//.test(mongoUri)) {
    problems.push('MONGODB_URI must start with mongodb:// or mongodb+srv://');
  }

  const port = Number(env.PORT || 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    problems.push('PORT must be a whole number from 1 to 65535');
  }

  const simSpeed = Number(env.SIM_SPEED || 1);
  if (!ALLOWED_SPEEDS.includes(simSpeed)) {
    problems.push(`SIM_SPEED must be one of ${ALLOWED_SPEEDS.join(', ')}`);
  }

  const fleetMode = env.FLEET_MODE?.trim() || 'simulation';
  if (!['simulation', 'real'].includes(fleetMode)) problems.push('FLEET_MODE must be simulation or real');
  if (fleetMode === 'real' && simSpeed !== 1) problems.push('SIM_SPEED must be 1 when FLEET_MODE is real');

  // Real ambulances are only watched, unless somebody turns that off on purpose.
  const shadowMode = env.SHADOW_MODE?.trim() || (fleetMode === 'real' ? 'on' : 'off');
  if (!['on', 'off'].includes(shadowMode)) problems.push('SHADOW_MODE must be on or off');
  if (shadowMode === 'on' && fleetMode !== 'real') problems.push('SHADOW_MODE=on needs FLEET_MODE=real');

  const sharing = env.AMBULANCE_SHARING?.trim() || 'all';
  if (!['all', 'own'].includes(sharing)) problems.push('AMBULANCE_SHARING must be all or own');
  if (sharing === 'own' && fleetMode !== 'real') problems.push('AMBULANCE_SHARING=own needs FLEET_MODE=real');

  const patientDataDays = Number(env.PATIENT_DATA_DAYS?.trim() || 30);
  if (!Number.isInteger(patientDataDays) || patientDataDays < 1 || patientDataDays > 3650) problems.push('PATIENT_DATA_DAYS must be a whole number from 1 to 3650');

  const alertUrl = env.ALERT_WEBHOOK_URL?.trim() || null;
  // The address is a secret, so the message does not repeat it.
  if (alertUrl && !(URL.canParse(alertUrl) && /^(https:|http:\/\/127\.0\.0\.1[:/])/.test(alertUrl))) problems.push('ALERT_WEBHOOK_URL must be a complete https address');

  const serviceArea = env.SERVICE_AREA?.trim() ? env.SERVICE_AREA.split(',').map(Number) : null;
  if (serviceArea) {
    const [south, west, north, east] = serviceArea;
    const isArea = serviceArea.length === 4 && south >= -90 && north <= 90 && west >= -180 && east <= 180 && south < north && west < east;
    if (!isArea) problems.push('SERVICE_AREA must be south,west,north,east in degrees, such as 12.80,77.40,13.10,77.80');
  }

  // The areas of hospitals that register, see docs/MULTI_AREA.md.
  const wholeNumber = (name, fallback, most) => {
    const value = Number(env[name]?.trim() || fallback);
    if (!Number.isInteger(value) || value < 1 || value > most) problems.push(`${name} must be a whole number from 1 to ${most}`);
    return value;
  };
  const maxAreaRadiusKm = wholeNumber('MAX_AREA_RADIUS_KM', 5, 10);
  const maxLiveAreas = wholeNumber('MAX_LIVE_AREAS', 6, 100);
  const maxLiveRoads = wholeNumber('MAX_LIVE_ROADS', 65_000, 10_000_000); // about 100 MB, see docs/MULTI_AREA.md
  const areaMarginKm = Number(env.AREA_MARGIN_KM?.trim() || 1);
  if (!(areaMarginKm >= 0 && areaMarginKm <= 3)) problems.push('AREA_MARGIN_KM must be a number from 0 to 3');
  const overpassUrl = env.OVERPASS_URL?.trim() || null;
  // It can contain a key, so the message does not repeat it.
  if (overpassUrl && !(URL.canParse(overpassUrl) && /^(https:|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(overpassUrl))) problems.push('OVERPASS_URL must be a complete https address, such as https://example.org/api/interpreter');
  const areaIdleMinutes = wholeNumber('AREA_IDLE_MINUTES', 10, 1440);

  const trackerSecret = env.TRACKER_SECRET?.trim() || null;
  if (trackerSecret && trackerSecret.length < 32) problems.push('TRACKER_SECRET must have at least 32 characters');
  if (trackerSecret && fleetMode !== 'real') problems.push('TRACKER_SECRET needs FLEET_MODE=real');

  const standby = env.STANDBY?.trim() || 'off';
  if (!['on', 'off'].includes(standby)) problems.push('STANDBY must be on or off');
  if (standby === 'on' && fleetMode !== 'real') problems.push('STANDBY=on needs FLEET_MODE=real');

  const pushKey = env.PUSH_PRIVATE_KEY?.trim() || null;
  if (pushKey && !isPushKey(pushKey)) problems.push('PUSH_PRIVATE_KEY must come from "npm run make:push-key"');
  const site = (env.ALLOWED_ORIGINS ?? '').split(',').map((origin) => origin.trim()).find((origin) => origin.startsWith('https://')) ?? null;
  if (pushKey && !site) problems.push('PUSH_PRIVATE_KEY needs an https address in ALLOWED_ORIGINS');

  const smsProvider = env.SMS_PROVIDER?.trim() || null;
  if (smsProvider && !SMS_PROVIDERS.includes(smsProvider)) problems.push(`SMS_PROVIDER must be empty or one of ${SMS_PROVIDERS.join(', ')}`);

  const dispatchPhone = env.DISPATCH_PHONE?.trim() || null;
  if (dispatchPhone && !isPhoneNumber(dispatchPhone)) problems.push('DISPATCH_PHONE must be a phone number such as +91 80 0000 0000');

  const jwtSecret = env.JWT_SECRET?.trim() ?? '';
  if (jwtSecret.length < 32) {
    problems.push('JWT_SECRET must have at least 32 characters. Run "npm run setup:env" to create one');
  }

  if (problems.length > 0) {
    throw new Error(
      `Invalid settings:\n- ${problems.join('\n- ')}\nSee .env.example for all settings.`,
    );
  }

  return {
    mongoUri,
    mongoDb: env.MONGODB_DB || 'goldenhour',
    // Render sets RENDER itself. Its visitors arrive from outside the machine,
    // so listening on 127.0.0.1 can never work there.
    host: env.RENDER ? '0.0.0.0' : env.HOST || '127.0.0.1',
    behindProxy: Boolean(env.RENDER), // visitors arrive through Render's proxy
    port,
    simSpeed,
    realOnly: fleetMode === 'real',
    shadow: shadowMode === 'on',
    patientDataDays,
    ownOnly: sharing === 'own',
    alertUrl,
    serviceArea,
    maxAreaRadiusKm,
    maxLiveAreas,
    maxLiveRoads,
    areaIdleMinutes,
    overpassUrl,
    areaMarginKm,
    trackerSecret,
    standby: standby === 'on',
    push: pushKey && { privateKey: pushKey, site },
    smsProvider,
    dispatchPhone,
    jwtSecret,
    allowedOrigins: (env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, '')) // browsers send it without a slash
      .filter(Boolean),
  };
}
