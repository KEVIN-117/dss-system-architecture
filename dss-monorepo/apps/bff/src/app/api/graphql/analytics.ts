import { GraphQLError, GraphQLScalarType, Kind } from 'graphql';
import type { AuthenticatedRequest } from '../_lib/auth-guard';
import { getOlapServiceUrl, getPredictionServiceUrl } from '../../../lib/bff-config';
import {
  executeServerOlapQuery,
  getServerOlapCubeSchema,
  listServerOlapCubes,
  searchServerOlapMembers,
  OlapServerClientError,
  type OlapQueryRequest,
  type OlapServerConfig,
} from '@dss-monorepo/olap-connector/server';
import { hasPermission, type PermissionSet } from '@dss-monorepo/rbac-server';
import type { AcademicContext } from '@dss-monorepo/auth-models';
import {
  AcademicScopePolicyError,
  buildAcademicScopeFilter,
  deriveAcademicScope,
  type AcademicScope,
} from '../_lib/academic-scope';
import {
  PRIVACY_COUNT_MEASURE,
  PrivacyEnforcementError,
  isPrivacyCountMeasure,
  maskRecordsBelowK,
  normalizeMeasureName,
} from '../_lib/privacy';

const JSONScalar = new GraphQLScalarType({
  name: 'JSON',
  description: 'JSON value returned by a live OLAP schema or result.',
  serialize: (value) => value,
  parseValue: (value) => value,
  parseLiteral: (node) => parseJsonLiteral(node),
});

// Every published academic cube must expose the internal privacy count measure. It must never be
// queryable or visible to clients. The BFF enforces k >= PRIVACY_K itself (see _lib/privacy.ts)
// because Saiku's KAnonymityFilter does not recognise this Spanish measure name.
/** Student-level objectives with population publications: dropout, backlog (rezago) and GPA (PPA). */
const PREDICTION_EVENT_TYPES = new Set(['program_dropout', 'student_backlog', 'student_gpa']);

/** Result columns prediction-service sorts by (same allowlist and limits as its `sort` parameter). */
const PREDICTION_RESULT_SORT_FIELDS = new Set(['event_probability', 'predicted_class', 'subject_ref', 'program_ref']);
const PREDICTION_RESULT_MAX_SORTS = 3;
const PREDICTION_RESULT_MAX_SEARCH = 64;
const PREDICTION_RESULT_MAX_FILTER_VALUES = 50;
const PREDICTION_CLASS_PATTERN = /^[A-Za-z0-9_]{1,64}$/;
const PREDICTION_PROGRAM_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

interface PredictionResultQueryArgs {
  sort?: { field: string; direction?: 'ASC' | 'DESC' | null }[] | null;
  q?: string | null;
  predictedClass?: string[] | null;
  resultProgramRef?: string[] | null;
}

