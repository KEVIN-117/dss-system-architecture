import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DrillthroughResultModal, type DrillthroughResult } from './drill-modals';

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
  vi.unstubAllGlobals();
});

const RESULT: DrillthroughResult = {
  columns: ['Estudiante', 'Nota'],
  rows: [
    ['Zoila', '70'],
    ['Álvaro', '9'],
    ['Beatriz', '100'],
  ],
  runtimeMs: 12,
};

function open(result: DrillthroughResult | null = RESULT, canExport?: boolean) {
  return render(<DrillthroughResultModal open result={result} onClose={() => undefined} canExport={canExport} />);
}

const bodyRows = () => within(document.querySelector('tbody') as HTMLElement).getAllByRole('row');
const firstColumn = () => bodyRows().map((row) => within(row).getAllByRole('cell')[0].textContent);

describe('DrillthroughResultModal', () => {
  it('offers the CSV export by default (C6)', () => {
    open();
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeTruthy();
  });

  it('offers it when canExport is true (C5)', () => {
    open(RESULT, true);
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeTruthy();
  });

  it('hides the CSV export when canExport is false and keeps the table (C4)', () => {
    open(RESULT, false);
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
    expect(screen.getByRole('table', { name: 'Resultados de detalle de celda' })).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: /Buscar en/ })).toBeTruthy();
    expect(bodyRows()).toHaveLength(3);
  });

  it('shows the rows in a table named by the column captions and keeps the row count', () => {
    open();
    expect(screen.getByRole('table', { name: 'Resultados de detalle de celda' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Estudiante' })).toBeTruthy();
    expect(bodyRows()).toHaveLength(3);
    expect(screen.getByText(/3 filas · 12 ms/)).toBeTruthy();
  });

  it('sorts a column, comparing the numbers inside the text', () => {
    open();
    const header = screen.getByRole('columnheader', { name: 'Nota' });
    fireEvent.click(within(header).getByRole('button', { name: 'Nota' }));
    expect(firstColumn()).toEqual(['Álvaro', 'Zoila', 'Beatriz']);
    fireEvent.click(within(header).getByRole('button', { name: 'Nota' }));
    expect(firstColumn()).toEqual(['Beatriz', 'Zoila', 'Álvaro']);
  });

  it('searches the returned rows, ignoring accents', async () => {
    open();
    fireEvent.change(screen.getByRole('searchbox', { name: /Buscar en/ }), { target: { value: 'alvaro' } });
    await waitFor(() => expect(bodyRows()).toHaveLength(1));
    expect(firstColumn()).toEqual(['Álvaro']);
  });

  it('pages the rows', () => {
    const rows = Array.from({ length: 45 }, (_, i) => [`Fila ${String(i).padStart(2, '0')}`, String(i)]);
    open({ columns: ['Nombre', 'Valor'], rows });
    expect(bodyRows()).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    expect(firstColumn()[0]).toBe('Fila 20');
  });

  it('offers a free page size input and remembers the size for the drillthrough (TBL-109)', () => {
    window.localStorage.clear();
    const rows = Array.from({ length: 45 }, (_, i) => [`Fila ${String(i).padStart(2, '0')}`, String(i)]);
    const first = open({ columns: ['Nombre', 'Valor'], rows });
    const input = screen.getByRole('combobox', { name: 'Filas por página' }) as HTMLInputElement;
    expect(input.tagName).toBe('INPUT');
    expect(input.value).toBe('20');
    fireEvent.change(input, { target: { value: '30' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(bodyRows()).toHaveLength(30);
    first.unmount();

    open({ columns: ['Nombre', 'Valor'], rows });
    expect(bodyRows()).toHaveLength(30);
    window.localStorage.clear();
  });

  it('keeps the loader, the error and the empty message', () => {
    const view = open(null);
    expect(screen.getByText('Cargando resultados…')).toBeTruthy();
    view.rerender(<DrillthroughResultModal open result={{ columns: [], rows: [], error: 'Sin acceso' }} onClose={() => undefined} />);
    expect(screen.getByRole('alert').textContent).toBe('Sin acceso');
    view.rerender(<DrillthroughResultModal open result={{ columns: [], rows: [] }} onClose={() => undefined} />);
    expect(screen.getByText('No hay filas para mostrar.')).toBeTruthy();
  });
});
