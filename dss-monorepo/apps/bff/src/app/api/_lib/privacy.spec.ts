import { describe, expect, it } from 'vitest';
import {
  PRIVACY_COUNT_MEASURE,
  PRIVACY_K,
  PrivacyEnforcementError,
  isPrivacyCountMeasure,
  maskCellsetBelowK,
  maskRecordsBelowK,
} from './privacy';

const P = PRIVACY_COUNT_MEASURE;
const row = (count: unknown, extra: Record<string, unknown> = {}) => ({
  Carrera: 'Sistemas',
  Matriculados: { value: 40, formatted: '40' },
  [P]: count,
  ...extra,
});

describe('privacy constants and helpers', () => {
  it('fixes k at 5', () => expect(PRIVACY_K).toBe(5));
  it('recognises the privacy measure ignoring case and whitespace', () => {
    expect(isPrivacyCountMeasure({ name: '  CONTEO de privacidad ' })).toBe(true);
    expect(isPrivacyCountMeasure('Conteo de privacidad')).toBe(true);
    expect(isPrivacyCountMeasure({ name: 'Matriculados' })).toBe(false);
  });
});

describe('maskRecordsBelowK', () => {
  it('nulls every measure cell when the count is below k and keeps dimensions', () => {
    const { rows, maskedRows } = maskRecordsBelowK([row({ value: 4 }, { Otro: { value: 1 } })]);
    expect(rows).toEqual([{ Carrera: 'Sistemas', Matriculados: null, Otro: null }]);
    expect(maskedRows).toBe(1);
  });

  it('shows the row when count equals k', () => {
    const { rows, maskedRows } = maskRecordsBelowK([row({ value: 5 })]);
    expect(rows).toEqual([{ Carrera: 'Sistemas', Matriculados: { value: 40, formatted: '40' } }]);
    expect(maskedRows).toBe(0);
  });

  it('accepts a bare numeric count cell', () => {
    expect(maskRecordsBelowK([row(7)]).rows[0].Matriculados).toEqual({ value: 40, formatted: '40' });
    expect(maskRecordsBelowK([row(2)]).rows[0].Matriculados).toBeNull();
  });

  it.each([
    ['null value', { value: null }],
    ['undefined value', { value: undefined }],
    ['NaN', { value: Number.NaN }],
    ['Infinity string', { value: 'Infinity' }],
    ['numeric string', { value: '9' }],
    ['zero', { value: 0 }],
    ['null cell', null],
    ['undefined cell', undefined],
    ['string cell', '12'],
    ['negative', { value: -3 }],
  ])('masks when the count is %s', (_label, cell) => {
    const { rows } = maskRecordsBelowK([row(cell)]);
    expect(rows[0].Matriculados).toBeNull();
    expect(rows[0].Carrera).toBe('Sistemas');
  });

  it('strips the privacy column from every row', () => {
    const { rows } = maskRecordsBelowK([row({ value: 9 }), row({ value: 1 })]);
    for (const item of rows) expect(Object.keys(item)).not.toContain(P);
  });

  it('matches the privacy key case-insensitively', () => {
    const { rows } = maskRecordsBelowK([{ Carrera: 'A', M: { value: 9 }, 'conteo DE privacidad': { value: 1 } }]);
    expect(rows).toEqual([{ Carrera: 'A', M: null }]);
  });

  it('throws when rows exist but the privacy column is missing', () => {
    expect(() => maskRecordsBelowK([{ Carrera: 'A', Matriculados: { value: 40 } }])).toThrow(PrivacyEnforcementError);
  });

  it('does not throw for empty rows', () => {
    expect(maskRecordsBelowK([])).toEqual({ rows: [], maskedRows: 0 });
  });

  it('classifies measures by requested name / metadata even when the key differs from the request', () => {
    // Key is the Saiku caption ("Matrícula total"), request used the technical name.
    const data = [{ Carrera: 'A', 'Matrícula total': 'raw-string-leak', [P]: { value: 2 } }];
    const { rows } = maskRecordsBelowK(data, {
      requestedMeasures: ['Matrícula Total'],
      metadata: { measures: ['Matrícula total'] },
    });
    expect(rows).toEqual([{ Carrera: 'A', 'Matrícula total': null }]);
    // Without declarations a string-valued key is a dimension and stays.
    expect(maskRecordsBelowK(data).rows[0]['Matrícula total']).toBe('raw-string-leak');
  });

  it('uses metadata.columns captions to recognise measure columns', () => {
    const data = [{ Carrera: 'A', Total: 'x', [P]: { value: 1 } }];
    const { rows } = maskRecordsBelowK(data, { metadata: { columns: [{ name: 'Total', caption: 'Total' }] } });
    expect(rows[0].Total).toBeNull();
  });

  it('pairs each measure with the privacy column of its own column group', () => {
    const data = [{
      Carrera: 'A',
      '2026-1 | Matriculados': { value: 30 },
      [`2026-1 | ${P}`]: { value: 30 },
      '2026-2 | Matriculados': { value: 3 },
      [`2026-2 | ${P}`]: { value: 3 },
    }];
    const { rows, maskedRows } = maskRecordsBelowK(data);
    expect(rows).toEqual([{ Carrera: 'A', '2026-1 | Matriculados': { value: 30 }, '2026-2 | Matriculados': null }]);
    expect(maskedRows).toBe(1);
  });

  it('masks a measure with no pairable privacy column (fail closed per cell)', () => {
    const data = [{ Carrera: 'A', 'X | Matriculados': { value: 30 }, [`Y | ${P}`]: { value: 30 } }];
    expect(maskRecordsBelowK(data).rows[0]['X | Matriculados']).toBeNull();
  });

  it('handles a measures-only single record', () => {
    expect(maskRecordsBelowK([{ Matriculados: { value: 9 }, [P]: { value: 4 } }]).rows).toEqual([{ Matriculados: null }]);
  });

  it('does not mutate the input', () => {
    const input = [row({ value: 1 })];
    const snapshot = JSON.parse(JSON.stringify(input));
    maskRecordsBelowK(input);
    expect(input).toEqual(snapshot);
  });
});

