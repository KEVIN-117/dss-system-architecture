import { listAcademicClosureEvents } from '@dss-monorepo/dw-control-connector/server';

import { toPage } from '@dss-monorepo/list-query';

import { CLOSURE_EVENTS_LIST_POLICY } from '../../../../../_lib/list-policies';
import { readListQuery } from '../../../../../_lib/list-query';
import {
  invalidDwRequest,
  parsePositiveId,
  withDwControl,
} from '../../../_lib/dw-control-route';

export const runtime = 'nodejs';

export async function GET(
  request: Request,
  context: { params: Promise<{ closureId: string }> },
): Promise<Response> {
  const { closureId: rawId } = await context.params;
  const closureId = parsePositiveId(rawId);
  if (closureId === null) return invalidDwRequest('Invalid closure ID');
  const parsed = readListQuery(request, CLOSURE_EVENTS_LIST_POLICY);
  if (!parsed.ok) return parsed.response;
  const { query } = parsed;
  return withDwControl(
    request,
    'DW_CLOSURE_READ',
    async (config, _authentication, signal) =>
      toPage(
        await listAcademicClosureEvents(
          config,
          closureId,
          { sort: query.sort, page: query.page, size: query.size },
          signal,
        ),
        query.sort,
      ),
  );
}
