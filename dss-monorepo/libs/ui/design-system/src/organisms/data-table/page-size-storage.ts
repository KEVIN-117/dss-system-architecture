import * as React from 'react';

const subscribeHydration = () => () => undefined;
const clientSnapshot = () => true;
const serverSnapshot = () => false;

/** `false` on the server and during hydration, `true` afterwards: `localStorage` is only read once it is `true`. */
export function useHydrated(): boolean {
  return React.useSyncExternalStore(subscribeHydration, clientSnapshot, serverSnapshot);
}

/** Parses a string of digits into an integer above zero; anything else gives `null`. */
export function positiveInt(raw: string | null): number | null {
  if (raw == null || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n > 0 ? n : null;
}

/** Reads a remembered page size; a missing, invalid or out-of-range value, or blocked storage, gives `null`. */
export function readStoredPageSize(storageKey: string, max: number): number | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    const size = positiveInt(raw);
    return size != null && size <= max ? size : null;
  } catch {
    return null;
  }
}

export function storePageSize(storageKey: string, size: number) {
  try {
    window.localStorage.setItem(storageKey, String(size));
  } catch {
    // Storage blocked or full: the size just is not remembered.
  }
}