function badInput(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

/** Validates the optional sort/search/filter arguments and returns the query parameters to forward. */
function predictionResultParams(args: PredictionResultQueryArgs): [string, string][] {
  const params: [string, string][] = [];
  const sort = args.sort ?? [];
  if (sort.length > PREDICTION_RESULT_MAX_SORTS) throw badInput(`At most ${PREDICTION_RESULT_MAX_SORTS} sort criteria are allowed`);
  const seen = new Set<string>();
  for (const item of sort) {
    if (!PREDICTION_RESULT_SORT_FIELDS.has(item.field)) throw badInput('Unsupported sort field');
    if (seen.has(item.field)) throw badInput('Sort fields must not repeat');
    seen.add(item.field);
    params.push(['sort', `${item.field},${item.direction === 'DESC' ? 'desc' : 'asc'}`]);
  }
  const q = args.q?.trim();
  if (q) {
    if (q.length > PREDICTION_RESULT_MAX_SEARCH) throw badInput(`Search text must have at most ${PREDICTION_RESULT_MAX_SEARCH} characters`);
    params.push(['q', q]);
  }
  const lists: [string, string[] | null | undefined, RegExp][] = [
    ['predicted_class', args.predictedClass, PREDICTION_CLASS_PATTERN],
    ['result_program_ref', args.resultProgramRef, PREDICTION_PROGRAM_PATTERN],
  ];
  for (const [name, values, pattern] of lists) {
    if (!values?.length) continue;
    if (values.length > PREDICTION_RESULT_MAX_FILTER_VALUES) throw badInput('Too many filter values');
    for (const value of values) {
      if (!pattern.test(value)) throw badInput('Invalid filter value');
      params.push([name, value]);
    }
  }
  return params;
}

export const analyticsTypeDefs = `#graphql
  scalar JSON
  enum CubeFilterOperator { IN NOT_IN BETWEEN DESCENDANTS_OF RELATIVE }
  enum SortDirection { ASC DESC }
  type AcademicScope {
    kind: String!
    facultyIds: [Int!]!
    careerIds: [String!]!
  }
  type Viewer {
    id: ID!
    username: String!
    displayName: String!
    roles: [String!]!
    permissions: [String!]!
    academicScope: AcademicScope!
  }
  type OlapCube {
    cubeId: ID!
    connectionName: String!
    catalog: String!
    schema: String!
    cubeName: String!
    cubeCaption: String
    defaultMeasure: String
    measureCount: Int
  }
  type OlapCubeMember {
    name: String!
    uniqueName: String!
    caption: String
  }
  type AnalyticResult {
    status: String!
    queryId: ID
    data: [JSON!]!
    metadata: JSON
    totalRows: Int
    runtimeMs: Int
  }
  """Publication JSON; with results it includes result_count (whole batch), filtered_count (after q and filters) and has_more."""
  type PredictionPublicationResult {
    publication: JSON
  }
  """Sort of the publication results. field: event_probability, predicted_class, subject_ref or program_ref."""
  input PredictionResultSortInput { field: String!, direction: SortDirection }
  """Latest forecast of a program (PRED-104): history, projection with 80/95 % bands, model and backtest. Null until one is generated."""
  type ProgramForecastResult {
    forecast: JSON
  }
  input CubeAxisInput {
    dimension: String!
    hierarchy: String
    level: String!
    members: [String!]
  }
  input CubeFilterInput {
    dimension: String!
    hierarchy: String
    level: String!
    op: CubeFilterOperator
    members: [String!]
    value: String
    n: Int
  }
  input MeasureInput { name: String! }
  input SortInput { by: String!, direction: SortDirection }
  input AnalyticQueryInput {
    cubeId: ID!
    measures: [MeasureInput!]!
    rows: [CubeAxisInput!]
    columns: [CubeAxisInput!]
    filters: [CubeFilterInput!]
    order: [SortInput!]
    limit: Int
  }
  extend type Query {
    viewer: Viewer!
    olapCubes: [OlapCube!]!
    olapCubeSchema(cubeId: ID!): JSON!
    olapCubeMembers(cubeId: ID!, dimension: String!, hierarchy: String!, level: String!, limit: Int): [OlapCubeMember!]!
    analyticQuery(input: AnalyticQueryInput!): AnalyticResult!
    predictionPublication(
      programRef: String!, cutId: String!, limit: Int, offset: Int, eventType: String
      """Up to 3 criteria without repeated fields; default subject_ref ASC, ties by subject_ref, nulls last."""
      sort: [PredictionResultSortInput!]
      """Contains in subject_ref (max 64 characters), case-insensitive."""
      q: String
      """Exact predicted classes (OR)."""
      predictedClass: [String!]
      """Exact programs of the results (OR); only narrows the authorized program."""
      resultProgramRef: [String!]
    ): PredictionPublicationResult!
    admissionForecast(programRef: String!, cadence: String, admitted: Boolean): ProgramForecastResult!
    enrollmentForecast(programRef: String!, cadence: String): ProgramForecastResult!
  }
`;

export function createAnalyticsResolvers() {
  return {
    JSON: JSONScalar,
    Query: {
      viewer: (_: unknown, __: unknown, context: { authentication: AuthenticatedRequest }) => {
        const { user, roles, permissions } = context.authentication;
        const scope = deriveScopeForGraphQL(permissions, user.academicContexts ?? []);
        return {
          id: user.id,
          username: user.username,
          displayName: [user.firstName, user.lastName].filter(Boolean).join(' '),
          roles,
          permissions,
          academicScope: {
            kind: scope.kind,
            facultyIds: [...new Set(scope.contexts.flatMap((item) => item.facultyId === null ? [] : [item.facultyId]))],
            careerIds: [...new Set(scope.contexts.flatMap((item) => item.careerId === null ? [] : [item.careerId]))],
          },
        };
      },
      olapCubes: async (_: unknown, __: unknown, context: { authentication: AuthenticatedRequest }) => {
        requireAnalyticsRead(context.authentication.permissions);
        const cubes = await olapCall(() => listServerOlapCubes(serverConfig(context.authentication)));
        return cubes.map((cube) => ({ ...cube, cubeId: toCubeId(cube) }));
      },
      olapCubeSchema: async (_: unknown, args: { cubeId: string }, context: { authentication: AuthenticatedRequest }) => {
        requireAnalyticsRead(context.authentication.permissions);
        validateCubeId(args.cubeId);
        await requireVisibleCube(context.authentication, args.cubeId);
        const schema = await olapCall(() => getServerOlapCubeSchema(serverConfig(context.authentication), args.cubeId));
        return hidePrivacyMeasure(schema);
      },
      olapCubeMembers: async (
        _: unknown,
        args: { cubeId: string; dimension: string; hierarchy: string; level: string; limit?: number | null },
        context: { authentication: AuthenticatedRequest },
      ) => {
        requireAnalyticsRead(context.authentication.permissions);
        validateCubeId(args.cubeId);
        for (const value of [args.dimension, args.hierarchy, args.level]) {
          if (!validName(value)) throw new GraphQLError('A published cube dimension, hierarchy, and level are required', { extensions: { code: 'BAD_USER_INPUT' } });
        }
        const limit = args.limit ?? 100;
        if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
          throw new GraphQLError('Member limit must be between 1 and 500', { extensions: { code: 'BAD_USER_INPUT' } });
        }
        await requireVisibleCube(context.authentication, args.cubeId);
        const config = serverConfig(context.authentication);
        const schema = await olapCall(() => getServerOlapCubeSchema(config, args.cubeId));
        if (!hasPublishedCubeLevel(schema, args.dimension, args.hierarchy, args.level)) {
          throw new GraphQLError('The requested level is not part of the published cube schema', { extensions: { code: 'BAD_USER_INPUT' } });
        }
        // Member names are not cell values: the k >= 5 masking cannot hide them, and this listing is not
        // narrowed to the academic scope. A faculty or career account may only list the structural
        // dimensions (period, program, subject); people-level ones (Docente, Grupo, ...) stay global.
        const scope = deriveScopeForGraphQL(context.authentication.permissions, context.authentication.user.academicContexts ?? []);
        if (scope.kind !== 'global' && !SCOPED_MEMBER_DIMENSIONS.has(args.dimension.trim().toLocaleLowerCase())) {
          throw authorizationError('Listing members of this dimension is not permitted for the assigned academic scope', 'MEMBER_LISTING_FORBIDDEN');
        }
        return olapCall(() => searchServerOlapMembers(config, {
          cubeId: args.cubeId,
          dimension: args.dimension,
          hierarchy: args.hierarchy,
          level: args.level,
          limit,
        }));
      },
      predictionPublication: async (
        _: unknown,
        args: { programRef: string; cutId: string; limit?: number | null; offset?: number | null; eventType?: string | null } & PredictionResultQueryArgs,
        context: { authentication: AuthenticatedRequest },
      ) => {
        // PRED-108: the dashboard picks the objective; dropout stays the default for older clients.
        const eventType = args.eventType ?? 'program_dropout';
        if (!PREDICTION_EVENT_TYPES.has(eventType)) {
          throw new GraphQLError('Unsupported prediction objective', { extensions: { code: 'BAD_USER_INPUT' } });
        }
        // EXP-011: the risk of each student is its own permission, on top of the analytics scope.
        if (!hasPermission(context.authentication.permissions, 'prediction:results:read')) {
          throw authorizationError('Prediction results are not permitted', 'FORBIDDEN');
        }
        // Resolve the analytics role/scope from trusted Auth Service data first.
        // Prediction Service repeats the scope check against the selected program/cut.
        const scope = deriveScopeForGraphQL(context.authentication.permissions, context.authentication.user.academicContexts ?? []);
        if (!args.programRef.trim() || !args.cutId.trim()) {
          throw new GraphQLError('Program and academic cut are required', { extensions: { code: 'BAD_USER_INPUT' } });
        }
        if (scope.kind === 'career' && !scope.contexts.some((item) => item.careerId === args.programRef)) {
          throw authorizationError('Prediction publication is outside the assigned academic career', 'FORBIDDEN');
        }
        // Filters can only narrow the authorized program; a career scope may not name another one.
        const resultParams = predictionResultParams(args);
        if (scope.kind === 'career' && (args.resultProgramRef ?? []).some((ref) => !scope.contexts.some((item) => item.careerId === ref))) {
          throw authorizationError('Prediction publication is outside the assigned academic career', 'FORBIDDEN');
        }
        // Prediction Service accepts limit 1..1000 and offset 0..25000: reject instead of silently clamping.
        const limit = args.limit ?? 100;
        const offset = args.offset ?? 0;
        if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw badInput('Limit must be between 1 and 1000');
        if (!Number.isInteger(offset) || offset < 0 || offset > 25000) throw badInput('Offset must be between 0 and 25000');
        let baseUrl: string;
        try { baseUrl = getPredictionServiceUrl(); }
        catch { throw new GraphQLError('Prediction Service is unavailable', { extensions: { code: 'PREDICTION_UNAVAILABLE', http: { status: 503 } } }); }
        const query = new URLSearchParams({
          program_ref: args.programRef,
          cut_id: args.cutId,
          limit: String(limit),
          offset: String(offset),
          event_type: eventType,
        });
        for (const [name, value] of resultParams) query.append(name, value);
        try {
          const response = await fetch(`${baseUrl.replace(/\/$/, '')}/v1/prediction-publications?${query}`, {
            headers: { Authorization: `Bearer ${context.authentication.token}` },
            cache: 'no-store',
            signal: AbortSignal.timeout(15000),
          });
          if (!response.ok) {
            const code = response.status === 403 ? 'FORBIDDEN' : response.status === 404 ? 'NOT_FOUND' : 'PREDICTION_QUERY_FAILED';
            throw new GraphQLError('Prediction publication query failed', { extensions: { code, http: { status: response.status } } });
          }
          return await response.json() as { publication: unknown };
        } catch (error) {
          if (error instanceof GraphQLError) throw error;
          throw new GraphQLError('Prediction Service is unavailable', { extensions: { code: 'PREDICTION_UNAVAILABLE', http: { status: 503 } } });
        }
      },
      admissionForecast: (
        _: unknown,
        args: { programRef: string; cadence?: string | null; admitted?: boolean | null },
        context: { authentication: AuthenticatedRequest },
      ) => programForecast(args.admitted ? 'ADMITTED_BY_PROGRAM' : 'APPLICATIONS_BY_PROGRAM', args, context.authentication),
      enrollmentForecast: (
        _: unknown,
        args: { programRef: string; cadence?: string | null },
        context: { authentication: AuthenticatedRequest },
      ) => programForecast('ENROLLED_BY_PROGRAM', args, context.authentication),
      analyticQuery: async (_: unknown, args: { input: AnalyticQueryInput }, context: { authentication: AuthenticatedRequest }) => {
        const { authentication } = context;
        const scope = deriveScopeForGraphQL(authentication.permissions, authentication.user.academicContexts ?? []);
        validateAnalyticInput(args.input);
        const config = serverConfig(authentication);
        await requireVisibleCube(authentication, args.input.cubeId);
        const scopeFilter = buildScopeFilterForGraphQL(scope);
        rejectClientScopeOverrides(args.input, scopeFilter);

        if (args.input.measures.some(isPrivacyCountMeasure)) {
          throw authorizationError('The requested measure is reserved for server-side privacy enforcement', 'FORBIDDEN');
        }
        // Saiku rejects a measure listed twice; clients may resolve two report
        // roles (e.g. applicants and applications) to the same published measure.
        const seenMeasures = new Set<string>();
        const measures = [...args.input.measures, { name: PRIVACY_COUNT_MEASURE }].filter((measure) => {
          const key = normalizeMeasureName(measure.name);
          if (seenMeasures.has(key)) return false;
          seenMeasures.add(key);
          return true;
        });
        const request: OlapQueryRequest = {
          cube: args.input.cubeId,
          measures,
          rows: args.input.rows,
          columns: args.input.columns,
          filters: [
            ...(args.input.filters ?? []).map((filter) => ({
              ...filter,
              op: filter.op?.toLowerCase() as NonNullable<NonNullable<OlapQueryRequest['filters']>[number]['op']> | undefined,
            })),
            ...(scopeFilter ? [scopeFilter] : []),
          ],
          order: args.input.order?.map((sort) => ({
            ...sort,
            direction: sort.direction?.toLowerCase() as 'asc' | 'desc' | undefined,
          })),
          limit: args.input.limit ?? 0,
          nonEmpty: true,
        };
        const result = await olapCall(() => executeServerOlapQuery(config, request));
        if (result.error || (result.status && result.status !== 'SUCCESS')) {
          throw queryResultError(result);
        }
        let published: ReturnType<typeof maskRecordsBelowK>;
        try {
          published = maskRecordsBelowK(result.data ?? [], {
            requestedMeasures: args.input.measures.map((measure) => measure.name),
            metadata: result.metadata,
          });
        } catch (error) {
          if (error instanceof PrivacyEnforcementError) {
            throw new GraphQLError('The result cannot be published because privacy rules could not be verified', {
              extensions: { code: 'PRIVACY_ENFORCEMENT_FAILED', http: { status: 502 } },
            });
          }
          throw error;
        }
        return {
          status: result.status ?? 'SUCCESS',
          queryId: result.queryId,
          data: published.rows,
          metadata: result.metadata ?? null,
          totalRows: result.totalRows ?? result.data?.length ?? 0,
          runtimeMs: result.runtimeMs ?? null,
        };
      },
    },
  };
}

