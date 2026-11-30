import { NextResponse } from 'next/server';

import { authenticateRequest, requirePermissions } from '../../_lib/auth-guard';
import { hasOlapAdminAccess, olapAdminForbidden } from '../../_lib/olap-admin';
import {
  BffConfigurationError,
  getOlapServiceUrl,
} from '../../../../lib/bff-config';
import { withCors } from '../../../../lib/cors';
import {
  AcademicScopePolicyError,
  buildAcademicScopeFilter,
  deriveAcademicScope,
} from '../../_lib/academic-scope';
import {
  PRIVACY_COUNT_MEASURE as PRIVACY_MEASURE_NAME,
  PrivacyEnforcementError,
  isPrivacyCountMeasure,
  maskCellsetBelowK,
} from '../../_lib/privacy';
import {
  applyMemberFilter,
  buildLevelMembersQuery,
  membersFromCellset,
  normalizeUpstreamMembers,
  parseLevelMembersPath,
  parseMemberFilterParams,
  resolveHierarchyUniqueName,
  type LevelMembersTarget,
} from './level-members';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ path: string[] }> };
const REQUEST_HEADERS = [
  'accept',
  'content-type',
  'if-match',
  'if-none-match',
  'range',
];
const RESPONSE_HEADERS = [
  'content-type',
  'content-disposition',
  'cache-control',
  'etag',
  'last-modified',
];
const OLAP_UPSTREAM_TIMEOUT_MS = 30_000;
const PRIVACY_COUNT_MEASURE = 'conteo de privacidad';

