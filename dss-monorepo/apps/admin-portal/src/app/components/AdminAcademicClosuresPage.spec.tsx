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

vi.mock('next/navigation', async () => (await import('../lib/navigation-mock')).navigationMock('/academic-closures'));

const {
  closeAcademicPeriod,
  createAcademicClosure,
  getAcademicClosure,
  getDwClosureCapabilities,
  queryAcademicClosureEvents,
  queryAcademicClosures,
  reopenAcademicPeriod,
} = vi.hoisted(() => ({
  closeAcademicPeriod: vi.fn(),
  createAcademicClosure: vi.fn(),
  getAcademicClosure: vi.fn(),
  getDwClosureCapabilities: vi.fn(),
  queryAcademicClosureEvents: vi.fn(),
  queryAcademicClosures: vi.fn(),
  reopenAcademicPeriod: vi.fn(),
}));

vi.mock('../data-access/dw-control', () => ({
  closeAcademicPeriod,
  createAcademicClosure,
  getAcademicClosure,
  getDwClosureCapabilities,
  queryAcademicClosureEvents,
  queryAcademicClosures,
  reopenAcademicPeriod,
}));

import * as navigation from 'next/navigation';
import { AdminAcademicClosuresPage } from './AdminAcademicClosuresPage';
import type {
  AcademicClosure,
  AcademicClosureEvent,
  Page,
} from '../data-access/dw-control';

const pending: AcademicClosure = {
  closureId: 12,
  gestion: 2026,
  periodo: 2,
  status: 'PENDIENTE',
  effectiveAt: null,
  authorizedBySubject: null,
  createdBySubject: 'rector-1',
  closureReason: 'Cierre semestral',
  version: 1,
  processedRunId: null,
  processedAt: null,
  createdAt: '2026-10-20T14:00:00Z',
  updatedAt: '2026-10-20T14:00:00Z',
};

const event: AcademicClosureEvent = {
  eventId: 90,
  closureId: 12,
  fromStatus: null,
  toStatus: 'PENDIENTE',
  actorSubject: 'rector-1',
  reason: 'Cierre semestral',
  runId: null,
  occurredAt: '2026-10-20T14:00:00Z',
};

function closurePage(
  items: AcademicClosure[] = [pending],
): Page<AcademicClosure> {
  return {
    items,
    page: 0,
    size: 20,
    totalElements: items.length,
    totalPages: items.length ? 1 : 0,
    sort: [],
  };
}

/** The query string of the latest call of a list function. */
const queryOf = (mock: ReturnType<typeof vi.fn>, argument = 0) => {
  const query = mock.mock.calls.at(-1)?.[argument] as Parameters<typeof serializeListQuery>[0];
  return serializeListQuery(query);
};
const closuresQuery = () => queryOf(queryAcademicClosures);
const eventsQuery = () => queryOf(queryAcademicClosureEvents, 1);

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  getDwClosureCapabilities.mockResolvedValue({
    canReadClosures: true,
    canManageClosures: true,
    canReadEtlExecutions: false,
  });
  queryAcademicClosures.mockResolvedValue(closurePage());
  getAcademicClosure.mockResolvedValue(pending);
  queryAcademicClosureEvents.mockResolvedValue({
    items: [event],
    page: 0,
    size: 20,
    totalElements: 1,
    totalPages: 1,
    sort: [],
  });
  createAcademicClosure.mockResolvedValue(pending);
  closeAcademicPeriod.mockResolvedValue({ ...pending, status: 'CERRADO' });
  reopenAcademicPeriod.mockResolvedValue({ ...pending, status: 'REABIERTO' });
});