/**
 * Dimensions a faculty or career account may list members of (olapCubeMembers). Allowlist, not denylist: a new
 * people-level dimension (Docente, Grupo, ...) must stay closed until it is added here on purpose.
 * - Periodo, Gestión: the time axes the guided reports and dashboards filter by.
 * - Programa: faculties and careers (institutional catalog, no people).
 * - Materia: the subject catalog (institutional, no people).
 */
const SCOPED_MEMBER_DIMENSIONS = new Set(['periodo', 'gestión', 'programa', 'materia']);

function hasPublishedCubeLevel(schema: Record<string, unknown>, dimensionName: string, hierarchyName: string, levelName: string): boolean {
  const dimensions = schema.dimensions;
  if (!isRecord(dimensions)) return false;
  const dimension = Object.values(dimensions).find((item) => isRecord(item) && sameName(item.name, dimensionName));
  if (!isRecord(dimension) || !isRecord(dimension.hierarchies)) return false;
  const hierarchy = Object.values(dimension.hierarchies).find((item) => isRecord(item) && sameName(item.name, hierarchyName));
  if (!isRecord(hierarchy) || !isRecord(hierarchy.levels)) return false;
  return Object.values(hierarchy.levels).some((item) => isRecord(item) && sameName(item.name, levelName));
}