async function proxy(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const authentication = await authenticateRequest(request);
  if (!authentication.authenticated)
    return withCors(request, authentication.response);

  const { path } = await context.params;
  // Reject malformed segments instead of silently normalizing them. Filtering
  // dot segments could turn a forbidden path into a different allowed route.
  const safeSegments = path;
  if (
    safeSegments.length < 3 ||
    safeSegments[0] !== 'rest' ||
    safeSegments[1] !== 'saiku' ||
    safeSegments.some(
      (segment) =>
        !segment ||
        segment === '.' ||
        segment === '..' ||
        segment.includes('/') ||
        segment.includes('\\') ||
        [...segment].some((character) => {
          const code = character.charCodeAt(0);
          return code < 32 || code === 127;
        }),
    )
  ) {
    return withCors(
      request,
      NextResponse.json({ error: 'Invalid OLAP path' }, { status: 400 }),
    );
  }

  // Saiku's administrative API manages OLAP infrastructure. Since IAM-012 it
  // requires the olap:admin permission, the same rule olap-service enforces; a
  // platform role such as SUPERADMIN does not imply it (D4). Admin operations
  // are not data queries, so they skip the academic-scope checks below.
  const isOlapAdminPath = safeSegments[2] === 'admin';
  if (isOlapAdminPath && !hasOlapAdminAccess(authentication.value.permissions)) {
    return withCors(request, olapAdminForbidden());
  }

  let proxiedBody: BodyInit | undefined;
  // True for non-admin query execution: the BFF forces a JSON upstream response and masks
  // every cell below k (OLAP-101) before anything reaches the client.
  let maskCellset = false;
  // A Saiku administrator (olap:admin) manages OLAP infrastructure and is not
  // narrowed to an academic scope. Everyone else needs analytics:read and only
  // reaches metadata and scoped queries. SUPERADMIN gets no implicit business
  // access (D4): without analytics or olap:admin permissions it is denied.
  const isOlapAdministrator = hasOlapAdminAccess(
    authentication.value.permissions,
  );
  if (!isOlapAdminPath && !isOlapAdministrator) {
    const permissionDenied = requirePermissions(authentication.value, [
      'analytics:read',
    ]);
    if (permissionDenied) return withCors(request, permissionDenied);

    let scope;
    try {
      scope = deriveAcademicScope(
        authentication.value.permissions,
        authentication.value.user.academicContexts ?? [],
      );
    } catch (error) {
      if (error instanceof AcademicScopePolicyError) {
        return withCors(
          request,
          NextResponse.json(
            { error: error.message, code: error.code },
            { status: error.code === 'SCOPE_CONFIGURATION_ERROR' ? 503 : 403 },
          ),
        );
      }
      throw error;
    }

    const isMetadataRead =
      request.method === 'GET' &&
      safeSegments[2] === authentication.value.user.username &&
      safeSegments[3] === 'discover' &&
      ((safeSegments.length === 4) ||
        (safeSegments.length === 9 && safeSegments[8] === 'metadata'));
    // Member picker (OLAP-101): level members are served by the BFF itself, never blindly proxied.
    const levelMembersTarget =
      request.method === 'GET' && safeSegments[2] === authentication.value.user.username
        ? parseLevelMembersPath(safeSegments)
        : null;
    if (levelMembersTarget) {
      return withCors(
        request,
        await handleLevelMembers(request, authentication.value.token, scope, levelMembersTarget),
      );
    }
    const isQueryExecution =
      request.method === 'POST' &&
      safeSegments.join('/') === 'rest/saiku/api/query/execute';

    if (!isMetadataRead && !isQueryExecution) {
      return withCors(
        request,
        NextResponse.json(
          { error: 'This OLAP operation is not available for this role' },
          { status: 403 },
        ),
      );
    }

    if (isQueryExecution) {
      let query: unknown;
      let rawBody: string;
      try {
        rawBody = await request.text();
        query = JSON.parse(rawBody) as unknown;
      } catch {
        return withCors(
          request,
          NextResponse.json({ error: 'Invalid OLAP query JSON' }, { status: 400 }),
        );
      }
      try {
        rejectPrivacyMeasure(query);
        rejectCalculatedDefinitions(query);
        translateAxisFilters(query);
        const scoped = scope.kind === 'global'
          ? query
          : applyScopeToQueryModel(query, buildAcademicScopeFilter(scope));
        // Applies to ALL non-admin scopes, global included: the privacy measure must be
        // injected server-side so the masking below can pair every cell with its count.
        proxiedBody = JSON.stringify(prepareQueryForPrivacy(scoped));
        maskCellset = true;
      } catch (error) {
        if (error instanceof ScopeQueryError) {
          return withCors(
            request,
            NextResponse.json(
              { error: error.message, code: error.code },
              { status: 400 },
            ),
          );
        }
        if (error instanceof AcademicScopePolicyError) {
          return withCors(
            request,
            NextResponse.json(
              { error: error.message, code: error.code },
              { status: 503 },
            ),
          );
        }
        throw error;
      }
    }
  }

  let targetBase: string;
  try {
    targetBase = getOlapServiceUrl();
  } catch (error) {
    if (error instanceof BffConfigurationError) {
      console.error('[bff] invalid OLAP configuration', error.message);
      return withCors(
        request,
        NextResponse.json(
          { error: 'OLAP service is unavailable' },
          { status: 503 },
        ),
      );
    }
    throw error;
  }

  const incoming = new URL(request.url);
  const upstreamPath = `/${safeSegments.map(encodeURIComponent).join('/')}${
    incoming.pathname.endsWith('/') ? '/' : ''
  }`;
  if (maskCellset) incoming.searchParams.delete('format');
  const target = new URL(
    `${upstreamPath}${incoming.search}`,
    targetBase,
  );
  const headers = new Headers({
    Authorization: `Bearer ${authentication.value.token}`,
  });
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (maskCellset) {
    // Arrow cannot be masked here; Saiku negotiates the format purely on the Accept header.
    headers.set('accept', 'application/json');
    headers.set('content-type', 'application/json');
  }

  const timeoutController = new AbortController();
  const timeout = setTimeout(
    () => timeoutController.abort(),
    OLAP_UPSTREAM_TIMEOUT_MS,
  );
  const signal = AbortSignal.any([request.signal, timeoutController.signal]);

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: ['GET', 'HEAD'].includes(request.method)
        ? undefined
        : proxiedBody ?? (await request.arrayBuffer()),
      cache: 'no-store',
      redirect: 'manual',
      signal,
    });
    const responseHeaders = new Headers();
    for (const name of RESPONSE_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    responseHeaders.set('Cache-Control', 'no-store');
    let responseBody: ArrayBuffer | null =
      request.method === 'HEAD' || upstream.status === 204
        ? null
        : await upstream.arrayBuffer();
    if (
      !isOlapAdministrator &&
      request.method === 'GET' &&
      safeSegments.at(-1) === 'metadata' &&
      upstream.ok &&
      responseBody
    ) {
      responseBody = hidePrivacyMeasure(responseBody, upstream.headers.get('content-type'));
    }
    if (maskCellset && responseBody) {
      const masked = maskExecuteResponse(responseBody, upstream.ok);
      if (masked.kind === 'error') {
        return withCors(
          request,
          NextResponse.json(
            {
              error: 'The OLAP result could not be verified for privacy',
              code: 'PRIVACY_ENFORCEMENT_FAILED',
            },
            { status: 502, headers: { 'Cache-Control': 'no-store' } },
          ),
        );
      }
      if (masked.kind === 'masked') {
        return withCors(
          request,
          new Response(masked.body, {
            status: upstream.status,
            statusText: upstream.statusText,
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
            },
          }),
        );
      }
    }
    const response = new Response(
      responseBody,
      {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      },
    );
    return withCors(request, response);
  } catch (error) {
    if (timeoutController.signal.aborted && !request.signal.aborted) {
      return withCors(
        request,
        NextResponse.json({ error: 'OLAP service timed out' }, { status: 504 }),
      );
    }
    console.error('[bff] OLAP upstream request failed', error);
    return withCors(
      request,
      NextResponse.json(
        { error: 'OLAP service is unavailable' },
        { status: 502 },
      ),
    );
  } finally {
    clearTimeout(timeout);
  }
}

