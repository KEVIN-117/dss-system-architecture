import { describe, expect, it } from 'vitest';
import type { SaikuDimension, ThinQuery } from '@dss-monorepo/olap-models';
import {
  TIME_HIERARCHY,
  applyMemberSelection,
  applyTimeSelection,
  buildTopBottomFilter,
  clearTimeSelection,
  drillAcross,
  drillDownMember,
  drillUp,
  findLevelName,
  getDrillAction,
  getLevelSelection,
  hasTimeHierarchy,
  parseTopBottomExpression,
} from './olap-query-model';
import { realMetadata } from './olap-test-fixtures';

const target = {
  dimensionUniqueName: '[Programa]',
  hierarchyUniqueName: '[Programa]',
  levelUniqueName: '[Programa].[Carrera]',
};

const metadata = {
  dimensions: [
    {
      name: 'Programa',
      uniqueName: '[Programa]',
      caption: 'Programa',
      hierarchies: [
        {
          name: 'Programa',
          uniqueName: '[Programa]',
          caption: 'Programa',
          levels: [
            { name: 'Carrera', uniqueName: '[Programa].[Carrera]', caption: 'Carrera' },
          ],
        },
      ],
    },
  ] as unknown as SaikuDimension[],
};

function emptyAxis(location: string) {
  return {
    location,
    mdx: null,
    filters: [],
    sortOrder: null,
    sortEvaluationLiteral: null,
    hierarchizeMode: null,
    hierarchies: [],
    nonEmpty: true,
  };
}

function baseQuery(): ThinQuery {
  return {
    name: 'q',
    cube: { uniqueName: 'c' },
    queryType: 'OLAP',
    type: 'QUERYMODEL',
    queryModel: {
      axes: {
        FILTER: emptyAxis('FILTER'),
        COLUMNS: emptyAxis('COLUMNS'),
        ROWS: emptyAxis('ROWS'),
        PAGES: emptyAxis('PAGES'),
      },
      details: { axis: 'COLUMNS', location: 'TOP', measures: [] },
    },
  } as unknown as ThinQuery;
}

const members = [{ uniqueName: '[Programa].[Carrera].[SIS]', name: 'SIS', caption: 'Sistemas' }];

describe('applyMemberSelection', () => {
  it('adds a hierarchy that is on no axis to FILTER keyed by level name', () => {
    const next = applyMemberSelection(baseQuery(), metadata, target, members, 'INCLUSION');
    const filter = next?.queryModel?.axes.FILTER.hierarchies ?? [];
    expect(filter).toHaveLength(1);
    expect(filter[0].name).toBe('[Programa]');
    expect(filter[0].dimension).toBe('Programa');
    expect(filter[0].cmembers).toEqual({});
    expect(Object.keys(filter[0].levels)).toEqual(['Carrera']);
    expect(filter[0].levels['Carrera'].selection).toEqual({ type: 'INCLUSION', members });
  });

  it('sets the selection under level.name (not uniqueName) for hierarchies on an axis', () => {
    const query = baseQuery();
    query.queryModel!.axes.ROWS.hierarchies.push({
      name: '[Programa]',
      caption: 'Programa',
      dimension: 'Programa',
      levels: { Carrera: { name: 'Carrera' } },
      cmembers: {},
    });
    const next = applyMemberSelection(query, metadata, target, members, 'EXCLUSION');
    const h = next!.queryModel!.axes.ROWS.hierarchies[0];
    expect(h.levels['Carrera'].selection).toEqual({ type: 'EXCLUSION', members });
    expect(h.levels['[Programa].[Carrera]']).toBeUndefined();
    expect(next!.queryModel!.axes.FILTER.hierarchies).toHaveLength(0);
    expect(query.queryModel!.axes.ROWS.hierarchies[0].levels['Carrera'].selection).toBeUndefined();
  });

  it('falls back to the first level and reads the selection back', () => {
    const { levelUniqueName: _omit, ...noLevel } = target;
    void _omit;
    const next = applyMemberSelection(baseQuery(), metadata, noLevel, members, 'INCLUSION')!;
    expect(getLevelSelection(next, metadata, target)).toEqual({
      type: 'INCLUSION',
      uniqueNames: ['[Programa].[Carrera].[SIS]'],
    });
    expect(getLevelSelection(baseQuery(), metadata, target)).toBeNull();
  });
});

