import { serializeListQuery } from '@dss-monorepo/list-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getLoadManagerCapabilities: vi.fn(),
  getLoadManagerHealth: vi.fn(),
  getEtlStatus: vi.fn(),
  listEtlProcesses: vi.fn(),
  queryEtlLaunches: vi.fn(),
  listEtlSchedules: vi.fn(),
  launchEtlProcess: vi.fn(),
  stopEtlLaunch: vi.fn(),
}));
const { listPendingClosures, listEtlExecutions, push } = vi.hoisted(() => ({
  listPendingClosures: vi.fn(),
  listEtlExecutions: vi.fn(),
  push: vi.fn(),
}));

vi.mock('../data-access/load-manager', () => api);
vi.mock('../data-access/dw-control', () => ({ listPendingClosures, listEtlExecutions }));
vi.mock('next/navigation', async () => (await import('../lib/navigation-mock')).navigationMock('/etl', { push }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import * as navigation from 'next/navigation';
import { AdminLoadManagerPage } from './AdminLoadManagerPage';

const processes = [
  {
    code: 'VERTICAL_LOAD',
    displayName: 'Carga vertical del DW',
    description: 'Carga un periodo cerrado.',
    workflowFile: 'workflows/wf_vertical_uatf_datos_smoke.hwf',
    parameterNames: ['P_RUN_ID'],
    schedulable: true,
    scheduleMode: 'AUTO_PENDING_CLOSURES',
    enabled: true,
  },
  {
    code: 'CATALOG_SYNC',
    displayName: 'Sincronización del catálogo académico',
    description: 'Sincroniza facultades y programas.',
    workflowFile: 'workflows/wf_sync_academic_catalog.hwf',
    parameterNames: [],
    schedulable: true,
    scheduleMode: 'NO_PARAMETERS',
    enabled: true,
  },
];

const launch = {
  id: '11111111-1111-4111-8111-111111111111',
  processCode: 'CATALOG_SYNC',
  trigger: 'MANUAL',
  scheduleId: null,
  closureId: null,
  runId: null,
  parameters: {},
  status: 'SUBMITTED',
  active: true,
  hopExecutionId: null,
  requestedBy: 'admin',
  requestedAt: '2026-11-23T06:00:00Z',
  submittedAt: '2026-11-23T06:00:01Z',
  startedAt: null,
  finishedAt: null,
  stopRequestedBy: null,
  stopRequestedAt: null,
  resultSummary: null,
  rowVersion: 2,
};

const launchPage = (items: unknown[], totalElements = items.length) => ({
  items,
  page: 0,
  size: 10,
  totalElements,
  totalPages: Math.ceil(totalElements / 10),
  sort: [],
});

/** The query string the recent-launches table sent to the BFF in its latest call. */
const lastQuery = () => {
  const [query] = api.queryEtlLaunches.mock.calls.at(-1) as [Parameters<typeof serializeListQuery>[0]];
  return serializeListQuery(query);
};

/** The card of a process: its name also appears in the process filter and in the table. */
async function processCard(name: string): Promise<HTMLElement> {
  const matches = await screen.findAllByText(name);
  return matches.map((element) => element.closest('li')).find((item): item is HTMLLIElement => item !== null) as HTMLElement;
}

function capabilities(execute: boolean) {
  api.getLoadManagerCapabilities.mockResolvedValue({
    canReadEtlExecutions: true,
    canExecuteEtl: execute,
    canManageEtlSchedules: false,
  });
}

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  api.getLoadManagerHealth.mockResolvedValue({
    hopOnline: true,
    hopStatus: 'Online',
    monitoringEnabled: true,
    schedulerEnabled: true,
    operatingWindow: 'lunes a viernes 08:00–18:00 (America/La_Paz)',
    checkedAt: '2026-11-23T06:00:00Z',
  });
  api.getEtlStatus.mockResolvedValue({ running: false, active: [] });
  api.listEtlProcesses.mockResolvedValue(processes);
  api.queryEtlLaunches.mockResolvedValue(launchPage([]));
  api.listEtlSchedules.mockResolvedValue([]);
  listPendingClosures.mockResolvedValue([{ closureId: 7, gestion: 2026, periodo: 2, status: 'CERRADO' }]);
});