function sameName(left: unknown, right: string): boolean {
  return typeof left === 'string' && left.toLocaleLowerCase() === right.toLocaleLowerCase();
}

function hidePrivacyMeasure(schema: unknown): unknown {
  if (!isRecord(schema)) return schema;
  if (Array.isArray(schema.measures)) {
    return {
      ...schema,
      measures: schema.measures.filter((measure) => {
        const name = isRecord(measure) && typeof measure.name === 'string' ? measure.name : '';
        return normalizeMeasureName(name) !== normalizeMeasureName(PRIVACY_COUNT_MEASURE);
      }),
    };
  }
  if (!isRecord(schema.measures)) return schema;
  return {
    ...schema,
    measures: Object.fromEntries(
      Object.entries(schema.measures).filter(([key, value]) => {
        const name = isRecord(value) && typeof value.name === 'string' ? value.name : key;
        return normalizeMeasureName(name) !== normalizeMeasureName(PRIVACY_COUNT_MEASURE);
      }),
    ),
  };
}

export interface AnalyticQueryInput {
  cubeId: string;
  measures: Array<{ name: string }>;
  rows?: Array<{ dimension: string; hierarchy?: string; level: string; members?: string[] }>;
  columns?: Array<{ dimension: string; hierarchy?: string; level: string; members?: string[] }>;
  filters?: Array<{ dimension: string; hierarchy?: string; level: string; op?: 'in' | 'not_in' | 'between' | 'descendants_of' | 'relative' | 'IN' | 'NOT_IN' | 'BETWEEN' | 'DESCENDANTS_OF' | 'RELATIVE'; members?: string[]; value?: string; n?: number }>;
  order?: Array<{ by: string; direction?: 'asc' | 'desc' | 'ASC' | 'DESC' }>;
  limit?: number | null;
}

