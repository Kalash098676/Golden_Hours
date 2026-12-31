/** A command that breaks a rule of the simulation, such as removing a busy ambulance. */
export class RuleError extends Error {
  /** @param {string} [code]  for a page that has to act on it */
  constructor(message, code = 'NOT_POSSIBLE_NOW') {
    super(message);
    this.code = code;
  }
}