/* ----------------------------- cellset variant ----------------------------- */

type TestCell = { value: string; type: string; properties?: Record<string, string> } | null;
const colHeader = (value: string, uniquename?: string): TestCell => ({
  value,
  type: 'COLUMN_HEADER',
  properties: uniquename ? { uniquename } : {},
});
const filler = (): TestCell => ({ value: 'Carrera', type: 'ROW_HEADER_HEADER', properties: {} });
const rowHeader = (value: string): TestCell => ({ value, type: 'ROW_HEADER', properties: { uniquename: `[C].[${value}]` } });
const dataCell = (raw: number | null, formatted = raw === null ? '' : String(raw)): TestCell => ({
  value: formatted,
  type: 'DATA_CELL',
  properties: raw === null ? { position: '0:0' } : { raw: String(raw), position: '0:0' },
});
const measureHeader = (name: string): TestCell =>
  colHeader(name, `[Measures].[${name}]`);
const PRIV_HEADER = measureHeader(PRIVACY_COUNT_MEASURE);

describe('maskCellsetBelowK', () => {
  const blank = { value: '', type: 'EMPTY', properties: {} };

  it('single measure: masks below k, shows at k, masks null count, removes the privacy column', () => {
    const input = {
      cellset: [
        [filler(), measureHeader('Matriculados'), PRIV_HEADER],
        [rowHeader('A'), dataCell(100), dataCell(4)],
        [rowHeader('B'), dataCell(200), dataCell(5)],
        [rowHeader('C'), dataCell(300), dataCell(null)],
      ],
      width: 3,
      height: 4,
      runtime: 10,
    };
    const snapshot = structuredClone(input);
    const out = maskCellsetBelowK(input) as { cellset: TestCell[][]; width: number; height: number };
    expect(input).toEqual(snapshot);
    expect(out.cellset).toEqual([
      [filler(), measureHeader('Matriculados')],
      [rowHeader('A'), blank],
      [rowHeader('B'), dataCell(200)],
      [rowHeader('C'), blank],
    ]);
    expect(out.width).toBe(2);
    expect(out.height).toBe(4);
    expect(JSON.stringify(out)).not.toContain('Conteo de privacidad');
    expect(JSON.stringify(out)).not.toContain('"raw":"100"');
  });

  it('two measures share the same privacy column', () => {
    const out = maskCellsetBelowK({
      cellset: [
        [filler(), measureHeader('M1'), measureHeader('M2'), PRIV_HEADER],
        [rowHeader('A'), dataCell(1), dataCell(2), dataCell(4)],
        [rowHeader('B'), dataCell(1), dataCell(2), dataCell(9)],
      ],
    }) as { cellset: TestCell[][] };
    expect(out.cellset[1]).toEqual([rowHeader('A'), blank, blank]);
    expect(out.cellset[2]).toEqual([rowHeader('B'), dataCell(1), dataCell(2)]);
  });

  it('pairs each cell with the privacy column of the SAME column tuple', () => {
    const out = maskCellsetBelowK({
      cellset: [
        [filler(), colHeader('2026-1', '[P].[2026-1]'), colHeader('2026-1', '[P].[2026-1]'), colHeader('2026-2', '[P].[2026-2]'), colHeader('2026-2', '[P].[2026-2]')],
        [filler(), measureHeader('M'), PRIV_HEADER, measureHeader('M'), PRIV_HEADER],
        [rowHeader('A'), dataCell(11), dataCell(3), dataCell(22), dataCell(50)],
        [rowHeader('B'), dataCell(33), dataCell(60), dataCell(44), dataCell(2)],
      ],
      width: 5,
    }) as { cellset: TestCell[][]; width: number };
    expect(out.width).toBe(3);
    expect(out.cellset[0]).toHaveLength(3);
    expect(out.cellset[1]).toHaveLength(3);
    expect(out.cellset[2]).toEqual([rowHeader('A'), blank, dataCell(22)]);
    expect(out.cellset[3]).toEqual([rowHeader('B'), dataCell(33), blank]);
  });

  it('blanks a cell whose column tuple has no unique privacy partner', () => {
    const out = maskCellsetBelowK({
      cellset: [
        [filler(), colHeader('X', '[P].[X]'), colHeader('Y', '[P].[Y]')],
        [filler(), measureHeader('M'), PRIV_HEADER],
        [rowHeader('A'), dataCell(11), dataCell(99)],
      ],
    }) as { cellset: TestCell[][] };
    expect(out.cellset[2]).toEqual([rowHeader('A'), blank]);
  });

  it('drops totals and unknown top-level keys', () => {
    const out = maskCellsetBelowK({
      cellset: [[filler(), measureHeader('M'), PRIV_HEADER], [rowHeader('A'), dataCell(1), dataCell(9)]],
      rowTotalsLists: [[{ cells: [[{ value: '1' }]] }]],
      colTotalsLists: [[{ cells: [[{ value: '2' }]] }]],
      secret: 'x',
      runtime: 3,
    });
    expect(out).not.toHaveProperty('rowTotalsLists');
    expect(out).not.toHaveProperty('colTotalsLists');
    expect(out).not.toHaveProperty('secret');
    expect(out.runtime).toBe(3);
  });

  it('accepts JSON text and returns error envelopes without cells', () => {
    expect(maskCellsetBelowK(JSON.stringify({ cellset: null, error: 'boom' }))).toEqual({ error: 'boom' });
  });

  it('fails closed when data cells exist without a privacy column', () => {
    expect(() =>
      maskCellsetBelowK({ cellset: [[filler(), measureHeader('M')], [rowHeader('A'), dataCell(1)]] }),
    ).toThrow(PrivacyEnforcementError);
  });

  it('fails closed when measures are on the ROWS axis', () => {
    expect(() =>
      maskCellsetBelowK({
        cellset: [
          [filler(), colHeader('Total', '[P].[Total]')],
          [{ value: PRIVACY_COUNT_MEASURE, type: 'ROW_HEADER', properties: { uniquename: `[Measures].[${PRIVACY_COUNT_MEASURE}]` } }, dataCell(9)],
          [rowHeader('M'), dataCell(1)],
        ],
      }),
    ).toThrow(PrivacyEnforcementError);
  });

  it.each([
    ['unparseable JSON', '{not json'],
    ['non-object', 42],
    ['no cellset and no error', { runtime: 1 }],
    ['non-array cellset', { cellset: 'x' }],
    ['ragged rows', { cellset: [[filler(), PRIV_HEADER], [rowHeader('A')]] }],
  ])('fails closed on %s', (_label, input) => {
    expect(() => maskCellsetBelowK(input)).toThrow(PrivacyEnforcementError);
  });
});

describe('maskRecordsBelowK with Paralelos (OLAP-107)', () => {
  it('masks Paralelos like any other measure when the paired count is below k, so a small docente row shows no group count', () => {
    const rows = [
      { Docente: 'Docente Cuatro', 'Materias reprobadas': { value: 3 }, Paralelos: { value: 2 }, [P]: { value: 3 } },
      { Docente: 'Docente Uno', 'Materias reprobadas': { value: 9 }, Paralelos: { value: 13 }, [P]: { value: 12 } },
    ];
    const { rows: published, maskedRows } = maskRecordsBelowK(rows, {
      requestedMeasures: ['Materias reprobadas', 'Paralelos'],
    });
    expect(published).toEqual([
      { Docente: 'Docente Cuatro', 'Materias reprobadas': null, Paralelos: null },
      { Docente: 'Docente Uno', 'Materias reprobadas': { value: 9 }, Paralelos: { value: 13 } },
    ]);
    expect(maskedRows).toBe(1);
  });
});