function requireAnalyticsRead(permissions: PermissionSet): void {
  if (!hasPermission(permissions, 'analytics:read')) throw authorizationError('Analytics access is not permitted', 'FORBIDDEN');
}

/**
 * Program forecasts for the dashboards (PRED-104/PRED-106). Requires prediction:forecast:read; a
 * director (career scope) only reads the programs of their own careers. Faculty-level filtering of
 * deans arrives with PRED-108; forecasts are aggregated counts without student data.
 */
async function programForecast(
  series: 'APPLICATIONS_BY_PROGRAM' | 'ADMITTED_BY_PROGRAM' | 'ENROLLED_BY_PROGRAM',
  args: { programRef: string; cadence?: string | null },
  authentication: AuthenticatedRequest,
): Promise<{ forecast: unknown }> {
  if (!hasPermission(authentication.permissions, 'prediction:forecast:read')) {
    throw authorizationError('Program forecasts are not permitted', 'FORBIDDEN');
  }
  const programRef = args.programRef.trim();
  if (!/^[A-Za-z0-9._-]{1,16}$/.test(programRef)) {
    throw new GraphQLError('A valid program is required', { extensions: { code: 'BAD_USER_INPUT' } });
  }
  if (args.cadence != null && args.cadence !== 'ANUAL' && args.cadence !== 'SEMESTRAL') {
    throw new GraphQLError('cadence must be ANUAL or SEMESTRAL', { extensions: { code: 'BAD_USER_INPUT' } });
  }
  if (hasPermission(authentication.permissions, 'analytics:read')) {
    const scope = deriveScopeForGraphQL(authentication.permissions, authentication.user.academicContexts ?? []);
    if (scope.kind === 'career' && !scope.contexts.some((item) => item.careerId === programRef)) {
      throw authorizationError('The program forecast is outside the assigned academic career', 'FORBIDDEN');
    }
  }
  let baseUrl: string;
  try { baseUrl = getPredictionServiceUrl(); }
  catch { throw new GraphQLError('Prediction Service is unavailable', { extensions: { code: 'PREDICTION_UNAVAILABLE', http: { status: 503 } } }); }
  const query = new URLSearchParams({ series, program_ref: programRef });
  if (args.cadence) query.set('cadence', args.cadence);
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/v1/forecasts?${query}`, {
      headers: { Authorization: `Bearer ${authentication.token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 404) return { forecast: null };
    if (!response.ok) {
      const code = response.status === 403 ? 'FORBIDDEN' : 'PREDICTION_QUERY_FAILED';
      throw new GraphQLError('Program forecast query failed', { extensions: { code, http: { status: response.status } } });
    }
    return { forecast: await response.json() };
  } catch (error) {
    if (error instanceof GraphQLError) throw error;
    throw new GraphQLError('Prediction Service is unavailable', { extensions: { code: 'PREDICTION_UNAVAILABLE', http: { status: 503 } } });
  }
}

