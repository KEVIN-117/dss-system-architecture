import {
  launchEtlProcess,
  listEtlLaunches,
  type EtlLaunchStatus,
  type EtlLaunchTrigger,
  type LaunchEtlInput,
  type LaunchListQuery,
} from '@dss-monorepo/dw-control-connector/server';

import { toPage, type ListQuery } from '@dss-monorepo/list-query';

import { ETL_LAUNCHES_LIST_POLICY } from '../../../../_lib/list-policies';
import { readListQuery } from '../../../../_lib/list-query';
import {
  invalidDwRequest,
  readJsonBody,
  withDwControl,
} from '../../_lib/dw-control-route';
import { isRecord, isUuid, onlyKeys } from '../_lib/etl-request';

export const runtime = 'nodejs';

/** Launch history, newest first. `scheduleId` gives the fire history of a schedule. */
export function GET(request: Request): Promise<Response> {
  const parsed = readListQuery(request, ETL_LAUNCHES_LIST_POLICY);
  if (!parsed.ok) return Promise.resolve(parsed.response);
  const { query } = parsed;
  return withDwControl(
    request,
    'DW_ETL_MONITOR_READ',
    async (config, _authentication, signal) =>
      toPage(await listEtlLaunches(config, toLaunchQuery(query), signal), query.sort),
  );
}

/** Registers a launch and submits it to Hop Server (201). 409 when the process is already running. */
export async function POST(request: Request): Promise<Response> {
  const input = parseLaunch(await readJsonBody(request));
  if (!input) return invalidDwRequest('Invalid ETL launch request');
  return withDwControl(
    request,
    'DW_ETL_EXECUTE',
    (config, _authentication, signal) => launchEtlProcess(config, input, signal),
    201,
  );
}

function toLaunchQuery(query: ListQuery): LaunchListQuery {
  const { processCode, status, trigger, scheduleId, requestedFrom, requestedTo } = query.filters as Record<string, string | undefined>;
  return {
    ...(processCode === undefined ? {} : { processCode }),
    ...(status === undefined ? {} : { status: status as EtlLaunchStatus }),
    ...(trigger === undefined ? {} : { trigger: trigger as EtlLaunchTrigger }),
    ...(scheduleId === undefined ? {} : { scheduleId: Number(scheduleId) }),
    ...(requestedFrom === undefined ? {} : { requestedFrom }),
    ...(requestedTo === undefined ? {} : { requestedTo }),
    sort: query.sort,
    page: query.page,
    size: query.size,
  };
}

function parseLaunch(body: unknown): LaunchEtlInput | null {
  if (
    !isRecord(body) ||
    !onlyKeys(body, ['processCode', 'executionKind', 'closureId', 'retryOfRunId', 'runId']) ||
    typeof body.processCode !== 'string' ||
    (body.executionKind !== undefined &&
      body.executionKind !== 'CIERRE_ACADEMICO' &&
      body.executionKind !== 'REPROCESO') ||
    (body.closureId !== undefined &&
      !(typeof body.closureId === 'number' && Number.isSafeInteger(body.closureId) && body.closureId > 0)) ||
    (body.retryOfRunId !== undefined && !isUuid(body.retryOfRunId)) ||
    (body.runId !== undefined && !isUuid(body.runId))
  )
    return null;
  return {
    processCode: body.processCode,
    ...(body.executionKind === undefined
      ? {}
      : { executionKind: body.executionKind as 'CIERRE_ACADEMICO' | 'REPROCESO' }),
    ...(body.closureId === undefined ? {} : { closureId: body.closureId as number }),
    ...(body.retryOfRunId === undefined ? {} : { retryOfRunId: body.retryOfRunId as string }),
    ...(body.runId === undefined ? {} : { runId: body.runId as string }),
  };
}
