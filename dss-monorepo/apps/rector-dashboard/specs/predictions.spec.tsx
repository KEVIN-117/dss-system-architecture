import React, { act } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRouter } from 'next/navigation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ permissions: new Set<string>() }));

vi.mock('@dss-monorepo/design-system', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dss-monorepo/design-system')>()),
  AccessDenied: () => null,
}));
vi.mock('@dss-monorepo/auth', () => ({
  ProtectedRoute: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({ hasPermission: (permission: string) => auth.permissions.has(permission) }),
}));
// The table state lives in the URL; this stands in for the Next router.
vi.mock('next/navigation', async () => (await import('../src/app/lib/navigation-mock')).navigationMock('/predictions'));
vi.mock('@dss-monorepo/rbac', () => ({
  RoleGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import PredictionsPage from '../src/app/predictions/page';

function jsonResponse(payload: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

function mockBffResponses(...responses: Array<{ payload: unknown; status?: number }>) {
  let responseIndex = 0;
  vi.mocked(fetch).mockImplementation(async (input) => {
    if (String(input).includes('/v1/academic-options')) {
      return jsonResponse({
        programs: [{ program_ref: 'P01', name: 'Programa de prueba', faculty_id: 1 }],
        cuts: [{ program_ref: 'P01', cut_id: '42', academic_year: 2026, academic_period: 1, cadence: 'SEMESTRAL' }],
      }) as Response;
    }

    const nextResponse = responses[responseIndex++];
    return jsonResponse(nextResponse?.payload ?? {}, nextResponse?.status ?? 200) as Response;
  });
}

async function fillScope() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  fireEvent.change(screen.getByLabelText('Programa'), { target: { value: 'P01' } });
  fireEvent.change(screen.getByLabelText('Cierre académico'), { target: { value: '42' } });
}

describe('Rector prediction publication states', () => {
  beforeEach(() => {
    auth.permissions.clear();
    auth.permissions.add('prediction:results:read');
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() { /* noop */ }
        unobserve() { /* noop */ }
        disconnect() { /* noop */ }
      },
    );
    vi.stubEnv('NEXT_PUBLIC_BFF_URL', 'http://localhost:3006');
    vi.stubGlobal('fetch', vi.fn());
    vi.stubGlobal('crypto', { randomUUID: () => 'test-idempotency-key' });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('does not request any data nor show the table without prediction:results:read (EXP-011)', async () => {
    auth.permissions.clear();
    auth.permissions.add('prediction:export');
    vi.mocked(fetch).mockImplementation(async () => jsonResponse({}) as Response);
    render(<PredictionsPage />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByRole('alert').textContent).toContain('No tienes acceso a esta sección');
    expect(screen.queryByLabelText('Programa')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Consultar' })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows an explicit empty state when no complete publication exists', async () => {
    mockBffResponses({ payload: { data: { predictionPublication: { publication: null } } } });
    render(<PredictionsPage />);
    await fillScope();
    fireEvent.click(screen.getByRole('button', { name: 'Consultar' }));

    expect(await screen.findByText('No hay una publicación completa para este programa y corte.')).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith('http://localhost:3006/api/graphql', expect.objectContaining({ credentials: 'include' }));
  });

  it('renders a published row when its probability is unavailable', async () => {
    mockBffResponses({ payload: { data: { predictionPublication: { publication: {
      batch_id: 'batch-1', status: 'PUBLISHED', program_ref: 'P01', closure_id: 42,
      model_id: 'faker-model', model_version: 'test-v1', result_count: 1,
      result_offset: 0, results: [{ subject_ref: '90001', program_ref: 'P01', closure_id: 42,
        predicted_class: 'NEGATIVE_EVENT', event_probability: null, model_id: 'faker-model',
        model_version: 'test-v1', generated_at: '2026-11-03T00:00:00Z' }],
    } } } } });
    render(<PredictionsPage />);
    await fillScope();
    fireEvent.click(screen.getByRole('button', { name: 'Consultar' }));

    expect(await screen.findByText('No disponible')).toBeTruthy();
    // PRED-108: results are worded for the selected objective (dropout by default).
    // The class filter also lists 'Sin riesgo previsto' as an option; assert on the result row itself.
    expect(within(document.querySelector('tbody') as HTMLElement).getByText('Sin riesgo previsto')).toBeTruthy();
  });

  it('renders a row reduced to student, program and class without an invalid date (EXP-011)', async () => {
    mockBffResponses({ payload: { data: { predictionPublication: { publication: {
      batch_id: 'batch-4', status: 'PUBLISHED', program_ref: 'P01', closure_id: 42,
      model_id: 'faker-model', model_version: 'test-v1', result_count: 1, result_offset: 0,
      results: [{ subject_ref: '90003', program_ref: 'P01', predicted_class: 'POSITIVE_EVENT' }],
    } } } } });
    render(<PredictionsPage />);
    await fillScope();
    fireEvent.click(screen.getByRole('button', { name: 'Consultar' }));

    const body = await waitFor(() => {
      const element = document.querySelector('tbody') as HTMLElement;
      expect(within(element).getByText('90003')).toBeTruthy();
      return element;
    });
    expect(body.textContent).not.toContain('Invalid Date');
    expect(within(body).getByText('—')).toBeTruthy();
  });

  it('reads and renders the publication of the selected objective (PRED-108)', async () => {
    mockBffResponses({ payload: { data: { predictionPublication: { publication: {
      batch_id: 'batch-3', status: 'PUBLISHED', program_ref: 'P01', closure_id: 42,
      model_id: 'gpa-model', model_version: 'v1', result_count: 1, result_offset: 0,
      results: [{ subject_ref: '90002', program_ref: 'P01', closure_id: 42, predicted_class: null,
        event_probability: null, predicted_value: 63.4, prediction_interval: { '0.8': { lower: 58, upper: 69 } },
        model_id: 'gpa-model', model_version: 'v1', generated_at: '2026-11-03T00:00:00Z' }],
    } } } } });
    render(<PredictionsPage />);
    await fillScope();
    fireEvent.click(screen.getByRole('radio', { name: 'PPA' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Promedio ponderado acumulado proyectado');
    fireEvent.click(screen.getByRole('button', { name: 'Consultar' }));

    expect(await screen.findByText('PPA proyectado')).toBeTruthy();
    expect(screen.getByText('63,4')).toBeTruthy();
    expect(screen.getByText('80 %: 58,0 – 69,0')).toBeTruthy();
    const graphqlCall = vi.mocked(fetch).mock.calls.find(([input]) => String(input).endsWith('/api/graphql'));
    const body = JSON.parse(String((graphqlCall?.[1] as RequestInit).body));
    expect(body.variables).toMatchObject({ programRef: 'P01', cutId: '42', eventType: 'student_gpa' });
  });

  it('starts the population batch of the selected objective', async () => {
    mockBffResponses({ payload: { batch_id: 'batch-4', status: 'QUEUED', program_ref: 'P01', closure_id: '42', model_id: 'm', model_version: 'v1', result_count: 0 }, status: 202 });
    render(<PredictionsPage />);
    await fillScope();
    fireEvent.click(screen.getByRole('radio', { name: 'Rezago' }));
    fireEvent.click(screen.getByRole('button', { name: 'Calcular y publicar' }));

    expect(await screen.findByText('QUEUED')).toBeTruthy();
    const batchCall = vi.mocked(fetch).mock.calls.find(([input]) => String(input).endsWith('/v1/prediction-batches'));
    expect(JSON.parse(String((batchCall?.[1] as RequestInit).body)).event_type).toBe('student_backlog');
  });

  it('shows a failed batch as unpublished and explains that partial rows are not exposed', async () => {
    vi.useFakeTimers();
    mockBffResponses(
      { payload: { batch_id: 'batch-2', status: 'QUEUED', program_ref: 'P01', closure_id: '42', model_id: 'faker-model', model_version: 'test-v1', result_count: 0 }, status: 202 },
      { payload: { batch_id: 'batch-2', status: 'FAILED', program_ref: 'P01', closure_id: '42', model_id: 'faker-model', model_version: 'test-v1', result_count: 0, error: { detail: 'No se publicó un lote parcial.' } } },
    );
    render(<PredictionsPage />);
    await fillScope();
    fireEvent.click(screen.getByRole('button', { name: 'Calcular y publicar' }));
    await act(async () => { await Promise.resolve(); });

    expect(screen.getByText('QUEUED')).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith('http://localhost:3006/api/prediction/v1/prediction-batches', expect.objectContaining({ credentials: 'include' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });

    expect(screen.getByText('FAILED')).toBeTruthy();
    expect(screen.getByText(/El lote falló y no se considera una publicación completa/)).toBeTruthy();
    expect(screen.getByText('No se publicó un lote parcial.')).toBeTruthy();
  });
});

describe('Rector prediction results table (server mode)', () => {
  const OPTIONS = {
    programs: [{ program_ref: 'P01', name: 'Programa de prueba', faculty_id: 1 }],
    cuts: [{ program_ref: 'P01', cut_id: '42', academic_year: 2026, academic_period: 1, cadence: 'SEMESTRAL' }],
  };
  /** The batch has 120 rows; the search and filters leave 37. */
  const publicationFor = (variables: { limit: number; offset: number }) => ({
    batch_id: 'batch-9', status: 'PUBLISHED', program_ref: 'P01', closure_id: 42,
    model_id: 'm', model_version: 'v1', result_count: 120, filtered_count: 37, result_offset: variables.offset,
    results: Array.from({ length: Math.min(variables.limit, 37 - variables.offset) }, (_, i) => ({
      subject_ref: `S${String(variables.offset + i).padStart(3, '0')}`, program_ref: 'P01', closure_id: 42,
      predicted_class: 'POSITIVE_EVENT', event_probability: 0.5, model_id: 'm', model_version: 'v1',
      generated_at: '2026-11-03T00:00:00Z',
    })),
  });

  function mockServer(exportResponse?: unknown) {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/v1/academic-options')) return jsonResponse(OPTIONS) as Response;
      if (url.includes('/prediction-publications/export')) return exportResponse as Response;
      const body = JSON.parse(String((init as RequestInit).body));
      return jsonResponse({ data: { predictionPublication: { publication: publicationFor(body.variables) } } }) as Response;
    });
  }
  const graphqlVariables = () =>
    vi.mocked(fetch).mock.calls
      .filter(([input]) => String(input).endsWith('/api/graphql'))
      .map(([, init]) => JSON.parse(String((init as RequestInit).body)).variables);
  const lastVariables = () => graphqlVariables().at(-1);

  async function openResults() {
    render(<PredictionsPage />);
    await fillScope();
    fireEvent.click(screen.getByRole('button', { name: 'Consultar' }));
    await screen.findByText('S000');
  }

  // The download tests replace these by assignment, which `vi.restoreAllMocks()` does not undo.
  const originalUrl = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_BFF_URL', 'http://localhost:3006');
    vi.stubGlobal('fetch', vi.fn());
    vi.stubGlobal('ResizeObserver', class {
      observe() { /* noop */ }
      unobserve() { /* noop */ }
      disconnect() { /* noop */ }
    });
    auth.permissions.clear();
    auth.permissions.add('prediction:results:read');
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    URL.createObjectURL = originalUrl.create;
    URL.revokeObjectURL = originalUrl.revoke;
  });

  it('reads the first page with the table defaults and takes the total from filtered_count', async () => {
    mockServer();
    await openResults();

    expect(lastVariables()).toMatchObject({ programRef: 'P01', cutId: '42', limit: 20, offset: 0, sort: [] });
    expect(lastVariables().q).toBeUndefined();
    expect(lastVariables().predictedClass).toBeUndefined();
    expect(screen.getByText(/Mostrando 1–20 de 37/)).toBeTruthy();
  });

  // Choosing program and cut is a change of the table state, which clears the notice (as in admin, TBL-108).
  it('adjusts ?size=9999 to 500 and asks for 500 rows (TBL-109)', async () => {
    mockServer();
    useRouter().replace('/predictions?size=9999');
    await openResults();

    expect(lastVariables().limit).toBe(500);
    expect(screen.getByRole('combobox', { name: 'Filas por página' })).toHaveProperty('value', '500');
  });

  it('sends the sort, search, filter and page of the table to the query', async () => {
    mockServer();
    await openResults();

    fireEvent.click(screen.getByRole('button', { name: 'Probabilidad' }));
    await waitFor(() =>
      expect(lastVariables().sort).toEqual([{ field: 'event_probability', direction: 'ASC' }]),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Probabilidad' }));
    await waitFor(() =>
      expect(lastVariables().sort).toEqual([{ field: 'event_probability', direction: 'DESC' }]),
    );

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar estudiante' }), { target: { value: 'S01' } });
    await waitFor(() => expect(lastVariables().q).toBe('S01'));
    expect(lastVariables().offset).toBe(0);

    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por Resultado' }), {
      target: { value: 'POSITIVE_EVENT' },
    });
    await waitFor(() => expect(lastVariables().predictedClass).toEqual(['POSITIVE_EVENT']));

    fireEvent.click(screen.getByRole('button', { name: 'Página 2' }));
    await waitFor(() => expect(lastVariables().offset).toBe(20));
    expect(lastVariables()).toMatchObject({
      limit: 20,
      q: 'S01',
      predictedClass: ['POSITIVE_EVENT'],
      sort: [{ field: 'event_probability', direction: 'DESC' }],
    });
    expect(await screen.findByText('S020')).toBeTruthy();
  });

  it('hides the export without prediction:export', async () => {
    mockServer();
    await openResults();
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Exportar Excel' })).toBeNull();
  });

  it('downloads the CSV of the current query with the filename the server sends', async () => {
    auth.permissions.add('prediction:export');
    mockServer({
      ok: true,
      status: 200,
      blob: async () => new Blob(['a,b']),
      headers: new Headers({ 'Content-Disposition': 'attachment; filename="predicciones-P01-42.csv"' }),
    });
    const downloads: string[] = [];
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloads.push(this.download);
      });
    await openResults();
    fireEvent.click(screen.getByRole('button', { name: 'Probabilidad' }));
    await waitFor(() => expect(lastVariables().sort).toHaveLength(1));

    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));

    await waitFor(() => expect(downloads).toEqual(['predicciones-P01-42.csv']));
    const exportCall = vi.mocked(fetch).mock.calls.find(([input]) => String(input).includes('/prediction-publications/export'));
    const url = new URL(String(exportCall?.[0]));
    expect(url.pathname).toBe('/api/prediction/v1/prediction-publications/export');
    expect(url.searchParams.get('program_ref')).toBe('P01');
    expect(url.searchParams.get('cut_id')).toBe('42');
    expect(url.searchParams.get('event_type')).toBe('program_dropout');
    expect(url.searchParams.getAll('sort')).toEqual(['event_probability,asc']);
    expect(url.searchParams.has('limit')).toBe(false);
    expect(url.searchParams.has('offset')).toBe(false);
    click.mockRestore();
  });

  it.each([
    [403, 'No tienes la autorización para exportar.'],
    [422, 'La exportación supera el máximo de filas.'],
  ])('shows the server message when the export answers %s', async (status, detail) => {
    auth.permissions.add('prediction:export');
    mockServer({ ok: false, status, json: async () => ({ error: 'Export rejected', detail }), headers: new Headers() });
    await openResults();

    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));

    expect((await screen.findByRole('alert')).textContent).toBe(detail);
  });

  describe('Excel export (EXP-003)', () => {
    function captureDownloads() {
      const downloads: string[] = [];
      URL.createObjectURL = vi.fn(() => 'blob:x');
      URL.revokeObjectURL = vi.fn();
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(function (this: HTMLAnchorElement) {
          downloads.push(this.download);
        });
      return { downloads, click };
    }
    const exportUrl = () => {
      const call = vi.mocked(fetch).mock.calls.find(([input]) => String(input).includes('/prediction-publications/export'));
      return new URL(String(call?.[0]));
    };

    it('downloads the Excel of the current query with format=xlsx and the filename the server sends', async () => {
      auth.permissions.add('prediction:export');
      mockServer({
        ok: true,
        status: 200,
        blob: async () => new Blob(['x']),
        headers: new Headers({ 'Content-Disposition': 'attachment; filename="predicciones-P01-42.xlsx"' }),
      });
      const { downloads, click } = captureDownloads();
      await openResults();
      fireEvent.click(screen.getByRole('button', { name: 'Probabilidad' }));
      await waitFor(() => expect(lastVariables().sort).toHaveLength(1));
      fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar estudiante' }), { target: { value: 'S01' } });
      await waitFor(() => expect(lastVariables().q).toBe('S01'));
      fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por Resultado' }), {
        target: { value: 'POSITIVE_EVENT' },
      });
      await waitFor(() => expect(lastVariables().predictedClass).toEqual(['POSITIVE_EVENT']));

      fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }));

      await waitFor(() => expect(downloads).toEqual(['predicciones-P01-42.xlsx']));
      const url = exportUrl();
      expect(url.pathname).toBe('/api/prediction/v1/prediction-publications/export');
      expect(url.searchParams.get('format')).toBe('xlsx');
      expect(url.searchParams.get('program_ref')).toBe('P01');
      expect(url.searchParams.get('cut_id')).toBe('42');
      expect(url.searchParams.get('event_type')).toBe('program_dropout');
      expect(url.searchParams.getAll('sort')).toEqual(['event_probability,asc']);
      expect(url.searchParams.get('q')).toBe('S01');
      expect(url.searchParams.getAll('predicted_class')).toEqual(['POSITIVE_EVENT']);
      expect(url.searchParams.has('limit')).toBe(false);
      click.mockRestore();
    });

    it('falls back to an .xlsx name, and the CSV sends no format and falls back to .csv', async () => {
      auth.permissions.add('prediction:export');
      mockServer({ ok: true, status: 200, blob: async () => new Blob(['x']), headers: new Headers() });
      const { downloads, click } = captureDownloads();
      await openResults();

      fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }));
      await waitFor(() => expect(downloads).toEqual(['predicciones-P01.xlsx']));
      expect(exportUrl().searchParams.get('format')).toBe('xlsx');

      vi.mocked(fetch).mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
      await waitFor(() => expect(downloads).toEqual(['predicciones-P01.xlsx', 'predicciones-P01.csv']));
      expect(exportUrl().searchParams.has('format')).toBe(false);
      click.mockRestore();
    });

    it.each([
      [403, 'No tienes la autorización para exportar.'],
      [422, 'La exportación supera el máximo de filas.'],
      [503, 'No se pudo generar el archivo Excel; inténtalo más tarde.'],
    ])('shows the server message when the Excel export answers %s', async (status, detail) => {
      auth.permissions.add('prediction:export');
      mockServer({ ok: false, status, json: async () => ({ error: 'Export rejected', detail }), headers: new Headers() });
      await openResults();

      fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }));

      expect((await screen.findByRole('alert')).textContent).toBe(detail);
      expect(exportUrl().searchParams.get('format')).toBe('xlsx');
    });
  });
});
