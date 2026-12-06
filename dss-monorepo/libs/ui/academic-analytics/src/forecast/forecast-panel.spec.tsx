import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { FORECAST_REQUEST_TIMEOUT_MS } from './forecast-data';
import { ForecastPanel } from './forecast-panel';

const auth = vi.hoisted(() => ({ permissions: new Set<string>() }));

vi.mock('@dss-monorepo/auth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => auth.permissions.has(permission) }),
}));

const nav = vi.hoisted(() => ({
  push: vi.fn<(url: string) => void>(),
  replace: vi.fn<(url: string) => void>(),
  /** While set, a push is only recorded: the URL does not change, like a router that has not committed yet. */
  hold: false,
}));

// The state lives in the URL; this stands in for the Next router. push and replace are spied apart.
vi.mock('next/navigation', async () => {
  const mock = (await import('../predictions/navigation-mock')).navigationMock('/pronosticos', {
    push: (url) => {
      nav.push(url);
      if (!nav.hold) mock.useRouter().replace(url);
    },
  });
  const base = mock.useRouter();
  const router = {
    ...base,
    replace: (url: string) => {
      nav.replace(url);
      base.replace(url);
    },
  };
  return { ...mock, useRouter: () => router };
});

vi.mock('@dss-monorepo/charts', () => ({
  ForecastBandChart: ({ points, ariaLabel, ariaDescribedBy }: { points: unknown[]; ariaLabel?: string; ariaDescribedBy?: string }) => (
    <div data-testid="forecast-chart" role="img" aria-label={ariaLabel} aria-describedby={ariaDescribedBy}>{points.length} puntos</div>
  ),
  ForecastRankingChart: ({ items, limit, ariaLabel, ariaDescribedBy }: { items: unknown[]; limit?: number; ariaLabel?: string; ariaDescribedBy?: string }) => (
    <div data-testid="forecast-ranking-chart" data-limit={limit} role="img" aria-label={ariaLabel} aria-describedby={ariaDescribedBy}>
      {items.length} filas
    </div>
  ),
  forecastPeriodLabel: (point: { year: number; period: number }, cadence?: string | null) =>
    cadence === 'ANUAL' ? String(point.year) : `${point.year}-${point.period}`,
}));

// KpiCard animates with GSAP; render label, formatted value and detail only.
vi.mock('@dss-monorepo/design-system/page', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dss-monorepo/design-system/page')>()),
  KpiCard: ({ label, value, format, detail }: { label: string; value?: number | null; format: (v: number) => string; detail?: string }) => (
    <div data-testid="kpi">
      {label}: {value == null ? '—' : format(value)} {detail}
    </div>
  ),
}));

const BFF = 'http://bff.test';

const FT = { faculty_id: 1, faculty_name: 'Facultad de Tecnología', faculty_abbreviation: 'FT' };
const FCE = { faculty_id: 2, faculty_name: 'Facultad de Ciencias Económicas', faculty_abbreviation: 'FCE' };
const FS = { faculty_id: 3, faculty_name: 'Facultad de Salud', faculty_abbreviation: 'FS' };

/** A run the DW catalog could not place in a faculty. */
const NO_FACULTY = { faculty_id: null, faculty_name: null, faculty_abbreviation: null };

const NAMES: Record<string, string> = {
  SIS: 'Ingeniería de Sistemas',
  IND: 'Ingeniería Industrial',
  ADM: 'Administración de Empresas',
  MED: 'Medicina',
};

/** History 2024-1 and 2024-2, projection 2025-1 and 2025-2 (with 80 % band) from a base count. */
function pointsFrom(base: number) {
  return [
    { year: 2024, period: 1, kind: 'HISTORY', horizon: null, value: base, interval: null },
    { year: 2024, period: 2, kind: 'HISTORY', horizon: null, value: base + 10, interval: null },
    { year: 2025, period: 1, kind: 'FORECAST', horizon: 1, value: base + 20, interval: { '0.8': { lower: base + 15, upper: base + 25 } } },
    { year: 2025, period: 2, kind: 'FORECAST', horizon: 2, value: base + 30, interval: { '0.8': { lower: base + 22, upper: base + 38 } } },
  ];
}

function run(programRef: string, faculty: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return {
    run_id: `run-${programRef}`, series_code: 'APPLICATIONS_BY_PROGRAM', program_ref: programRef, cadence: 'SEMESTRAL',
    horizon: 2, model_kind: 'linear_trend', history_points: 2, created_at: '2026-11-24T10:00:00Z',
    ...faculty, points: pointsFrom(100), ...extra,
  };
}

const RECTOR_LISTING = [
  run('SIS', FT, { points: pointsFrom(100) }),
  run('IND', FT, { points: pointsFrom(50) }),
  run('ADM', FCE, { points: pointsFrom(300) }),
  run('MED', FS, { points: pointsFrom(200) }),
];

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

interface BffStub {
  listing?: unknown[];
  status?: number;
  /** Programs of the academic catalog; ``null`` makes ``v1/academic-options`` fail. */
  catalog?: string[] | null;
  /** Body of the first list response, instead of ``{ forecasts: listing }``. */
  firstBody?: unknown;
}