function deriveScopeForGraphQL(permissions: PermissionSet, contexts: readonly AcademicContext[]): AcademicScope {
  try {
    return deriveAcademicScope(permissions, contexts);
  } catch (error) {
    if (error instanceof AcademicScopePolicyError) {
      throw authorizationError(error.message, error.code);
    }
    throw error;
  }
}

function buildScopeFilterForGraphQL(scope: AcademicScope): NonNullable<OlapQueryRequest['filters']>[number] | null {
  try {
    const filter = buildAcademicScopeFilter(scope);
    if (!filter) return null;
    return {
      dimension: filter.dimension,
      hierarchy: filter.hierarchy,
      level: filter.level,
      op: 'in',
      members: filter.members,
    };
  } catch (error) {
    if (error instanceof AcademicScopePolicyError) {
      throw authorizationError(error.message, error.code);
    }
    throw error;
  }
}

function serverConfig(authentication: AuthenticatedRequest): OlapServerConfig {
  try {
    return { baseUrl: getOlapServiceUrl(), accessToken: authentication.token };
  } catch {
    throw new GraphQLError('OLAP service is unavailable', { extensions: { code: 'OLAP_UNAVAILABLE' } });
  }
}

async function requireVisibleCube(authentication: AuthenticatedRequest, cubeId: string): Promise<void> {
  const cubes = await olapCall(() => listServerOlapCubes(serverConfig(authentication)));
  if (!cubes.some((cube) => toCubeId(cube) === cubeId)) {
    throw authorizationError('Cube is not available to this account', 'CUBE_FORBIDDEN');
  }
}

