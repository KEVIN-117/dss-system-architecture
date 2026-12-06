import type { ForecastBandPoint } from '@dss-monorepo/charts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  aggregateFaculty,
  FORECAST_REQUEST_TIMEOUT_MS,
  ForecastRequestError,
  facultyLabel,
  getProgramCatalog,
  groupByFaculty,
  listProgramForecasts,
  parseProgramForecasts,
  rankingRows,
  rankingSummary,
  seriesSummary,
  type ProgramForecast,
} from './forecast-data';

const history = (year: number, period: number, value: number): ForecastBandPoint => ({
  year, period, kind: 'HISTORY', horizon: null, value, interval: null,
});
const projected = (year: number, period: number, value: number, horizon = 1): ForecastBandPoint => ({
  year, period, kind: 'FORECAST', horizon, value, interval: { '0.8': { lower: value - 5, upper: value + 5 } },
});

function run(programRef: string, points: ForecastBandPoint[], extra: Partial<ProgramForecast> = {}): ProgramForecast {
  return {
    run_id: `run-${programRef}`, series_code: 'APPLICATIONS_BY_PROGRAM', program_ref: programRef, cadence: 'SEMESTRAL',
    horizon: 2, model_kind: 'linear_trend', history_points: 2, created_at: '2026-11-24T10:00:00Z',
    faculty_id: 1, faculty_name: 'Facultad de Tecnología', faculty_abbreviation: 'FT', points, ...extra,
  };
}

describe('aggregateFaculty', () => {
  it('aggregates a faculty only on periods every career has, without bands', () => {
    const sis = run('SIS', [history(2024, 1, 100), history(2024, 2, 110), projected(2025, 1, 120)]);
    const ind = run('IND', [history(2024, 2, 50), projected(2025, 1, 60), projected(2025, 2, 70, 2)]);

    const aggregate = aggregateFaculty([sis, ind]).points;

    expect(aggregate.map((point) => [point.year, point.period, point.kind, point.value])).toEqual([
      [2024, 2, 'HISTORY', 160],
      [2025, 1, 'FORECAST', 180],
    ]);
    expect(aggregate.every((point) => point.interval === null)).toBe(true);
  });

  it('marks a period as a forecast when any career projects it', () => {
    const sis = run('SIS', [history(2025, 1, 100)]);
    const ind = run('IND', [projected(2025, 1, 60)]);

    expect(aggregateFaculty([sis, ind]).points.map((point) => point.kind)).toEqual(['FORECAST']);
  });

  it('ignores careers without points instead of emptying the faculty', () => {
    const sis = run('SIS', [history(2024, 1, 100), projected(2025, 1, 120)]);
    const empty = run('IND', []);

    const aggregate = aggregateFaculty([sis, empty]);

    expect(aggregate.points.map((point) => point.value)).toEqual([100, 120]);
    expect(aggregate).toMatchObject({ included: 1, total: 2 });
  });

  it('reports how many careers enter the sum', () => {
    const sis = run('SIS', [history(2024, 1, 100)]);
    const ind = run('IND', [history(2024, 1, 50)]);

    expect(aggregateFaculty([sis, ind])).toMatchObject({ included: 2, total: 2 });
    expect(aggregateFaculty([])).toMatchObject({ points: [], included: 0, total: 0 });
  });
});

