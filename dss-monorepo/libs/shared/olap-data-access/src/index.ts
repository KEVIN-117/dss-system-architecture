import {
  cancelQuery,
  drillthrough,
  executeQuery,
  getApp,
  getQueryMdx,
  listApps,
  loadDashboard,
  newQuery,
  olapFetch,
  serializeQueryToHash,
  deserializeQueryFromHash,
  toRepoRelative,
} from '@dss-monorepo/olap-connector';
import type {
  AppSummary,
  Dashboard,
  DashboardTile,
  DashboardFilter,
  SaikuApp,
} from '@dss-monorepo/olap-connector';
import type {
  QueryResult,
  SaikuConnection,
  SaikuCube,
  SaikuDimension,
  SaikuMeasure,
  ThinQuery,
} from '@dss-monorepo/olap-models';

// Keep application code on the data-access layer instead of depending on the
// low-level OLAP connector directly.
export { cancelQuery, drillthrough, executeQuery, getQueryMdx, newQuery };
export { serializeQueryToHash, deserializeQueryFromHash };

export type {
  AppPage,
  AppSummary,
  Dashboard,
  DashboardTile,
  DashboardFilter,
  SaikuApp,
} from '@dss-monorepo/olap-connector';

export interface SavedDashboardSummary {
  path: string;
  name: string;
  owner?: string | null;
  modified?: number;
}

interface RepositoryNode {
  path: string;
  name: string;
  type: 'FOLDER' | 'FILE';
  fileType?: string | null;
  owner?: string | null;
  modified?: number;
  repoObjects?: RepositoryNode[];
}

