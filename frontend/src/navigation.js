// Hands the place of the patient to the navigation app of the phone. That app, and its company, then know the place.

/** @param {number[]} position  [lat, lon] */
export function navigationLink([lat, lon], agent = globalThis.navigator?.userAgent ?? '') {
  const place = `${lat.toFixed(6)},${lon.toFixed(6)}`;
  if (/android/i.test(agent)) return `geo:${place}?q=${place}`;
  if (/iphone|ipad/i.test(agent)) return `https://maps.apple.com/?daddr=${place}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${place}`;
}