function stubBff({ listing = RECTOR_LISTING, status = 200, catalog = Object.keys(NAMES), firstBody }: BffStub = {}) {
  let listCalls = 0;
  const fetchMock = vi.fn<typeof fetch>((input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/v1/academic-options')) {
      if (catalog === null) return json({ code: 'ERROR' }, 500);
      return json({ programs: catalog.map((program_ref) => ({ program_ref, name: NAMES[program_ref] })), cuts: [] });
    }
    if (status !== 200) return json({ code: 'ERROR' }, status);
    listCalls += 1;
    if (listCalls === 1 && firstBody !== undefined) return json(firstBody);
    return json({ series: url.searchParams.get('series'), forecasts: listing });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** Holds the responses of one BFF path until the test releases them, in the order they were requested. */
function gate(path: string) {
  const original = globalThis.fetch;
  const release: Array<() => void> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const url = new URL(String(input));
      if (!url.pathname.endsWith(path)) return original(input, init);
      return new Promise<Response>((resolve) => {
        release.push(() => void original(input, init).then(resolve));
      });
    }),
  );
  return { calls: () => release.length, release: (index: number) => release[index]() };
}

/**
 * Leaves the requests to one BFF path unanswered: they only reject when their signal aborts, like the browser.
 * ``times`` limits how many requests hang; later ones go to the stubbed BFF.
 */
function silence(path: string, times = Infinity) {
  const original = globalThis.fetch;
  let hung = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const url = new URL(String(input));
      if (!url.pathname.endsWith(path) || hung >= times) return original(input, init);
      hung += 1;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
      });
    }),
  );
}

/** Fake timers that still let Testing Library poll; the test moves the clock past the deadline on purpose. */
const pastDeadline = (extra = 0) => act(() => vi.advanceTimersByTimeAsync(FORECAST_REQUEST_TIMEOUT_MS + extra));

/** Elements that received the focus, in order. */
function recordFocus(): Element[] {
  const focused: Element[] = [];
  const onFocus = (event: FocusEvent) => {
    if (event.target instanceof Element) focused.push(event.target);
  };
  document.addEventListener('focusin', onFocus);
  onTestFinished(() => document.removeEventListener('focusin', onFocus));
  return focused;
}

/** Texts the live region announced, in order, ignoring the empty ones. */
function recordAnnouncements(): string[] {
  const heard: string[] = [];
  new MutationObserver(() => {
    const text = announcement().textContent ?? '';
    if (text) heard.push(text);
  }).observe(announcement(), { subtree: true, childList: true, characterData: true });
  return heard;
}

function forecastCalls(fetchMock: ReturnType<typeof stubBff>) {
  return fetchMock.mock.calls.map(([input]) => new URL(String(input))).filter((url) => url.pathname.endsWith('/v1/forecasts'));
}

function UrlProbe() {
  return <output data-testid="url">{useSearchParams().toString()}</output>;
}

const query = () => screen.getByTestId('url').textContent ?? '';
const table = () => screen.getByRole('table');
const tableLinks = () => within(table()).getAllByRole('link').map((link) => link.textContent);
const announcement = () => screen.getByRole('status', { name: 'Estado de la vista' });
const dataToggles = () => screen.getAllByRole('button', { name: /Ver datos en tabla/ });
const rowOf = (name: string) => within(table()).getByRole('link', { name }).closest('tr') as HTMLElement;

