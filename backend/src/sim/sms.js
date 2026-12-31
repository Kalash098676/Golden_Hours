// The place where a real SMS service would be connected. There is none: it needs a paid account, and in India also a
// registered sender and text. The fake one only writes a line into the log, and nobody gets anything.

export const SMS_PROVIDERS = ['fake'];

const hide = (number) => `${'*'.repeat(Math.max(0, number.length - 3))}${number.slice(-3)}`;

/** @returns {null | ((number: string, text: string) => Promise<void>)}  a real one must throw when it could not send */
export function createSms(provider, { log = console.warn } = {}) {
  if (provider !== 'fake') return null;
  return async (number, text) => log(`FAKE SMS, nobody gets it. To ${hide(number)}: ${text}`);
}
