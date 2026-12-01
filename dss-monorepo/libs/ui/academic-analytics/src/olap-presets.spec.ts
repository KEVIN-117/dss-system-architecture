import { describe, expect, it } from 'vitest';
import type { QueryResult, SaikuCube } from '@dss-monorepo/olap-models';
import {
  DEFAULT_MIN_INSCRIPCIONES,
  applyMinFilter,
  buildPreset,
  listPresets,
  type OlapPresetId,
} from './olap-presets';
import { CUBE, MEASURE_NAMES, realMetadata } from './olap-test-fixtures';

const IDS: OlapPresetId[] = [
  'reprobados-por-gestion',
  'evolucion-tasa-reprobacion',
  'materias-mayor-tasa',
  'materia-por-grupo',
  'variacion-gestion-anterior',
  'reprobacion-docente-carrera-materia',
];
const cube = CUBE as unknown as SaikuCube;

function rowHierarchies(id: OlapPresetId) {
  const built = buildPreset(id, cube, realMetadata(), 'decano');
  if (!built.ok) throw new Error(built.reason);
  return { built, rows: built.query.queryModel?.axes.ROWS.hierarchies ?? [] };
}

describe('olap presets', () => {
  it('lists the six presets for every role, all enabled on the real cube', () => {
    for (const role of ['rector', 'decano', 'director', undefined] as const) {
      const presets = listPresets(realMetadata(), role);
      expect(presets.map((p) => p.id)).toEqual(IDS);
      expect(presets.every((p) => p.disabledReason === null)).toBe(true);
    }
  });

  it('builds Reprobados por gestión, facultad, carrera y materia with a drillable Materia hierarchy', () => {
    const { rows, built } = rowHierarchies('reprobados-por-gestion');
    expect(rows.map((h) => h.name)).toEqual([
      '[Periodo].[Gestión y periodo]',
      '[Materia].[Facultad, carrera y ciclo]',
    ]);
    expect(Object.keys(rows[0].levels)).toEqual(['Gestión']);
    expect(Object.keys(rows[1].levels)).toEqual(['Facultad']);
    expect(built.query.queryModel?.details.measures.map((m) => m.name)).toContain('Materias reprobadas');
  });

  it('builds Evolución de la tasa de reprobación by Gestión', () => {
    const { rows, built } = rowHierarchies('evolucion-tasa-reprobacion');
    expect(rows.map((h) => h.name)).toEqual(['[Periodo].[Gestión y periodo]']);
    expect(built.query.queryModel?.details.measures[0].uniqueName).toBe('[Measures].[Tasa de reprobación]');
  });

  it('builds Materias con mayor tasa sorted BDESC with a default minimum of inscripciones', () => {
    const { rows, built } = rowHierarchies('materias-mayor-tasa');
    expect(rows.map((h) => h.name)).toEqual(['[Materia].[Nivel y materia]']);
    const axis = built.query.queryModel?.axes.ROWS;
    expect(axis?.sortOrder).toBe('BDESC');
    expect(axis?.sortEvaluationLiteral).toBe('[Measures].[Tasa de reprobación]');
    expect(built.ok && built.minFilter).toEqual({
      measure: 'Inscripciones en materias',
      min: DEFAULT_MIN_INSCRIPCIONES,
    });
    const custom = buildPreset('materias-mayor-tasa', cube, realMetadata(), 'rector', { minInscripciones: 50 });
    expect(custom.ok && custom.minFilter?.min).toBe(50);
  });

  it('builds Una materia por grupo with Grupo on ROWS and asks for the materia', () => {
    const { rows, built } = rowHierarchies('materia-por-grupo');
    expect(rows.map((h) => h.name)).toEqual(['[Grupo].[Grupo]']);
    expect(built.ok && built.pickMember).toEqual({
      dimensionUniqueName: '[Materia]',
      hierarchyUniqueName: '[Materia].[Nivel y materia]',
      levelUniqueName: '[Materia].[Nivel y materia].[Materia]',
      caption: 'Materia',
    });
  });

  it('builds Variación frente a la misma gestión anterior with Gestión on ROWS and the variation measures', () => {
    const { rows, built } = rowHierarchies('variacion-gestion-anterior');
    expect(rows.map((h) => h.name)).toEqual(['[Periodo].[Gestión y periodo]']);
    expect(built.query.queryModel?.axes.FILTER.hierarchies).toEqual([]);
    expect(built.query.queryModel?.details.measures.map((m) => m.name)).toEqual([
      'Materias reprobadas',
      'Reprobadas mismo periodo gestión anterior',
      'Variación de reprobadas',
      'Variación de tasa de reprobación (puntos)',
    ]);
  });

  it('builds Reprobación por docente, carrera y materia with the four measures sorted by reprobadas', () => {
    const { rows, built } = rowHierarchies('reprobacion-docente-carrera-materia');
    expect(rows.map((h) => h.name)).toEqual([
      '[Docente].[Docente]',
      '[Programa].[Facultad y carrera]',
      '[Materia].[Nivel y materia]',
    ]);
    expect(rows.map((h) => Object.keys(h.levels))).toEqual([['Docente'], ['Carrera'], ['Materia']]);
    const model = built.query.queryModel;
    expect(model?.details.measures.map((m) => m.name)).toEqual([
      'Materias reprobadas',
      'Tasa de reprobación',
      'Inscripciones en materias',
      'Paralelos',
    ]);
    expect(model?.axes.ROWS.sortOrder).toBe('BDESC');
    expect(model?.axes.ROWS.sortEvaluationLiteral).toBe('[Measures].[Materias reprobadas]');
    expect(model?.axes.FILTER.hierarchies).toEqual([]);
    expect(built.ok && built.minFilter).toBeUndefined();
  });

  it('never uses the privacy measure or the hidden scope dimensions', () => {
    for (const id of IDS) {
      const text = JSON.stringify(rowHierarchies(id).built.query.queryModel);
      expect(text).not.toContain('Conteo de privacidad');
      expect(text).not.toContain('Ámbito');
    }
  });

  it('disables a preset with a reason when the cube lacks a hierarchy or a measure', () => {
    const noGrupo = realMetadata();
    noGrupo.dimensions = noGrupo.dimensions.filter((d) => d.name !== 'Grupo');
    const withoutGrupo = listPresets(noGrupo);
    expect(withoutGrupo.find((p) => p.id === 'materia-por-grupo')?.disabledReason).toContain('[Grupo].[Grupo]');
    expect(withoutGrupo.find((p) => p.id === 'evolucion-tasa-reprobacion')?.disabledReason).toBeNull();
    const built = buildPreset('materia-por-grupo', cube, noGrupo);
    expect(built.ok).toBe(false);

    const noParalelos = listPresets(realMetadata(MEASURE_NAMES.filter((m) => m !== 'Paralelos')));
    expect(noParalelos.find((p) => p.id === 'reprobacion-docente-carrera-materia')?.disabledReason).toContain('Paralelos');
    const noDocente = realMetadata();
    noDocente.dimensions = noDocente.dimensions.filter((d) => d.name !== 'Docente');
    expect(buildPreset('reprobacion-docente-carrera-materia', cube, noDocente).ok).toBe(false);
    expect(listPresets(noDocente).find((p) => p.id === 'reprobacion-docente-carrera-materia')?.disabledReason).toContain('[Docente].[Docente]');

    const noVariation = realMetadata(MEASURE_NAMES.filter((m) => !m.startsWith('Variación')));
    const reasons = listPresets(noVariation);
    expect(reasons.find((p) => p.id === 'variacion-gestion-anterior')?.disabledReason).toContain('Variación de reprobadas');
    expect(reasons.find((p) => p.id === 'reprobados-por-gestion')?.disabledReason).toBeNull();
  });
});

