// Light or dark. Until someone chooses, the setting of the device counts. public/theme.js sets it first.

import { useSyncExternalStore } from 'react';

const KEY = 'goldenhour.theme';
const listeners = new Set();
const isTheme = (value) => value === 'light' || value === 'dark';

function readSaved() {
  try {
    const saved = localStorage.getItem(KEY);
    return isTheme(saved) ? saved : null;
  } catch { return null; }
}

export const readTheme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

function show(theme) {
  document.documentElement.dataset.theme = theme;
  for (const listener of listeners) listener();
}

export function chooseTheme(theme) {
  try { localStorage.setItem(KEY, theme); } catch { /* the choice then lasts until the page closes */ }
  show(theme);
}

/** Follows the device until there is a choice, and a choice made in another tab. */
export function watchTheme() {
  const device = window.matchMedia('(prefers-color-scheme: dark)');
  const update = () => show(readSaved() ?? (device.matches ? 'dark' : 'light'));
  device.addEventListener('change', update);
  window.addEventListener('storage', ({ key }) => { if (key === KEY || key === null) update(); });
}

const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
export const useTheme = () => useSyncExternalStore(subscribe, readTheme);
