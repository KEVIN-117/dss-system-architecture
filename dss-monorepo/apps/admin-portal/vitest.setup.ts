import { configure } from '@testing-library/react';

/**
 * Under CI load (several projects tested at once) the first render of an admin table can exceed the 1 s
 * default of `findBy*` / `waitFor`, which made different specs fail at random. Waits get 5 s; the tests
 * themselves get 15 s in vitest.config.mts.
 */
configure({ asyncUtilTimeout: 5000 });

/**
 * jsdom has no ResizeObserver. Radix form controls (the checkbox inside a <form>) measure their bubble
 * input with it, so component tests need a no-op implementation.
 */
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe(): void {
      // jsdom does no layout: nothing to observe.
    }

    unobserve(): void {
      // See observe().
    }

    disconnect(): void {
      // See observe().
    }
  };
}

/**
 * Some Node versions expose a broken experimental `localStorage` global that shadows jsdom's. Install a
 * small in-memory Storage when it is unusable, so the tables can remember their page size.
 */
if (typeof window.localStorage?.getItem !== 'function') {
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
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
}