function open(scope: 'global' | 'faculty' | 'career', url = '/pronosticos') {
  act(() => useRouter().replace(url));
  nav.push.mockClear();
  nav.replace.mockClear();
  return render(
    <>
      <ForecastPanel scope={scope} />
      <UrlProbe />
    </>,
  );
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_BFF_URL', BFF);
  vi.stubGlobal('ResizeObserver', class {
    observe() { /* noop */ }
    unobserve() { /* noop */ }
    disconnect() { /* noop */ }
  });
  auth.permissions.clear();
  auth.permissions.add('prediction:forecast:read');
  auth.permissions.add('prediction:publish');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('ForecastPanel', () => {
  it('shows one row per faculty for the rector, without a stacked chart', async () => {
    stubBff();
    open('global');

    await screen.findByRole('table');
    expect(tableLinks()).toEqual(['Facultad de Ciencias Económicas', 'Facultad de Salud', 'Facultad de Tecnología']);
    // Tecnología sums SIS (110 observed, 120 projected) and IND (60, 70).
    expect(rowOf('Facultad de Tecnología').textContent).toContain('170');
    expect(rowOf('Facultad de Tecnología').textContent).toContain('190');
    expect(rowOf('Facultad de Tecnología').textContent).toContain('170 · 2024-2');
    expect(screen.getByTestId('forecast-ranking-chart').textContent).toBe('3 filas');
    expect(screen.queryByText(/apilada/i)).toBeNull();
    expect(screen.queryByTestId('forecast-chart')).toBeNull();
  });

  it('drills into a faculty and goes back through the URL', async () => {
    stubBff();
    open('global');
    await screen.findByRole('table');

    fireEvent.click(within(table()).getByRole('link', { name: 'Facultad de Tecnología' }));

    await waitFor(() => expect(query()).toContain('facultad=1'));
    expect(nav.push).toHaveBeenCalledWith(expect.stringContaining('facultad=1'));
    expect(nav.replace).not.toHaveBeenCalled();
    expect(tableLinks()).toEqual(['Ingeniería de Sistemas (SIS)', 'Ingeniería Industrial (IND)']);
    expect(screen.queryByText('Medicina (MED)')).toBeNull();

    act(() => useRouter().replace('/pronosticos'));
    await waitFor(() => expect(tableLinks()).toContain('Facultad de Salud'));

    fireEvent.click(within(table()).getByRole('link', { name: 'Facultad de Salud' }));
    await waitFor(() => expect(tableLinks()).toEqual(['Medicina (MED)']));
    fireEvent.click(screen.getByRole('link', { name: 'Institución' }));
    await waitFor(() => expect(query()).not.toContain('facultad'));
    expect(tableLinks()).toContain('Facultad de Tecnología');
  });

  it('opens the dean on the careers of the faculty without the faculty filter', async () => {
    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[1]] });
    open('faculty');

    await screen.findByRole('table');
    expect(tableLinks()).toEqual(['Ingeniería de Sistemas (SIS)', 'Ingeniería Industrial (IND)']);
    expect(screen.queryByLabelText('Facultad')).toBeNull();
    expect(screen.getByText('Solo ves los programas de tu facultad.')).toBeTruthy();
    // The aggregate of the faculty heads the page: observed 170, projected 190.
    const kpis = screen.getAllByTestId('kpi').map((kpi) => kpi.textContent);
    expect(kpis[0]).toContain('170');
    expect(kpis[1]).toContain('190');
  });

  it('lists every career of a director and opens the only one directly', async () => {
    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[1]] });
    const first = open('career');

    await screen.findByRole('table');
    expect(tableLinks()).toEqual(['Ingeniería de Sistemas (SIS)', 'Ingeniería Industrial (IND)']);
    expect(screen.getByLabelText('Programa')).toBeTruthy();
    expect(screen.getByText('Solo ves tus carreras.')).toBeTruthy();
    first.unmount();

    stubBff({ listing: [RECTOR_LISTING[0]], catalog: ['SIS'] });
    open('career');

    expect((await screen.findByTestId('forecast-chart')).textContent).toContain('4 puntos');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByLabelText('Programa')).toBeNull();
  });

  it('shows the last observed value with its period', async () => {
    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[1]] });
    open('faculty');

    await screen.findByRole('table');
    expect(rowOf('Ingeniería de Sistemas (SIS)').textContent).toContain('110 · 2024-2');
    expect(rowOf('Ingeniería Industrial (IND)').textContent).toContain('60 · 2024-2');
  });

  it('starts the dean on the faculties of the response when the scope spans several', async () => {
    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[1], RECTOR_LISTING[2]] });
    open('faculty');

    await screen.findByRole('table');
    expect(tableLinks()).toEqual(['Facultad de Ciencias Económicas', 'Facultad de Tecnología']);
    expect(screen.queryByLabelText('Facultad')).toBeNull();
    expect(screen.queryByText(/Salud/)).toBeNull();
    expect(screen.queryAllByTestId('kpi')).toHaveLength(0);
    expect(screen.getByTestId('forecast-ranking-chart').textContent).toBe('2 filas');

    fireEvent.click(within(table()).getByRole('link', { name: 'Facultad de Tecnología' }));
    await waitFor(() => expect(query()).toContain('facultad=1'));
    expect(tableLinks()).toEqual(['Ingeniería de Sistemas (SIS)', 'Ingeniería Industrial (IND)']);
    expect(screen.getAllByTestId('kpi')[0].textContent).toContain('170');
  });

  it('lists the careers of a director whose catalog has more than the one forecast', async () => {
    stubBff({ listing: [RECTOR_LISTING[0]], catalog: ['SIS', 'IND'] });
    open('career');

    await screen.findByRole('table');
    expect(tableLinks()).toEqual(['Ingeniería de Sistemas (SIS)']);
    expect(screen.queryByTestId('forecast-chart')).toBeNull();
  });

  it('falls back to the runs of the response when the catalog does not load', async () => {
    stubBff({ listing: [RECTOR_LISTING[0]], catalog: null });
    open('career');

    expect((await screen.findByTestId('forecast-chart')).textContent).toContain('4 puntos');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it.each([
    ['without forecasts', {}],
    ['with a malformed entry', { forecasts: [{ program_ref: 3 }] }],
    ['without points', { forecasts: [{ ...run('SIS', FT), points: undefined }] }],
  ])('shows the load error with retry and no partial list for a response %s', async (_name, firstBody) => {
    stubBff({ firstBody });
    open('global');

    expect(await screen.findByText('No se pudieron cargar los pronósticos.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(/No hay pronósticos/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByRole('table');
    expect(tableLinks()).toContain('Facultad de Tecnología');
  });

  it('shows the load error when an entry lacks its run id', async () => {
    stubBff({ firstBody: { forecasts: [{ ...run('SIS', FT), run_id: undefined }] } });
    open('global');

    expect(await screen.findByText('No se pudieron cargar los pronósticos.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByRole('table');
    expect(tableLinks()).toContain('Facultad de Tecnología');
  });

  it("does not label a dean's runs without faculty as \"Sin facultad\"", async () => {
    stubBff({ listing: [run('SIS', NO_FACULTY), run('IND', NO_FACULTY, { points: pointsFrom(50) })] });
    open('faculty');

    await screen.findByRole('table');
    expect(screen.getByRole('heading', { level: 2, name: 'Mis carreras' })).toBeTruthy();
    expect(tableLinks()).toEqual(['Ingeniería de Sistemas (SIS)', 'Ingeniería Industrial (IND)']);
    expect(screen.queryByText(/Sin facultad/)).toBeNull();
    expect(within(screen.getByRole('navigation', { name: 'Ruta de navegación' })).getByText('Mis carreras')).toBeTruthy();

    fireEvent.click(within(table()).getByRole('link', { name: 'Ingeniería de Sistemas (SIS)' }));
    const crumbs = within(await screen.findByRole('navigation', { name: 'Ruta de navegación' }));
    await crumbs.findByText('Ingeniería de Sistemas (SIS)');
    expect(crumbs.getByRole('link', { name: 'Mis carreras' })).toBeTruthy();
    expect(screen.queryByText(/Sin facultad/)).toBeNull();
  });

  it('keeps a dean with one faculty and runs without faculty on the careers level', async () => {
    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[1], run('ADM', NO_FACULTY)] });
    open('faculty');

    await screen.findByRole('table');
    expect(screen.getByRole('heading', { level: 2, name: 'Carreras de Facultad de Tecnología' })).toBeTruthy();
    expect([...tableLinks()].sort()).toEqual(['Administración de Empresas (ADM)', 'Ingeniería Industrial (IND)', 'Ingeniería de Sistemas (SIS)']);
    expect(within(screen.getByRole('navigation', { name: 'Ruta de navegación' })).getByText('Facultad de Tecnología')).toBeTruthy();
    expect(screen.queryByText(/Otras carreras|Sin facultad/)).toBeNull();
  });

  it('keeps "Sin facultad" for the rector', async () => {
    stubBff({ listing: [RECTOR_LISTING[0], run('IND', NO_FACULTY, { points: pointsFrom(10) })] });
    open('global');

    await screen.findByRole('table');
    expect(tableLinks()).toEqual(['Facultad de Tecnología', 'Sin facultad']);
    const select = screen.getByLabelText('Facultad') as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.textContent)).toContain('Sin facultad');
    expect(screen.queryByText(/Otras carreras/)).toBeNull();

    fireEvent.click(within(table()).getByRole('link', { name: 'Sin facultad' }));
    await screen.findByRole('heading', { level: 2, name: 'Carreras de Sin facultad' });
    expect(within(screen.getByRole('navigation', { name: 'Ruta de navegación' })).getByText('Sin facultad')).toBeTruthy();
  });

  it("lists a dean's runs without faculty as \"Otras carreras\"", async () => {
    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[2], run('IND', NO_FACULTY, { points: pointsFrom(10) })] });
    open('faculty');

    await screen.findByRole('table');
    expect(tableLinks()).toEqual(['Facultad de Ciencias Económicas', 'Facultad de Tecnología', 'Otras carreras']);
    expect(screen.queryByText(/Sin facultad/)).toBeNull();

    fireEvent.click(within(table()).getByRole('link', { name: 'Otras carreras' }));
    await screen.findByRole('heading', { level: 2, name: 'Otras carreras' });
    expect(tableLinks()).toEqual(['Ingeniería Industrial (IND)']);
    expect(within(screen.getByRole('navigation', { name: 'Ruta de navegación' })).getByText('Otras carreras')).toBeTruthy();
    expect(screen.queryByText(/Sin facultad/)).toBeNull();
  });

  it('corrects a faculty that does not match the program in the URL', async () => {
    stubBff();
    open('global', '/pronosticos?facultad=1&programa=ADM');

    await waitFor(() => expect(query()).toContain('facultad=2'));
    expect(query()).toContain('programa=ADM');
    expect(nav.replace).toHaveBeenCalledTimes(1);
    expect(nav.push).not.toHaveBeenCalled();
    cleanup();

    // A matching faculty, or none at all, is left alone.
    for (const url of ['/pronosticos?facultad=2&programa=ADM', '/pronosticos?programa=ADM']) {
      open('global', url);
      await screen.findByTestId('forecast-chart');
      await act(() => Promise.resolve());
      expect(nav.replace).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it('keeps both filter changes made before the URL updates', async () => {
    stubBff();
    open('global');
    await screen.findByRole('table');
    nav.push.mockClear();

    nav.hold = true;
    try {
      fireEvent.change(screen.getByLabelText('Serie'), { target: { value: 'ENROLLED_BY_PROGRAM' } });
      fireEvent.change(screen.getByLabelText('Cadencia'), { target: { value: 'ANUAL' } });
    } finally {
      nav.hold = false;
    }

    expect(nav.push).toHaveBeenCalledTimes(2);
    const last = nav.push.mock.calls[1][0];
    expect(last).toContain('serie=ENROLLED_BY_PROGRAM');
    expect(last).toContain('cadencia=ANUAL');
  });

  it('shows the program detail from the points of the list', async () => {
    stubBff();
    open('global', '/pronosticos?programa=SIS');

    expect((await screen.findByTestId('forecast-chart')).textContent).toContain('4 puntos');
    await waitFor(() => expect(screen.getAllByTestId('kpi')[1].textContent).toContain('Proyección 2025-1: 120 Banda 80 %: 115 – 125'));
    expect(screen.getAllByTestId('kpi')[0].textContent).toContain('Último periodo observado (2024-2): 110');
    expect(screen.getAllByTestId('kpi')[2].textContent).toContain('Modelo: Tendencia lineal');
    const crumbs = within(screen.getByRole('navigation', { name: 'Ruta de navegación' }));
    expect(crumbs.getByRole('link', { name: 'Institución' })).toBeTruthy();
    expect(crumbs.getByRole('link', { name: 'Facultad de Tecnología' })).toBeTruthy();
    expect(crumbs.getByText('Ingeniería de Sistemas (SIS)')).toBeTruthy();
  });

  it('filters by faculty through the URL and offers the filter only to the rector', async () => {
    stubBff();
    open('global');
    await screen.findByRole('table');

    const select = screen.getByLabelText('Facultad') as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([
      'Todas las facultades',
      'Facultad de Tecnología',
      'Facultad de Ciencias Económicas',
      'Facultad de Salud',
    ]);
    fireEvent.change(select, { target: { value: '3' } });

    await waitFor(() => expect(query()).toContain('facultad=3'));
    expect(tableLinks()).toEqual(['Medicina (MED)']);
  });

  it('ignores a faculty or program that did not come in the response and falls back to the level above', async () => {
    stubBff();
    open('global', '/pronosticos?facultad=99&programa=XXX');

    await screen.findByRole('table');
    expect(tableLinks()).toContain('Facultad de Tecnología');
    await waitFor(() => expect(query()).not.toContain('99'));
    expect(nav.replace).toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('drops a faculty outside the scope of the dean without showing its data', async () => {
    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[1]] });
    open('faculty', '/pronosticos?facultad=2');

    await screen.findByRole('table');
    await waitFor(() => expect(query()).not.toContain('facultad'));
    expect(nav.replace).toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
    expect(tableLinks()).toEqual(['Ingeniería de Sistemas (SIS)', 'Ingeniería Industrial (IND)']);
    expect(screen.queryByText(/Económicas/)).toBeNull();
    expect(screen.queryByText(/Administración/)).toBeNull();
  });

  it('drops a program outside the response of the director without showing its data', async () => {
    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[1]] });
    open('career', '/pronosticos?programa=ADM');

    await screen.findByRole('table');
    await waitFor(() => expect(query()).not.toContain('programa'));
    expect(nav.replace).toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
    expect(tableLinks()).toEqual(['Ingeniería de Sistemas (SIS)', 'Ingeniería Industrial (IND)']);
    expect(screen.queryByText(/Administración/)).toBeNull();
    expect(screen.queryByTestId('forecast-chart')).toBeNull();
  });

  it('does not put the faculty in the URL when the dean goes back from a career', async () => {
    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[1]] });
    open('faculty', '/pronosticos?programa=SIS');

    const crumbs = within(await screen.findByRole('navigation', { name: 'Ruta de navegación' }));
    const link = await crumbs.findByRole('link', { name: 'Facultad de Tecnología' });
    expect(link.getAttribute('href')).not.toContain('facultad');

    fireEvent.click(link);
    await waitFor(() => expect(query()).not.toContain('programa'));
    expect(query()).not.toContain('facultad');
  });

  it('counts the faculties in the chart description without exceeding the rows', async () => {
    stubBff();
    open('global');

    expect(await screen.findByText(/Las 3 facultades con mayor proyección/)).toBeTruthy();
  });

  it('caps the comparison chart at ten bars while the table lists every row', async () => {
    const many = Array.from({ length: 12 }, (_, index) => run(`P${index}`, FT, { points: pointsFrom(100 + index) }));
    stubBff({ listing: many });
    open('faculty');

    await screen.findByRole('table');
    expect(screen.getByTestId('forecast-ranking-chart').getAttribute('data-limit')).toBe('10');
    expect(within(table()).getAllByRole('link')).toHaveLength(12);
  });

  it('explains that a faculty aggregate has no band', async () => {
    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[1]] });
    open('faculty');

    expect(await screen.findByText('Suma de las proyecciones de sus 2 carreras; las bandas no se suman')).toBeTruthy();
    expect(screen.getAllByTestId('kpi')[1].textContent).not.toContain('Banda');
  });

  it('says how many careers enter the aggregate when some have no points', async () => {
    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[1], run('EXTRA', FT, { points: [] })] });
    open('faculty');

    expect(await screen.findByText('Suma de las proyecciones de 2 de 3 carreras; las bandas no se suman')).toBeTruthy();
  });

  it('shows a specific empty state for each missing piece', async () => {
    // (a) the scope has no forecasts
    stubBff({ listing: [] });
    const a = open('career');
    expect(await screen.findByText('No hay pronósticos de postulaciones para tu alcance')).toBeTruthy();
    a.unmount();

    // (b) a faculty whose careers have no forecasted periods
    stubBff({ listing: [run('SIS', FT, { points: [] }), run('IND', FT, { points: [] })] });
    const b = open('global', '/pronosticos?facultad=1');
    expect(await screen.findByText('Ninguna carrera de esta facultad tiene periodos pronosticados.')).toBeTruthy();
    b.unmount();

    // (b) too: the careers only have history, so nothing is projected
    const onlyHistory = pointsFrom(100).filter((point) => point.kind === 'HISTORY');
    stubBff({ listing: [run('SIS', FT, { points: onlyHistory }), run('IND', FT, { points: onlyHistory })] });
    const b2 = open('global', '/pronosticos?facultad=1');
    expect(await screen.findByText('Ninguna carrera de esta facultad tiene periodos pronosticados.')).toBeTruthy();
    b2.unmount();

    // (c) a career without projected periods
    const history = pointsFrom(100).filter((point) => point.kind === 'HISTORY');
    stubBff({ listing: [run('SIS', FT, { points: history })], catalog: ['SIS'] });
    const c = open('career');
    expect(await screen.findByText('Esta carrera no tiene periodos proyectados.')).toBeTruthy();
    c.unmount();

    // (d) a backtest without evaluated folds
    stubBff({
      listing: [run('SIS', FT, { backtest: { selected: { folds: 0, mae: null, rmse: null, mape: null } } })],
      catalog: ['SIS'],
    });
    open('career');
    expect(await screen.findByText('Sin cortes evaluados para calcular el error del backtest.')).toBeTruthy();
    expect(screen.queryByText('MAE (backtest)')).toBeNull();
  });

  it('loads the forecasts with a single list request', async () => {
    const fetchMock = stubBff();
    open('global', '/pronosticos?programa=SIS');
    await screen.findByTestId('forecast-chart');

    fireEvent.change(screen.getByLabelText('Serie'), { target: { value: 'ENROLLED_BY_PROGRAM' } });
    await waitFor(() => expect(forecastCalls(fetchMock)).toHaveLength(2));
    await screen.findByTestId('forecast-chart');
    fireEvent.change(screen.getByLabelText('Cadencia'), { target: { value: 'ANUAL' } });
    await waitFor(() => expect(forecastCalls(fetchMock)).toHaveLength(3));

    const calls = forecastCalls(fetchMock);
    expect(calls.map((url) => Object.fromEntries(url.searchParams))).toEqual([
      { series: 'APPLICATIONS_BY_PROGRAM', cadence: 'SEMESTRAL', include_points: 'true' },
      { series: 'ENROLLED_BY_PROGRAM', cadence: 'SEMESTRAL', include_points: 'true' },
      { series: 'ENROLLED_BY_PROGRAM', cadence: 'ANUAL', include_points: 'true' },
    ]);
    expect(query()).toContain('serie=ENROLLED_BY_PROGRAM');
    expect(query()).toContain('cadencia=ANUAL');
    expect(fetchMock.mock.calls.every(([, init]) => (init as RequestInit).credentials === 'include')).toBe(true);
  });

  it('normalizes an invalid series or cadence in the URL', async () => {
    const fetchMock = stubBff();
    open('global', '/pronosticos?serie=NOPE&cadencia=XX');

    await screen.findByRole('table');
    await waitFor(() => expect(query()).not.toContain('NOPE'));
    await waitFor(() => expect(query()).not.toContain('cadencia'));
    expect(query()).not.toContain('XX');
    expect(forecastCalls(fetchMock)[0].searchParams.get('series')).toBe('APPLICATIONS_BY_PROGRAM');
  });

  it('shows the chart data as a table with a caption', async () => {
    stubBff();
    open('global', '/pronosticos?programa=SIS');
    await screen.findByTestId('forecast-chart');

    expect(screen.queryByRole('table')).toBeNull();
    const toggle = dataToggles()[0];
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);

    const data = await screen.findByRole('table', { name: /Datos de Postulaciones de Ingeniería de Sistemas \(SIS\)/ });
    expect(dataToggles()[0].getAttribute('aria-expanded')).toBe('true');
    expect(within(data).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Periodo', 'Tipo', 'Valor', 'Banda 80 %', 'Banda 95 %',
    ]);
    const body = within(data).getAllByRole('row').slice(1);
    expect(body.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['Histórico', '100', '', ''],
      ['Histórico', '110', '', ''],
      ['Proyección', '120', '115 – 125', '—'],
      ['Proyección', '130', '122 – 138', '—'],
    ]);
    expect(within(body[0]).getByRole('rowheader').textContent).toBe('2024-1');
  });

  it('shows the faculty aggregate and the comparison as tables without inventing bands', async () => {
    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[1]] });
    open('faculty');
    await screen.findByRole('table', { name: /Pronóstico de postulaciones por carrera/ });

    const toggles = dataToggles();
    expect(toggles).toHaveLength(2);
    fireEvent.click(toggles[0]);
    const aggregate = await screen.findByRole('table', { name: /Datos de la suma de las carreras/ });
    expect(within(aggregate).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Periodo', 'Tipo', 'Valor']);
    expect(within(aggregate).getAllByRole('row')).toHaveLength(5);

    fireEvent.click(dataToggles()[1]);
    const ranking = await screen.findByRole('table', { name: /Datos de la comparación/ });
    expect(within(ranking).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Posición', 'Nombre', 'Proyección', 'Último observado',
    ]);
    const first = within(ranking).getAllByRole('row')[1];
    expect(within(first).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['1', '120', '110']);
    expect(within(ranking).getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual([
      'Ingeniería de Sistemas (SIS)',
      'Ingeniería Industrial (IND)',
    ]);
  });

  it('shows the comparison data when the rows only have an observed value', async () => {
    const onlyHistory = pointsFrom(100).filter((point) => point.kind === 'HISTORY');
    stubBff({ listing: [run('SIS', FT, { points: onlyHistory }), run('ADM', FCE, { points: onlyHistory })] });
    open('global');
    await screen.findByRole('table', { name: /Pronóstico de postulaciones por facultad/ });

    fireEvent.click(dataToggles()[0]);
    const ranking = await screen.findByRole('table', { name: /Datos de la comparación/ });
    expect(within(ranking).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['1', '—', '110'],
      ['2', '—', '110'],
    ]);
  });

  it('describes the detail chart with its summary', async () => {
    stubBff();
    open('global', '/pronosticos?programa=SIS');

    const chart = await screen.findByRole('img', {
      name: 'Postulaciones de Ingeniería de Sistemas (SIS)',
      description: 'Último observado: 110 (2024-2). Proyección 2025-1: 120, banda 80 %: 115 – 125.',
    });
    expect(chart.getAttribute('data-testid')).toBe('forecast-chart');
  });

  it('describes the comparison chart with the rows it shows', async () => {
    stubBff();
    open('global');

    expect(
      await screen.findByRole('img', {
        name: 'Proyección de postulaciones por facultad',
        description: 'Muestra 3 facultades; la primera es Facultad de Ciencias Económicas, con proyección 320.',
      }),
    ).toBeTruthy();
  });

  it('moves the focus to the level title after keyboard navigation', async () => {
    stubBff();
    open('global');
    await screen.findByRole('table');
    const faculties = screen.getByRole('heading', { level: 2, name: 'Facultades' });
    expect(faculties.getAttribute('tabindex')).toBe('-1');
    // Nothing moves on the initial load.
    expect(document.activeElement).not.toBe(faculties);

    fireEvent.click(within(table()).getByRole('link', { name: 'Facultad de Tecnología' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Carreras de Facultad de Tecnología' })));

    fireEvent.click(within(table()).getByRole('link', { name: 'Ingeniería de Sistemas (SIS)' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Detalle de Ingeniería de Sistemas (SIS)' })));

    fireEvent.click(screen.getByRole('link', { name: 'Institución' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Facultades' })));
  });

  it('does not take the focus when the URL is normalized', async () => {
    stubBff();
    open('global', '/pronosticos?facultad=99');
    await screen.findByRole('table');
    await waitFor(() => expect(query()).not.toContain('99'));

    expect(document.activeElement).toBe(document.body);
  });

  it('announces the level and the number of rows', async () => {
    stubBff();
    open('global');

    expect(announcement().textContent).toBe('');
    expect(announcement().getAttribute('aria-live')).toBe('polite');
    await waitFor(() => expect(announcement().textContent).toBe('Facultades: 3 facultades.'));

    fireEvent.click(within(table()).getByRole('link', { name: 'Facultad de Tecnología' }));
    await waitFor(() => expect(announcement().textContent).toBe('Carreras de Facultad de Tecnología: 2 carreras.'));

    fireEvent.change(screen.getByLabelText('Cadencia'), { target: { value: 'ANUAL' } });
    await waitFor(() => expect(announcement().textContent).toBe(''));
    await waitFor(() => expect(announcement().textContent).toBe('Carreras de Facultad de Tecnología: 2 carreras.'));
  });

  it('announces nothing from the previous query while the list reloads', async () => {
    stubBff();
    const list = gate('/v1/forecasts');
    open('global', '/pronosticos?facultad=1');
    await waitFor(() => expect(list.calls()).toBe(1));
    act(() => list.release(0));
    await waitFor(() => expect(announcement().textContent).toBe('Carreras de Facultad de Tecnología: 2 carreras.'));

    fireEvent.change(screen.getByLabelText('Cadencia'), { target: { value: 'ANUAL' } });
    await waitFor(() => expect(list.calls()).toBe(2));
    expect(announcement().textContent).toBe('');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('Cargando pronósticos…')).toBeTruthy();

    act(() => list.release(1));
    await waitFor(() => expect(announcement().textContent).toBe('Carreras de Facultad de Tecnología: 2 carreras.'));
  });

  it('ignores a response of the previous query that arrives after the change', async () => {
    stubBff();
    const list = gate('/v1/forecasts');
    open('global');
    await waitFor(() => expect(list.calls()).toBe(1));

    fireEvent.change(screen.getByLabelText('Cadencia'), { target: { value: 'ANUAL' } });
    await waitFor(() => expect(list.calls()).toBe(2));
    act(() => list.release(0));
    await act(() => Promise.resolve());

    expect(screen.queryByRole('table')).toBeNull();
    expect(announcement().textContent).toBe('');
  });

  it('does not keep the detail of the previous query while the list reloads', async () => {
    stubBff();
    const list = gate('/v1/forecasts');
    open('global', '/pronosticos?programa=SIS');
    await waitFor(() => expect(list.calls()).toBe(1));
    act(() => list.release(0));
    await screen.findByTestId('forecast-chart');

    fireEvent.change(screen.getByLabelText('Cadencia'), { target: { value: 'ANUAL' } });
    await waitFor(() => expect(list.calls()).toBe(2));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('button', { name: /Ver datos en tabla/ })).toBeNull();
    expect(announcement().textContent).toBe('');
  });

  it('announces a program detail once, even when the catalog arrives after the list', async () => {
    stubBff();
    const catalog = gate('/v1/academic-options');
    open('global', '/pronosticos?programa=SIS');
    const heard = recordAnnouncements();
    await screen.findByTestId('forecast-chart');
    await act(() => Promise.resolve());
    act(() => catalog.release(0));
    await screen.findByRole('heading', { level: 2, name: 'Detalle de Ingeniería de Sistemas (SIS)' });
    await act(() => Promise.resolve());

    expect(heard).toEqual(['Detalle de Ingeniería de Sistemas (SIS): 4 periodos.']);
  });

  it('does not move the focus to a title after a filter changed while loading', async () => {
    stubBff();
    open('global');
    await screen.findByRole('table');

    const focused = recordFocus();
    nav.hold = true;
    try {
      fireEvent.click(within(table()).getByRole('link', { name: 'Facultad de Tecnología' }));
    } finally {
      nav.hold = false;
    }
    const list = gate('/v1/forecasts');
    fireEvent.change(screen.getByLabelText('Cadencia'), { target: { value: 'ANUAL' } });
    const target = nav.push.mock.calls[nav.push.mock.calls.length - 1][0];
    expect(target).toContain('facultad=1');
    act(() => useRouter().replace(target));
    await waitFor(() => expect(list.calls()).toBe(1));
    act(() => list.release(0));
    await screen.findByRole('heading', { level: 2, name: 'Carreras de Facultad de Tecnología' });

    expect(focused).toEqual([]);
    expect(document.activeElement).toBe(document.body);
  });

  it('does not move the focus when the URL changes by itself after a navigation', async () => {
    stubBff();
    open('global');
    await screen.findByRole('table');

    const focused = recordFocus();
    nav.hold = true;
    try {
      fireEvent.click(within(table()).getByRole('link', { name: 'Facultad de Tecnología' }));
    } finally {
      nav.hold = false;
    }
    // "Back" or a link from outside: the URL changes without going through the panel.
    act(() => useRouter().replace('/pronosticos?facultad=3'));
    await screen.findByRole('heading', { level: 2, name: 'Carreras de Facultad de Salud' });

    expect(focused).toEqual([]);
    expect(document.activeElement).toBe(document.body);
  });

  it('announces the level with zero rows when the load ends empty', async () => {
    stubBff({ listing: [] });
    open('global');

    await waitFor(() => expect(announcement().textContent).toBe('Facultades: 0 facultades.'));
    expect(await screen.findByText('No hay pronósticos de postulaciones para tu alcance')).toBeTruthy();
  });

  it('keeps the focus on the select after changing the faculty', async () => {
    stubBff();
    open('global');
    await screen.findByRole('table');

    const select = screen.getByLabelText('Facultad');
    select.focus();
    fireEvent.change(select, { target: { value: '3' } });

    await waitFor(() => expect(announcement().textContent).toBe('Carreras de Facultad de Salud: 1 carrera.'));
    expect(document.activeElement).toBe(select);
  });

  it('announces a single row in the singular', async () => {
    stubBff();
    open('global', '/pronosticos?facultad=3');

    await waitFor(() => expect(announcement().textContent).toBe('Carreras de Facultad de Salud: 1 carrera.'));
  });

  it('keeps a single h2 in the career detail', async () => {
    stubBff();
    open('global', '/pronosticos?programa=SIS');

    await screen.findByTestId('forecast-chart');
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
    const chartTitle = screen.getByRole('heading', { level: 3 });
    expect(screen.getByTestId('forecast-chart').closest('[data-slot="chart-frame"]')?.contains(chartTitle)).toBe(true);
    const dataTitle = screen.getByRole('heading', { level: 4 });
    expect(within(dataTitle).getByRole('button', { name: /Ver datos en tabla/ })).toBeTruthy();
  });

  it('nests the comparison and the aggregate under the level title', async () => {
    stubBff();
    open('global');
    await screen.findByRole('table');

    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    const rectorChart = screen.getByRole('heading', { level: 3 });
    expect(screen.getByTestId('forecast-ranking-chart').closest('[data-slot="chart-frame"]')?.contains(rectorChart)).toBe(true);
    expect(within(screen.getByRole('heading', { level: 4 })).getByRole('button', { name: /Ver datos en tabla/ })).toBeTruthy();
    cleanup();

    stubBff({ listing: [RECTOR_LISTING[0], RECTOR_LISTING[1]] });
    open('faculty');
    await screen.findByRole('table', { name: /Pronóstico de postulaciones por carrera/ });

    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    const dean3 = screen.getAllByRole('heading', { level: 3 });
    expect(dean3).toHaveLength(2);
    expect(within(dean3[0]).getByRole('button', { name: /Ver datos en tabla/ })).toBeTruthy();
    expect(within(dean3[1]).queryByRole('button')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 4 })).toHaveLength(1);
    expect(within(screen.getByRole('heading', { level: 4 })).getByRole('button', { name: /Ver datos en tabla/ })).toBeTruthy();
  });

  describe('when the BFF does not answer', () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });

    it('shows the retry banner when the forecasts do not answer in time', async () => {
      stubBff();
      silence('/v1/forecasts', 1);
      open('global');
      expect(await screen.findByText('Cargando pronósticos…')).toBeTruthy();

      await pastDeadline();

      expect(await screen.findByText('El servicio de pronósticos no respondió a tiempo.')).toBeTruthy();
      expect(screen.queryByText('Cargando pronósticos…')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
      await screen.findByRole('table');
    });

    it("shows the director's careers when the catalog does not answer in time", async () => {
      stubBff({ listing: [RECTOR_LISTING[0]] });
      silence('/v1/academic-options');
      open('career');

      await pastDeadline();

      expect((await screen.findByTestId('forecast-chart')).textContent).toContain('4 puntos');
      expect(screen.queryByText('El servicio de pronósticos no respondió a tiempo.')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    });

    it('does not report a timeout after the filter changes', async () => {
      stubBff();
      silence('/v1/forecasts', 1);
      open('global');
      expect(await screen.findByText('Cargando pronósticos…')).toBeTruthy();

      fireEvent.change(screen.getByLabelText('Cadencia'), { target: { value: 'ANUAL' } });
      await screen.findByRole('table');
      await pastDeadline(FORECAST_REQUEST_TIMEOUT_MS);

      expect(screen.queryByText('El servicio de pronósticos no respondió a tiempo.')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
      expect(screen.getByRole('table')).toBeTruthy();
    });
  });

  it('reports a program outside the academic scope', async () => {
    stubBff({ status: 403 });
    open('faculty');

    expect(await screen.findByText(/fuera de tu alcance académico/)).toBeTruthy();
    expect(screen.getByText('Solo ves los programas de tu facultad.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('button', { name: /Ver datos en tabla/ })).toBeNull();
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
    expect(screen.queryAllByRole('heading', { level: 4 })).toHaveLength(0);
    expect(announcement().textContent).toBe('');
  });

  it('shows the load error without data when there is no session', async () => {
    stubBff({ status: 401 });
    open('global');

    expect(await screen.findByText('No se pudieron cargar los pronósticos.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('button', { name: /Ver datos en tabla/ })).toBeNull();
    expect(announcement().textContent).toBe('');
  });

  it('keeps the generation controls only for who can publish or train', async () => {
    stubBff();
    open('global');
    await screen.findByRole('table');
    expect(screen.getByRole('button', { name: 'Generar pronóstico' })).toBeTruthy();
    expect(screen.getByLabelText('Horizonte')).toBeTruthy();
    cleanup();

    auth.permissions.delete('prediction:publish');
    open('global');
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: 'Generar pronóstico' })).toBeNull();
  });
});
