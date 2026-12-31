// Asks the browser once where this device is. The answer stays on this page and is never sent to our server.

const PROBLEMS = {
  1: 'Your browser does not allow this website to see your place. Allow it in the settings of the browser, or search for a place.',
  2: 'This device does not know its place right now. Search for a place instead.',
  3: 'This took too long. Try again, or search for a place.',
};

/** @returns {Promise<{ position: number[], accuracy: number }>} */
export const askOwnPlace = (geolocation = globalThis.navigator?.geolocation) => new Promise((resolve, reject) => {
  if (!geolocation) {
    reject(new Error('This browser cannot tell your place. Search for a place instead.'));
    return;
  }
  geolocation.getCurrentPosition(
    ({ coords: { latitude, longitude, accuracy } }) => resolve({ position: [latitude, longitude], accuracy }),
    ({ code }) => reject(new Error(PROBLEMS[code] ?? PROBLEMS[2])),
    { enableHighAccuracy: true, timeout: 15_000, maximumAge: 10_000 },
  );
});
