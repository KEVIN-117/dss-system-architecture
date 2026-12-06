import type { AcademicScopeKind } from '../panel/rendimiento-data';
import {
  FORECAST_SERIES,
  groupByFaculty,
  OTHER_PROGRAMS_LABEL,
  type FacultyGroup,
  type ForecastCadence,
  type ForecastSeriesCode,
  type ProgramForecast,
} from './forecast-data';

/** ``faculties`` (rector only) lists faculties, ``programs`` lists careers, ``program`` is the detail of one. */
export type ForecastLevel = 'faculties' | 'programs' | 'program';

/** Names of the URL parameters that hold the state of the view. */
export const FORECAST_PARAMS = { series: 'serie', cadence: 'cadencia', faculty: 'facultad', program: 'programa' } as const;

export const DEFAULT_SERIES: ForecastSeriesCode = 'APPLICATIONS_BY_PROGRAM';
export const DEFAULT_CADENCE: ForecastCadence = 'SEMESTRAL';

export function parseSeries(value: string | null): ForecastSeriesCode | null {
  return FORECAST_SERIES.find((item) => item.code === value)?.code ?? null;
}

export function parseCadence(value: string | null): ForecastCadence | null {
  return value === 'ANUAL' || value === 'SEMESTRAL' ? value : null;
}

export interface ForecastView {
  level: ForecastLevel;
  /** Faculty being shown: the one opened by the rector, or the one of the dean. */
  faculty: FacultyGroup | null;
  program: ProgramForecast | null;
  /** Careers of the current level: the ones listed, or the ones aggregated in the header. */
  runs: ProgramForecast[];
  /** The director has a single career, so there is nothing to go back to. */
  singleProgram: boolean;
  /** Faculty groups of the runs; the one without faculty is named "Otras carreras" outside the rector. */
  groups: FacultyGroup[];
  /** The view lists faculties and lets the user open one: the rector, and a dean whose scope spans several. */
  byFaculty: boolean;
}

/**
 * Level and selection of the view, from the runs the server returned and the URL. A faculty or program that did
 * not come in the response is ignored and the view falls back to the level above: the UI never widens the scope.
 * ``scopeProgramRefs`` are the careers of the caller's scope (the academic catalog); without them the runs stand in.
 * A dean whose runs span several faculties starts on those faculties, never mixing their aggregates.
 */
export function resolveView(
  scope: AcademicScopeKind,
  runs: ProgramForecast[],
  params: { faculty: string | null; program: string | null },
  scopeProgramRefs: readonly string[] | null = null,
): ForecastView {
  const groups = groupByFaculty(runs, scope === 'global' ? {} : { noneLabel: OTHER_PROGRAMS_LABEL });
  const named = groups.filter((group) => group.id !== null);
  const scopeRefs = scopeProgramRefs && scopeProgramRefs.length > 0 ? scopeProgramRefs : runs.map((run) => run.program_ref);
  const singleProgram = scope === 'career' && runs.length === 1 && new Set(scopeRefs).size === 1;
  // For the dean the group without faculty is not a faculty: it never decides whether the view lists faculties.
  const byFaculty = scope === 'global' || (scope === 'faculty' && named.length > 1);
  const program = singleProgram ? runs[0] : (runs.find((run) => run.program_ref === params.program) ?? null);
  if (program) {
    const owner = groups.find((group) => group.programs.includes(program)) ?? null;
    const faculty = byFaculty ? owner : named.length === 1 ? named[0] : null;
    return { level: 'program', faculty, program, runs: [program], singleProgram, byFaculty, groups };
  }
  if (byFaculty) {
    const faculty = groups.find((group) => group.key === params.faculty) ?? null;
    if (faculty) return { level: 'programs', faculty, program: null, runs: faculty.programs, singleProgram, byFaculty, groups };
    return { level: 'faculties', faculty: null, program: null, runs, singleProgram, byFaculty, groups };
  }
  const faculty = named.length === 1 ? named[0] : null;
  return { level: 'programs', faculty, program: null, runs, singleProgram, byFaculty, groups };
}

/** Query string with ``updates`` applied (``null`` removes the key); ``/pathname`` when nothing is left. */
export function withParams(pathname: string, current: URLSearchParams, updates: Record<string, string | null>): string {
  const next = new URLSearchParams(current);
  for (const [key, value] of Object.entries(updates)) {
    if (value === null) next.delete(key);
    else next.set(key, value);
  }
  const query = next.toString();
  return query ? `${pathname}?${query}` : pathname;
}
