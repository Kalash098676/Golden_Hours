// Lets the server wake this phone for a new call, also when it is locked. The message itself is empty.

const toBytes = (text) => Uint8Array.from(globalThis.atob(text.replaceAll('-', '+').replaceAll('_', '/')), (letter) => letter.charCodeAt(0));

/** @returns {'unsupported' | 'blocked' | 'off' | 'on'} */
export async function pushState(pushKey, { worker = navigator.serviceWorker, Notice = globalThis.Notification, Push = globalThis.PushManager } = {}) {
  if (!pushKey || !worker || !Notice || !Push) return 'unsupported';
  if (Notice.permission === 'denied') return 'blocked';
  const registration = await worker.getRegistration('/');
  return Notice.permission === 'granted' && (await registration?.pushManager.getSubscription()) ? 'on' : 'off';
}

/** Call it from a tap, because the browser asks the driver. */
export async function turnOnPush(pushKey, save, { worker = navigator.serviceWorker, Notice = globalThis.Notification } = {}) {
  if ((await Notice.requestPermission()) !== 'granted') return Notice.permission === 'denied' ? 'blocked' : 'off';
  await worker.register('/push-worker.js');
  const registration = await worker.ready;
  await (await registration.pushManager.getSubscription())?.unsubscribe(); // it may belong to another key
  const { endpoint } = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(pushKey) });
  await save(endpoint);
  return 'on';
}
