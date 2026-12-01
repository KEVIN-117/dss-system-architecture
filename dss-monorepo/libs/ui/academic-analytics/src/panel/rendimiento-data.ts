/** Data access for the Rendimiento section (BFF GraphQL over the OLAP cubes). */

export type MeasureFormat = 'count' | 'percent' | 'decimal';

export interface Axis {
  dimension: string;
  hierarchy: string;
  level: string;
}

export interface Member {
  name: string;
  uniqueName: string;
  caption: string;
}

export type CubeName =
  | 'Rendimiento académico'
  | 'Rendimiento estudiantil'
  | 'Admisión'
  | 'Permanencia y deserción'
  | 'Matrícula';

/** Year axis of each cube: coursework is by period, students by gestión. */
export const YEAR_AXIS: Record<CubeName, Axis> = {
  'Rendimiento académico': { dimension: 'Periodo', hierarchy: 'Gestión y periodo', level: 'Gestión' },
  'Rendimiento estudiantil': { dimension: 'Gestión', hierarchy: 'Gestión', level: 'Gestión' },
  Admisión: { dimension: 'Periodo', hierarchy: 'Gestión y periodo', level: 'Gestión' },
  'Permanencia y deserción': { dimension: 'Periodo', hierarchy: 'Gestión y periodo', level: 'Gestión' },
  Matrícula: { dimension: 'Periodo', hierarchy: 'Gestión y periodo', level: 'Gestión' },
};
export const FACULTY_AXIS: Axis = { dimension: 'Programa', hierarchy: 'Facultad y carrera', level: 'Facultad' };
export const CAREER_AXIS: Axis = { dimension: 'Programa', hierarchy: 'Facultad y carrera', level: 'Carrera' };
/**
 * Materia of "Rendimiento académico". "Nivel y materia" rather than "Facultad, carrera y ciclo": its Materia
 * level is flat and each label is unique (the smoke checks it), so the ranking needs no parent chain, and it is
 * the same hierarchy the OLAP presets use, so the workspace opens on what the report shows.
 */
export const MATERIA_AXIS: Axis = { dimension: 'Materia', hierarchy: 'Nivel y materia', level: 'Materia' };
/** Periodo level of the shared time dimension: the periods of every gestión ("Periodo 1", "Periodo 2"). */
export const PERIOD_AXIS: Axis = { dimension: 'Periodo', hierarchy: 'Gestión y periodo', level: 'Periodo' };

export type DataRow = Record<string, unknown>;

const CUBES = `query RendimientoCubes { olapCubes { cubeId cubeName connectionName catalog schema } }`;
const VIEWER = `query AnalyticsPanelViewer { viewer { academicScope { kind facultyIds careerIds } } }`;
const MEMBERS = `query RendimientoMembers($cubeId: ID!, $dimension: String!, $hierarchy: String!, $level: String!, $limit: Int) { olapCubeMembers(cubeId: $cubeId, dimension: $dimension, hierarchy: $hierarchy, level: $level, limit: $limit) { name caption uniqueName } }`;
const QUERY = `query RendimientoQuery($input: AnalyticQueryInput!) { analyticQuery(input: $input) { data } }`;

async function request<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const base = process.env.NEXT_PUBLIC_BFF_URL?.replace(/\/$/, '');
  if (!base) throw new Error('No se ha configurado la conexión del portal.');
  let response: Response;
  try {
    response = await fetch(`${base}/api/graphql`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new Error('No se pudo conectar con el servicio de analítica.');
  }
  const result = (await response.json().catch(() => null)) as {
    data?: T;
    errors?: { message?: string; extensions?: { code?: string } }[];
  } | null;
  if (response.status === 401 || result?.errors?.[0]?.extensions?.code === 'UNAUTHENTICATED')
    throw new Error('La sesión expiró. Inicia sesión nuevamente.');
  if (!response.ok || result?.errors?.length || !result?.data)
    throw new Error(result?.errors?.[0]?.message ?? 'No se pudo consultar el cubo de rendimiento.');
  return result.data;
}

export type AcademicScopeKind = 'global' | 'faculty' | 'career';

/**
 * Confirms that the signed-in user's academic scope is the one this portal
 * serves. The BFF already restricts every query to that scope; this only stops
 * the page from rendering under the wrong portal (fails closed).
 */
export async function assertViewerScope(expected: AcademicScopeKind): Promise<void> {
  const result = await request<{
    viewer?: { academicScope?: { kind?: string; facultyIds?: string[] | null; careerIds?: string[] | null } };
  }>(VIEWER);
  const scope = result.viewer?.academicScope;
  const ok =
    scope?.kind === expected &&
    (expected !== 'faculty' || (scope.facultyIds?.length ?? 0) > 0) &&
    (expected !== 'career' || (scope.careerIds?.length ?? 0) > 0);
  if (!ok) throw new Error('El contexto académico autorizado no está disponible para esta cuenta.');
}

/** A published cube as the BFF lists it; the OLAP workspace identifies a cube by these four names. */
export interface CubeInfo {
  cubeId: string;
  cubeName: string;
  connectionName: string;
  catalog: string;
  schema: string;
}

let cubeInfos: Promise<Map<string, CubeInfo>> | null = null;