const real = realMetadata();
const FCC = '[Materia].[Facultad, carrera y ciclo]';
const fac = { uniqueName: `${FCC}.[Facultad de Tecnología]`, caption: 'Facultad de Tecnología' };

function drillQuery(levels: Record<string, { name: string }> = { Facultad: { name: 'Facultad' } }) {
  const query = baseQuery();
  query.queryModel!.axes.ROWS.hierarchies.push({
    name: FCC,
    caption: 'Facultad, carrera y ciclo',
    dimension: 'Materia',
    levels,
    cmembers: {},
  } as never);
  return query;
}

describe('drill helpers', () => {
  it('drills a member down: keeps the parent level with INCLUSION and adds the child level', () => {
    const query = drillQuery();
    const next = drillDownMember(query, real, FCC, fac, 'Facultad')!;
    const h = next.queryModel!.axes.ROWS.hierarchies[0];
    expect(Object.keys(h.levels)).toEqual(['Facultad', 'Carrera que dicta']);
    expect(h.levels['Facultad'].selection).toEqual({ type: 'INCLUSION', members: [fac] });
    expect(h.levels['Carrera que dicta'].selection).toBeUndefined();
    expect(query.queryModel!.axes.ROWS.hierarchies[0].levels['Carrera que dicta']).toBeUndefined();
  });

  it('reaches Materia through Facultad > Carrera > Ciclo, one level at a time', () => {
    let query = drillQuery();
    for (const [member, level] of [
      [`${FCC}.[Facultad de Tecnología]`, 'Facultad'],
      [`${FCC}.[Facultad de Tecnología].[Ingeniería Informática]`, 'Carrera que dicta'],
      [`${FCC}.[Facultad de Tecnología].[Ingeniería Informática].[Sin ciclo]`, 'Ciclo'],
    ]) {
      query = drillDownMember(query, real, FCC, { uniqueName: member }, level)!;
    }
    expect(Object.keys(query.queryModel!.axes.ROWS.hierarchies[0].levels)).toEqual([
      'Facultad',
      'Carrera que dicta',
      'Ciclo',
      'Materia',
    ]);
  });

  it('does not drill the deepest level or a hierarchy that is not on ROWS/COLUMNS', () => {
    const deepest = drillQuery({ Materia: { name: 'Materia' } });
    expect(drillDownMember(deepest, real, FCC, fac, 'Materia')).toBeNull();
    expect(drillDownMember(baseQuery(), real, FCC, fac, 'Facultad')).toBeNull();
  });

  it('collapses: removes the deeper levels and the member selection', () => {
    const drilled = drillDownMember(drillQuery(), real, FCC, fac, 'Facultad')!;
    const collapsed = drillUp(drilled, real, FCC, 'Facultad')!;
    const h = collapsed.queryModel!.axes.ROWS.hierarchies[0];
    expect(Object.keys(h.levels)).toEqual(['Facultad']);
    expect(h.levels['Facultad'].selection).toBeUndefined();
  });

  it('decides expand / collapse / across / none from the clicked cell', () => {
    const cell = (level: string) => ({
      uniqueName: `${FCC}.[X]`,
      hierarchy: FCC,
      level: `${FCC}.[${level}]`,
    });
    expect(getDrillAction(drillQuery(), real, cell('Facultad'))).toEqual({
      kind: 'expand',
      nextLevel: 'Carrera que dicta',
    });
    const drilled = drillDownMember(drillQuery(), real, FCC, fac, 'Facultad');
    expect(getDrillAction(drilled, real, cell('Facultad'))).toEqual({ kind: 'collapse' });
    const deep = drillQuery({ Materia: { name: 'Materia' } });
    expect(getDrillAction(deep, real, cell('Materia'))).toEqual({
      kind: 'across',
      hierarchyUniqueName: '[Grupo].[Grupo]',
      caption: 'Grupo',
    });
    expect(getDrillAction(deep, real, cell('Ciclo'))).toEqual({ kind: 'collapse' });
    expect(getDrillAction(drillQuery({ Facultad: { name: 'Facultad' } }), real, { ...cell('Facultad'), hierarchy: '[Otra].[Jerarquia]' })).toEqual({ kind: 'none' });
    expect(getDrillAction(baseQuery(), real, cell('Facultad'))).toEqual({ kind: 'none' });
    expect(findLevelName(real, FCC, `${FCC}.[Ciclo]`)).toBe('Ciclo');
  });

  it('drills across: the materia goes to FILTER and Grupo replaces the hierarchy on ROWS', () => {
    const query = drillQuery({ Facultad: { name: 'Facultad' }, Materia: { name: 'Materia' } });
    const materia = { uniqueName: `${FCC}.[Facultad de Tecnología].[INF999]`, caption: 'INF999' };
    const next = drillAcross(
      query,
      real,
      { hierarchyUniqueName: FCC, levelName: 'Materia', member: materia },
      '[Grupo].[Grupo]',
    )!;
    const axes = next.queryModel!.axes;
    expect(axes.ROWS.hierarchies.map((h) => h.name)).toEqual(['[Grupo].[Grupo]']);
    expect(Object.keys(axes.ROWS.hierarchies[0].levels)).toEqual(['Grupo']);
    expect(axes.FILTER.hierarchies).toHaveLength(1);
    expect(axes.FILTER.hierarchies[0].name).toBe(FCC);
    expect(Object.keys(axes.FILTER.hierarchies[0].levels)).toEqual(['Materia']);
    expect(axes.FILTER.hierarchies[0].levels['Materia'].selection).toEqual({
      type: 'INCLUSION',
      members: [materia],
    });
  });
});