/** Recursively list saved dashboards through the session-aware OLAP connector. */
export async function listSavedDashboards(): Promise<SavedDashboardSummary[]> {
  const response = await olapFetch('/rest/saiku/api/repository?type=saiku', {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Could not list saved dashboards (${response.status}).`);
  }

  const tree = (await response.json()) as RepositoryNode[];
  const dashboards: SavedDashboardSummary[] = [];
  const visit = (nodes: readonly RepositoryNode[]) => {
    for (const node of nodes) {
      if (node.type === 'FOLDER') {
        visit(node.repoObjects ?? []);
        continue;
      }
      if (!node.path.toLowerCase().endsWith('.saikudash')) continue;
      dashboards.push({
        path: toRepoRelative(node.path),
        name: node.name.replace(/\.saikudash$/i, ''),
        owner: node.owner,
        modified: node.modified,
      });
    }
  };
  visit(tree);
  return dashboards.sort((left, right) => left.name.localeCompare(right.name));
}

export function getSavedDashboard(path: string): Promise<Dashboard> {
  return loadDashboard(path);
}

export function listSavedApps(): Promise<AppSummary[]> {
  return listApps();
}

export function getSavedApp(path: string): Promise<SaikuApp> {
  return getApp(path);
}

export interface CubeMetadata {
  dimensions: SaikuDimension[];
  measures: SaikuMeasure[];
}

async function getJson<T>(path: string): Promise<T> {
  const response = await olapFetch(path, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok)
    throw new Error(
      `No se pudieron cargar los metadatos (${response.status}).`,
    );
  return (await response.json()) as T;
}

/** Discover connections and visible cubes using the authenticated BFF session. */
export function listOlapConnections(
  username: string,
): Promise<SaikuConnection[]> {
  return getJson(`/rest/saiku/${encodeURIComponent(username)}/discover`);
}

/** Load dimensions and measures for a cube from Saiku's discovery API. */
export async function getCubeMetadata(
  username: string,
  cube: SaikuCube,
): Promise<CubeMetadata> {
  const base = `/rest/saiku/${encodeURIComponent(username)}/discover/${encodeURIComponent(cube.connection)}/${encodeURIComponent(cube.catalog)}/${encodeURIComponent(cube.schema)}/${encodeURIComponent(cube.name)}`;
  const metadata = await getJson<CubeMetadata>(`${base}/metadata`);
  return {
    dimensions: metadata.dimensions,
    measures: metadata.measures.filter((measure) => measure.visible !== false),
  };
}

export interface AiQueryCell {
  value: number | null;
  formatted: string;
  unit?: string | null;
  properties?: Record<string, string>;
}

export interface AiQueryResponse {
  queryId: string;
  status: string;
  metadata?: {
    rows: Array<{ name: string; caption: string }>;
    columns: Array<{ name: string; caption: string }>;
    measures: string[];
  };
  data?: Array<Record<string, AiQueryCell | string>>;
  error?: string;
}

/** Execute a saved dashboard/app tile via the same AI query API used by Saiku. */
export async function executeSavedTileQuery(
  query: DashboardTile['query'],
  filters: readonly DashboardFilter[] = [],
): Promise<AiQueryResponse> {
  if (!query) throw new Error('Este bloque no tiene una consulta asociada.');
  const isReference = query.kind === 'reference';
  const path = isReference
    ? '/rest/saiku/api/ai/query/saved'
    : '/rest/saiku/api/ai/query?format=records';
  const body = isReference
    ? { path: toRepoRelative(query.path), filters: [...filters] }
    : {
        ...query.body,
        filters: mergeFilters(query.body['filters'], filters),
      };
  const response = await olapFetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (!text)
    throw new Error(
      `La consulta no devolvió una respuesta (${response.status}).`,
    );
  let result: AiQueryResponse;
  try {
    result = JSON.parse(text) as AiQueryResponse;
  } catch {
    throw new Error(
      `Respuesta no válida al ejecutar la consulta (${response.status}).`,
    );
  }
  if (result.status !== 'SUCCESS') {
    throw new Error(
      result.error ?? 'No se pudo ejecutar la consulta del bloque.',
    );
  }
  return result;
}

function generateUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Execute a raw MDX statement against a specific cube and return the Cellset QueryResult. */
export async function executeMdxQuery(
  cube: SaikuCube,
  mdx: string,
): Promise<QueryResult> {
  const query: ThinQuery = {
    name: generateUuid(),
    cube,
    queryType: 'OLAP',
    type: 'MDX',
    mdx,
  };
  return executeQuery(query);
}

/** Request preview SQL from Saiku's Calcite engine for the provided ThinQuery. */
export async function previewSqlQuery(
  query: ThinQuery,
): Promise<{ sql: string }> {
  const response = await olapFetch('/rest/saiku/api/query/preview-sql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(query),
  });
  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(
      `No se pudo obtener la vista previa SQL (${response.status}): ${errorBody.slice(0, 200)}`,
    );
  }
  return (await response.json()) as { sql: string };
}

export interface SimpleMemberElement {
  name: string;
  uniqueName: string;
  caption: string;
}

/** Fetch member list for a given level to enable member-level selection filters. */
export async function getLevelMembers(
  username: string,
  cube: SaikuCube,
  dimension: string,
  hierarchy: string,
  level: string,
  options: { q?: string; limit?: number } = {},
): Promise<SimpleMemberElement[]> {
  const base = `/rest/saiku/${encodeURIComponent(username)}/discover/${encodeURIComponent(cube.connection)}/${encodeURIComponent(cube.catalog)}/${encodeURIComponent(cube.schema)}/${encodeURIComponent(cube.name)}/dimensions/${encodeURIComponent(dimension)}/hierarchies/${encodeURIComponent(hierarchy)}/levels/${encodeURIComponent(level)}`;
  const params = new URLSearchParams();
  if (options.q) params.set('q', options.q);
  if (options.limit !== undefined) params.set('limit', String(options.limit));
  const qs = params.toString();
  return getJson<SimpleMemberElement[]>(qs ? `${base}?${qs}` : base);
}

function mergeFilters(
  existing: unknown,
  applied: readonly DashboardFilter[],
): DashboardFilter[] {
  const filters = Array.isArray(existing)
    ? existing.filter(isDashboardFilter)
    : [];
  const activeSelections = applied.filter(
    (filter) => filter.members.length > 0 || Boolean(filter.captions?.length),
  );
  const byTarget = new Map<string, DashboardFilter>();
  for (const filter of [...filters, ...activeSelections]) {
    byTarget.set(
      `${filter.dimension}\u0000${filter.hierarchy}\u0000${filter.level}`,
      filter,
    );
  }
  return [...byTarget.values()];
}

function isDashboardFilter(value: unknown): value is DashboardFilter {
  if (!value || typeof value !== 'object') return false;
  const filter = value as Partial<DashboardFilter>;
  return (
    typeof filter.dimension === 'string' &&
    typeof filter.hierarchy === 'string' &&
    typeof filter.level === 'string' &&
    Array.isArray(filter.members) &&
    filter.members.every((member) => typeof member === 'string')
  );
}