function levelMembersError(status: number, error: string, code: string): Response {
  return NextResponse.json({ error, code }, { status, headers: { 'Cache-Control': 'no-store' } });
}

/**
 * Non-admin level-members read for the OLAP member picker.
 * - global scope: upstream discover result, reduced to {name, uniqueName, caption}.
 * - faculty/career: the discover URL is NOT forwarded (it ignores the academic scope). A scoped
 *   structured query over the level runs through the same scope + privacy + masking path as
 *   query/execute, and the ROW_HEADER cells become the member list. If the requested hierarchy is
 *   the scope hierarchy itself the scope FILTER cannot be added (SCOPE_FILTER_IMMUTABLE), so the
 *   scope members are selected on ROWS instead (only for the scope level; other levels are 403).
 * Members with fewer than k rows are listed on purpose (product decision); cells are still masked.
 * q/limit are applied here for every scope; any upstream failure is a 502, never unmasked data.
 */
async function handleLevelMembers(
  request: Request,
  token: string,
  scope: ReturnType<typeof deriveAcademicScope>,
  target: LevelMembersTarget,
): Promise<Response> {
  const incoming = new URL(request.url);
  const filter = parseMemberFilterParams(incoming.searchParams);
  if ('error' in filter) return levelMembersError(400, filter.error, filter.code);

  let targetBase: string;
  try {
    targetBase = getOlapServiceUrl();
  } catch (error) {
    if (error instanceof BffConfigurationError) {
      console.error('[bff] invalid OLAP configuration', error.message);
      return NextResponse.json({ error: 'OLAP service is unavailable' }, { status: 503 });
    }
    throw error;
  }

  const unavailable = () =>
    levelMembersError(502, 'The OLAP members could not be retrieved', 'LEVEL_MEMBERS_UNAVAILABLE');
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(OLAP_UPSTREAM_TIMEOUT_MS)]);
  const discoverPath = (segments: string[]) => `/${segments.map(encodeURIComponent).join('/')}`;
  const baseSegments = [
    'rest', 'saiku', target.username, 'discover',
    target.connection, target.catalog, target.schema, target.cube,
  ];
  const getJson = async (path: string): Promise<{ ok: boolean; body: unknown }> => {
    const upstream = await fetch(new URL(path, targetBase), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, accept: 'application/json' },
      cache: 'no-store',
      redirect: 'manual',
      signal,
    });
    let body: unknown = null;
    try {
      body = JSON.parse(await upstream.text()) as unknown;
    } catch {
      body = null;
    }
    return { ok: upstream.ok, body };
  };

  try {
    let members;
    if (scope.kind === 'global') {
      const upstream = await getJson(
        discoverPath([...baseSegments, 'dimensions', target.dimension, 'hierarchies',
          target.hierarchy, 'levels', target.level]),
      );
      members = upstream.ok ? normalizeUpstreamMembers(upstream.body) : null;
    } else {
      const scopeFilter = buildAcademicScopeFilter(scope);
      const lower = (value: string) => value.toLocaleLowerCase();
      const isScopeHierarchy =
        scopeFilter !== null &&
        (lower(target.dimension) === lower(scopeFilter.dimension) ||
          lower(target.hierarchy) === lower(scopeFilter.hierarchy));
      if (scopeFilter && isScopeHierarchy && lower(target.level) !== lower(scopeFilter.level)) {
        return levelMembersError(
          403,
          'Academic scope is controlled by the server',
          'SCOPE_FILTER_IMMUTABLE',
        );
      }
      const metadata = await getJson(discoverPath([...baseSegments, 'metadata']));
      const hierarchyUniqueName = resolveHierarchyUniqueName(
        metadata.ok ? metadata.body : null,
        target.dimension,
        target.hierarchy,
      );
      const query = buildLevelMembersQuery(
        target,
        hierarchyUniqueName,
        isScopeHierarchy && scopeFilter ? scopeFilter.members : undefined,
      );
      const scoped = isScopeHierarchy ? query : applyScopeToQueryModel(query, scopeFilter);
      const prepared = prepareQueryForPrivacy(scoped);
      const upstream = await fetch(new URL('/rest/saiku/api/query/execute', targetBase), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify(prepared),
        cache: 'no-store',
        redirect: 'manual',
        signal,
      });
      const raw = await upstream.arrayBuffer();
      if (!upstream.ok) return unavailable();
      const masked = maskExecuteResponse(raw, true);
      if (masked.kind !== 'masked') return unavailable();
      members = membersFromCellset(JSON.parse(masked.body) as unknown);
    }
    if (!members) return unavailable();
    return NextResponse.json(applyMemberFilter(members, filter), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    if (error instanceof ScopeQueryError || error instanceof AcademicScopePolicyError) {
      return levelMembersError(503, 'Academic scope is unavailable', 'SCOPE_CONFIGURATION_ERROR');
    }
    console.error('[bff] OLAP level members request failed', error);
    return unavailable();
  }
}

