import {
  createAcademicClosure,
  listAcademicClosures,
  type ClosureListQuery,
  type ClosureStatus,
} from '@dss-monorepo/dw-control-connector/server';

import { toPage, type ListQuery } from '@dss-monorepo/list-query';

import { ACADEMIC_CLOSURES_LIST_POLICY } from '../../../_lib/list-policies';
import { readListQuery } from '../../../_lib/list-query';
import {
  withDwControl,
  invalidDwRequest,
  readJsonBody,
} from '../_lib/dw-control-route';

export const runtime = 'nodejs';

export function GET(request: Request): Promise<Response> {
  const parsed = readListQuery(request, ACADEMIC_CLOSURES_LIST_POLICY);
  if (!parsed.ok) return Promise.resolve(parsed.response);
  const { query } = parsed;
  return withDwControl(
    request,
    'DW_CLOSURE_READ',
    async (config, _authentication, signal) =>
      toPage(await listAcademicClosures(config, toClosureQuery(query), signal), query.sort),
  );
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJsonBody(request);
  if (
    !isRecord(body) ||
    !isAllowedKeys(body, ['gestion', 'periodo', 'reason']) ||
    !Number.isInteger(body.gestion) ||
    !Number.isInteger(body.periodo) ||
    typeof body.reason !== 'string'
  ) {
    return invalidDwRequest();
  }
  return withDwControl(
    request,
    'DW_CLOSURE_MANAGE',
    (config, _authentication, signal) =>
      createAcademicClosure(
        config,
        {
          gestion: body.gestion as number,
          periodo: body.periodo as number,
          reason: body.reason as string,
        },
        signal,
      ),
    201,
  );
}

function toClosureQuery(query: ListQuery): ClosureListQuery {
  const { gestion, periodo, status } = query.filters as Record<string, string | undefined>;
  return {
    ...(gestion === undefined ? {} : { gestion: Number(gestion) }),
    ...(periodo === undefined ? {} : { periodo: Number(periodo) }),
    ...(status === undefined ? {} : { status: status as ClosureStatus }),
    sort: query.sort,
    page: query.page,
    size: query.size,
  };
}
function isAllowedKeys(
  value: Record<string, unknown>,
  allowed: string[],
): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
