import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildXlsx, downloadXlsx, XLSX_TIMEOUT_MS } from './xlsx';
import { readXlsx } from './xlsx-test-utils';

const writer = vi.hoisted(() => ({ hang: false }));
vi.mock('write-excel-file/universal', async (importOriginal) => {
  const actual = await importOriginal<typeof import('write-excel-file/universal')>();
  return {
    ...actual,
    default: ((...args: Parameters<typeof actual.default>) => {
      if (!writer.hang) return actual.default(...args);
      // Like fflate's worker when the browser blocks `blob:` workers: never answers.
      return { toBlob: () => new Promise<Blob>(() => undefined) };
    }) as typeof actual.default,
  };
});

interface Row {
  name: string;
  score: number | null;
}
const COLUMNS = [
  { header: 'Nombre', get: (r: Row) => r.name },
  {
    header: 'Puntaje',
    get: (r: Row) => (r.score === null ? '—' : { value: r.score, format: '0.0%' }),
  },
];

describe('buildXlsx', () => {
  it('writes numbers as numbers with their format (C2)', async () => {
    const sheet = await readXlsx(await buildXlsx([{ name: 'Alfa', score: 0.453 }], COLUMNS));
    expect(sheet[1][1]).toEqual({ type: 'number', value: 0.453, format: '0.0%' });
    expect(sheet[1][0]).toMatchObject({ type: 'text', value: 'Alfa' });
  });

  it('writes the header row first, in column order', async () => {
    const sheet = await readXlsx(await buildXlsx([{ name: 'Alfa', score: 1 }], COLUMNS));
    expect(sheet[0].map((c) => c.value)).toEqual(['Nombre', 'Puntaje']);
  });

  it('keeps a plain string value as text, even when it looks like a number', async () => {
    const sheet = await readXlsx(await buildXlsx([{ name: '007', score: null }], COLUMNS));
    expect(sheet[1][0]).toMatchObject({ type: 'text', value: '007' });
    expect(sheet[1][1]).toMatchObject({ type: 'text', value: '—' });
  });

  it('neutralizes texts and headers that start like a formula (C4)', async () => {
    const columns = [{ header: '=HEADER()', get: (r: Row) => r.name }];
    const sheet = await readXlsx(await buildXlsx([{ name: '@SUM(A1)', score: 0 }], columns));
    expect(sheet[0][0]).toMatchObject({ type: 'text', value: "'=HEADER()" });
    expect(sheet[1][0]).toMatchObject({ type: 'text', value: "'@SUM(A1)" });
  });

  it('strips control characters that XML cannot hold', async () => {
    const sheet = await readXlsx(await buildXlsx([{ name: 'a\u0000b\u0008c\u000bd', score: 0 }], COLUMNS));
    expect(sheet[1][0].value).toBe('abcd');
  });

  it('keeps tabs and line breaks', async () => {
    const sheet = await readXlsx(await buildXlsx([{ name: 'a\nb', score: 0 }], COLUMNS));
    expect(sheet[1][0].value).toBe('a\nb');
  });

  it('writes a non-finite number as an empty text instead of failing', async () => {
    const columns = [COLUMNS[0], { header: 'N', get: (r: Row) => r.score ?? Number.NaN }];
    const sheet = await readXlsx(await buildXlsx([{ name: 'x', score: null }], columns));
    expect(sheet[1]).toHaveLength(1);
    expect(sheet[1][0]).toMatchObject({ type: 'text', value: 'x' });
  });
});

describe('generation time limit', () => {
  // Loaded before the fake timers start, so the time limit is already scheduled when they advance.
  beforeAll(async () => {
    await import('write-excel-file/universal');
  });

  afterEach(() => {
    writer.hang = false;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('rejects when the writer never answers', async () => {
    vi.useFakeTimers();
    writer.hang = true;
    const result = buildXlsx([{ name: 'a', score: 1 }], COLUMNS);
    const settled = expect(result).rejects.toThrow(/tiempo/i);
    await vi.advanceTimersByTimeAsync(XLSX_TIMEOUT_MS);
    await settled;
  });

  it('does not download when it gives up', async () => {
    vi.useFakeTimers();
    writer.hang = true;
    const create = vi.fn(() => 'blob:x');
    URL.createObjectURL = create;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const result = downloadXlsx('x', [{ name: 'a', score: 1 }], COLUMNS);
    const settled = expect(result).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(XLSX_TIMEOUT_MS * 2);
    await settled;
    expect(create).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });

  it('clears the timer when the file is ready in time', async () => {
    vi.useFakeTimers();
    const blob = await buildXlsx([{ name: 'a', score: 1 }], COLUMNS);
    expect(blob.size).toBeGreaterThan(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
