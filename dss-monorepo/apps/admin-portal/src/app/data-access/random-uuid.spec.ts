import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUuid } from './random-uuid';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('randomUuid', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the native crypto.randomUUID when present', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'native-uuid' });
    expect(randomUuid()).toBe('native-uuid');
  });

  it('falls back to getRandomValues when randomUUID is missing (insecure context)', () => {
    const getRandomValues = vi.fn((array: Uint8Array) => {
      array.fill(0xff);
      return array;
    });
    vi.stubGlobal('crypto', { getRandomValues });
    const id = randomUuid();
    expect(getRandomValues).toHaveBeenCalledTimes(1);
    expect(id).toMatch(V4);
    expect(id).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });

  it('throws when no crypto is available', () => {
    vi.stubGlobal('crypto', undefined);
    expect(() => randomUuid()).toThrow();
  });
});
