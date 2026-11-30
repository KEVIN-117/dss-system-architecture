import {
  listEtlExecutions,
  type ExecutionKind,
  type ExecutionListQuery,
  type ExecutionStatus,
} from '@dss-monorepo/dw-control-connector/server';

import { toPage, type ListQuery } from '@dss-monorepo/list-query';

import { ETL_EXECUTIONS_LIST_POLICY } from '../../../../_lib/list-policies';
import { readListQuery } from '../../../../_lib/list-query';
import { withDwControl } from '../../_lib/dw-control-route';

export const runtime = 'nodejs';

export function GET(request: Request): Promise<Response> {
  const parsed = readListQuery(request, ETL_EXECUTIONS_LIST_POLICY);
  if (!parsed.ok) return Promise.resolve(parsed.response);
  const { query } = parsed;
  return withDwControl(
    request,
    'DW_ETL_MONITOR_READ',
    async (config, _authentication, signal) =>
      toPage(await listEtlExecutions(config, toExecutionQuery(query), signal), query.sort),
  );
}

function toExecutionQuery(query: ListQuery): ExecutionListQuery {
  const { status, executionKind, gestion, periodo, closureId } = query.filters as Record<string, string | undefined>;
  return {
    ...(status === undefined ? {} : { status: status as ExecutionStatus }),
    ...(executionKind === undefined ? {} : { executionKind: executionKind as ExecutionKind }),
    ...(gestion === undefined ? {} : { gestion: Number(gestion) }),
    ...(periodo === undefined ? {} : { periodo: Number(periodo) }),
    ...(closureId === undefined ? {} : { closureId: Number(closureId) }),
    sort: query.sort,
    page: query.page,
    size: query.size,
  };
}