// The first load of this page can take seconds under CI load: the waits use 5 s, the tests 15 s.
describe('AdminAcademicClosuresPage', { timeout: 15000 }, () => {
  it('lists the closures of the page the server returned with permission-aware actions', async () => {
    queryAcademicClosures.mockResolvedValue({
      ...closurePage(),
      totalElements: 37,
      totalPages: 2,
    });
    render(<AdminAcademicClosuresPage />);

    expect(await screen.findByText('Periodo 2', {}, { timeout: 5000 })).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Calendario de cierres' });
    expect(within(table).getAllByText('PENDIENTE').length).toBeGreaterThan(0);
    expect(screen.getByText('Mostrando 1–20 de 37')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Autorizar cierre 2026 periodo 2' }),
    ).toBeTruthy();
  });

  it('asks the server for the first page, newest period first', async () => {
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });

    expect(queryAcademicClosures).toHaveBeenCalledTimes(1);
    const params = closuresQuery();
    expect(params.get('page')).toBe('0');
    expect(params.get('size')).toBe('20');
    expect(params.getAll('sort')).toEqual(['gestion,desc', 'periodo,desc']);
  });

  it('filters by gestion, periodo and status on the server', async () => {
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });

    fireEvent.change(screen.getByLabelText('Filtrar por Gestión'), { target: { value: '2025' } });
    await waitFor(() => expect(closuresQuery().get('gestion')).toBe('2025'));
    fireEvent.change(screen.getByLabelText('Filtrar por Periodo'), { target: { value: '1' } });
    await waitFor(() => expect(closuresQuery().get('periodo')).toBe('1'));
    fireEvent.change(screen.getByLabelText('Filtrar por Estado'), { target: { value: 'CERRADO' } });
    await waitFor(() => expect(closuresQuery().get('status')).toBe('CERRADO'));

    expect(closuresQuery().get('gestion')).toBe('2025');
    expect(closuresQuery().get('page')).toBe('0');
  });

  it('keeps only digits in the gestion filter', async () => {
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });

    const input = screen.getByLabelText('Filtrar por Gestión') as HTMLInputElement;
    expect(input.getAttribute('inputmode')).toBe('numeric');
    fireEvent.change(input, { target: { value: '20x6' } });
    expect(input.value).toBe('206');
  });

  it('sorts on the server and pages through the closures', async () => {
    queryAcademicClosures.mockResolvedValue({ ...closurePage(), totalElements: 45, totalPages: 3 });
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });

    fireEvent.click(screen.getByRole('button', { name: 'Actualizado' }));
    await waitFor(() => expect(closuresQuery().getAll('sort')).toEqual(['updatedAt,asc']));
    fireEvent.click(screen.getByRole('button', { name: 'Gestión' }));
    // The default-sort column only flips between its two directions, starting from its default.
    await waitFor(() => expect(closuresQuery().getAll('sort')).toEqual(['gestion,desc']));
    fireEvent.click(screen.getByRole('button', { name: 'Gestión' }));
    await waitFor(() => expect(closuresQuery().getAll('sort')).toEqual(['gestion,asc']));
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(closuresQuery().get('page')).toBe('1'));

    expect(screen.queryByRole('button', { name: 'Autorizado por' })).toBeNull();
  });

  it('has no search box: the endpoint has no free-text search', async () => {
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });

    expect(screen.queryByRole('searchbox', { name: /^Buscar en/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Aplicar filtros' })).toBeNull();
  });

  it('keeps the rows on screen while the next page loads', async () => {
    queryAcademicClosures.mockResolvedValue({ ...closurePage(), totalElements: 45, totalPages: 3 });
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });
    let release: (value: unknown) => void = () => undefined;
    queryAcademicClosures.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));

    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));

    const table = screen.getByRole('table', { name: 'Calendario de cierres' });
    await waitFor(() => expect(table.getAttribute('aria-busy')).toBe('true'));
    expect(screen.getByText('Periodo 2')).toBeTruthy();

    await act(async () => release({ ...closurePage([{ ...pending, closureId: 13, periodo: 3 }]), totalElements: 45, totalPages: 3 }));
    expect(await screen.findByText('Periodo 3')).toBeTruthy();
  });

  it('creates a period cut with reason and shows its gestión in the table', async () => {
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });
    fireEvent.click(screen.getAllByRole('button', { name: 'Crear corte' })[0]);
    fireEvent.change(screen.getByLabelText('Gestión *'), {
      target: { value: '2027' },
    });
    fireEvent.change(screen.getByLabelText('Periodo *'), {
      target: { value: '1' },
    });
    fireEvent.change(screen.getByLabelText('Motivo de creación *'), {
      target: { value: 'Inicio del periodo académico' },
    });
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Crear corte',
      }),
    );

    await waitFor(() =>
      expect(createAcademicClosure).toHaveBeenCalledWith({
        gestion: 2027,
        periodo: 1,
        reason: 'Inicio del periodo académico',
      }),
    );
    expect(await screen.findByText('Corte 2027 · Periodo 1 creado.')).toBeTruthy();
    // The table now shows the gestión just created, from the first page.
    await waitFor(() => expect(closuresQuery().get('gestion')).toBe('2027'));
    expect(closuresQuery().get('page')).toBe('0');
  });

  it('shows actor, reason and the audited event in closure details', async () => {
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Ver detalle del corte 2026 periodo 2',
      }),
    );

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Detalle del cierre')).toBeTruthy();
    expect(
      await within(dialog).findByText('Historial de auditoría'),
    ).toBeTruthy();
    expect(within(dialog).getAllByText('Cierre semestral').length).toBe(2);
    expect(within(dialog).getByRole('table', { name: 'Eventos del cierre' })).toBeTruthy();
    expect(within(dialog).getAllByText('rector-1').length).toBeGreaterThan(1);
    expect(getAcademicClosure).toHaveBeenCalledWith(12);
    expect(queryAcademicClosureEvents).toHaveBeenCalledWith(
      12,
      expect.objectContaining({ page: 0, size: 20 }),
      expect.any(AbortSignal),
    );
    expect(eventsQuery().get('sort')).toBe('occurredAt,desc');
  });

  it('pages and sorts the history on the server without touching the closures table', async () => {
    queryAcademicClosureEvents.mockResolvedValue({
      items: [event], page: 0, size: 20, totalElements: 45, totalPages: 3, sort: [],
    });
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle del corte 2026 periodo 2' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('table', { name: 'Eventos del cierre' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(eventsQuery().get('page')).toBe('1'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Actor' }));
    await waitFor(() => expect(eventsQuery().getAll('sort')).toEqual(['actorSubject,asc']));

    expect(eventsQuery().get('page')).toBe('0');
    expect(closuresQuery().get('page')).toBe('0');
    expect(queryAcademicClosureEvents.mock.calls.every(([id]) => id === 12)).toBe(true);
  });

  it('starts the history of another closure from its first page', async () => {
    queryAcademicClosureEvents.mockResolvedValue({
      items: [event], page: 0, size: 20, totalElements: 45, totalPages: 3, sort: [],
    });
    const other = { ...pending, closureId: 13, periodo: 1 };
    queryAcademicClosures.mockResolvedValue(closurePage([pending, other]));
    getAcademicClosure.mockImplementation(async (id: number) => (id === 13 ? other : pending));
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle del corte 2026 periodo 2' }));
    let dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('table', { name: 'Eventos del cierre' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(eventsQuery().get('page')).toBe('1'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar detalle' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle del corte 2026 periodo 1' }));
    dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('table', { name: 'Eventos del cierre' });

    await waitFor(() => expect(queryAcademicClosureEvents).toHaveBeenLastCalledWith(13, expect.anything(), expect.anything()));
    expect(eventsQuery().get('page')).toBe('0');
  });

  it('offers a retry when the history cannot be read', async () => {
    queryAcademicClosureEvents.mockRejectedValueOnce(new Error('Historial no disponible'));
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle del corte 2026 periodo 2' }));
    const dialog = await screen.findByRole('dialog');

    expect((await within(dialog).findByRole('alert')).textContent).toContain('Historial no disponible');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reintentar' }));

    expect(await within(dialog).findByRole('table', { name: 'Eventos del cierre' })).toBeTruthy();
    expect(queryAcademicClosureEvents).toHaveBeenCalledTimes(2);
  });

  it('authorizes a pending cut with effective date and reason', async () => {
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });
    fireEvent.click(
      screen.getByRole('button', { name: 'Autorizar cierre 2026 periodo 2' }),
    );
    fireEvent.change(screen.getByLabelText('Fecha efectiva *'), {
      target: { value: '2026-10-25T08:30' },
    });
    fireEvent.change(screen.getByLabelText('Motivo *'), {
      target: { value: 'Acta aprobada por la autoridad' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cierre' }));

    await waitFor(() =>
      expect(closeAcademicPeriod).toHaveBeenCalledWith(12, {
        effectiveAt: new Date('2026-10-25T08:30').toISOString(),
        reason: 'Acta aprobada por la autoridad',
      }),
    );
  });

  it('reopens a closed cut and records the required reason', async () => {
    const closed = { ...pending, status: 'CERRADO' as const };
    queryAcademicClosures.mockResolvedValue(closurePage([closed]));
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });
    fireEvent.click(
      screen.getByRole('button', { name: 'Reabrir corte 2026 periodo 2' }),
    );
    fireEvent.change(screen.getByLabelText('Motivo *'), {
      target: { value: 'Corrección aprobada por la autoridad' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirmar reapertura' }),
    );

    await waitFor(() =>
      expect(reopenAcademicPeriod).toHaveBeenCalledWith(12, {
        reason: 'Corrección aprobada por la autoridad',
      }),
    );
  });

  it('reopens a processed cut so it can be reprocessed, warning that the published data stays', async () => {
    const processed = {
      ...pending,
      status: 'PROCESADO' as const,
      processedRunId: '1dc8e24d-8673-4fe5-8397-f8d64cc64c5a',
      processedAt: '2026-11-16T04:45:00Z',
    };
    queryAcademicClosures.mockResolvedValue(closurePage([processed]));
    render(<AdminAcademicClosuresPage />);
    const row = await screen.findByRole('row', { name: /Periodo 2/ }, { timeout: 5000 });
    expect(within(row).queryByText('Informativo')).toBeNull();
    fireEvent.click(
      within(row).getByRole('button', { name: 'Reabrir corte 2026 periodo 2' }),
    );
    expect(
      await screen.findByText(/Reabrirlo no borra lo publicado/),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Motivo *'), {
      target: { value: 'Reproceso por corrección de notas' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirmar reapertura' }),
    );

    await waitFor(() =>
      expect(reopenAcademicPeriod).toHaveBeenCalledWith(12, {
        reason: 'Reproceso por corrección de notas',
      }),
    );
  });

  it('shows an informative empty state when there are no cuts', async () => {
    queryAcademicClosures.mockResolvedValue(closurePage([]));
    render(<AdminAcademicClosuresPage />);

    expect(
      await screen.findByText('Aún no hay cortes académicos', {}, { timeout: 5000 }),
    ).toBeTruthy();
    expect(screen.getByText('Mostrando 0–0 de 0')).toBeTruthy();
  });

  it('offers retry after a list error', async () => {
    queryAcademicClosures
      .mockRejectedValueOnce(new Error('DW control service unavailable'))
      .mockResolvedValueOnce(closurePage());
    render(<AdminAcademicClosuresPage />);

    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Periodo 2', {}, { timeout: 5000 })).toBeTruthy();
  });

  it('does not show management actions to read-only users or for processed cuts', async () => {
    getDwClosureCapabilities.mockResolvedValue({
      canReadClosures: true,
      canManageClosures: false,
      canReadEtlExecutions: false,
    });
    const processed = { ...pending, status: 'PROCESADO' as const };
    queryAcademicClosures.mockResolvedValue(closurePage([processed]));
    render(<AdminAcademicClosuresPage />);

    const row = await screen.findByRole('row', { name: /Periodo 2/ }, { timeout: 5000 });
    expect(within(row).getByText('Informativo')).toBeTruthy();
    expect(
      within(row).queryByRole('button', {
        name: /Autorizar cierre|Reabrir corte/,
      }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Crear corte' })).toBeNull();
  });

  it('renders a permission-denied state when the account cannot read closures', async () => {
    getDwClosureCapabilities.mockResolvedValue({
      canReadClosures: false,
      canManageClosures: false,
      canReadEtlExecutions: false,
    });
    render(<AdminAcademicClosuresPage />);

    expect(
      await screen.findByText(
        'No tienes permiso para consultar cierres académicos.',
      ),
    ).toBeTruthy();
    expect(queryAcademicClosures).not.toHaveBeenCalled();
  });
});
/** The in-memory router of the `next/navigation` mock above. */
const router = navigation as unknown as {
  useRouter: () => { replace: (url: string) => void };
  currentQuery: () => string;
};

// The first load of this page can take seconds under CI load: the waits use 5 s, the tests 15 s.
describe('AdminAcademicClosuresPage free page size', { timeout: 15000 }, () => {
  it('takes any size typed in the closures table and keeps it in the URL', async () => {
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });

    const size = screen.getByLabelText('Filas por página');
    expect(size.tagName).toBe('INPUT');
    fireEvent.change(size, { target: { value: '37' } });
    fireEvent.keyDown(size, { key: 'Enter' });

    await waitFor(() => expect(closuresQuery().get('size')).toBe('37'));
    expect(router.currentQuery()).toContain('size=37');
  });

  it('adjusts ?size=99999 to 500 with the notice and never sends it', async () => {
    router.useRouter().replace('/academic-closures?size=99999');
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });

    await waitFor(() => expect(screen.getByText('Máximo 500 filas por página')).toBeTruthy());
    expect(closuresQuery().get('size')).toBe('500');
    expect(queryAcademicClosures).not.toHaveBeenCalledWith(
      expect.objectContaining({ size: 99999 }),
      expect.anything(),
    );
    expect(router.currentQuery()).toContain('size=500');
  });

  it('takes any size typed in the events table, with its own prefix', async () => {
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle del corte 2026 periodo 2' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('table', { name: 'Eventos del cierre' });

    const size = within(dialog).getByLabelText('Filas por página');
    expect(size.tagName).toBe('INPUT');
    fireEvent.change(size, { target: { value: '37' } });
    fireEvent.keyDown(size, { key: 'Enter' });

    await waitFor(() => expect(eventsQuery().get('size')).toBe('37'));
    expect(router.currentQuery()).toContain('events.size=37');
    expect(closuresQuery().get('size')).toBe('20');
  });

  it('remembers one size for each table and keeps the history size when another closure is opened', async () => {
    const other = { ...pending, closureId: 13, periodo: 1 };
    queryAcademicClosures.mockResolvedValue(closurePage([pending, other]));
    getAcademicClosure.mockImplementation(async (id: number) => (id === 13 ? other : pending));
    render(<AdminAcademicClosuresPage />);
    await screen.findByText('Periodo 2', {}, { timeout: 5000 });

    const closuresSize = screen.getByLabelText('Filas por página');
    fireEvent.change(closuresSize, { target: { value: '37' } });
    fireEvent.keyDown(closuresSize, { key: 'Enter' });
    await waitFor(() => expect(closuresQuery().get('size')).toBe('37'));

    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle del corte 2026 periodo 2' }));
    let dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('table', { name: 'Eventos del cierre' });
    const eventsSize = within(dialog).getByLabelText('Filas por página');
    fireEvent.change(eventsSize, { target: { value: '50' } });
    fireEvent.keyDown(eventsSize, { key: 'Enter' });
    await waitFor(() => expect(eventsQuery().get('size')).toBe('50'));

    expect(window.localStorage.getItem('dss:table-size:/academic-closures:')).toBe('37');
    expect(window.localStorage.getItem('dss:table-size:/academic-closures:events.')).toBe('50');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar detalle' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle del corte 2026 periodo 1' }));
    dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('table', { name: 'Eventos del cierre' });

    await waitFor(() => expect(queryAcademicClosureEvents).toHaveBeenLastCalledWith(13, expect.anything(), expect.anything()));
    expect(eventsQuery().get('size')).toBe('50');
    expect(eventsQuery().get('page')).toBe('0');
    expect(window.localStorage.getItem('dss:table-size:/academic-closures:events.')).toBe('50');
    expect(closuresQuery().get('size')).toBe('37');
  });
});
