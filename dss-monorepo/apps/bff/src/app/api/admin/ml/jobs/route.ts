import { listMlJobs, type MlJobListQuery } from '@dss-monorepo/ml-connector';
import { toPage } from '@dss-monorepo/list-query';

import { ML_JOBS_LIST_POLICY } from '../../../_lib/list-policies';
import { readListQuery } from '../../../_lib/list-query';
import { ML_PERMISSIONS, withPrediction } from '../_lib/ml-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Jobs of every operator (training, extraction, forecast), newest first, as a `Page`. */
export async function GET(request: Request): Promise<Response> {
  const parsed = readListQuery(request, ML_JOBS_LIST_POLICY);
  if (!parsed.ok) return parsed.response;
  const { query } = parsed;
  const filters = query.filters as Record<string, string | undefined>;
  const upstream: MlJobListQuery = {
    kind: filters['kind'] as MlJobListQuery['kind'],
    status: filters['status'] as MlJobListQuery['status'],
    studyId: filters['study_id'],
    q: query.q,
    submittedBy: filters['submitted_by'],
    createdFrom: filters['created_from'],
    createdTo: filters['created_to'],
    limit: query.size,
    offset: query.page * query.size,
  };
  return withPrediction(request, [ML_PERMISSIONS.TRAIN], async ({ serviceUrl, token, options }) => {
    const page = await listMlJobs(serviceUrl, token, upstream, options);
    return toPage(
      { items: page.items, page: query.page, size: query.size, totalElements: page.total, totalPages: Math.ceil(page.total / query.size) },
      query.sort,
    );
  });
}
