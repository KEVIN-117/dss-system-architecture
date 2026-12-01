import { newQuery, serializeQueryToHash } from '@dss-monorepo/olap-data-access';
import type { SaikuCube, ThinHierarchy, ThinQuery } from '@dss-monorepo/olap-models';
import type { Axis, Member } from './rendimiento-data';

/** Route of the OLAP workspace in the portals. */
export const OLAP_WORKSPACE_PATH = '/analisis-olap';

const TIME = { dimension: 'Periodo', hierarchy: 'Gestión y periodo' } as const;

export interface ExploreCube {
  connectionName: string;
  catalog: string;
  schema: string;
  cubeName: string;
}

export interface ExploreInput {
  cube: ExploreCube;
  /** Measure names, in the order the report shows them. */
  measures: string[];
  /** The report's current breakdown, outermost level first. */
  rows: Axis[];
  /** Measure the rows are ranked by, like the report. */
  rankBy?: string;
  /** Ranking direction; the subject ranking is worst first (ASC). Default DESC. */
  rankDirection?: 'ASC' | 'DESC';
  /** Members the panel already loaded: real uniqueNames, never rebuilt from labels. */
  gestion?: Member;
  periodo?: Member;
}

function hierarchyOf(axis: Axis, levels: ThinHierarchy['levels']): ThinHierarchy {
  return {
    name: `[${axis.dimension}].[${axis.hierarchy}]`,
    caption: axis.hierarchy,
    dimension: axis.dimension,
    levels,
    cmembers: {},
  };
}

function selected(level: string, member: Member) {
  return {
    name: level,
    selection: {
      type: 'INCLUSION' as const,
      members: [{ uniqueName: member.uniqueName, name: member.name, caption: member.caption }],
    },
  };
}

/**
 * The OLAP workspace query that reproduces a guided report: the same cube and measures, the report's
 * breakdown on ROWS and the gestión (and periodo) on FILTER as INCLUSION selections, the way the
 * workspace's own time bar writes them. It never carries the privacy measure or the scope dimensions:
 * the BFF adds both to every query anyway.
 */
export function buildExploreQuery(input: ExploreInput): ThinQuery {
  const { cube, measures, rows, rankBy, rankDirection, gestion, periodo } = input;
  const saikuCube = {
    uniqueName: `[${cube.connectionName}].[${cube.catalog}].[${cube.schema}].[${cube.cubeName}]`,
    name: cube.cubeName,
    caption: cube.cubeName,
    connection: cube.connectionName,
    catalog: cube.catalog,
    schema: cube.schema,
  } as unknown as SaikuCube;
  const query = newQuery(saikuCube);
  const model = query.queryModel;
  if (!model) return query;

  model.details.measures = measures.map((name) => ({
    name,
    uniqueName: `[Measures].[${name}]`,
    caption: name,
    type: 'EXACT' as const,
  }));
  for (const axis of rows) model.axes.ROWS.hierarchies.push(hierarchyOf(axis, { [axis.level]: { name: axis.level } }));
  if (rankBy && rows.length) {
    model.axes.ROWS.sortOrder = rankDirection === 'ASC' ? 'BASC' : 'BDESC';
    model.axes.ROWS.sortEvaluationLiteral = `[Measures].[${rankBy}]`;
  }
  const time: ThinHierarchy['levels'] = {};
  if (gestion) time.Gestión = selected('Gestión', gestion);
  if (periodo) time.Periodo = selected('Periodo', periodo);
  if (Object.keys(time).length) model.axes.FILTER.hierarchies.push(hierarchyOf({ ...TIME, level: 'Gestión' }, time));
  return query;
}

/** `/analisis-olap?q=…`: opens the workspace on the report's context, as a table. */
export function exploreHref(input: ExploreInput): string {
  const token = serializeQueryToHash(buildExploreQuery(input), { viewMode: 'table' });
  return `${OLAP_WORKSPACE_PATH}?q=${token}`;
}