function rejectClientScopeOverrides(input: AnalyticQueryInput, binding: ReturnType<typeof buildScopeFilterForGraphQL>): void {
  if (!binding) return;
  const hierarchy = binding.hierarchy?.toLocaleLowerCase();
  const dimension = binding.dimension.toLocaleLowerCase();
  const selections = [...(input.rows ?? []), ...(input.columns ?? []), ...(input.filters ?? [])];
  if (selections.some((item) => item.dimension.toLocaleLowerCase() === dimension || item.hierarchy?.toLocaleLowerCase() === hierarchy)) {
    throw new GraphQLError('The academic scope filter is controlled by the server', {
      extensions: { code: 'SCOPE_FILTER_IMMUTABLE' },
    });
  }
}

function validateAnalyticInput(input: AnalyticQueryInput): void {
  validateCubeId(input?.cubeId);
  if (!Array.isArray(input.measures) || input.measures.length < 1 || input.measures.length > 12 || input.measures.some((item) => !validName(item?.name))) {
    throw new GraphQLError('One to twelve valid measures are required', { extensions: { code: 'INVALID_ARGUMENT' } });
  }
  if ((input.rows?.length ?? 0) > 6 || (input.columns?.length ?? 0) > 6 || (input.filters?.length ?? 0) > 20 || (input.order?.length ?? 0) > 4) {
    throw new GraphQLError('The query exceeds the supported axis or filter limits', { extensions: { code: 'INVALID_ARGUMENT' } });
  }
  for (const axis of [...(input.rows ?? []), ...(input.columns ?? [])]) {
    if (!validName(axis.dimension) || !validName(axis.level) || (axis.hierarchy !== undefined && !validName(axis.hierarchy)) || (axis.members?.length ?? 0) > 100) {
      throw new GraphQLError('Invalid query axis', { extensions: { code: 'INVALID_ARGUMENT' } });
    }
  }
  for (const filter of input.filters ?? []) {
    if (!validName(filter.dimension) || !validName(filter.level) || (filter.hierarchy !== undefined && !validName(filter.hierarchy)) || (filter.members?.length ?? 0) > 100 || (filter.op !== undefined && !['in', 'not_in', 'between', 'descendants_of', 'relative'].includes(filter.op.toLowerCase()))) {
      throw new GraphQLError('Invalid query filter', { extensions: { code: 'INVALID_ARGUMENT' } });
    }
  }
  if (input.limit !== null && input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit < 0 || input.limit > 500)) {
    throw new GraphQLError('Query limit must be between 0 and 500', { extensions: { code: 'INVALID_ARGUMENT' } });
  }
}

