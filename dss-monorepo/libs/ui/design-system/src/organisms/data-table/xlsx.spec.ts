import { describe, expect, it } from 'vitest';
import { buildXlsx } from './xlsx';
import { readXlsx } from './xlsx-test-utils';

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