describe('rankingRows', () => {
  const programs = Array.from({ length: 12 }, (_, index) =>
    run(`P${String(index + 1).padStart(2, '0')}`, [
      history(2024, 1, 100 + index),
      history(2024, 2, 120 + index),
      projected(2025, 1, 130 + index * 10),
    ]),
  );

  it('ranks rows and keeps the top ten for the chart', () => {
    const rows = rankingRows(programs, { programName: (ref) => `Carrera ${ref}` });

    expect(rows).toHaveLength(12);
    expect(rows[0].label).toBe('Carrera P12');
    expect(rows.map((row) => row.projected)).toEqual([...rows.map((row) => row.projected)].sort((a, b) => (b ?? 0) - (a ?? 0)));
    expect(rows[0]).toMatchObject({ lastObserved: 131, projected: 240, band80: { lower: 235, upper: 245 } });
    expect(rows.slice(0, 10)).toHaveLength(10);
  });

  it('computes the change against the same period of the previous year and leaves it empty without history', () => {
    const withYear = run('SIS', [history(2024, 1, 100), history(2024, 2, 110), projected(2025, 1, 120)]);
    const short = run('IND', [history(2024, 2, 110), projected(2025, 1, 120)]);

    const rows = rankingRows([withYear, short], {});

    expect(rows.find((row) => row.id === 'SIS')?.change).toBeCloseTo(0.2);
    expect(rows.find((row) => row.id === 'IND')?.change).toBeNull();
  });

  it('reads the MAPE from the backtest and aggregates faculties without band or MAPE', () => {
    const sis = run('SIS', [history(2024, 1, 100), projected(2025, 1, 120)], { backtest: { selected: { mape: 0.12, folds: 3 } } });
    const ind = run('IND', [history(2024, 1, 50), projected(2025, 1, 60)]);

    const [program] = rankingRows([sis], {});
    expect(program.mape).toBe(0.12);

    const [faculty] = rankingRows(groupByFaculty([sis, ind]), {});
    expect(faculty).toMatchObject({ label: 'Facultad de Tecnología', projected: 180, band80: null, mape: null, programCount: 2 });
  });
});

describe('groupByFaculty and facultyLabel', () => {
  it('groups by faculty id, falls back to the abbreviation and then to the id, and gathers the unassigned', () => {
    const groups = groupByFaculty([
      run('A', [], { faculty_id: 1, faculty_name: 'Tecnología' }),
      run('B', [], { faculty_id: 2, faculty_name: null, faculty_abbreviation: 'FCE' }),
      run('C', [], { faculty_id: 3, faculty_name: null, faculty_abbreviation: null }),
      run('D', [], { faculty_id: null, faculty_name: null, faculty_abbreviation: null }),
      run('E', [], { faculty_id: 1, faculty_name: 'Tecnología' }),
    ]);

    expect(groups.map((group) => [group.key, group.name, group.programs.length])).toEqual([
      ['1', 'Tecnología', 2],
      ['2', 'FCE', 1],
      ['3', 'Facultad 3', 1],
      ['none', 'Sin facultad', 1],
    ]);
    expect(facultyLabel({ faculty_id: 3 })).toBe('Facultad 3');
  });

  it('names the group without faculty after the noneLabel option', () => {
    const groups = groupByFaculty(
      [
        run('A', [], { faculty_id: 1, faculty_name: 'Tecnología' }),
        run('D', [], { faculty_id: null, faculty_name: null, faculty_abbreviation: null }),
        run('F', [], { faculty_id: null, faculty_name: 'Catálogo parcial', faculty_abbreviation: null }),
      ],
      { noneLabel: 'Otras carreras' },
    );

    expect(groups.map((group) => [group.key, group.name])).toEqual([
      ['1', 'Tecnología'],
      ['none', 'Otras carreras'],
    ]);
  });

  it('keeps naming the group without faculty after its runs when there is no noneLabel', () => {
    const groups = groupByFaculty([run('D', [], { faculty_id: null, faculty_name: null, faculty_abbreviation: 'FT' })]);

    expect(groups.map((group) => [group.key, group.name])).toEqual([['none', 'FT']]);
  });
});