/** Resolves the published cubes once per page load. */
export async function cubeInfo(name: CubeName): Promise<CubeInfo> {
  cubeInfos ??= request<{ olapCubes: CubeInfo[] }>(CUBES)
    .then(({ olapCubes }) => new Map(olapCubes.map((cube) => [cube.cubeName.toLocaleLowerCase('es'), cube])))
    .catch((error: unknown) => {
      cubeInfos = null;
      throw error;
    });
  const info = (await cubeInfos).get(name.toLocaleLowerCase('es'));
  if (!info) throw new Error(`El cubo «${name}» no está disponible para tu cuenta.`);
  return info;
}

/** Resolves published cube ids once per page load. */
export async function cubeId(name: CubeName): Promise<string> {
  return (await cubeInfo(name)).cubeId;
}

async function levelMembers(cube: CubeName, axis: Axis, limit: number): Promise<Member[]> {
  const result = await request<{ olapCubeMembers: Array<Partial<Member>> }>(MEMBERS, {
    cubeId: await cubeId(cube),
    ...axis,
    limit,
  });
  return (result.olapCubeMembers ?? [])
    .filter((m): m is Member => typeof m.name === 'string' && typeof m.uniqueName === 'string')
    .map((m) => ({ name: m.name, uniqueName: m.uniqueName, caption: m.caption ?? m.name }));
}

export async function yearMembers(cube: CubeName): Promise<Member[]> {
  return (await levelMembers(cube, YEAR_AXIS[cube], 100)).sort((a, b) =>
    a.caption.localeCompare(b.caption, 'es', { numeric: true }),
  );
}

/**
 * Periodo-level members of every gestión (never Docente or Grupo: the BFF only lists
 * period, program and subject levels for a scoped account). Keep the ones of a gestión
 * with `periodsOf`.
 */
export async function periodMembers(cube: CubeName): Promise<Member[]> {
  return levelMembers(cube, PERIOD_AXIS, 500);
}

/** Periods of one gestión: the Periodo members that live under the gestión member. */
export function periodsOf(periods: Member[], year: Member | undefined): Member[] {
  if (!year) return [];
  return periods
    .filter((member) => member.uniqueName.startsWith(`${year.uniqueName}.`))
    .sort((a, b) => a.caption.localeCompare(b.caption, 'es', { numeric: true }));
}

export interface CubeFilter extends Axis {
  op: 'IN';
  members: string[];
}

/**
 * Time filter of a query. A periodo already implies its gestión, and two members of the same hierarchy
 * cannot share a slicer, so a chosen periodo replaces the gestión filter instead of adding to it.
 */
export function timeFilters(cube: CubeName, year?: Member, period?: Member): CubeFilter[] {
  if (period) return [{ ...PERIOD_AXIS, op: 'IN', members: [period.uniqueName] }];
  return year ? [{ ...YEAR_AXIS[cube], op: 'IN', members: [year.uniqueName] }] : [];
}

/**
 * `orderBy` names a measure that is non-empty wherever the row has data. Pass
 * it when the row set is large (e.g. careers × gestiones, or every subject):
 * without an order the OLAP service caps the rows with HEAD(set, 500) before
 * NON EMPTY, so the rows inside a scoped career can fall outside the cap and
 * the result comes back empty. With an order it ranks with TopCount, which
 * puts empty rows last.
 *
 * `time` is the gestión member (filtered on the cube's year axis) or, for panels
 * that also filter by periodo, the ready-made filters from `timeFilters`.
 */
export async function queryCube(
  cube: CubeName,
  measures: string[],
  rows: Axis[],
  time?: Member | CubeFilter[],
  orderBy?: string,
  direction: 'ASC' | 'DESC' = 'DESC',
): Promise<DataRow[]> {
  const filters = Array.isArray(time) ? time : timeFilters(cube, time);
  const result = await request<{ analyticQuery: { data: unknown } }>(QUERY, {
    input: {
      cubeId: await cubeId(cube),
      measures: measures.map((name) => ({ name })),
      rows,
      filters,
      ...(orderBy ? { order: [{ by: orderBy, direction }] } : {}),
      limit: 500,
    },
  });
  const data = result.analyticQuery?.data;
  return Array.isArray(data) ? data.filter((row): row is DataRow => typeof row === 'object' && row !== null) : [];
}

function normalize(value: string): string {
  return value.toLocaleLowerCase('es').normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
}

function cell(row: DataRow, key: string): unknown {
  const target = normalize(key);
  return Object.entries(row).find(([name]) => normalize(name) === target || normalize(name).endsWith(target))?.[1];
}

export function readNumber(row: DataRow, measure: string): number | null {
  const raw = cell(row, measure);
  const value = typeof raw === 'object' && raw !== null && 'value' in raw ? (raw as { value: unknown }).value : raw;
  if (typeof value === 'string' && !value.trim()) return null;
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

export function readLabel(row: DataRow, level: string): string {
  const raw = cell(row, level);
  const value =
    typeof raw === 'object' && raw !== null
      ? ((raw as Record<string, unknown>).caption ?? (raw as Record<string, unknown>).name)
      : raw;
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return text === '#null' || !text ? 'Sin dato' : text;
}

export function formatValue(value: number | null, format: MeasureFormat): string {
  if (value === null) return '—';
  if (format === 'percent')
    return new Intl.NumberFormat('es-BO', { style: 'percent', maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(value);
  return new Intl.NumberFormat('es-BO', { maximumFractionDigits: format === 'decimal' ? 1 : 0 }).format(value);
}