export const GET = proxy;
export const HEAD = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;

class ScopeQueryError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = 'ScopeQueryError';
  }
}

function applyScopeToQueryModel(
  value: unknown,
  scopeFilter: ReturnType<typeof buildAcademicScopeFilter>,
): unknown {
  if (!scopeFilter) return value;
  if (!isRecord(value) || value.type !== 'QUERYMODEL' || !isRecord(value.queryModel)) {
    throw new ScopeQueryError(
      'Scoped roles can execute only structured OLAP queries',
      'SCOPED_QUERY_MODEL_REQUIRED',
    );
  }
  const model = value.queryModel;
  if (!isRecord(model.axes)) {
    throw new ScopeQueryError('OLAP query axes are required', 'INVALID_QUERY');
  }
  const axes = model.axes;
  const allAxes = ['FILTER', 'COLUMNS', 'ROWS', 'PAGES'];
  for (const axisName of allAxes) {
    const axis = axes[axisName];
    if (!isRecord(axis)) {
      throw new ScopeQueryError('OLAP query axes are invalid', 'INVALID_QUERY');
    }
    if (typeof axis.mdx === 'string' && axis.mdx.trim()) {
      throw new ScopeQueryError(
        'Raw MDX is not allowed for faculty or career scoped roles',
        'SCOPED_MDX_NOT_ALLOWED',
      );
    }
    if (!Array.isArray(axis.hierarchies)) {
      throw new ScopeQueryError('OLAP query hierarchies are invalid', 'INVALID_QUERY');
    }
    const overridden = axis.hierarchies.some((item) => {
      if (!isRecord(item)) return false;
      const dimension = typeof item.dimension === 'string' ? item.dimension : '';
      const hierarchy = typeof item.name === 'string' ? item.name : '';
      return (
        dimension.toLocaleLowerCase() === scopeFilter.dimension.toLocaleLowerCase() ||
        hierarchy.toLocaleLowerCase() === scopeFilter.hierarchy.toLocaleLowerCase() ||
        hierarchy.toLocaleLowerCase() === scopeFilter.hierarchyUniqueName.toLocaleLowerCase()
      );
    });
    if (overridden) {
      throw new ScopeQueryError(
        'Academic scope is controlled by the server',
        'SCOPE_FILTER_IMMUTABLE',
      );
    }
  }

  const filterAxis = axes.FILTER as Record<string, unknown>;
  const hierarchies = filterAxis.hierarchies as unknown[];
  hierarchies.push({
    name: scopeFilter.hierarchyUniqueName,
    caption: scopeFilter.hierarchy,
    dimension: scopeFilter.dimension,
    levels: {
      [scopeFilter.level]: {
        name: scopeFilter.level,
        selection: {
          type: 'INCLUSION',
          members: scopeFilter.members.map((uniqueName) => ({
            name: uniqueName,
            uniqueName,
            caption: uniqueName,
          })),
        },
      },
    },
    cmembers: {},
  });
  return value;
}

