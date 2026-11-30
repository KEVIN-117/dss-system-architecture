import { proxyCsvExport } from '../../../_lib/csv-export';
import { USERS_LIST_POLICY } from '../../../_lib/list-policies';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/users/export — CSV of the users directory (TBL-103.4). Same filters, `q` and `sort` as
 * `GET /api/admin/users` (page and size are ignored); gated by `iam:users:export`, not by reading.
 */
export const GET = (request: Request) =>
  proxyCsvExport(request, {
    permission: 'iam:users:export',
    policy: USERS_LIST_POLICY,
    upstreamPath: '/admin/users/export',
  });
