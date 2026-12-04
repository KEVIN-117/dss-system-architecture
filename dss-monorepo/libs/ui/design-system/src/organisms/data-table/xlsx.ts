import { neutralizeFormula } from './csv';

/** A cell value: text, a plain number, or a number with its display format (e.g. `'0.0%'`). */
export type XlsxValue = string | number | { value: number; format?: string };

export interface XlsxColumn<T> {
  header: string;
  get: (row: T) => XlsxValue;
}

// eslint-disable-next-line no-control-regex
const XML_INVALID = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

function safeText(value: string): string {
  return neutralizeFormula(value.replace(XML_INVALID, ''));
}

type WriteCell = { value: string; type: StringConstructor } | { value: number; type: NumberConstructor; format?: string };

function textCell(value: string): WriteCell {
  return { value: safeText(value), type: String };
}

function toCell(value: XlsxValue): WriteCell {
  if (typeof value === 'string') return textCell(value);
  const { value: n, format } = typeof value === 'number' ? { value, format: undefined } : value;
  if (!Number.isFinite(n)) return textCell('');
  return format ? { value: n, type: Number, format } : { value: n, type: Number };
}

export const XLSX_TIMEOUT_MS = 30_000;

/**
 * Two steps may never settle: loading the library chunk on a stalled connection, and `toBlob()`, because fflate zips
 * big sheets in a `blob:` worker with no `onerror` and the browser may block it.
 */
function withTimeout<V>(promise: Promise<V>): Promise<V> {
  return new Promise<V>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Se agotó el tiempo para generar el archivo de Excel.')),
      XLSX_TIMEOUT_MS,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function writeWorkbook<T>(rows: readonly T[], columns: readonly XlsxColumn<T>[]): Promise<Blob> {
  const { default: writeExcelFile } = await import('write-excel-file/universal');
  const sheet = [
    columns.map((c) => ({ ...textCell(c.header), fontWeight: 'bold' as const })),
    ...rows.map((row) => columns.map((c) => toCell(c.get(row)))),
  ];
  return writeExcelFile(sheet).toBlob();
}

/**
 * Builds the workbook: a header row and one row per item. The library is imported on demand, so portals that never
 * export do not download it. Rejects after `XLSX_TIMEOUT_MS`.
 */
export function buildXlsx<T>(rows: readonly T[], columns: readonly XlsxColumn<T>[]): Promise<Blob> {
  return withTimeout(writeWorkbook(rows, columns));
}

export async function downloadXlsx<T>(
  filename: string,
  rows: readonly T[],
  columns: readonly XlsxColumn<T>[],
): Promise<void> {
  const blob = await buildXlsx(rows, columns);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = /\.xlsx$/i.test(filename) ? filename : `${filename}.xlsx`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
