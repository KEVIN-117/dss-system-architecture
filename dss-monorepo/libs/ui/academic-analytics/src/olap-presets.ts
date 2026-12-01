import { newQuery } from '@dss-monorepo/olap-data-access';
import type {
  QueryResult,
  SaikuCube,
  SaikuDimension,
  SaikuMeasure,
  ThinHierarchy,
  ThinQuery,
} from '@dss-monorepo/olap-models';
import { TIME_HIERARCHY, type MemberSelectionTarget } from './olap-query-model';

/** Roles that open the OLAP workspace from a portal. Scope is enforced by the BFF, not here. */
export type OlapPresetRole = 'rector' | 'decano' | 'director';

export type OlapPresetId =
  | 'reprobados-por-gestion'
  | 'evolucion-tasa-reprobacion'
  | 'materias-mayor-tasa'
  | 'materia-por-grupo'
  | 'variacion-gestion-anterior'
  | 'reprobacion-docente-carrera-materia';

export interface OlapPresetMetadata {
  dimensions: SaikuDimension[];
  measures: SaikuMeasure[];
}

export interface OlapPresetInfo {
  id: OlapPresetId;
  title: string;
  description: string;
}

export interface OlapPresetOptions {
  /** Minimum "Inscripciones en materias" for preset 3 (client-side filter). */
  minInscripciones?: number;
}

export type OlapPresetResult =
  | {
      ok: true;
      query: ThinQuery;
      /** Rows below `min` of `measure` are hidden client-side after the query runs. */
      minFilter?: { measure: string; min: number };
      /** The user still has to pick a member (opens the member selection modal). */
      pickMember?: MemberSelectionTarget & { caption: string };
    }
  | { ok: false; reason: string };

export const DEFAULT_MIN_INSCRIPCIONES = 30;

const MATERIA_FCC = '[Materia].[Facultad, carrera y ciclo]';
const MATERIA_NIVEL = '[Materia].[Nivel y materia]';
const GRUPO = '[Grupo].[Grupo]';
const DOCENTE = '[Docente].[Docente]';
const PROGRAMA = '[Programa].[Facultad y carrera]';

const INSCRIPCIONES = 'Inscripciones en materias';
const REPROBADAS = 'Materias reprobadas';
const ESTUDIANTES_REPROBADOS = 'Estudiantes reprobados';
const TASA = 'Tasa de reprobación';
const REPROBADAS_ANTERIOR = 'Reprobadas mismo periodo gestión anterior';
const VARIACION = 'Variación de reprobadas';
const VARIACION_TASA = 'Variación de tasa de reprobación (puntos)';
const PARALELOS = 'Paralelos';

interface PresetDefinition extends OlapPresetInfo {
  hierarchies: string[];
  measures: string[];
}

const DEFINITIONS: PresetDefinition[] = [
  {
    id: 'reprobados-por-gestion',
    title: 'Reprobados por gestión, facultad, carrera y materia',
    description:
      'Gestión por facultad; haz clic en una facultad para bajar a carrera, ciclo y materia.',
    hierarchies: [TIME_HIERARCHY, MATERIA_FCC],
    measures: [REPROBADAS, ESTUDIANTES_REPROBADOS, INSCRIPCIONES],
  },
  {
    id: 'evolucion-tasa-reprobacion',
    title: 'Evolución de la tasa de reprobación',
    description: 'Tasa de reprobación por gestión.',
    hierarchies: [TIME_HIERARCHY],
    measures: [TASA, REPROBADAS, INSCRIPCIONES],
  },
  {
    id: 'materias-mayor-tasa',
    title: 'Materias con mayor tasa de reprobación',
    description: 'Materias ordenadas por tasa de reprobación, con un mínimo de inscripciones.',
    hierarchies: [MATERIA_NIVEL],
    measures: [TASA, INSCRIPCIONES, REPROBADAS],
  },
  {
    id: 'materia-por-grupo',
    title: 'Una materia por grupo',
    description: 'Elige una materia y compara sus grupos.',
    hierarchies: [GRUPO, MATERIA_NIVEL],
    measures: [INSCRIPCIONES, REPROBADAS, TASA],
  },
  {
    id: 'variacion-gestion-anterior',
    title: 'Variación frente a la misma gestión anterior',
    description: 'Reprobadas y tasa de cada gestión frente a la gestión anterior.',
    hierarchies: [TIME_HIERARCHY],
    measures: [REPROBADAS, REPROBADAS_ANTERIOR, VARIACION, VARIACION_TASA],
  },
  {
    id: 'reprobacion-docente-carrera-materia',
    title: 'Reprobación por docente, carrera y materia',
    description:
      'Qué docente concentra más reprobados, en qué carrera de los estudiantes y en qué materia. Siempre con inscripciones y paralelos; las celdas con menos de 5 estudiantes se ocultan.',
    hierarchies: [DOCENTE, PROGRAMA, MATERIA_NIVEL],
    measures: [REPROBADAS, TASA, INSCRIPCIONES, PARALELOS],
  },
];