describe('applyMinFilter', () => {
  const header = [
    { value: 'Materia', type: 'ROW_HEADER_HEADER' },
    { value: 'Tasa de reprobación', type: 'COLUMN_HEADER' },
    { value: 'Inscripciones en materias', type: 'COLUMN_HEADER' },
  ];
  const row = (name: string, rate: string, n: string, raw: string | undefined = n) => [
    { value: name, type: 'ROW_HEADER', properties: { uniquename: name } },
    { value: rate, type: 'DATA_CELL', properties: { raw: rate } },
    { value: n, type: 'DATA_CELL', properties: raw === undefined ? {} : { raw } },
  ];
  const result = {
    cellset: [header, row('A', '80', '35'), row('B', '70', '12'), row('C', '60', '30'), row('D', '50', '—', '')],
    height: 5,
  } as unknown as QueryResult;

  it('keeps the header rows and the rows at or above the minimum, dropping masked ones', () => {
    const filtered = applyMinFilter(result, 'Inscripciones en materias', 30);
    expect(filtered?.cellset.map((r) => r[0].value)).toEqual(['Materia', 'A', 'C']);
    expect(filtered?.height).toBe(3);
  });

  it('returns the result untouched when the measure column or the minimum is missing', () => {
    expect(applyMinFilter(result, 'Otra medida', 30)).toBe(result);
    expect(applyMinFilter(result, 'Inscripciones en materias', 0)).toBe(result);
    expect(applyMinFilter(null, 'Inscripciones en materias', 30)).toBeNull();
  });
});
