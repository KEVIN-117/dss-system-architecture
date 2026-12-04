import { afterEach, expect, it, vi } from 'vitest';
import { buildXlsx, XLSX_TIMEOUT_MS } from './xlsx';

// The chunk request hangs: the dynamic import never settles.
vi.mock('write-excel-file/universal', () => new Promise(() => undefined));

afterEach(() => {
  vi.useRealTimers();
});

it('rejects when the library never finishes loading', async () => {
  vi.useFakeTimers();
  const settled = expect(buildXlsx(['a'], [{ header: 'Nombre', get: (row) => row }])).rejects.toThrow(/tiempo/i);
  await vi.advanceTimersByTimeAsync(XLSX_TIMEOUT_MS);
  await settled;
});