function rejectPrivacyMeasure(value: unknown): void {
  if (!isRecord(value)) return;
  const queryModel = isRecord(value.queryModel) ? value.queryModel : null;
  const details = queryModel && isRecord(queryModel.details)
    ? queryModel.details
    : null;
  const measures = details && Array.isArray(details.measures)
    ? details.measures
    : [];
  const requested = measures.some(
    (measure) =>
      isRecord(measure) &&
      ((typeof measure.name === 'string' &&
        measure.name.trim().toLocaleLowerCase() === PRIVACY_COUNT_MEASURE) ||
        (typeof measure.uniqueName === 'string' &&
          measure.uniqueName.toLocaleLowerCase().includes(PRIVACY_COUNT_MEASURE))),
  );
  const mdx = typeof value.mdx === 'string' ? value.mdx : '';
  if (requested || mdx.toLocaleLowerCase().includes(PRIVACY_COUNT_MEASURE)) {
    throw new ScopeQueryError(
      'The internal privacy measure is not available to portal users',
      'MEASURE_FORBIDDEN',
    );
  }
}

function hasEntries(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (isRecord(value)) return Object.keys(value).length > 0;
  return false;
}

/**
 * Calculated members/measures/sets can read cells other than the displayed tuple, or scale the
 * privacy count itself, so they defeat the per-tuple k check. The workspace UI never sends them
 * (they are not used in olap-query-workspace.tsx), so every non-admin scope rejects them.
 * Saiku evidence: Fat.convert applies model.calculatedMembers / calculatedMeasures
 * (Fat.java:77-80), ThinHierarchy.cmembers (Fat.java:338) and namedSets as WITH definitions.
 * An empty `cmembers: {}` (added by applyScopeToQueryModel) is fine.
 *
 *
 * `axis.mdx` is rejected outright (AXIS_MDX_FORBIDDEN): a `Filter(members, [Measures].[X] > n)`
 * repeated over n is an oracle that reconstructs the exact value of any masked cell. Saiku splices
 * it as a set expression (Fat.java:456).
 *
 * `axis.filters` use a strict allowlist (AXIS_FILTER_FORBIDDEN): only `{filterType, count}` or
 * `{filterType, count, measure}` with filterType TopCount (BottomCount is hidden: NON EMPTY drops the
 * empty members it ranks lowest, so it returned fewer rows than asked), an integer count in 1..1000
 * and `measure` a plain `[Measures].[Name]` reference (never the privacy measure, never MDX); the
 * shape TopBottomCountModal produces. Saiku's own filter shape (`flavour`, `expressions`) stays
 * forbidden: translateAxisFilters() builds it server-side. `axis.sortOrder` and
 * `axis.sortEvaluationLiteral` are validated the same way (AXIS_SORT_FORBIDDEN). Accepted
 * limitation: Top/Bottom and sorting reveal the ordering among members, not their values.
 */