describe('parseProgramForecasts', () => {
  it('keeps well-formed runs', () => {
    const parsed = parseProgramForecasts({ forecasts: [run('SIS', [history(2024, 1, 1)])] }, { includePoints: true });

    expect(parsed.map((item) => item.program_ref)).toEqual(['SIS']);
    expect(parsed[0].points).toHaveLength(1);
  });

  it('rejects an envelope without a forecasts array', () => {
    expect(() => parseProgramForecasts({}, { includePoints: true })).toThrow(ForecastRequestError);
    expect(() => parseProgramForecasts({ forecasts: 'x' }, { includePoints: true })).toThrow(ForecastRequestError);
    expect(() => parseProgramForecasts(null, { includePoints: true })).toThrow(ForecastRequestError);
  });

  it('rejects malformed entries instead of dropping them', () => {
    const good = run('SIS', [history(2024, 1, 1)]);
    expect(() => parseProgramForecasts({ forecasts: [good, { program_ref: 3 }] }, { includePoints: true })).toThrow(
      ForecastRequestError,
    );
    expect(() => parseProgramForecasts({ forecasts: [good, null] }, { includePoints: true })).toThrow(ForecastRequestError);
  });

  it('rejects entries without points or with malformed points when points were requested', () => {
    const { points: _omitted, ...withoutPoints } = run('SIS', []);
    expect(() => parseProgramForecasts({ forecasts: [withoutPoints] }, { includePoints: true })).toThrow(ForecastRequestError);
    expect(() =>
      parseProgramForecasts({ forecasts: [{ ...withoutPoints, points: [{ year: 'x' }] }] }, { includePoints: true }),
    ).toThrow(ForecastRequestError);
    expect(parseProgramForecasts({ forecasts: [withoutPoints] }, { includePoints: false })).toHaveLength(1);
  });

  it('rejects an entry without run_id or created_at', () => {
    const options = { includePoints: true };

    expect(() => parseProgramForecasts({ forecasts: [{ ...run('SIS', []), run_id: undefined }] }, options)).toThrow(
      ForecastRequestError,
    );
    expect(() => parseProgramForecasts({ forecasts: [{ ...run('SIS', []), created_at: undefined }] }, options)).toThrow(
      ForecastRequestError,
    );
    expect(() => parseProgramForecasts({ forecasts: [{ ...run('SIS', []), run_id: 7 }] }, options)).toThrow(ForecastRequestError);
    expect(() => parseProgramForecasts({ forecasts: [{ ...run('SIS', []), created_at: null }] }, options)).toThrow(
      ForecastRequestError,
    );
  });

  it('keeps the most recent run of a program, breaking ties by run id', () => {
    const older = run('SIS', [history(2024, 1, 1)], { run_id: 'a', created_at: '2026-11-01T10:00:00Z' });
    const newer = run('SIS', [history(2024, 1, 2)], { run_id: 'b', created_at: '2026-11-24T10:00:00Z' });
    const tieLow = run('IND', [history(2024, 1, 3)], { run_id: 'run-1', created_at: '2026-11-24T10:00:00Z' });
    const tieHigh = run('IND', [history(2024, 1, 4)], { run_id: 'run-2', created_at: '2026-11-24T10:00:00Z' });

    const first = parseProgramForecasts({ forecasts: [newer, older, tieHigh, tieLow] }, { includePoints: true });
    const second = parseProgramForecasts({ forecasts: [older, tieLow, newer, tieHigh] }, { includePoints: true });

    expect(first.map((item) => item.run_id)).toEqual(['b', 'run-2']);
    expect(second.map((item) => item.run_id).sort()).toEqual(['b', 'run-2']);
  });
});