function findHierarchy(metadata: OlapPresetMetadata, uniqueName: string) {
  for (const dimension of metadata.dimensions) {
    const hierarchy = dimension.hierarchies.find((item) => item.uniqueName === uniqueName);
    if (hierarchy) {
      const levels = (hierarchy.levels ?? []).filter((level) => level.name !== '(All)');
      return { dimension, hierarchy, levels };
    }
  }
  return null;
}

/** Why a preset cannot run on this cube, or null when everything it needs exists. */
function missingReason(definition: PresetDefinition, metadata: OlapPresetMetadata): string | null {
  const missingHierarchy = definition.hierarchies.find((name) => !findHierarchy(metadata, name));
  if (missingHierarchy) return `El cubo no tiene la jerarquía ${missingHierarchy}.`;
  const missingMeasure = definition.measures.find(
    (name) => !metadata.measures.some((measure) => measure.name === name),
  );
  if (missingMeasure) return `El cubo no tiene la medida «${missingMeasure}».`;
  return null;
}

/** All presets with their availability. Every role sees every preset (scope is server-side). */
export function listPresets(
  metadata: OlapPresetMetadata,
  _role?: OlapPresetRole,
): (OlapPresetInfo & { disabledReason: string | null })[] {
  return DEFINITIONS.map(({ id, title, description, ...rest }) => ({
    id,
    title,
    description,
    disabledReason: missingReason({ id, title, description, ...rest }, metadata),
  }));
}

function hierarchyFor(
  metadata: OlapPresetMetadata,
  uniqueName: string,
  levelNames: string[],
): ThinHierarchy {
  const found = findHierarchy(metadata, uniqueName);
  if (!found) throw new Error(`Missing hierarchy ${uniqueName}`);
  const levels: ThinHierarchy['levels'] = {};
  for (const name of levelNames) levels[name] = { name };
  return {
    name: found.hierarchy.uniqueName,
    caption: found.hierarchy.caption || found.hierarchy.name,
    dimension: found.dimension.name,
    levels,
    cmembers: {},
  };
}

