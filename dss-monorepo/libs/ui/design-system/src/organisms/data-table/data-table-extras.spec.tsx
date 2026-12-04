import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ColumnDef } from '@tanstack/react-table';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataTable } from './data-table';
import type { DataTableProps, DataTableState } from './types';
import { COLUMNS, ROWS, stubBrowserApis, type AuditRow } from './test-utils';

beforeEach(() => {
  stubBrowserApis();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(props: Partial<DataTableProps<AuditRow>> = {}) {
  return render(
    <DataTable<AuditRow>
      caption="Registros de auditoría"
      columns={COLUMNS}
      data={ROWS}
      getRowId={(r) => r.id}
      {...props}
    />,
  );
}

interface Period {
  id: string;
  name: string;
  year: number;
  total: number;
}
const PERIODS: Period[] = [
  { id: 'p1', name: 'Alfa', year: 2025, total: 10 },
  { id: 'p2', name: 'Beta', year: 2026, total: 20 },
  { id: 'p3', name: 'Gamma', year: 2026, total: 30 },
];
const PERIOD_COLUMNS: ColumnDef<Period>[] = [
  { id: 'name', accessorKey: 'name', meta: { label: 'Nombre' } },
  { id: 'year', accessorKey: 'year', meta: { label: 'Gestión', filter: { type: 'number' } } },
  { id: 'total', accessorKey: 'total', meta: { label: 'Total', searchable: false } },
];
function setupPeriods(props: Partial<DataTableProps<Period>> = {}) {
  return render(
    <DataTable<Period>
      caption="Periodos"
      columns={PERIOD_COLUMNS}
      data={PERIODS}
      getRowId={(r) => r.id}
      {...props}
    />,
  );
}

const bodyRows = () => within(document.querySelector('tbody') as HTMLElement).getAllByRole('row');
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const settle = (ms = 300) => act(() => void vi.advanceTimersByTime(ms));

describe('numeric column filter', () => {
  it('uses a numeric keypad, strips non digits and matches exactly (client)', () => {
    vi.useFakeTimers();
    setupPeriods();
    const input = screen.getByRole('textbox', { name: 'Filtrar por Gestión' });
    expect(input.getAttribute('inputmode')).toBe('numeric');
    type(input, '20a26');
    expect((input as HTMLInputElement).value).toBe('2026');
    settle();
    expect(bodyRows()).toHaveLength(2);
    type(input, '202');
    settle();
    expect(screen.getByText('Ningún registro coincide con estos filtros')).toBeTruthy();
  });

  it('emits the digits as a string in server mode', () => {
    vi.useFakeTimers();
    const onStateChange = vi.fn();
    setupPeriods({ mode: 'server', totalRows: 3, onStateChange });
    type(screen.getByRole('textbox', { name: 'Filtrar por Gestión' }), '2x0y26');
    settle();
    expect((onStateChange.mock.calls[0][0] as DataTableState).columnFilters).toEqual([
      { id: 'year', value: '2026' },
    ]);
  });
});

describe('single-direction sort', () => {
  it('keeps a column on its only direction', () => {
    const columns: ColumnDef<Period>[] = [
      { id: 'name', accessorKey: 'name', meta: { label: 'Nombre', sortDirections: ['desc'] } },
    ];
    setupPeriods({ columns });
    const th = screen.getByRole('columnheader', { name: 'Nombre' });
    const button = within(th).getByRole('button', { name: 'Nombre' });
    fireEvent.click(button);
    expect(th.getAttribute('aria-sort')).toBe('descending');
    expect(within(bodyRows()[0]).getByText('Gamma')).toBeTruthy();
    fireEvent.click(button);
    expect(th.getAttribute('aria-sort')).toBe('descending');
  });
});

describe('export busy state', () => {
  it('disables the button with aria-busy while the promise is pending', async () => {
    let release: () => void = () => undefined;
    const onServerExport = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    setup({ mode: 'server', data: ROWS.slice(0, 3), totalRows: 3, exportCsv: { filename: 'x', onServerExport } });
    const button = screen.getByRole('button', { name: 'Exportar CSV' });
    fireEvent.click(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await act(async () => release());
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it('recovers when the export rejects', async () => {
    let fail: (e: Error) => void = () => undefined;
    const onServerExport = vi.fn(() => new Promise<void>((_, reject) => (fail = reject)));
    setup({ mode: 'server', data: ROWS.slice(0, 3), totalRows: 3, exportCsv: { filename: 'x', onServerExport } });
    const button = screen.getByRole('button', { name: 'Exportar CSV' });
    fireEvent.click(button);
    await act(async () => fail(new Error('boom')));
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('Excel export button', () => {
  const serverBase = { mode: 'server', data: ROWS.slice(0, 3), totalRows: 3 } as const;
  const csvButton = () => screen.getByRole('button', { name: 'Exportar CSV' }) as HTMLButtonElement;
  const xlsxButton = () => screen.getByRole('button', { name: 'Exportar Excel' }) as HTMLButtonElement;

  it('shows the button next to the CSV one and calls its own handler with the state', () => {
    const onCsv = vi.fn();
    const onXlsx = vi.fn();
    setup({
      ...serverBase,
      exportCsv: { filename: 'x', onServerExport: onCsv },
      exportXlsx: { onServerExport: onXlsx },
    });
    expect(csvButton().nextElementSibling).toBe(xlsxButton());
    fireEvent.click(xlsxButton());
    expect(onXlsx).toHaveBeenCalledTimes(1);
    expect(onCsv).not.toHaveBeenCalled();
    expect(onXlsx.mock.calls[0][0]).toHaveProperty('sorting');
  });

  it('shows the busy state on the pressed button and disables the other one, then recovers on success', async () => {
    let release: () => void = () => undefined;
    const onXlsx = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    setup({
      ...serverBase,
      exportCsv: { filename: 'x', onServerExport: vi.fn() },
      exportXlsx: { onServerExport: onXlsx },
    });
    fireEvent.click(xlsxButton());
    expect(xlsxButton().getAttribute('aria-busy')).toBe('true');
    expect(xlsxButton().disabled).toBe(true);
    expect(csvButton().disabled).toBe(true);
    expect(csvButton().getAttribute('aria-busy')).toBeNull();
    await act(async () => release());
    expect(xlsxButton().getAttribute('aria-busy')).toBeNull();
    expect(xlsxButton().disabled).toBe(false);
    expect(csvButton().disabled).toBe(false);
  });

  it('disables the Excel button while the CSV export is pending, then recovers on rejection', async () => {
    let fail: (e: Error) => void = () => undefined;
    const onCsv = vi.fn(() => new Promise<void>((_, reject) => (fail = reject)));
    setup({
      ...serverBase,
      exportCsv: { filename: 'x', onServerExport: onCsv },
      exportXlsx: { onServerExport: vi.fn() },
    });
    fireEvent.click(csvButton());
    expect(csvButton().getAttribute('aria-busy')).toBe('true');
    expect(xlsxButton().disabled).toBe(true);
    expect(xlsxButton().getAttribute('aria-busy')).toBeNull();
    await act(async () => fail(new Error('boom')));
    expect(csvButton().disabled).toBe(false);
    expect(xlsxButton().disabled).toBe(false);
  });

  it('recovers both buttons when the Excel export rejects', async () => {
    let fail: (e: Error) => void = () => undefined;
    const onXlsx = vi.fn(() => new Promise<void>((_, reject) => (fail = reject)));
    setup({
      ...serverBase,
      exportCsv: { filename: 'x', onServerExport: vi.fn() },
      exportXlsx: { onServerExport: onXlsx },
    });
    fireEvent.click(xlsxButton());
    await act(async () => fail(new Error('boom')));
    expect(xlsxButton().disabled).toBe(false);
    expect(csvButton().disabled).toBe(false);
  });

  it('works without the CSV button', () => {
    setup({ ...serverBase, exportXlsx: { onServerExport: vi.fn() } });
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
    expect(xlsxButton().disabled).toBe(false);
  });

  it.each([
    ['without exportXlsx', {}],
    ['with exportXlsx: false', { exportXlsx: false as const }],
  ])('leaves the toolbar unchanged %s', (_label, extra) => {
    setup({ ...serverBase, exportCsv: { filename: 'x', onServerExport: vi.fn() }, ...extra });
    expect(screen.queryByRole('button', { name: 'Exportar Excel' })).toBeNull();
    expect(csvButton().disabled).toBe(false);
  });

  it('shows no Excel button in client mode (browser generation is out of scope)', () => {
    setup({ exportCsv: { filename: 'x' }, exportXlsx: { onServerExport: vi.fn() } });
    expect(screen.queryByRole('button', { name: 'Exportar Excel' })).toBeNull();
    expect(csvButton()).toBeTruthy();
  });
});

describe('sticky header, footer and pagination', () => {
  it('wraps the table in a bounded scroll container with a sticky header', () => {
    setup({ stickyHeader: true, maxHeight: '20rem' });
    const container = document.querySelector('table')?.parentElement as HTMLElement;
    expect(container.style.maxHeight).toBe('20rem');
    expect(document.querySelector('thead')?.className).toContain('sticky');
  });

  it('renders the footer inside tfoot', () => {
    setupPeriods({
      footer: (
        <tr>
          <td colSpan={3}>Referencia: 60</td>
        </tr>
      ),
    });
    const foot = document.querySelector('tfoot') as HTMLElement;
    expect(within(foot).getByText('Referencia: 60')).toBeTruthy();
  });

  it('hides the pagination bar for a single page only when asked', () => {
    const { unmount } = setupPeriods();
    expect(screen.queryByRole('status')).not.toBeNull();
    unmount();
    setupPeriods({ hidePaginationWhenSinglePage: true });
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('column-scoped search', () => {
  it('ignores columns marked searchable: false', () => {
    vi.useFakeTimers();
    setupPeriods();
    const search = screen.getByRole('searchbox', { name: /Buscar en/ });
    type(search, '30');
    settle();
    expect(screen.getByText('Ningún registro coincide con estos filtros')).toBeTruthy();
    type(search, 'beta');
    settle();
    expect(bodyRows()).toHaveLength(1);
  });
});