describe('AdminLoadManagerPage', () => {
  it('launches a process and opens its detail', async () => {
    capabilities(true);
    api.launchEtlProcess.mockResolvedValue(launch);
    render(<AdminLoadManagerPage />);

    expect(await screen.findByText('En línea')).toBeTruthy();
    const card = await processCard('Sincronización del catálogo académico');
    fireEvent.click(within(card).getByRole('button', { name: /Ejecutar/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Ejecutar/ }));

    await waitFor(() => expect(api.launchEtlProcess).toHaveBeenCalledWith({ processCode: 'CATALOG_SYNC' }));
    expect(push).toHaveBeenCalledWith(`/etl/launches/${launch.id}`);
  });

  it('loads a closed period for the vertical load', async () => {
    capabilities(true);
    api.launchEtlProcess.mockResolvedValue({ ...launch, processCode: 'VERTICAL_LOAD' });
    render(<AdminLoadManagerPage />);

    const card = await processCard('Carga vertical del DW');
    fireEvent.click(within(card).getByRole('button', { name: /Ejecutar/ }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/Gestión 2026 · periodo 2/);
    fireEvent.click(within(dialog).getByRole('button', { name: /Ejecutar/ }));

    await waitFor(() =>
      expect(api.launchEtlProcess).toHaveBeenCalledWith({
        processCode: 'VERTICAL_LOAD',
        executionKind: 'CIERRE_ACADEMICO',
        closureId: 7,
      }),
    );
  });

  it('offers every pending closure and preselects the oldest one', async () => {
    capabilities(true);
    // 66 closed periods (2005-1 … 2026-3), oldest first as listPendingClosures returns them.
    const pending = Array.from({ length: 66 }, (_, n) => ({
      closureId: 100 + n,
      gestion: 2005 + Math.floor(n / 3),
      periodo: (n % 3) + 1,
      status: 'CERRADO',
    }));
    listPendingClosures.mockResolvedValue(pending);
    api.launchEtlProcess.mockResolvedValue({ ...launch, processCode: 'VERTICAL_LOAD' });
    render(<AdminLoadManagerPage />);

    const card = await processCard('Carga vertical del DW');
    fireEvent.click(within(card).getByRole('button', { name: /Ejecutar/ }));
    const dialog = await screen.findByRole('dialog');
    const select = (await within(dialog).findByLabelText(/Cierre académico/)) as HTMLSelectElement;

    expect(select.options).toHaveLength(66);
    expect(select.options[0].textContent).toMatch(/Gestión 2005 · periodo 1/);
    expect(select.value).toBe('100');

    fireEvent.click(within(dialog).getByRole('button', { name: /Ejecutar/ }));
    await waitFor(() =>
      expect(api.launchEtlProcess).toHaveBeenCalledWith({
        processCode: 'VERTICAL_LOAD',
        executionKind: 'CIERRE_ACADEMICO',
        closureId: 100,
      }),
    );
  });

  it('reprocesses a finished run picked from a list instead of a typed run ID', async () => {
    capabilities(true);
    const run = (runId: string, closureId: number | null, status: string, requestedAt: string, periodo = 2) => ({
      runId,
      executionKind: 'CIERRE_ACADEMICO',
      status,
      closureId,
      requestedGestion: 2026,
      requestedPeriodo: periodo,
      requestedBy: 'hop',
      requestedAt,
      startedAt: requestedAt,
      endedAt: requestedAt,
    });
    listEtlExecutions.mockResolvedValue({
      items: [
        // Older attempt of the same closure: only the latest one is offered.
        run('aaaaaaaa-0000-4000-8000-000000000000', 7, 'FALLIDA', '2026-11-20T10:00:00Z'),
        run('bbbbbbbb-0000-4000-8000-000000000000', 7, 'FALLIDA', '2026-11-21T10:00:00Z'),
        // Closure 3 is not CERRADO anymore (already processed): shown but not selectable.
        run('cccccccc-0000-4000-8000-000000000000', 3, 'EXITOSA', '2026-11-19T10:00:00Z', 1),
        run('dddddddd-0000-4000-8000-000000000000', 7, 'EN_EJECUCION', '2026-11-22T10:00:00Z'),
      ],
      page: 0,
      size: 100,
      totalElements: 4,
      totalPages: 1,
    });
    api.launchEtlProcess.mockResolvedValue({ ...launch, processCode: 'VERTICAL_LOAD' });
    render(<AdminLoadManagerPage />);

    const card = await processCard('Carga vertical del DW');
    fireEvent.click(within(card).getByRole('button', { name: /Ejecutar/ }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/Gestión 2026 · periodo 2/);
    fireEvent.change(within(dialog).getByLabelText('Tipo de carga'), { target: { value: 'REPROCESO' } });

    const select = (await within(dialog).findByLabelText(/Ejecución a reprocesar/)) as HTMLSelectElement;
    const options = within(select).getAllByRole('option') as HTMLOptionElement[];
    expect(options.map((option) => option.value)).toEqual([
      'bbbbbbbb-0000-4000-8000-000000000000',
      'cccccccc-0000-4000-8000-000000000000',
    ]);
    expect(options[1].disabled).toBe(true);
    expect(options[1].textContent).toMatch(/cierre ya procesado/);
    expect(select.value).toBe('bbbbbbbb-0000-4000-8000-000000000000');

    fireEvent.click(within(dialog).getByRole('button', { name: /Ejecutar/ }));
    await waitFor(() =>
      expect(api.launchEtlProcess).toHaveBeenCalledWith({
        processCode: 'VERTICAL_LOAD',
        executionKind: 'REPROCESO',
        retryOfRunId: 'bbbbbbbb-0000-4000-8000-000000000000',
      }),
    );
  });

  it('shows the running launches and lets operators stop them', async () => {
    capabilities(true);
    api.getEtlStatus.mockResolvedValue({ running: true, active: [launch] });
    api.stopEtlLaunch.mockResolvedValue({ ...launch, stopRequestedAt: '2026-11-23T06:01:00Z' });
    render(<AdminLoadManagerPage />);

    fireEvent.click(await screen.findByRole('button', { name: /^Detener$/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Detener' }));

    await waitFor(() => expect(api.stopEtlLaunch).toHaveBeenCalledWith(launch.id));
    expect(await screen.findByText(/Se pidió detener/)).toBeTruthy();
  });

  it('is read-only without dw:etl:execute', async () => {
    capabilities(false);
    render(<AdminLoadManagerPage />);

    await processCard('Carga vertical del DW');
    expect(screen.queryByRole('button', { name: /Ejecutar/ })).toBeNull();
    expect(screen.getByText(/se requiere el permiso dw:etl:execute/)).toBeTruthy();
  });

  describe('recent launches (TBL-104, server mode)', () => {
    const launches = [
      { ...launch, id: 'a', status: 'SUCCEEDED', active: false, resultSummary: 'Carga completa' },
      { ...launch, id: 'b', processCode: 'VERTICAL_LOAD', trigger: 'SCHEDULED', status: 'FAILED', active: false, resultSummary: 'Hop no responde' },
    ];

    it('shows the rows the server returned, newest first, ten per page', async () => {
      capabilities(false);
      api.queryEtlLaunches.mockResolvedValue(launchPage(launches));
      render(<AdminLoadManagerPage />);

      await screen.findByText('Hop no responde');
      const table = screen.getByRole('table', { name: 'Últimos lanzamientos' });
      expect(table.querySelectorAll('tbody tr')).toHaveLength(2);
      expect(api.queryEtlLaunches).toHaveBeenCalledTimes(1);
      expect(api.queryEtlLaunches).toHaveBeenCalledWith(expect.objectContaining({ page: 0, size: 10 }), expect.any(AbortSignal));
      expect(lastQuery().get('sort')).toBe('requestedAt,desc');
      expect(api.listEtlSchedules).toHaveBeenCalled();
    });

    it('quick-filters by status and origin and filters by process on the server', async () => {
      capabilities(false);
      api.queryEtlLaunches.mockResolvedValue(launchPage(launches));
      render(<AdminLoadManagerPage />);
      await screen.findByText('Hop no responde');
      // The process filter takes its options from the catalog, which loads next to the table.
      await within(screen.getByLabelText('Filtrar por Proceso')).findByRole('option', { name: 'Carga vertical del DW' });

      fireEvent.click(within(screen.getByRole('group', { name: 'Origen' })).getByRole('button', { name: 'Programada' }));
      await waitFor(() => expect(lastQuery().get('trigger')).toBe('SCHEDULED'));
      fireEvent.click(within(screen.getByRole('group', { name: 'Estado' })).getByRole('button', { name: 'Fallida' }));
      await waitFor(() => expect(lastQuery().get('status')).toBe('FAILED'));
      fireEvent.change(screen.getByLabelText('Filtrar por Proceso'), { target: { value: 'VERTICAL_LOAD' } });

      await waitFor(() => expect(lastQuery().get('processCode')).toBe('VERTICAL_LOAD'));
      expect(lastQuery().get('trigger')).toBe('SCHEDULED');
      expect(lastQuery().get('page')).toBe('0');
    });

    it('filters by the request date range as local day boundaries with the last day included', async () => {
      capabilities(false);
      api.queryEtlLaunches.mockResolvedValue(launchPage(launches));
      render(<AdminLoadManagerPage />);
      await screen.findByText('Hop no responde');

      fireEvent.change(screen.getByLabelText('Filtrar por Solicitado: desde'), { target: { value: '2026-11-01' } });
      await waitFor(() => expect(lastQuery().get('requestedFrom')).toBe(new Date(2026, 10, 1).toISOString()));
      fireEvent.change(screen.getByLabelText('Filtrar por Solicitado: hasta'), { target: { value: '2026-11-20' } });

      await waitFor(() => expect(lastQuery().get('requestedTo')).toBe(new Date(2026, 10, 21).toISOString()));
      expect(lastQuery().get('requestedFrom')).toBe(new Date(2026, 10, 1).toISOString());
      expect(lastQuery().has('requestedAt')).toBe(false);
      expect(lastQuery().get('page')).toBe('0');
    });

    it('keeps the request date range in the URL so a reload asks for the same page', async () => {
      capabilities(false);
      api.queryEtlLaunches.mockResolvedValue(launchPage(launches));
      const first = render(<AdminLoadManagerPage />);
      await screen.findByText('Hop no responde');
      fireEvent.change(screen.getByLabelText('Filtrar por Solicitado: desde'), { target: { value: '2026-11-01' } });
      await waitFor(() => expect(lastQuery().get('requestedFrom')).not.toBeNull());
      first.unmount();
      api.queryEtlLaunches.mockClear();

      render(<AdminLoadManagerPage />);

      await waitFor(() => expect(api.queryEtlLaunches).toHaveBeenCalled());
      expect(lastQuery().get('requestedFrom')).toBe(new Date(2026, 10, 1).toISOString());
    });

    it('sorts and pages on the server, and has no search box or export', async () => {
      capabilities(false);
      api.queryEtlLaunches.mockResolvedValue(launchPage(launches, 25));
      render(<AdminLoadManagerPage />);
      await screen.findByText('Hop no responde');
      const table = screen.getByRole('table', { name: 'Últimos lanzamientos' });

      fireEvent.click(within(table).getByRole('button', { name: 'Proceso' }));
      await waitFor(() => expect(lastQuery().getAll('sort')).toEqual(['processCode,asc']));
      fireEvent.click(within(table).getByRole('button', { name: 'Solicitado' }));
      await waitFor(() => expect(lastQuery().getAll('sort')).toEqual(['requestedAt,desc']));
      fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
      await waitFor(() => expect(lastQuery().get('page')).toBe('1'));

      expect(within(table).queryByRole('button', { name: 'Resultado' })).toBeNull();
      expect(screen.queryByRole('searchbox')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
    });

    it('keeps the rows while the next page loads', async () => {
      capabilities(false);
      api.queryEtlLaunches.mockResolvedValue(launchPage(launches, 25));
      render(<AdminLoadManagerPage />);
      await screen.findByText('Hop no responde');
      let release: (value: unknown) => void = () => undefined;
      api.queryEtlLaunches.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));

      fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));

      const table = screen.getByRole('table', { name: 'Últimos lanzamientos' });
      await waitFor(() => expect(table.getAttribute('aria-busy')).toBe('true'));
      expect(screen.getByText('Hop no responde')).toBeTruthy();

      await act(async () => release(launchPage([{ ...launches[0], id: 'c', resultSummary: 'Segunda página' }], 25)));
      expect(await screen.findByText('Segunda página')).toBeTruthy();
    });

    it('offers a retry when the launches cannot be read, without hiding the rest of the panel', async () => {
      capabilities(false);
      api.queryEtlLaunches.mockRejectedValueOnce(new Error('Load Manager no responde'));
      render(<AdminLoadManagerPage />);

      expect((await screen.findByRole('alert')).textContent).toContain('Load Manager no responde');
      expect(await processCard('Carga vertical del DW')).toBeTruthy();
      api.queryEtlLaunches.mockResolvedValue(launchPage(launches));
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByText('Hop no responde')).toBeTruthy();
    });

    it('reads the launches again with the panel refresh', async () => {
      capabilities(false);
      render(<AdminLoadManagerPage />);
      await processCard('Carga vertical del DW');
      await waitFor(() => expect(api.queryEtlLaunches).toHaveBeenCalledTimes(1));

      fireEvent.click(screen.getByRole('button', { name: /Actualizar/ }));

      await waitFor(() => expect(api.queryEtlLaunches).toHaveBeenCalledTimes(2));
    });
  });
});
/** The in-memory router of the `next/navigation` mock above. */
const router = navigation as unknown as {
  useRouter: () => { replace: (url: string) => void };
  currentQuery: () => string;
};

describe('AdminLoadManagerPage free page size of the recent launches', () => {
  it('takes any size typed and keeps it in the URL with the recent. prefix', async () => {
    capabilities(true);
    render(<AdminLoadManagerPage />);
    await screen.findByText('En línea');

    const size = await screen.findByLabelText('Filas por página');
    expect(size.tagName).toBe('INPUT');
    fireEvent.change(size, { target: { value: '37' } });
    fireEvent.keyDown(size, { key: 'Enter' });

    await waitFor(() => expect(lastQuery().get('size')).toBe('37'));
    expect(router.currentQuery()).toContain('recent.size=37');
  });

  it('adjusts ?recent.size=99999 to 500 with the notice and never sends it', async () => {
    router.useRouter().replace('/etl?recent.size=99999');
    capabilities(true);
    render(<AdminLoadManagerPage />);
    await screen.findByText('En línea');

    await waitFor(() => expect(screen.getByText('Máximo 500 filas por página')).toBeTruthy());
    expect(lastQuery().get('size')).toBe('500');
    expect(api.queryEtlLaunches).not.toHaveBeenCalledWith(
      expect.objectContaining({ size: 99999 }),
      expect.anything(),
    );
    expect(router.currentQuery()).toContain('recent.size=500');
  });
});
