/**
 * CSV exports of the admin tables (TBL-103.4). The server builds the file (same filters and order as the table,
 * capped); the browser only downloads it from the BFF with the session cookie. A refusal (403 without the export
 * permission, 422 over the row cap, 400...) is shown with the server's own message.
 */
import { serializeListQuery } from '@dss-monorepo/list-query';

const BFF_BASE_URL = process.env.NEXT_PUBLIC_BFF_URL?.trim().replace(/\/$/, '') ?? '';

export interface UsersExportFilters {
  q?: string;
  role?: string;
  active?: boolean;
}

/** `GET /api/admin/users/export` with the filters of the table; no page or size, the export is not paged. */
export function usersExportUrl(filters: UsersExportFilters): string {
  const params = serializeListQuery({
    q: filters.q?.trim(),
    filters: {
      ...(filters.role ? { role: filters.role } : {}),
      ...(filters.active === undefined ? {} : { active: String(filters.active) }),
    },
  });
  const query = params.toString();
  return `${BFF_BASE_URL}/api/admin/users/export${query ? `?${query}` : ''}`;
}

/** `GET /api/admin/iam/audit/export` for already-serialized audit filters. */
export function auditExportUrlFrom(params: URLSearchParams): string {
  const query = params.toString();
  return `${BFF_BASE_URL}/api/admin/iam/audit/export${query ? `?${query}` : ''}`;
}

export class CsvExportError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'CsvExportError';
  }
}

/** `filename` of a `Content-Disposition: attachment` header, or the fallback. */
export function filenameFromDisposition(header: string | null, fallback: string): string {
  const match = header?.match(/filename="([^"\\/]+)"/i) ?? header?.match(/filename=([^;\s"\\/]+)/i);
  return match?.[1] ?? fallback;
}

async function exportError(response: Response): Promise<CsvExportError> {
  let message = `No se pudo exportar el CSV (${response.status}).`;
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null) {
      const { detail, error } = body as Record<string, unknown>;
      if (typeof detail === 'string' && detail.trim()) message = detail;
      else if (response.status === 403) message = 'Tu cuenta no tiene permiso para exportar.';
      else if (typeof error === 'string' && error.trim()) message = error;
    }
  } catch {
    if (response.status === 403) message = 'Tu cuenta no tiene permiso para exportar.';
  }
  return new CsvExportError(message, response.status);
}

/** Downloads `url` as a file through a temporary link; rejects with a {@link CsvExportError} on a refusal. */
export async function downloadCsvExport(url: string, fallbackFilename: string, signal?: AbortSignal): Promise<void> {
  const response = await fetch(url, {
    credentials: 'include',
    cache: 'no-store',
    headers: { Accept: 'text/csv' },
    signal,
  });
  if (!response.ok) throw await exportError(response);
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filenameFromDisposition(response.headers.get('content-disposition'), fallbackFilename);
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
