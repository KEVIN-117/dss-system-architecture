/**
 * Some Node versions expose a broken experimental `localStorage` global that
 * shadows jsdom's. Install a small in-memory Storage when it is unusable.
 */
function usable(storage: Storage | undefined): boolean {
  return !!storage && typeof storage.getItem === 'function';
}

if (!usable(window.localStorage)) {
  const data = new Map<string, string>();
  const storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => void data.delete(key),
    setItem: (key: string, value: string) => void data.set(key, String(value)),
  } as Storage;
  Object.defineProperty(window, 'localStorage', {
    value: storage,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
  });
}