function rejectCalculatedDefinitions(value: unknown): void {
  const forbidden = () =>
    new ScopeQueryError(
      'Calculated members, measures and sets are not available for this role',
      'CALCULATED_MEMBERS_FORBIDDEN',
    );
  if (!isRecord(value) || !isRecord(value.queryModel)) return;
  const model = value.queryModel;
  if (
    hasEntries(model.calculatedMeasures) ||
    hasEntries(model.calculatedMembers) ||
    hasEntries(model.namedSets)
  ) {
    throw forbidden();
  }
  if (!isRecord(model.axes)) return;
  for (const axis of Object.values(model.axes)) {
    if (!isRecord(axis)) continue;
    if (typeof axis.mdx === 'string' && axis.mdx.trim()) {
      throw new ScopeQueryError('Custom MDX on axes is not available for this role', 'AXIS_MDX_FORBIDDEN');
    }
    if (axis.filters !== undefined && axis.filters !== null) {
      if (!Array.isArray(axis.filters) || !axis.filters.every(isAllowedAxisFilter)) {
        throw new ScopeQueryError(
          'Only TopCount axis limits are available for this role',
          'AXIS_FILTER_FORBIDDEN',
        );
      }
    }
    if (!isAllowedAxisSort(axis)) {
      throw new ScopeQueryError(
        'Only ordering by a cube measure is available for this role',
        'AXIS_SORT_FORBIDDEN',
      );
    }
    if (!Array.isArray(axis.hierarchies)) continue;
    for (const hierarchy of axis.hierarchies) {
      if (!isRecord(hierarchy)) continue;
      if (hasEntries(hierarchy.cmembers) || hasEntries(hierarchy.calculatedMembers)) throw forbidden();
      if (isRecord(hierarchy.levels)) {
        for (const level of Object.values(hierarchy.levels)) {
          if (isRecord(level) && (hasEntries(level.cmembers) || hasEntries(level.calculatedMembers))) {
            throw forbidden();
          }
        }
      }
    }
  }
}

/** `[Measures].[Name]` with no nested brackets: a measure reference, never an MDX expression. */
const MEASURE_REFERENCE = /^\[Measures\]\.\[[^[\]]+\]$/;

function isMeasureReference(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    MEASURE_REFERENCE.test(value) &&
    !value.toLocaleLowerCase().includes(PRIVACY_COUNT_MEASURE)
  );
}

function isAllowedAxisSort(axis: Record<string, unknown>): boolean {
  const { sortOrder, sortEvaluationLiteral } = axis;
  const orderOk =
    sortOrder === undefined ||
    sortOrder === null ||
    (typeof sortOrder === 'string' && ['ASC', 'BASC', 'DESC', 'BDESC'].includes(sortOrder));
  const literalOk =
    sortEvaluationLiteral === undefined ||
    sortEvaluationLiteral === null ||
    isMeasureReference(sortEvaluationLiteral);
  return orderOk && literalOk;
}

/**
 * Rewrites the validated client filters `{filterType, count, measure?}` into the filter olap-service
 * executes: `{flavour: 'N', operator: null, function, expressions: [count, measure]}` (live-verified
 * to produce TopCount/BottomCount). Without `measure` the first requested measure ranks.
 */
