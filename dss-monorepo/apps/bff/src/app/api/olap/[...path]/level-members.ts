/**
 * Pure helpers for the non-admin "level members" read (OLAP-101).
 *
 * Saiku's discover endpoint lists members without any academic-scope check, so for faculty/career
 * scopes the route does not forward it: it builds a scoped structured query instead (see route.ts)
 * and maps its row headers back to the SimpleCubeElement shape the member picker expects.
 */

export type LevelMembersTarget = {
  username: string;
  connection: string;
  catalog: string;
  schema: string;
  cube: string;
  dimension: string;
  hierarchy: string;
  level: string;
};

export type SimpleMember = { name: string; uniqueName: string; caption: string };

export type MemberFilterParams = { q: string; limit: number };

export const DEFAULT_MEMBER_LIMIT = 500;
export const MAX_MEMBER_LIMIT = 1000;
export const MAX_MEMBER_QUERY_LENGTH = 100;

/**
 * GET rest/saiku/{user}/discover/{connection}/{catalog}/{schema}/{cube}/dimensions/{dim}/
 * hierarchies/{hier}/levels/{level}: exactly 14 segments. Returns null for any other shape.
 */
export function parseLevelMembersPath(segments: string[]): LevelMembersTarget | null {
  if (
    segments.length !== 14 ||
    segments[3] !== 'discover' ||
    segments[8] !== 'dimensions' ||
    segments[10] !== 'hierarchies' ||
    segments[12] !== 'levels'
  ) {
    return null;
  }
  return {
    username: segments[2],
    connection: segments[4],
    catalog: segments[5],
    schema: segments[6],
    cube: segments[7],
    dimension: segments[9],
    hierarchy: segments[11],
    level: segments[13],
  };
}

/** Returns the validated q/limit or an error message (the route answers 400). */
export function parseMemberFilterParams(
  params: URLSearchParams,
): MemberFilterParams | { error: string; code: string } {
  const q = (params.get('q') ?? '').trim();
  if (q.length > MAX_MEMBER_QUERY_LENGTH) {
    return { error: `q must be at most ${MAX_MEMBER_QUERY_LENGTH} characters`, code: 'INVALID_Q' };
  }
  const rawLimit = params.get('limit');
  let limit = DEFAULT_MEMBER_LIMIT;
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit.trim())) {
      return { error: `limit must be an integer between 1 and ${MAX_MEMBER_LIMIT}`, code: 'INVALID_LIMIT' };
    }
    limit = Number(rawLimit.trim());
    if (limit < 1 || limit > MAX_MEMBER_LIMIT) {
      return { error: `limit must be an integer between 1 and ${MAX_MEMBER_LIMIT}`, code: 'INVALID_LIMIT' };
    }
  }
  return { q, limit };
}

function normalize(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase();
}

/** Case/accent-insensitive substring match on caption (falling back to name), then cap to limit. */
export function applyMemberFilter(members: SimpleMember[], { q, limit }: MemberFilterParams): SimpleMember[] {
  const needle = normalize(q);
  const matched = needle
    ? members.filter((member) => normalize(member.caption || member.name).includes(needle))
    : members;
  return matched.slice(0, limit);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Keeps only the three published fields of an upstream SimpleCubeElement array; null when malformed. */
export function normalizeUpstreamMembers(value: unknown): SimpleMember[] | null {
  if (!Array.isArray(value)) return null;
  const members: SimpleMember[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.uniqueName !== 'string') return null;
    const name = typeof item.name === 'string' ? item.name : item.uniqueName;
    members.push({
      name,
      uniqueName: item.uniqueName,
      caption: typeof item.caption === 'string' ? item.caption : name,
    });
  }
  return members;
}

/**
 * Resolves the hierarchy unique name from the cube metadata (dimensions[].hierarchies[]). Falls back
 * to `[Dimension].[Hierarchy]`, the convention the academic scope configuration already relies on.
 */
