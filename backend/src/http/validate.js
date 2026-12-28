// Small input checks shared by the routes.

import { SEVERITIES, SPECIALTY_FOR_TYPE } from '../core/dispatch.js';
import { findNearestNode } from '../core/routing/graph.js';
import { HttpError } from './errors.js';

export const invalidInput = (message) => new HttpError(400, 'INVALID_INPUT', message);

const MAX_DISTANCE_FROM_ROAD_M = 300;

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

/** Checks the type and severity of a new emergency or race. */
export function requireEmergencyDetails({ type, severity }) {
  if (typeof type !== 'string' || !Object.hasOwn(SPECIALTY_FOR_TYPE, type)) {
    throw invalidInput(`type must be one of ${Object.keys(SPECIALTY_FOR_TYPE).join(', ')}`);
  }
  if (typeof severity !== 'number' || !Object.hasOwn(SEVERITIES, severity)) {
    throw invalidInput('severity must be 1 (critical), 2 (serious) or 3 (minor)');
  }
  return { type, severity };
}

/** Turns a clicked [latitude, longitude] into the nearest road node. */
export function requireNodeNear(graph, position, field) {
  const isPosition =
    Array.isArray(position) && position.length === 2 && position.every(Number.isFinite) &&
    Math.abs(position[0]) <= 90 && Math.abs(position[1]) <= 180;
  if (!isPosition) throw invalidInput(`${field} must be [latitude, longitude]`);
  const { node, distance } = findNearestNode(graph, position);
  if (distance > MAX_DISTANCE_FROM_ROAD_M) {
    throw new HttpError(400, 'OUTSIDE_AREA', 'That point is too far from the roads in this simulation');
  }
  return node;
}