function translateAxisFilters(value: unknown): void {
  if (!isRecord(value) || !isRecord(value.queryModel)) return;
  const model = value.queryModel;
  if (!isRecord(model.axes)) return;
  const details = isRecord(model.details) ? model.details : {};
  const firstMeasure = (Array.isArray(details.measures) ? details.measures : []).find(
    (measure): measure is Record<string, unknown> =>
      isRecord(measure) && isMeasureReference(measure.uniqueName),
  )?.uniqueName as string | undefined;
  for (const axis of Object.values(model.axes)) {
    if (!isRecord(axis) || !Array.isArray(axis.filters) || axis.filters.length === 0) continue;
    axis.filters = axis.filters.map((filter) => {
      const { filterType, count, measure } = filter as Record<string, unknown>;
      const ranking = measure ?? firstMeasure;
      if (!isMeasureReference(ranking)) {
        throw new ScopeQueryError(
          'Top/Bottom needs a measure to rank by',
          'AXIS_FILTER_FORBIDDEN',
        );
      }
      return {
        flavour: 'N',
        operator: null,
        function: filterType,
        expressions: [String(count), ranking],
      };
    });
  }
}

function isAllowedAxisFilter(filter: unknown): boolean {
  if (!isRecord(filter)) return false;
  const keys = Object.keys(filter);
  return (
    keys.length >= 2 &&
    keys.length <= 3 &&
    keys.every((key) => ['filterType', 'count', 'measure'].includes(key)) &&
    (!keys.includes('measure') || isMeasureReference(filter.measure)) &&
    keys.includes('filterType') &&
    keys.includes('count') &&
    filter.filterType === 'TopCount' &&
    typeof filter.count === 'number' &&
    Number.isInteger(filter.count) &&
    filter.count >= 1 &&
    filter.count <= 1000
  );
}

/**
 * Final shape of a non-admin execute query: structured model only, privacy measure injected on
 * the COLUMNS measure axis, and no totals (Saiku would compute them from unmasked data).
 *
 * Decisions: raw MDX is rejected (no way to inject the measure), and a measures axis other than
 * COLUMNS is rejected with 400 instead of silently rewritten, because moving measures changes the
 * layout the user asked for; the UI always uses COLUMNS.
 */
/**
 * Removes every total Saiku could compute: axis totals and per-level totals. The JSON name of both
 * is `aggregators` (ThinAxis/ThinLevel getters); olap-service rejects unknown fields with 400, so a
 * stray `aggs` key from the Java field name must not be sent.
 */
function clearAxisTotals(axis: Record<string, unknown>): void {
  delete axis.aggs;
  axis.aggregators = [];
  if (!Array.isArray(axis.hierarchies)) return;
  for (const hierarchy of axis.hierarchies) {
    if (!isRecord(hierarchy) || !isRecord(hierarchy.levels)) continue;
    for (const level of Object.values(hierarchy.levels)) {
      if (isRecord(level)) level.aggregators = [];
    }
  }
}

function prepareQueryForPrivacy(value: unknown): unknown {
  if (!isRecord(value) || value.type !== 'QUERYMODEL' || !isRecord(value.queryModel)) {
    throw new ScopeQueryError(
      'Only structured OLAP queries can be executed with this role',
      'SCOPED_QUERY_MODEL_REQUIRED',
    );
  }
  const model = value.queryModel;
  const details = isRecord(model.details) ? model.details : {};
  if (details.axis !== undefined && details.axis !== null && details.axis !== 'COLUMNS') {
    throw new ScopeQueryError(
      'Measures must be placed on the COLUMNS axis',
      'MEASURES_AXIS_UNSUPPORTED',
    );
  }
  const measures = Array.isArray(details.measures) ? details.measures : [];
  model.details = {
    ...details,
    axis: 'COLUMNS',
    measures: [
      ...measures,
      {
        name: PRIVACY_MEASURE_NAME,
        uniqueName: `[Measures].[${PRIVACY_MEASURE_NAME}]`,
        caption: PRIVACY_MEASURE_NAME,
        type: 'EXACT',
      },
    ],
  };
  model.visualTotals = false;
  model.visualTotalsPattern = null;
  if (isRecord(model.axes)) {
    for (const axis of Object.values(model.axes)) {
      if (isRecord(axis)) clearAxisTotals(axis);
    }
  }
  return value;
}

