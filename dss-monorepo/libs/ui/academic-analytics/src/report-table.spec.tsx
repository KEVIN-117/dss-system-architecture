import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readXlsx } from '@dss-monorepo/design-system/xlsx-test-utils';
import {
  ReportTable,
  numberColumn,
  textColumn,
  type ReportColumn,
} from './report-table';

const mocks = vi.hoisted(() => ({ permissions: new Set<string>() }));

vi.mock('@dss-monorepo/auth', () => ({
  useAuth: () => ({
    user: { username: 'rector' },
    hasPermission: (p: string) => mocks.permissions.has(p),
  }),
}));

interface Row {
  id: string;
  career: string;
  total: number | null;
}

const fmt = (value: number | null) => (value === null ? '—' : String(value));

const COLUMNS: ReportColumn<Row>[] = [
  textColumn<Row>('career', 'Carrera', (r) => r.career, { mobile: 'title' }),
  numberColumn<Row>('total', 'Inscripciones', (r) => r.total, fmt),
];

// `null` is how the BFF delivers a cell masked by k-anonymity.
const ROWS: Row[] = [
  { id: '0', career: 'Sistemas', total: 120 },
  { id: '1', career: 'Minas', total: null },
  { id: '2', career: 'Civil', total: 40 },
  { id: '3', career: 'Geología', total: 300 },
];

const MANY: Row[] = Array.from({ length: 25 }, (_, i) => ({
  id: String(i),
  career: `Carrera ${String(i).padStart(2, '0')}`,
  total: 100 + i,
}));

beforeEach(() => {
  mocks.permissions = new Set(['reports:export']);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {
        /* noop */
      }
      unobserve() {
        /* noop */
      }
      disconnect() {
        /* noop */
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const bodyRows = () => within(document.querySelector('tbody') as HTMLElement).getAllByRole('row');
const firstColumn = () => bodyRows().map((row) => within(row).getAllByRole('cell')[0].textContent);
const sortBy = (label: string) =>
  fireEvent.click(within(screen.getByRole('columnheader', { name: label })).getByRole('button', { name: label }));

function setup(rows: Row[] = ROWS, props: Partial<Parameters<typeof ReportTable<Row>>[0]> = {}) {
  return render(
    <ReportTable<Row>
      caption="Inscripciones por carrera"
      columns={COLUMNS}
      rows={rows}
      filename="inscripciones"
      empty="Sin datos"
      {...props}
    />,
  );
}

describe('ReportTable', () => {
  it('keeps the caption and the column labels', () => {
    setup();
    expect(screen.getByRole('table', { name: 'Inscripciones por carrera' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Carrera' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Inscripciones' })).toBeTruthy();
  });

  it('renders masked cells with the placeholder', () => {
    setup();
    const minas = bodyRows().find((row) => within(row).queryByText('Minas'));
    expect(within(minas as HTMLElement).getByText('—')).toBeTruthy();
  });

  it('sorts masked cells last in both directions', () => {
    setup();
    sortBy('Inscripciones');
    expect(firstColumn()).toEqual(['Civil', 'Sistemas', 'Geología', 'Minas']);
    sortBy('Inscripciones');
    expect(firstColumn()).toEqual(['Geología', 'Sistemas', 'Civil', 'Minas']);
  });

  it('sorts a dimension column', () => {
    setup();
    sortBy('Carrera');
    expect(firstColumn()).toEqual(['Civil', 'Geología', 'Minas', 'Sistemas']);
  });

  it('searches the dimension text, accent-insensitive', () => {
    vi.useFakeTimers();
    setup();
    fireEvent.change(screen.getByRole('searchbox', { name: /Buscar en/ }), { target: { value: 'geologia' } });
    act(() => void vi.advanceTimersByTime(300));
    expect(firstColumn()).toEqual(['Geología']);
  });

  it('does not search measure columns', () => {
    vi.useFakeTimers();
    setup();
    fireEvent.change(screen.getByRole('searchbox', { name: /Buscar en/ }), { target: { value: '120' } });
    act(() => void vi.advanceTimersByTime(300));
    expect(screen.getByText('Ningún registro coincide con estos filtros')).toBeTruthy();
  });

  it('hides the pagination bar for a single page when asked', () => {
    const { unmount } = setup();
    expect(screen.queryByRole('status')).not.toBeNull();
    unmount();
    setup(ROWS, { hidePaginationWhenSinglePage: true });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('pages 20 rows at a time by default', () => {
    setup(MANY);
    expect(bodyRows()).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    expect(firstColumn()[0]).toBe('Carrera 20');
  });

  it('offers a free page size input with the shortcuts 10 to 500', () => {
    setup(MANY);
    const input = screen.getByRole('combobox', { name: 'Filas por página' }) as HTMLInputElement;
    expect(input.tagName).toBe('INPUT');
    expect(input.value).toBe('20');
    fireEvent.mouseDown(input);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['10', '20', '50', '100', '200', '500']);
  });

  it('applies a size typed in the input', () => {
    setup(MANY);
    const input = screen.getByRole('combobox', { name: 'Filas por página' });
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(bodyRows()).toHaveLength(7);
  });

  it('remembers the size per pageSizeStorageKey after the table is mounted again', () => {
    window.localStorage.clear();
    const first = setup(MANY, { pageSizeStorageKey: 'report:test' });
    const input = screen.getByRole('combobox', { name: 'Filas por página' });
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    first.unmount();

    setup(MANY, { pageSizeStorageKey: 'report:test' });
    expect(bodyRows()).toHaveLength(7);
    window.localStorage.clear();
  });

  it('shows the empty message', () => {
    setup([]);
    expect(screen.getByText('Sin datos')).toBeTruthy();
  });

  it('can hide the search for short fixed tables', () => {
    setup(ROWS, { search: false });
    expect(screen.queryByRole('searchbox', { name: /Buscar en/ })).toBeNull();
  });

  it('exports the masked placeholder, never a number, for masked cells', async () => {
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return 'blob:x';
    });
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    expect(click).toHaveBeenCalledTimes(1);
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blobs[0]);
    });
    const lines = text.replace('﻿', '').trim().split('\r\n');
    expect(lines[0]).toBe('Carrera,Inscripciones');
    expect(lines).toContain('Minas,—');
    expect(lines).toContain('Sistemas,120');
    click.mockRestore();
  });
});

