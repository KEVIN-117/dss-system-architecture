import { describe, expect, it } from 'vitest';
import { deserializeQueryFromHash } from '@dss-monorepo/olap-data-access';
import { CUBE } from '../olap-test-fixtures';
import { isRestorableQuery } from '../olap-query-workspace';
import { OLAP_WORKSPACE_PATH, buildExploreQuery, exploreHref } from './olap-bridge';
import { CAREER_AXIS, MATERIA_AXIS, type Member } from './rendimiento-data';

const cube = {
  connectionName: CUBE.connection,
  catalog: CUBE.catalog,
  schema: CUBE.schema,
  cubeName: CUBE.name,
};
const gestion: Member = { name: '2024', caption: '2024', uniqueName: '[Periodo].[Gestión y periodo].[2024]' };
const periodo: Member = { name: 'Periodo 1', caption: 'Periodo 1', uniqueName: '[Periodo].[Gestión y periodo].[2024].[Periodo 1]' };
const measures = ['Inscripciones en materias', 'Materias aprobadas', 'Materias reprobadas', 'Porcentaje de materias aprobadas'];

function decode(href: string) {
  expect(href.startsWith(`${OLAP_WORKSPACE_PATH}?q=`)).toBe(true);
  const decoded = deserializeQueryFromHash(href.slice(href.indexOf('=') + 1));
  if (!decoded) throw new Error('q does not decode');
  return decoded;
}

describe('explore in the OLAP workspace (OLAP-107)', () => {
  const input = {
    cube,
    measures,
    rows: [CAREER_AXIS, MATERIA_AXIS],
    rankBy: 'Porcentaje de materias aprobadas',
    rankDirection: 'ASC' as const,
    gestion,
    periodo,
  };

  it('round-trips through the ?q= token and is restorable by the workspace', () => {
    const { query, view } = decode(exploreHref(input));
    expect(view).toEqual({ viewMode: 'table' });
    expect(isRestorableQuery(query)).toBe(true);
    expect(query.cube).toMatchObject({ uniqueName: CUBE.uniqueName, name: 'Rendimiento académico' });
    expect(query.type).toBe('QUERYMODEL');
  });

  it('carries the measures, the breakdown on ROWS and gestión plus periodo on FILTER as INCLUSION', () => {
    const model = decode(exploreHref(input)).query.queryModel;
    expect(model?.details.measures.map((m) => m.uniqueName)).toEqual(measures.map((m) => `[Measures].[${m}]`));
    expect(model?.axes.ROWS.hierarchies.map((h) => [h.name, Object.keys(h.levels)])).toEqual([
      ['[Programa].[Facultad y carrera]', ['Carrera']],
      ['[Materia].[Nivel y materia]', ['Materia']],
    ]);
    expect(model?.axes.ROWS.sortOrder).toBe('BASC'); // subject ranking: worst first
    expect(model?.axes.ROWS.sortEvaluationLiteral).toBe('[Measures].[Porcentaje de materias aprobadas]');
    const [time] = model?.axes.FILTER.hierarchies ?? [];
    expect(time.name).toBe('[Periodo].[Gestión y periodo]');
    expect(time.levels.Gestión.selection).toEqual({ type: 'INCLUSION', members: [gestion] });
    expect(time.levels.Periodo.selection).toEqual({ type: 'INCLUSION', members: [periodo] });
  });

  it('filters only by gestión when no periodo is chosen, using the member uniqueName it was given', () => {
    const model = buildExploreQuery({ ...input, periodo: undefined, rows: [MATERIA_AXIS] }).queryModel;
    const [time] = model?.axes.FILTER.hierarchies ?? [];
    expect(Object.keys(time.levels)).toEqual(['Gestión']);
    expect(JSON.stringify(time)).toContain(gestion.uniqueName);
  });

  it('never carries the privacy measure or the scope dimensions', () => {
    const text = JSON.stringify(buildExploreQuery(input));
    expect(text).not.toContain('Conteo de privacidad');
    expect(text).not.toContain('Ámbito');
  });

  it('ranks descending by default', () => {
    const model = decode(exploreHref({ ...input, rankDirection: undefined })).query.queryModel;
    expect(model?.axes.ROWS.sortOrder).toBe('BDESC');
  });
});