describe('time selection', () => {
  const g = (year: number) => ({
    uniqueName: `${TIME_HIERARCHY}.[${year}]`,
    name: String(year),
    caption: String(year),
  });
  const time = { gestiones: [g(2024), g(2025)], periodos: [] };

  it('detects the Gestión y periodo hierarchy', () => {
    expect(hasTimeHierarchy(real)).toBe(true);
    expect(hasTimeHierarchy({ dimensions: [] })).toBe(false);
  });

  it('writes to FILTER when the Periodo hierarchy is on no axis', () => {
    const next = applyTimeSelection(baseQuery(), real, time);
    const filter = next.queryModel!.axes.FILTER.hierarchies;
    expect(filter.map((h) => h.name)).toEqual([TIME_HIERARCHY]);
    expect(filter[0].levels['Gestión'].selection).toEqual({ type: 'INCLUSION', members: time.gestiones });
  });

  it('writes to ROWS when the hierarchy is already there, and nothing to FILTER', () => {
    const query = baseQuery();
    query.queryModel!.axes.ROWS.hierarchies.push({
      name: TIME_HIERARCHY,
      caption: 'Gestión y periodo',
      dimension: 'Periodo',
      levels: { Gestión: { name: 'Gestión' } },
      cmembers: {},
    } as never);
    const next = applyTimeSelection(query, real, time);
    expect(next.queryModel!.axes.FILTER.hierarchies).toEqual([]);
    expect(next.queryModel!.axes.ROWS.hierarchies[0].levels['Gestión'].selection?.members).toEqual(time.gestiones);
  });

  it('is a no-op for an empty selection and clearTimeSelection removes it', () => {
    const empty = applyTimeSelection(baseQuery(), real, { gestiones: [], periodos: [] });
    expect(empty.queryModel!.axes.FILTER.hierarchies).toEqual([]);
    const applied = applyTimeSelection(baseQuery(), real, time);
    expect(clearTimeSelection(applied).queryModel!.axes.FILTER.hierarchies).toEqual([]);
  });
});

describe('Top/Bottom N helpers', () => {
  it('parses the modal expression', () => {
    expect(parseTopBottomExpression('5, [Measures].[Tasa de reprobación]')).toEqual({
      count: 5,
      measure: '[Measures].[Tasa de reprobación]',
    });
    expect(parseTopBottomExpression('0, [Measures].[X]')).toBeNull();
    expect(parseTopBottomExpression('x')).toBeNull();
  });

  it('uses the BFF contract for portal users and the native Saiku filter for administrators', () => {
    expect(buildTopBottomFilter('TopCount', 5, '[Measures].[X]', false)).toEqual({
      filterType: 'TopCount',
      count: 5,
      measure: '[Measures].[X]',
    });
    expect(buildTopBottomFilter('BottomCount', 3, '[Measures].[X]', true)).toEqual({
      flavour: 'N',
      operator: null,
      function: 'BottomCount',
      expressions: ['3', '[Measures].[X]'],
    });
  });
});