describe('summaries', () => {
  it('summarizes the last observed value and the next projection', () => {
    const points = [
      history(2018, 2, 400),
      history(2019, 1, 426),
      { ...projected(2019, 2, 133), interval: { '0.8': { lower: 103, upper: 174 } } },
    ];

    expect(seriesSummary(points, 'SEMESTRAL')).toBe(
      'Último observado: 426 (2019-1). Proyección 2019-2: 133, banda 80 %: 103 – 174.',
    );
    expect(seriesSummary([history(2018, 1, 5), projected(2019, 1, 7)].map((p) => ({ ...p, interval: null })), 'ANUAL')).toBe(
      'Último observado: 5 (2018). Proyección 2019: 7.',
    );
    expect(seriesSummary([history(2019, 1, 426)], 'SEMESTRAL')).toBe(
      'Último observado: 426 (2019-1). Sin periodos proyectados.',
    );
    expect(seriesSummary([], 'SEMESTRAL')).toBe('Sin datos para describir.');
  });

  it('summarizes the ranking with the rows shown and the first one', () => {
    const rows = rankingRows(
      [run('SIS', [history(2024, 1, 1), projected(2025, 1, 90)]), run('IND', [history(2024, 1, 1), projected(2025, 1, 40)])],
      { programName: (ref) => `Carrera ${ref}` },
    );

    expect(rankingSummary(rows, 'carrera')).toBe('Muestra 2 carreras; la primera es Carrera SIS, con proyección 90.');
    expect(rankingSummary(rows.slice(0, 1), 'facultad')).toBe('Muestra 1 facultad; la primera es Carrera SIS, con proyección 90.');
    expect(rankingSummary(rows, 'carrera', 1)).toBe('Muestra 1 carrera; la primera es Carrera SIS, con proyección 90.');
    expect(rankingSummary([], 'carrera')).toBe('Sin filas para describir.');
  });
});

describe('request deadline', () => {
  const TIMEOUT_MESSAGE = 'El servicio de pronósticos no respondió a tiempo.';

  /** A fetch that never answers: it only rejects when its signal aborts, like the browser one. */
  function stubSilentFetch() {
    const fetchMock = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('NEXT_PUBLIC_BFF_URL', 'http://bff.test');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('gives up on a forecast request that does not answer in time', async () => {
    stubSilentFetch();

    const pending = listProgramForecasts('APPLICATIONS_BY_PROGRAM', 'SEMESTRAL');
    const outcome = pending.then(
      () => null,
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(FORECAST_REQUEST_TIMEOUT_MS);

    const error = await outcome;
    expect(error).toBeInstanceOf(ForecastRequestError);
    expect(error).toMatchObject({ message: TIMEOUT_MESSAGE, status: 0 });
  });

  it('gives up on the catalog when the body does not arrive in time', async () => {
    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      // The headers arrive at once; the body never ends until the request is aborted.
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          init?.signal?.addEventListener('abort', () => controller.error(new DOMException('The operation was aborted.', 'AbortError')));
        },
      });
      return Promise.resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const outcome = getProgramCatalog().then(
      () => null,
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(FORECAST_REQUEST_TIMEOUT_MS);

    expect(await outcome).toMatchObject({ name: 'ForecastRequestError', message: TIMEOUT_MESSAGE });
  });

  it('keeps a caller abort as an AbortError', async () => {
    const fetchMock = stubSilentFetch();
    const controller = new AbortController();

    const outcome = listProgramForecasts('APPLICATIONS_BY_PROGRAM', 'SEMESTRAL', { signal: controller.signal }).then(
      () => null,
      (error: unknown) => error,
    );
    controller.abort();
    await vi.advanceTimersByTimeAsync(FORECAST_REQUEST_TIMEOUT_MS * 2);

    const error = await outcome;
    expect(error).toBeInstanceOf(DOMException);
    expect(error).toMatchObject({ name: 'AbortError' });
    expect(error).not.toBeInstanceOf(ForecastRequestError);

    const already = new AbortController();
    already.abort();
    fetchMock.mockClear();
    await expect(listProgramForecasts('APPLICATIONS_BY_PROGRAM', 'SEMESTRAL', { signal: already.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the caller abort reason when the signal is already aborted', async () => {
    const fetchMock = stubSilentFetch();
    const reason = new Error('filter changed');
    const already = new AbortController();
    already.abort(reason);

    await expect(listProgramForecasts('APPLICATIONS_BY_PROGRAM', 'SEMESTRAL', { signal: already.signal })).rejects.toBe(reason);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('clears the deadline once the response arrives', async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(JSON.stringify({ forecasts: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(listProgramForecasts('APPLICATIONS_BY_PROGRAM', 'SEMESTRAL')).resolves.toEqual([]);

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(FORECAST_REQUEST_TIMEOUT_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
