import { serializeListQuery } from '@dss-monorepo/list-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('../lib/navigation-mock')).navigationMock('/etl-executions'));

const { getDwClosureCapabilities, getEtlExecution, listEtlExecutions, queryEtlExecutions } =
  vi.hoisted(() => ({
    getDwClosureCapabilities: vi.fn(),
    getEtlExecution: vi.fn(),
    listEtlExecutions: vi.fn(),
    queryEtlExecutions: vi.fn(),
  }));

vi.mock('../data-access/dw-control', () => ({
  getDwClosureCapabilities,
  getEtlExecution,
  listEtlExecutions,
  queryEtlExecutions,
}));

import * as navigation from 'next/navigation';
import { AdminEtlExecutionsPage } from './AdminEtlExecutionsPage';

const summary = {
  runId: '248c6e1c-ff2e-45ab-9ddc-dcf501220b9a',
  executionKind: 'CIERRE_ACADEMICO' as const,
  status: 'FALLIDA' as const,
  closureId: 12,
  requestedGestion: 2026,
  requestedPeriodo: 2,
  requestedBy: 'rector-1',
  requestedAt: '2026-10-25T10:00:00Z',
  startedAt: '2026-10-25T10:01:00Z',
  endedAt: '2026-10-25T10:03:00Z',
};

const tablePage = (items = [summary], totalElements = 25) => ({
  items,
  page: 0,
  size: 20,
  totalElements,
  totalPages: Math.ceil(totalElements / 20),
  sort: [],
});

/** The query string the table sent to the BFF in its latest call. */
const lastQuery = () => {
  const [query] = queryEtlExecutions.mock.calls.at(-1) as [Parameters<typeof serializeListQuery>[0]];
  return serializeListQuery(query);
};

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  getDwClosureCapabilities.mockResolvedValue({
    canReadClosures: false,
    canManageClosures: false,
    canReadEtlExecutions: true,
  });
  // The indicators count through `listEtlExecutions` with size=1; the table reads through `queryEtlExecutions`.
  listEtlExecutions.mockResolvedValue({ items: [], page: 0, size: 1, totalElements: 3, totalPages: 3 });
  queryEtlExecutions.mockResolvedValue(tablePage());
});

