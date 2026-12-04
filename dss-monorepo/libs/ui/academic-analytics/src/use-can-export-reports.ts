'use client';
import { useAuth } from '@dss-monorepo/auth';

/** Permission that shows the export buttons of academic reports and OLAP results (EXP-005). */
export const REPORTS_EXPORT_PERMISSION = 'reports:export';

/**
 * Whether the signed-in user may export reports. It only decides which buttons the UI shows: the exported data is
 * already in the browser, and access to the views stays with `analytics:read` and the academic scope.
 */
export function useCanExportReports(): boolean {
  const { hasPermission } = useAuth();
  return hasPermission(REPORTS_EXPORT_PERMISSION);
}