export function resolveHierarchyUniqueName(
  metadata: unknown,
  dimension: string,
  hierarchy: string,
): string {
  if (isRecord(metadata) && Array.isArray(metadata.dimensions)) {
    for (const candidate of metadata.dimensions) {
      if (!isRecord(candidate) || candidate.name !== dimension || !Array.isArray(candidate.hierarchies)) continue;
      for (const item of candidate.hierarchies) {
        if (isRecord(item) && item.name === hierarchy && typeof item.uniqueName === 'string' && item.uniqueName) {
          return item.uniqueName;
        }
      }
    }
  }
  return `[${dimension}].[${hierarchy}]`;
}

function emptyAxis(location: string, nonEmpty: boolean, hierarchies: unknown[] = []) {
  return {
    location,
    mdx: null,
    filters: [],
    sortOrder: null,
    sortEvaluationLiteral: null,
    hierarchizeMode: null,
    hierarchies,
    nonEmpty,
  };
}

/**
 * Structured query listing the members of one level on ROWS (non-empty only, no user measures: the
 * route adds the privacy measure). `scopeMembers` restricts the level when the requested hierarchy is
 * the academic scope hierarchy itself, which the scope FILTER cannot be combined with.
 */
export function buildLevelMembersQuery(
  target: LevelMembersTarget,
  hierarchyUniqueName: string,
  scopeMembers?: string[],
) {
  const level: Record<string, unknown> = { name: target.level };
  if (scopeMembers) {
    level.selection = {
      type: 'INCLUSION',
      members: scopeMembers.map((uniqueName) => ({ name: uniqueName, uniqueName, caption: uniqueName })),
    };
  }
  return {
    name: globalThis.crypto.randomUUID(),
    cube: {
      connection: target.connection,
      catalog: target.catalog,
      schema: target.schema,
      name: target.cube,
      caption: target.cube,
      uniqueName: `[${target.connection}].[${target.catalog}].[${target.schema}].[${target.cube}]`,
      visible: true,
    },
    queryType: 'OLAP',
    type: 'QUERYMODEL',
    queryModel: {
      axes: {
        FILTER: emptyAxis('FILTER', false),
        COLUMNS: emptyAxis('COLUMNS', true),
        ROWS: emptyAxis('ROWS', true, [
          {
            name: hierarchyUniqueName,
            caption: target.hierarchy,
            dimension: target.dimension,
            levels: { [target.level]: level },
            cmembers: {},
          },
        ]),
        PAGES: emptyAxis('PAGES', false),
      },
      visualTotals: false,
      visualTotalsPattern: null,
      lowestLevelsOnly: false,
      details: { axis: 'COLUMNS', location: 'BOTTOM', measures: [] },
      calculatedMeasures: [],
      calculatedMembers: [],
    },
  };
}

function memberNameFromUniqueName(uniqueName: string, fallback: string): string {
  const match = uniqueName.match(/\[([^\]]+)\]$/);
  return match ? match[1] : fallback;
}

/**
 * Maps the (already masked) cellset of the members query. ROW_HEADER cells carry the member caption
 * in `value` (MemberCell.getFormattedValue) and its unique name in properties.uniquename
 * (RestUtil.convert). Deduplicated by unique name, order preserved. Null when the body is unusable.
 */
export function membersFromCellset(result: unknown): SimpleMember[] | null {
  if (!isRecord(result) || !Array.isArray(result.cellset)) return null;
  const seen = new Set<string>();
  const members: SimpleMember[] = [];
  for (const row of result.cellset) {
    if (!Array.isArray(row)) return null;
    const cell = row.find((entry) => isRecord(entry) && entry.type === 'ROW_HEADER');
    if (!isRecord(cell) || !isRecord(cell.properties)) continue;
    const uniqueName = cell.properties.uniquename;
    if (typeof uniqueName !== 'string' || !uniqueName || seen.has(uniqueName)) continue;
    seen.add(uniqueName);
    const caption = typeof cell.value === 'string' ? cell.value : '';
    members.push({ name: memberNameFromUniqueName(uniqueName, caption), uniqueName, caption });
  }
  return members;
}
