// Test-only: metadata shaped like the real "Rendimiento académico" cube
// (infra/olap/schemas/uatf-rendimiento-academico.xml, verified against a live olap-service).
// Excluded from the library build in tsconfig.lib.json.
import type { SaikuDimension, SaikuMeasure } from '@dss-monorepo/olap-models';

function hierarchy(dimension: string, name: string, levels: string[]) {
  const uniqueName = `[${dimension}].[${name}]`;
  return {
    name,
    uniqueName,
    caption: name,
    levels: ['(All)', ...levels].map((level) => ({
      name: level,
      uniqueName: `${uniqueName}.[${level}]`,
      caption: level,
    })),
  };
}

export const CUBE_UNIQUE_NAME = '[uatf-dw].[UATF_DW].[UATF_DW].[Rendimiento académico]';

export const CUBE = {
  uniqueName: CUBE_UNIQUE_NAME,
  name: 'Rendimiento académico',
  caption: 'Rendimiento académico',
  connection: 'uatf-dw',
  catalog: 'UATF_DW',
  schema: 'UATF_DW',
};

export const MEASURE_NAMES = [
  'Inscripciones en materias',
  'Materias reprobadas',
  'Estudiantes reprobados',
  'Tasa de reprobación',
  'Reprobadas mismo periodo gestión anterior',
  'Variación de reprobadas',
  'Variación de tasa de reprobación (puntos)',
  'Paralelos',
];

export function realMeasures(names: string[] = MEASURE_NAMES): SaikuMeasure[] {
  return names.map((name) => ({
    name,
    uniqueName: `[Measures].[${name}]`,
    caption: name,
  })) as unknown as SaikuMeasure[];
}

export function realDimensions(): SaikuDimension[] {
  const dimension = (name: string, hierarchies: ReturnType<typeof hierarchy>[]) => ({
    name,
    uniqueName: `[${name}]`,
    caption: name,
    hierarchies,
  });
  return [
    dimension('Periodo', [hierarchy('Periodo', 'Gestión y periodo', ['Gestión', 'Periodo'])]),
    dimension('Programa', [hierarchy('Programa', 'Facultad y carrera', ['Facultad', 'Carrera'])]),
    dimension('Materia', [
      hierarchy('Materia', 'Facultad, carrera y ciclo', ['Facultad', 'Carrera que dicta', 'Ciclo', 'Materia']),
      hierarchy('Materia', 'Nivel y materia', ['Nivel', 'Materia']),
    ]),
    dimension('Grupo', [hierarchy('Grupo', 'Grupo', ['Grupo'])]),
    dimension('Docente', [hierarchy('Docente', 'Docente', ['Docente'])]),
  ] as unknown as SaikuDimension[];
}

export function realMetadata(measureNames?: string[]) {
  return { dimensions: realDimensions(), measures: realMeasures(measureNames) };
}
