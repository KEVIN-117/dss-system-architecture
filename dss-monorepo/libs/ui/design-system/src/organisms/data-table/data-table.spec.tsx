import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataTable } from './data-table';
import type { DataTableProps, DataTableState } from './types';
import { COLUMNS, OUTCOMES, ROWS, stubBrowserApis, type AuditRow, type LooseDataTableProps } from './test-utils';

beforeEach(() => {
  stubBrowserApis();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(props: LooseDataTableProps<AuditRow> = {}) {
  const tableProps = {
    caption: 'Registros de auditoría',
    columns: COLUMNS,
    data: ROWS,
    getRowId: (r: AuditRow) => r.id,
    ...props,
  } as DataTableProps<AuditRow>;
  return render(<DataTable<AuditRow> {...tableProps} />);
}

const bodyRows = () => within(document.querySelector('tbody') as HTMLElement).getAllByRole('row');
const header = (name: string) => screen.getByRole('columnheader', { name });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const settle = (ms = 300) => act(() => void vi.advanceTimersByTime(ms));

describe('DataTable structure', () => {
  it('exposes the caption and scope=col headers', () => {
    setup();
    expect(screen.getByRole('table', { name: 'Registros de auditoría' })).toBeTruthy();
    expect(header('Actor').getAttribute('scope')).toBe('col');
  });

  it('shows 20 rows per page by default', () => {
    setup();
    expect(bodyRows()).toHaveLength(20);
    expect(screen.getByRole('status').textContent).toBe('Mostrando 1–20 de 45');
  });
});

describe('sorting', () => {
  it('cycles asc, desc, none and sets aria-sort on the th', () => {
    setup();
    const th = header('Actor');
    const button = within(th).getByRole('button', { name: 'Actor' });
    expect(th.getAttribute('aria-sort')).toBe('none');
    fireEvent.click(button);
    expect(th.getAttribute('aria-sort')).toBe('ascending');
    expect(within(bodyRows()[0]).getByText('admin.dss')).toBeTruthy();
    fireEvent.click(button);
    expect(th.getAttribute('aria-sort')).toBe('descending');
    expect(within(bodyRows()[0]).getByText('soporte.ti')).toBeTruthy();
    fireEvent.click(button);
    expect(th.getAttribute('aria-sort')).toBe('none');
  });

  it('only one column is sorted at a time', () => {
    setup();
    fireEvent.click(within(header('Actor')).getByRole('button'));
    fireEvent.click(within(header('Resultado')).getByRole('button'));
    expect(header('Actor').getAttribute('aria-sort')).toBe('none');
    expect(header('Resultado').getAttribute('aria-sort')).toBe('ascending');
  });

  it('keeps the default sort column cycling asc/desc only', () => {
    setup({ defaultState: { sorting: [{ id: 'at', desc: true }] } });
    const th = header('Fecha');
    const button = within(th).getByRole('button');
    expect(th.getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(button);
    expect(th.getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(button);
    expect(th.getAttribute('aria-sort')).toBe('descending');
  });

  it('keeps focus on the header button after sorting', () => {
    setup();
    const button = within(header('Actor')).getByRole('button');
    button.focus();
    fireEvent.click(button);
    expect(document.activeElement).toBe(within(header('Actor')).getByRole('button'));
  });

  it('labels unsortable accessor columns with meta.label, not the column id', () => {
    setup({ columns: COLUMNS.map((c) => (c.id === 'actor' ? { ...c, enableSorting: false } : c)) });
    expect(header('Actor').hasAttribute('aria-sort')).toBe(false);
    expect(screen.queryByRole('columnheader', { name: 'actor' })).toBeNull();
  });

  it('does not make display columns sortable', () => {
    setup();
    expect(header('Detalle').hasAttribute('aria-sort')).toBe(false);
  });
});

describe('global search', () => {
  it('ignores accents and case, after the debounce, and highlights', () => {
    vi.useFakeTimers();
    setup({ search: { placeholder: 'Buscar' } });
    type(screen.getByRole('searchbox', { name: /Buscar en/ }), 'CONTRASENA');
    expect(bodyRows()).toHaveLength(20);
    settle();
    expect(bodyRows()).toHaveLength(15);
    const marks = document.querySelectorAll('mark');
    expect(marks.length).toBe(15);
    expect(marks[0].textContent).toBe('Contraseña');
    expect(screen.getByRole('status').textContent).toBe('Mostrando 1–15 de 15 (filtrado de 45)');
  });

  it('searches only visible columns', () => {
    vi.useFakeTimers();
    setup({ defaultState: { columnVisibility: { action: false } } });
    type(screen.getByRole('searchbox', { name: /Buscar en/ }), 'contrasena');
    settle();
    expect(screen.getByText('Ningún registro coincide con estos filtros')).toBeTruthy();
  });

  it('can be disabled', () => {
    setup({ search: false });
    expect(screen.queryByRole('searchbox', { name: /Buscar en/ })).toBeNull();
  });
});

describe('column filters', () => {
  it('filters by text (accent-insensitive, debounced)', () => {
    vi.useFakeTimers();
    setup();
    type(screen.getByRole('searchbox', { name: 'Filtrar por Actor' }), 'QUISPE');
    settle();
    expect(bodyRows()).toHaveLength(15);
    expect(screen.getByRole('status').textContent).toContain('de 15 (filtrado de 45)');
  });

  it('filters by select immediately', () => {
    setup();
    type(screen.getByRole('combobox', { name: 'Filtrar por Resultado' }), 'FAILURE');
    expect(screen.getByRole('status').textContent).toContain('de 9 (filtrado de 45)');
  });

  it('filters by date range, inclusive by day', () => {
    setup();
    type(screen.getByLabelText('Filtrar por Fecha: desde'), '2026-01-05');
    type(screen.getByLabelText('Filtrar por Fecha: hasta'), '2026-01-05');
    expect(bodyRows()).toHaveLength(1);
    type(screen.getByLabelText('Filtrar por Fecha: hasta'), '2026-01-07');
    expect(bodyRows()).toHaveLength(3);
    expect(screen.getByRole('button', { name: /Quitar Fecha: 2026-01-05 → 2026-01-07/ })).toBeTruthy();
  });

  it('toggles the filter row', () => {
    setup();
    const toggle = screen.getByRole('button', { name: 'Filtros por columna' });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByLabelText('Filtrar por Actor')).toBeNull();
  });
});

describe('quick filters', () => {
  const quickFilters = [{ columnId: 'outcome', label: 'Resultado', options: OUTCOMES }];

  it('shows counts and toggles aria-pressed', () => {
    setup({ quickFilters });
    const chip = screen.getByRole('button', { name: /Fallido/ });
    expect(chip.textContent).toBe('Fallido9');
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('status').textContent).toContain('de 9 (filtrado de 45)');
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('status').textContent).toBe('Mostrando 1–20 de 45');
  });

  it('prefers a count given by the caller', () => {
    setup({
      quickFilters: [{ columnId: 'outcome', label: 'Resultado', options: [{ value: 'FAILURE', label: 'Fallido', count: 77 }] }],
    });
    expect(screen.getByRole('button', { name: /Fallido/ }).textContent).toBe('Fallido77');
  });
});

describe('active filter tags', () => {
  it('removes one at a time and clears all', () => {
    setup();
    type(screen.getByRole('combobox', { name: 'Filtrar por Resultado' }), 'FAILURE');
    expect(screen.queryByRole('button', { name: 'Limpiar todo' })).toBeNull();
    type(screen.getByLabelText('Filtrar por Fecha: desde'), '2026-01-01');
    expect(screen.getByRole('button', { name: 'Limpiar todo' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Resultado: Fallido' }));
    expect(screen.queryByRole('button', { name: 'Quitar Resultado: Fallido' })).toBeNull();
    type(screen.getByRole('combobox', { name: 'Filtrar por Resultado' }), 'SUCCESS');
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar todo' }));
    expect(screen.queryByText('Filtros activos:')).toBeNull();
    expect((screen.getByRole('combobox', { name: 'Filtrar por Resultado' }) as HTMLSelectElement).value).toBe('');
    expect(screen.getByRole('status').textContent).toBe('Mostrando 1–20 de 45');
  });

  it('clears the typed text when its tag is removed', () => {
    vi.useFakeTimers();
    setup();
    const input = screen.getByRole('searchbox', { name: 'Filtrar por Actor' }) as HTMLInputElement;
    type(input, 'quispe');
    settle();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Actor: quispe' }));
    expect(input.value).toBe('');
    expect(bodyRows()).toHaveLength(20);
  });
});

describe('column visibility', () => {
  it('hides and shows a column from the menu', async () => {
    setup();
    act(() => {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Columnas' }), { key: 'Enter' });
    });
    const item = await screen.findByRole('menuitemcheckbox', { name: 'Actor' });
    expect(item.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Detalle' })).toBeNull();
    fireEvent.click(item);
    // the open menu hides the rest of the page from the accessibility tree
    const actorHeader = () => screen.queryByRole('columnheader', { name: 'Actor', hidden: true });
    expect(actorHeader()).toBeNull();
    expect(screen.queryByLabelText('Filtrar por Actor')).toBeNull();
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Actor' }));
    expect(actorHeader()).toBeTruthy();
  });
});

describe('pagination', () => {
  it('goes to a page and shows the range', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Página 1' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByRole('button', { name: 'Página 3' }));
    expect(bodyRows()).toHaveLength(5);
    expect(screen.getByRole('status').textContent).toBe('Mostrando 41–45 de 45');
    expect(screen.getByRole('button', { name: 'Página 3' }).getAttribute('aria-current')).toBe('page');
    expect((screen.getByRole('button', { name: 'Página siguiente' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('resets to the first page when the page size changes', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Página 2' }));
    type(screen.getByLabelText('Filas por página'), '10');
    expect(bodyRows()).toHaveLength(10);
    expect(screen.getByRole('status').textContent).toBe('Mostrando 1–10 de 45');
  });

  it('resets to the first page when a filter changes', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Página 2' }));
    type(screen.getByRole('combobox', { name: 'Filtrar por Resultado' }), 'SUCCESS');
    expect(screen.getByRole('status').textContent).toBe('Mostrando 1–20 de 36 (filtrado de 45)');
  });

  it('collapses far pages into ellipses', () => {
    setup({ data: Array.from({ length: 200 }, (_, i) => ({ ...ROWS[0], id: `x${i}` })), defaultState: { pageSize: 10, pageIndex: 9 } });
    const labels = within(screen.getByRole('navigation', { name: 'Paginación' }))
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'));
    expect(labels).toEqual([
      'Página anterior', 'Página 1', 'Página 9', 'Página 10', 'Página 11', 'Página 20', 'Página siguiente',
    ]);
  });
});

describe('controlled state', () => {
  it('emits the full state and respects controlled keys', () => {
    const onStateChange = vi.fn();
    setup({ state: { sorting: [{ id: 'actor', desc: true }] }, onStateChange });
    expect(header('Actor').getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(within(header('Actor')).getByRole('button'));
    // the parent did not accept the change, so the table keeps the controlled value
    expect(header('Actor').getAttribute('aria-sort')).toBe('descending');
    const next = onStateChange.mock.calls[0][0] as DataTableState;
    expect(next.sorting).toEqual([]);
    expect(next.pageSize).toBe(20);
  });
});

describe('states', () => {
  it('shows skeleton rows and aria-busy while loading', () => {
    setup({ loading: true });
    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
    expect(bodyRows()).toHaveLength(8);
    expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
  });

  it('shows the empty state, with Limpiar filtros only when filtering', () => {
    const { unmount } = setup({ data: [], emptyMessage: 'Sin registros' });
    expect(screen.getByText('Sin registros')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Limpiar filtros' })).toBeNull();
    unmount();
    setup();
    type(screen.getByRole('combobox', { name: 'Filtrar por Resultado' }), 'FAILURE');
    type(screen.getByLabelText('Filtrar por Fecha: desde'), '2026-02-20');
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    expect(bodyRows()).toHaveLength(20);
  });

  it('shows the error with Reintentar', () => {
    const onRetry = vi.fn();
    setup({ error: 'Servicio caído', onRetry });
    expect(screen.getByText('Servicio caído')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('server mode', () => {
  const page = ROWS.slice(0, 5);
  const serverProps = { mode: 'server', data: page, totalRows: 100 } as const;

  it('never filters or sorts locally and shows the server total', () => {
    vi.useFakeTimers();
    setup({ ...serverProps });
    expect(screen.getByRole('status').textContent).toBe('Mostrando 1–20 de 100');
    type(screen.getByRole('searchbox', { name: /Buscar en/ }), 'zzz-nada');
    settle();
    expect(bodyRows()).toHaveLength(5);
    fireEvent.click(within(header('Actor')).getByRole('button'));
    expect(within(bodyRows()[0]).getByText('admin.dss')).toBeTruthy();
    expect(within(bodyRows()[1]).getByText('m.quispe')).toBeTruthy();
  });

  it('debounces text inputs by 300 ms and emits one state', () => {
    vi.useFakeTimers();
    const onStateChange = vi.fn();
    setup({ ...serverProps, onStateChange, defaultState: { pageIndex: 3 } });
    const search = screen.getByRole('searchbox', { name: /Buscar en/ });
    type(search, 'a');
    settle(200);
    type(search, 'ab');
    settle(299);
    expect(onStateChange).not.toHaveBeenCalled();
    settle(1);
    expect(onStateChange).toHaveBeenCalledTimes(1);
    const next = onStateChange.mock.calls[0][0] as DataTableState;
    expect(next.globalFilter).toBe('ab');
    expect(next.pageIndex).toBe(0);
  });

  it('debounces column text filters too', () => {
    vi.useFakeTimers();
    const onStateChange = vi.fn();
    setup({ ...serverProps, onStateChange });
    type(screen.getByRole('searchbox', { name: 'Filtrar por Actor' }), 'adm');
    expect(onStateChange).not.toHaveBeenCalled();
    settle();
    expect((onStateChange.mock.calls[0][0] as DataTableState).columnFilters).toEqual([{ id: 'actor', value: 'adm' }]);
  });

  it('emits selects, dates, sort, page and size immediately; every change but paging resets the page', () => {
    const onStateChange = vi.fn();
    setup({ ...serverProps, onStateChange, state: { pageIndex: 2 } });
    const last = () => onStateChange.mock.calls[onStateChange.mock.calls.length - 1][0] as DataTableState;

    type(screen.getByRole('combobox', { name: 'Filtrar por Resultado' }), 'FAILURE');
    expect(last().columnFilters).toEqual([{ id: 'outcome', value: 'FAILURE' }]);
    expect(last().pageIndex).toBe(0);

    type(screen.getByLabelText('Filtrar por Fecha: desde'), '2026-01-02');
    expect(last().columnFilters).toContainEqual({ id: 'at', value: { from: '2026-01-02' } });
    expect(last().pageIndex).toBe(0);

    fireEvent.click(within(header('Actor')).getByRole('button'));
    expect(last().sorting).toEqual([{ id: 'actor', desc: false }]);
    expect(last().pageIndex).toBe(0);

    type(screen.getByLabelText('Filas por página'), '50');
    expect(last().pageSize).toBe(50);
    expect(last().pageIndex).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Página 2' }));
    expect(last().pageIndex).toBe(1);
  });

  it('dims the previous rows instead of showing skeletons while refetching', () => {
    setup({ ...serverProps, loading: true });
    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
    expect(document.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0);
    expect(bodyRows()).toHaveLength(5);
    expect(document.querySelector('tbody')?.getAttribute('data-refetching')).toBe('true');
  });

  it('shows skeletons when loading with no data yet', () => {
    setup({ ...serverProps, data: [], loading: true });
    expect(bodyRows()).toHaveLength(8);
  });
});

describe('CSV export', () => {
  it('downloads filtered, sorted rows of visible columns across pages', async () => {
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return 'blob:x';
    });
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    setup({ exportCsv: { filename: 'auditoria' }, defaultState: { columnVisibility: { action: false } } });
    type(screen.getByRole('combobox', { name: 'Filtrar por Resultado' }), 'FAILURE');
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    expect(click).toHaveBeenCalledTimes(1);
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blobs[0]);
    });
    const lines = text.replace('\uFEFF', '').trim().split('\r\n');
    expect(lines[0]).toBe('Fecha,Actor,Resultado');
    expect(lines).toHaveLength(1 + 9);
    expect(lines[1]).toContain('FAILURE');
    click.mockRestore();
  });

  it('calls onServerExport with the state in server mode', () => {
    const onServerExport = vi.fn();
    setup({ mode: 'server', data: ROWS.slice(0, 3), totalRows: 99, exportCsv: { filename: 'x', onServerExport } });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    expect(onServerExport).toHaveBeenCalledTimes(1);
    expect((onServerExport.mock.calls[0][0] as DataTableState).pageSize).toBe(20);
  });

  it('hides the button in server mode without a callback', () => {
    setup({ mode: 'server', data: [], totalRows: 0, exportCsv: { filename: 'x' } });
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
  });
});