/** Builds the ThinQuery of a preset on the given cube, or explains why it is disabled. */
export function buildPreset(
  id: OlapPresetId,
  cube: SaikuCube,
  metadata: OlapPresetMetadata,
  _role?: OlapPresetRole,
  options: OlapPresetOptions = {},
): OlapPresetResult {
  const definition = DEFINITIONS.find((item) => item.id === id);
  if (!definition) return { ok: false, reason: 'Plantilla desconocida.' };
  const reason = missingReason(definition, metadata);
  if (reason) return { ok: false, reason };

  const query = newQuery(cube);
  const model = query.queryModel;
  if (!model) return { ok: false, reason: 'No se pudo crear la consulta.' };
  model.details.measures = definition.measures.map((name) => {
    const measure = metadata.measures.find((item) => item.name === name) as SaikuMeasure;
    return {
      name: measure.name,
      uniqueName: measure.uniqueName,
      caption: measure.caption || measure.name,
      type: 'EXACT' as const,
    };
  });
  const rows = model.axes.ROWS.hierarchies;
  const measureUniqueName = (name: string) =>
    (metadata.measures.find((item) => item.name === name) as SaikuMeasure).uniqueName;

  switch (id) {
    case 'reprobados-por-gestion':
      rows.push(
        hierarchyFor(metadata, TIME_HIERARCHY, ['Gestión']),
        hierarchyFor(metadata, MATERIA_FCC, ['Facultad']),
      );
      return { ok: true, query };
    case 'evolucion-tasa-reprobacion':
    case 'variacion-gestion-anterior':
      // ParallelPeriod measures need Gestión on an axis (a range on FILTER blanks them).
      rows.push(hierarchyFor(metadata, TIME_HIERARCHY, ['Gestión']));
      return { ok: true, query };
    case 'materias-mayor-tasa': {
      rows.push(hierarchyFor(metadata, MATERIA_NIVEL, ['Materia']));
      model.axes.ROWS.sortOrder = 'BDESC';
      model.axes.ROWS.sortEvaluationLiteral = measureUniqueName(TASA);
      return {
        ok: true,
        query,
        minFilter: {
          measure: INSCRIPCIONES,
          min: options.minInscripciones ?? DEFAULT_MIN_INSCRIPCIONES,
        },
      };
    }
    case 'reprobacion-docente-carrera-materia':
      // Materia uses "Nivel y materia": its Materia level is flat and unique per materia, like presets 3 and 4.
      // Carrera is the student's career (Programa), the same one the server scope filters by.
      // The Gestión/Periodo time bar adds its FILTER on top (applyTimeSelection), like the other presets.
      rows.push(
        hierarchyFor(metadata, DOCENTE, ['Docente']),
        hierarchyFor(metadata, PROGRAMA, ['Carrera']),
        hierarchyFor(metadata, MATERIA_NIVEL, ['Materia']),
      );
      model.axes.ROWS.sortOrder = 'BDESC';
      model.axes.ROWS.sortEvaluationLiteral = measureUniqueName(REPROBADAS);
      return { ok: true, query };
    case 'materia-por-grupo': {
      rows.push(hierarchyFor(metadata, GRUPO, ['Grupo']));
      const materia = findHierarchy(metadata, MATERIA_NIVEL);
      const level = materia?.levels.find((item) => item.name === 'Materia');
      if (!materia || !level) return { ok: false, reason: 'El cubo no tiene el nivel Materia.' };
      return {
        ok: true,
        query,
        pickMember: {
          dimensionUniqueName: materia.dimension.uniqueName,
          hierarchyUniqueName: materia.hierarchy.uniqueName,
          levelUniqueName: level.uniqueName,
          caption: 'Materia',
        },
      };
    }
  }
}

/**
 * Hides the data rows whose `measure` is below `min` (or masked/non-numeric). Header rows are
 * kept. Returns the same result when the measure column cannot be found.
 */
export function applyMinFilter(
  result: QueryResult | null,
  measure: string,
  min: number,
): QueryResult | null {
  if (!result?.cellset?.length || !(min > 0)) return result;
  const isData = (row: QueryResult['cellset'][number]) =>
    row.some((cell) => cell.type === 'DATA_CELL');
  const header = result.cellset.find((row) => !isData(row) && row.some((c) => c.type === 'COLUMN_HEADER'));
  const column = header?.findIndex((cell) => cell.type === 'COLUMN_HEADER' && cell.value === measure);
  if (column === undefined || column < 0) return result;
  const cellset = result.cellset.filter((row) => {
    if (!isData(row)) return true;
    const cell = row[column];
    const raw = cell?.properties?.raw ?? cell?.value ?? '';
    const value = Number(String(raw).replace(/[^0-9.-]/g, ''));
    return raw !== '' && Number.isFinite(value) && value >= min;
  });
  return { ...result, cellset, height: cellset.length };
}
