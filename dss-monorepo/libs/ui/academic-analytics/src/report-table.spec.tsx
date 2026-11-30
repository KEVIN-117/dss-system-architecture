import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ReportTable,
  numberColumn,
  textColumn,
  type ReportColumn,
} from './report-table';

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

  it('pages 10 rows at a time', () => {
    setup(MANY);
    expect(bodyRows()).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    expect(firstColumn()[0]).toBe('Carrera 10');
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