type MaskedExecuteResponse =
  | { kind: 'masked'; body: string }
  | { kind: 'passthrough' }
  | { kind: 'error' };

/** Parses the upstream execute body and masks it; never returns an unmasked cellset. */
function maskExecuteResponse(body: ArrayBuffer, upstreamOk: boolean): MaskedExecuteResponse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(body)) as unknown;
  } catch {
    // A non-JSON error body cannot carry a JSON cellset; a non-JSON success cannot be verified.
    return upstreamOk ? { kind: 'error' } : { kind: 'passthrough' };
  }
  if (!upstreamOk && isRecord(parsed) && (parsed.cellset === null || parsed.cellset === undefined)) {
    return { kind: 'passthrough' };
  }
  try {
    const masked = maskCellsetBelowK(parsed);
    removePrivacyMeasureFromEchoedQuery(masked);
    return { kind: 'masked', body: JSON.stringify(masked) };
  } catch (error) {
    if (!(error instanceof PrivacyEnforcementError)) throw error;
    console.error('[bff] OLAP privacy enforcement failed', error.message);
    return { kind: 'error' };
  }
}

/** Saiku echoes the executed query; hide the injected privacy measure so a client re-send is not rejected. */
function removePrivacyMeasureFromEchoedQuery(result: Record<string, unknown>): void {
  const query = result.query;
  const details = isRecord(query) && isRecord(query.queryModel) && isRecord(query.queryModel.details)
    ? query.queryModel.details
    : null;
  if (details && Array.isArray(details.measures)) {
    details.measures = details.measures.filter(
      (measure) =>
        !isRecord(measure) ||
        !(
          (typeof measure.name === 'string' && isPrivacyCountMeasure(measure.name)) ||
          (typeof measure.uniqueName === 'string' &&
            measure.uniqueName.toLocaleLowerCase().includes(PRIVACY_COUNT_MEASURE))
        ),
    );
  }
}

function hidePrivacyMeasure(body: ArrayBuffer, contentType: string | null): ArrayBuffer {
  if (!contentType?.includes('application/json')) return body;
  try {
    const metadata = JSON.parse(new TextDecoder().decode(body)) as unknown;
    if (!isRecord(metadata)) return body;
    if (Array.isArray(metadata.measures)) {
      metadata.measures = metadata.measures.filter(
        (measure) =>
          !isRecord(measure) ||
          (typeof measure.name === 'string' &&
            measure.name.trim().toLocaleLowerCase() !== PRIVACY_COUNT_MEASURE &&
            (typeof measure.uniqueName !== 'string' ||
              !measure.uniqueName.toLocaleLowerCase().includes(PRIVACY_COUNT_MEASURE))),
      );
    } else if (isRecord(metadata.measures)) {
      metadata.measures = Object.fromEntries(
        Object.entries(metadata.measures).filter(([key, measure]) => {
          const name = isRecord(measure) && typeof measure.name === 'string'
            ? measure.name
            : key;
          const uniqueName = isRecord(measure) && typeof measure.uniqueName === 'string'
            ? measure.uniqueName
            : '';
          return name.trim().toLocaleLowerCase() !== PRIVACY_COUNT_MEASURE &&
            !uniqueName.toLocaleLowerCase().includes(PRIVACY_COUNT_MEASURE);
        }),
      );
    } else {
      return body;
    }
    const encoded = new TextEncoder().encode(JSON.stringify(metadata));
    return encoded.buffer.slice(
      encoded.byteOffset,
      encoded.byteOffset + encoded.byteLength,
    ) as ArrayBuffer;
  } catch {
    // Preserve the upstream response if its metadata envelope is unexpected.
    return body;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