describe('AdminEtlExecutionsPage', () => {
  it('lists the executions of the page the server returned with readable labels', async () => {
    render(<AdminEtlExecutionsPage />);
    expect(await screen.findByText('248c6e1c…')).toBeTruthy();
    expect(screen.getAllByText('Cierre académico').length).toBeGreaterThan(0);
    expect(screen.getByText('Cierre #12')).toBeTruthy();
    expect(screen.getAllByText('Fallida').length).toBeGreaterThan(0);
    expect(screen.getByRole('table', { name: 'Historial de ejecuciones ETL' })).toBeTruthy();
    expect(screen.getByText('Mostrando 1–20 de 25')).toBeTruthy();
  });

  it('asks the server for the first page, most recently requested first', async () => {
    render(<AdminEtlExecutionsPage />);
    await screen.findByText('248c6e1c…');

    expect(queryEtlExecutions).toHaveBeenCalledTimes(1);
    const params = lastQuery();
    expect(params.get('page')).toBe('0');
    expect(params.get('size')).toBe('20');
    expect(params.get('sort')).toBe('requestedAt,desc');
    expect(params.has('q')).toBe(false);
  });

  it('filters by status with the quick filter, which shows the counts of the indicators', async () => {
    render(<AdminEtlExecutionsPage />);
    await screen.findByText('248c6e1c…');

    const failed = await screen.findByRole('button', { name: /^Fallidas\s*3$/ });
    fireEvent.click(failed);

    await waitFor(() => expect(lastQuery().get('status')).toBe('FALLIDA'));
    expect(lastQuery().get('page')).toBe('0');
  });

  it('filters by kind, gestión, periodo and closure from the column filters', async () => {
    render(<AdminEtlExecutionsPage />);
    await screen.findByText('248c6e1c…');

    fireEvent.change(screen.getByLabelText('Filtrar por Ejecución'), { target: { value: 'REPROCESO' } });
    await waitFor(() => expect(lastQuery().get('executionKind')).toBe('REPROCESO'));
    fireEvent.change(screen.getByLabelText('Filtrar por Gestión'), { target: { value: '2026' } });
    await waitFor(() => expect(lastQuery().get('gestion')).toBe('2026'));
    fireEvent.change(screen.getByLabelText('Filtrar por Periodo'), { target: { value: '2' } });
    await waitFor(() => expect(lastQuery().get('periodo')).toBe('2'));
    fireEvent.change(screen.getByLabelText('Filtrar por Cierre'), { target: { value: '12' } });
    await waitFor(() => expect(lastQuery().get('closureId')).toBe('12'));

    expect(lastQuery().get('executionKind')).toBe('REPROCESO');
    expect(lastQuery().get('gestion')).toBe('2026');
  });

  it('sorts on the server and not by the columns the BFF cannot sort', async () => {
    render(<AdminEtlExecutionsPage />);
    await screen.findByText('248c6e1c…');

    fireEvent.click(screen.getByRole('button', { name: 'Solicitada' }));
    await waitFor(() => expect(lastQuery().getAll('sort')).toEqual(['requestedAt,asc']));
    fireEvent.click(screen.getByRole('button', { name: 'Inicio' }));
    await waitFor(() => expect(lastQuery().getAll('sort')).toEqual(['startedAt,asc']));
    fireEvent.click(screen.getByRole('button', { name: 'Inicio' }));
    await waitFor(() => expect(lastQuery().getAll('sort')).toEqual(['startedAt,desc']));

    expect(screen.queryByRole('button', { name: 'Duración' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Solicitado por' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cierre' })).toBeNull();
  });

  it('pages through the results and has no search box or old filter form', async () => {
    render(<AdminEtlExecutionsPage />);
    await screen.findByText('248c6e1c…');

    fireEvent.click(await screen.findByRole('button', { name: 'Página siguiente' }));

    await waitFor(() => expect(lastQuery().get('page')).toBe('1'));
    expect(screen.queryByRole('searchbox', { name: /^Buscar en/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Más filtros/ })).toBeNull();
  });

  it('keeps the rows on screen while the next page loads', async () => {
    render(<AdminEtlExecutionsPage />);
    await screen.findByText('248c6e1c…');
    let release: (value: unknown) => void = () => undefined;
    queryEtlExecutions.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));

    fireEvent.click(await screen.findByRole('button', { name: 'Página siguiente' }));

    const table = screen.getByRole('table', { name: 'Historial de ejecuciones ETL' });
    await waitFor(() => expect(table.getAttribute('aria-busy')).toBe('true'));
    expect(screen.getByText('248c6e1c…')).toBeTruthy();

    await act(async () => release(tablePage([{ ...summary, runId: '99999999-ff2e-45ab-9ddc-dcf501220b9a' }])));
    expect(await screen.findByText('99999999…')).toBeTruthy();
  });

  it('shows KPI counts from the API and links each row to its detail page', async () => {
    render(<AdminEtlExecutionsPage />);
    const row = await screen.findByRole('row', { name: /248c6e1c/ });
    const link = within(row).getByRole('link', { name: /Ver detalle/ });
    expect(link.getAttribute('href')).toBe(`/etl-executions/${summary.runId}`);
    expect(await screen.findByText('Ejecuciones registradas')).toBeTruthy();
    await waitFor(() => expect(listEtlExecutions).toHaveBeenCalledTimes(7));
    expect(listEtlExecutions.mock.calls.every(([filters]) => filters.size === 1)).toBe(true);
  });

  it('blocks access when the role is missing and does not call the executions API', async () => {
    getDwClosureCapabilities.mockResolvedValue({
      canReadClosures: false,
      canManageClosures: false,
      canReadEtlExecutions: false,
    });
    render(<AdminEtlExecutionsPage />);
    expect(
      await screen.findByText('Tu cuenta no tiene permiso para consultar ejecuciones ETL.'),
    ).toBeTruthy();
    expect(queryEtlExecutions).not.toHaveBeenCalled();
    expect(listEtlExecutions).not.toHaveBeenCalled();
  });

  it('uses manual refresh and reports an empty result', async () => {
    queryEtlExecutions.mockResolvedValue(tablePage([], 0));
    render(<AdminEtlExecutionsPage />);
    expect(await screen.findByText('No hay ejecuciones para mostrar')).toBeTruthy();
    const before = queryEtlExecutions.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /Actualizar/ }));
    await waitFor(() => expect(queryEtlExecutions.mock.calls.length).toBe(before + 1));
  });

  it('offers a retry when the executions cannot be read', async () => {
    queryEtlExecutions.mockRejectedValueOnce(new Error('dw-control no disponible'));
    render(<AdminEtlExecutionsPage />);

    expect((await screen.findByRole('alert')).textContent).toContain('dw-control no disponible');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('248c6e1c…')).toBeTruthy();
    expect(queryEtlExecutions).toHaveBeenCalledTimes(2);
  });
});
/** The in-memory router of the `next/navigation` mock above. */
const router = navigation as unknown as {
  useRouter: () => { replace: (url: string) => void };
  currentQuery: () => string;
};

describe('AdminEtlExecutionsPage free page size', () => {
  it('takes any size typed and keeps it in the URL', async () => {
    render(<AdminEtlExecutionsPage />);
    await screen.findByText('rector-1');

    const size = screen.getByLabelText('Filas por página');
    expect(size.tagName).toBe('INPUT');
    fireEvent.change(size, { target: { value: '37' } });
    fireEvent.keyDown(size, { key: 'Enter' });

    await waitFor(() => expect(lastQuery().get('size')).toBe('37'));
    expect(router.currentQuery()).toContain('size=37');
  });

  it('adjusts ?size=99999 to 500 with the notice and never sends it', async () => {
    router.useRouter().replace('/etl-executions?size=99999');
    render(<AdminEtlExecutionsPage />);
    await screen.findByText('rector-1');

    await waitFor(() => expect(screen.getByText('Máximo 500 filas por página')).toBeTruthy());
    expect(lastQuery().get('size')).toBe('500');
    expect(queryEtlExecutions).not.toHaveBeenCalledWith(
      expect.objectContaining({ size: 99999 }),
      expect.anything(),
    );
    expect(router.currentQuery()).toContain('size=500');
  });
});