function validateCubeId(value: string): void {
  if (typeof value !== 'string' || value.split('/').length !== 4 || value.split('/').some((part) => !validName(part))) {
    throw new GraphQLError('Cube identifier must contain connection/catalog/schema/cube', { extensions: { code: 'INVALID_ARGUMENT' } });
  }
}

function validName(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 180 && !/[\r\n]/.test(value) && !value.includes(String.fromCharCode(0));
}

function toCubeId(cube: { connectionName: string; catalog: string; schema: string; cubeName: string }): string {
  return [cube.connectionName, cube.catalog, cube.schema, cube.cubeName].join('/');
}

async function olapCall<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch (error) {
    if (error instanceof OlapServerClientError) {
      const code = error.status === 504 ? 'OLAP_TIMEOUT' : error.code;
      throw new GraphQLError(error.message, {
        extensions: {
          code,
          http: { status: error.status },
          ...(error.field ? { field: error.field } : {}),
        },
      });
    }
    throw new GraphQLError('OLAP service is unavailable', { extensions: { code: 'OLAP_UNAVAILABLE' } });
  }
}

function authorizationError(message: string, code: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code, http: { status: 403 } } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJsonLiteral(node: Parameters<NonNullable<GraphQLScalarType['parseLiteral']>>[0]): unknown {
  switch (node.kind) {
    case Kind.STRING:
    case Kind.BOOLEAN: return node.value;
    case Kind.INT: return Number.parseInt(node.value, 10);
    case Kind.FLOAT: return Number.parseFloat(node.value);
    case Kind.NULL: return null;
    case Kind.LIST: return node.values.map(parseJsonLiteral);
    case Kind.OBJECT: return Object.fromEntries(node.fields.map((field) => [field.name.value, parseJsonLiteral(field.value)]));
    default: return undefined;
  }
}

function queryResultError(result: { status?: string; error?: string; field?: string; available?: string[] }): GraphQLError {
  const status = result.status?.toUpperCase();
  const normalized = status === 'TIMEOUT'
    ? { code: 'OLAP_TIMEOUT', httpStatus: 504, message: 'OLAP query timed out' }
    : status === 'VALIDATION_ERROR'
      ? { code: 'OLAP_INVALID_QUERY', httpStatus: 400, message: 'OLAP rejected the query definition' }
      : status === 'PERMISSION_DENIED'
        ? { code: 'OLAP_FORBIDDEN', httpStatus: 403, message: 'The OLAP user cannot access this query' }
        : status === 'RATE_LIMITED'
          ? { code: 'OLAP_RATE_LIMITED', httpStatus: 429, message: 'OLAP query rate limit exceeded' }
          : status === 'CUBE_NOT_FOUND'
            ? { code: 'CUBE_FORBIDDEN', httpStatus: 404, message: 'The requested OLAP cube is unavailable' }
            : { code: 'OLAP_QUERY_FAILED', httpStatus: 502, message: 'OLAP could not execute the requested query' };

  return new GraphQLError(normalized.message, {
    extensions: {
      code: normalized.code,
      http: { status: normalized.httpStatus },
      ...(validName(result.field) ? { field: result.field } : {}),
      ...(Array.isArray(result.available) && result.available.every(validName)
        ? { available: result.available.filter((name) => !isPrivacyCountMeasure({ name })) }
        : {}),
    },
  });
}
