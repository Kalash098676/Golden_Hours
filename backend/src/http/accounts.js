// Creates ambulances and logins under the next free name.

import { randomBytes, randomInt } from 'node:crypto';
import { HttpError } from './errors.js';

const MAX_CODE_NUMBER = 999; // AMB-999
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'; // without letters and digits that look alike

/** Saves an ambulance under the next free code. It gets no calls until its driver has set it up. */
export async function createNextAmbulance(ambulances, { homeNodeId, position, hospitalId }) {
  const numbers = (await ambulances.listActive()).map(({ code }) => Number(code.replace('AMB-', '')));
  for (let number = Math.max(0, ...numbers) + 1; number <= MAX_CODE_NUMBER; number++) {
    const ambulance = await ambulances.create({ code: `AMB-${number}`, ...(homeNodeId && { homeNodeId }), ...(position && { position }), hospitalId, duty: 'NEW', mode: null });
    if (ambulance) return ambulance;
  }
  throw new HttpError(409, 'NO_CODES', 'No ambulance codes are free');
}

/** Saves a user under the first name that is free. @param {(n: number) => string} nameOf */
export async function createNextUser(users, nameOf, fields) {
  for (let number = 1; number <= 999; number++) {
    const user = await users.insert({ ...fields, username: nameOf(number) });
    if (user) return user;
  }
  throw new HttpError(409, 'NO_NAMES', 'No usernames are free');
}

/** The secret part of a hospital's booking link. */
export const newBookingCode = () => randomBytes(15).toString('base64url');

/** Easy to read out and to type on a phone, for example k7mq-x9wd-p3ht. */
export const newPassword = () => Array.from({ length: 3 }, () => (
  Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
)).join('-');
