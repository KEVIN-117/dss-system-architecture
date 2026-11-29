import { describe, expect, it } from 'vitest';
import type { SaikuDimension, ThinQuery } from '@dss-monorepo/olap-models';
import { applyMemberSelection, getLevelSelection } from './olap-query-model';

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