describe('ReportTable export permission (EXP-005)', () => {
  it('shows both export buttons with reports:export (C5)', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Exportar Excel' })).toBeTruthy();
  });

  it('hides both export buttons without reports:export and keeps the rest of the table (C3)', () => {
    mocks.permissions = new Set(['analytics:read']);
    setup();
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Exportar Excel' })).toBeNull();
    expect(screen.getByText('Inscripciones por carrera')).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: /Buscar en/ })).toBeTruthy();
    expect(bodyRows()).toHaveLength(ROWS.length);
  });
});

describe('ReportTable Excel export', () => {
  interface Rate {
    id: string;
    career: string;
    count: number | null;
    points: number | null;
    fraction: number | null;
  }
  const rateColumns: ReportColumn<Rate>[] = [
    textColumn<Rate>('career', 'Carrera', (r) => r.career, { mobile: 'title' }),
    numberColumn<Rate>('count', 'Inscripciones', (r) => r.count, fmt),
    numberColumn<Rate>('points', 'Tasa', (r) => r.points, fmt, { percent: true }),
    numberColumn<Rate>('fraction', 'Aprobación', (r) => r.fraction, fmt, { percent: 'fraction' }),
  ];
  const RATES: Rate[] = [
    { id: '0', career: 'Sistemas', count: 120.5, points: 45.3, fraction: 0.453 },
    { id: '1', career: 'Minas', count: null, points: null, fraction: null },
    { id: '2', career: '=Civil', count: 40, points: Number.NaN, fraction: Number.POSITIVE_INFINITY },
    ...Array.from({ length: 12 }, (_, i) => ({
      id: `x${i}`,
      career: `Carrera ${String(i).padStart(2, '0')}`,
      count: i,
      points: i,
      fraction: i / 100,
    })),
  ];

  const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  let blobs: Blob[];
  beforeEach(() => {
    blobs = [];
    URL.createObjectURL = (blob: Blob | MediaSource) => {
      blobs.push(blob as Blob);
      return 'blob:x';
    };
    URL.revokeObjectURL = () => undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });
  afterEach(() => {
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
    vi.restoreAllMocks();
  });

  async function exportSheet(props: Partial<Parameters<typeof ReportTable<Rate>>[0]> = {}) {
    render(
      <ReportTable<Rate>
        caption="Tasas"
        columns={rateColumns}
        rows={RATES}
        filename="tasas"
        empty="Sin datos"
        {...props}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }));
    await vi.waitFor(() => expect(blobs).toHaveLength(1));
    return readXlsx(blobs[0]);
  }
  const byCareer = (sheet: Awaited<ReturnType<typeof readXlsx>>, career: string) =>
    sheet.find((row) => row[0].value === career) as NonNullable<(typeof sheet)[number]>;

  it('exports every row, not only the visible page, with the visible headers (C1)', async () => {
    const sheet = await exportSheet();
    expect(sheet[0].map((c) => c.value)).toEqual(['Carrera', 'Inscripciones', 'Tasa', 'Aprobación']);
    expect(sheet).toHaveLength(RATES.length + 1);
  });

  it('writes the filtered rows only (C1)', async () => {
    vi.useFakeTimers();
    render(
      <ReportTable<Rate> caption="Tasas" columns={rateColumns} rows={RATES} filename="tasas" empty="-" />,
    );
    fireEvent.change(screen.getByRole('searchbox', { name: /Buscar en/ }), { target: { value: 'sist' } });
    act(() => void vi.advanceTimersByTime(300));
    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }));
    await vi.waitFor(() => expect(blobs).toHaveLength(1));
    const sheet = await readXlsx(blobs[0]);
    expect(sheet.map((r) => r[0].value)).toEqual(['Carrera', 'Sistemas']);
  });

  it('writes measures as numbers and percentages as fractions with a percent format (C2)', async () => {
    const row = byCareer(await exportSheet(), 'Sistemas');
    expect(row[1]).toEqual({ type: 'number', value: 120.5, format: undefined });
    expect(row[2]).toEqual({ type: 'number', value: 0.453, format: '0.0%' });
    expect(row[3]).toEqual({ type: 'number', value: 0.453, format: '0.0%' });
  });

  it('writes the placeholder text for masked and non finite values (C3)', async () => {
    const sheet = await exportSheet();
    const masked = byCareer(sheet, 'Minas');
    expect(masked.slice(1).map((c) => [c.type, c.value])).toEqual([
      ['text', '—'],
      ['text', '—'],
      ['text', '—'],
    ]);
    expect(byCareer(sheet, "'=Civil").slice(2).map((c) => c.value)).toEqual(['—', '—']);
  });

  it('neutralizes a dimension that starts like a formula (C4)', async () => {
    const sheet = await exportSheet();
    expect(byCareer(sheet, "'=Civil")[0]).toMatchObject({ type: 'text', value: "'=Civil" });
  });

  it('keeps a plain measure without percent as a number without format (C7)', async () => {
    const row = byCareer(await exportSheet(), 'Carrera 03');
    expect(row[1]).toMatchObject({ type: 'number', value: 3 });
    expect(row[1].format).toBeUndefined();
  });

  it('keeps the CSV text, unchanged, next to the Excel button (C7)', async () => {
    render(<ReportTable<Rate> caption="Tasas" columns={rateColumns} rows={RATES} filename="tasas" empty="-" />);
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blobs[0]);
    });
    expect(text.replace('﻿', '').split('\r\n')).toContain('Sistemas,120.5,45.3,0.453');
  });
});
