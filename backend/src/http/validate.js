// Small input checks shared by the routes.

import { SEVERITIES, SPECIALTY_FOR_TYPE } from '../core/dispatch.js';
import { isInArea } from '../areas/geometry.js';
import { findNearestNode } from '../core/routing/graph.js';
import { isInside } from '../core/routing/nearby.js';
import { HttpError } from './errors.js';

export const invalidInput = (message) => new HttpError(400, 'INVALID_INPUT', message);

export const MAX_DISTANCE_FROM_ROAD_M = 300;

/** Returns the body if it is an object containing only the allowed fields. */
export function requireObject(body, allowedFields) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw invalidInput('Send a JSON object');
  }
  const unknown = Object.keys(body).find((field) => !allowedFields.includes(field));
  if (unknown) throw invalidInput(`Unknown field: ${unknown}`);
  return body;
}

export function requireWholeNumber(value, field, { min, max }) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw invalidInput(`${field} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

const SPECIALTIES = [...new Set(Object.values(SPECIALTY_FOR_TYPE))];
export const BEDS = { min: 0, max: 500 };

export function requireSpecialties(value) {
  if (!Array.isArray(value) || value.length === 0 || !value.every((item) => SPECIALTIES.includes(item))) {
    throw invalidInput(`specialties must be a list from ${SPECIALTIES.join(', ')}`);
  }
  return [...new Set(value)];
}

/** Checks a new hospital and returns it ready to save. All its beds start free. @param {object | null} graph  null: its map is built later */
export function requireHospitalDetails(graph, body) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 3 || name.length > 60) throw invalidInput('name must have 3 to 60 characters');
  const specialties = requireSpecialties(body.specialties);
  const totalBeds = requireWholeNumber(body.totalBeds, 'totalBeds', { ...BEDS, min: 1 });
  const nodeId = graph ? requireNodeNear(graph, body.position, 'position').id : null;
  requirePosition(body.position, 'position');
  return { name, position: body.position, ...(nodeId && { nodeId }), specialties, totalBeds, freeBeds: totalBeds };
}

/** Checks the type and severity of a new emergency or race. */
export function requireEmergencyDetails({ type, severity }) {
  if (typeof type !== 'string' || !Object.hasOwn(SPECIALTY_FOR_TYPE, type)) {
    throw invalidInput(`type must be one of ${Object.keys(SPECIALTY_FOR_TYPE).join(', ')}`);
  }
  return { type, severity: requireSeverity(severity) };
}

export function requireSeverity(severity) {
  if (typeof severity !== 'number' || !Object.hasOwn(SEVERITIES, severity)) {
    throw invalidInput('severity must be 1 (critical), 2 (serious) or 3 (normal)');
  }
  return severity;
}

// For the crew. The page asks for no name and no phone number, because the trip does not need them.
export const PLACE_FIELDS = { address: 200, landmark: 200, floor: 40, access: 200 };

/** Where exactly the patient is. Null if nothing was written. */
export function requirePlace(body) {
  const place = {};
  for (const [field, most] of Object.entries(PLACE_FIELDS)) {
    const value = body[field] ?? '';
    if (typeof value !== 'string' || value.length > most) throw invalidInput(`${field} must be a text of at most ${most} characters`);
    const text = value.replace(/[\s\p{Cc}]+/gu, ' ').trim();
    if (text) place[field] = text;
  }
  return Object.keys(place).length > 0 ? place : null;
}

const MAX_UNFINISHED = 50;
export function requireRoomForEmergency(world) {
  if (world.emergencies.length >= MAX_UNFINISHED) {
    throw new HttpError(409, 'TOO_MANY', `At most ${MAX_UNFINISHED} emergencies can be open at once`);
  }
}

export function requirePosition(position, field) {
  const isPosition =
    Array.isArray(position) && position.length === 2 && position.every(Number.isFinite) &&
    Math.abs(position[0]) <= 90 && Math.abs(position[1]) <= 180;
  if (!isPosition) throw invalidInput(`${field} must be [latitude, longitude]`);
  return position;
}

/** Turns a clicked [latitude, longitude] into the nearest road node. */
export function requireNodeNear(graph, position, field) {
  requirePosition(position, field);
  // The map also has roads around the service area. They are only for driving through.
  if (graph.serviceBox && !isInside(graph.serviceBox, position)) throw new HttpError(400, 'OUTSIDE_AREA', 'That point is outside the service area');
  const { node, distance } = findNearestNode(graph, position);
  if (distance > MAX_DISTANCE_FROM_ROAD_M) {
    throw new HttpError(400, 'OUTSIDE_AREA', 'That point is too far from the roads on our map');
  }
  return node;
}

/** Where an ambulance waits: inside the circle that the hospital chose. The built-in area has no circle. */
export function requireStartNear(graph, area, position) {
  const node = requireNodeNear(graph, position, 'position');
  if (area?.radiusKm && !isInArea(area, position)) throw new HttpError(400, 'OUTSIDE_AREA', 'Each ambulance has to start inside the service area');
  return node;
}
