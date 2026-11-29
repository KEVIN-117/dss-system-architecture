/**
 * Server-side k-anonymity (small-cell suppression) for OLAP results returned to clients.
 *
 * Why the BFF enforces this itself: Saiku's `KAnonymityFilter` only recognises a count
 * column whose caption matches `\bcounts?\b`. The published cubes expose the Spanish measure
 * "Conteo de privacidad", which never matches, so Saiku masks nothing. Every result served
 * to a client must therefore be filtered here before it leaves the BFF.
 *
 * Pure functions, no I/O. Two variants share the constants, `isPrivacyCountMeasure` and
 * `PrivacyEnforcementError`: `maskRecordsBelowK` (AI `format=records`) and
 * `maskCellsetBelowK` (Saiku `query/execute` QueryResult, `CellEntry[][]`).
 */

/** Internal count measure every published academic cube must expose. Never visible to clients. */
export const PRIVACY_COUNT_MEASURE = 'Conteo de privacidad';

/**
 * Minimum number of underlying students for a cell to be publishable.
 * Deliberately a constant: it must not be lowered through configuration.
 */
export const PRIVACY_K = 5;

/** Separator Saiku uses to join multi-axis column captions in records keys (`Q1 | Measure`). */
const COLUMN_SEGMENT_SEPARATOR = ' | ';

/** Raised when k-anonymity cannot be verified; callers must fail closed (no data). */
export class PrivacyEnforcementError extends Error {
  readonly code = 'PRIVACY_ENFORCEMENT_FAILED';
  constructor(message: string) {
    super(message);
    this.name = 'PrivacyEnforcementError';
  }
}

export function normalizeMeasureName(name: string): string {
  return name.trim().toLocaleLowerCase();
}

/** True when `name` (a measure object or a bare name) is the reserved privacy count measure. */
export function isPrivacyCountMeasure(measure: string | { name: string }): boolean {
  const name = typeof measure === 'string' ? measure : measure.name;
  return normalizeMeasureName(name) === normalizeMeasureName(PRIVACY_COUNT_MEASURE);
}

export interface MaskRecordsOptions {
  /** Measure names requested by the client (captions or names); used to classify keys as measures. */
  requestedMeasures?: readonly string[];
  /** `metadata` of the AI query response; its `measures` / `columns` captions classify keys as measures. */
  metadata?: Record<string, unknown> | null;
}

export interface MaskRecordsResult {
  rows: Array<Record<string, unknown>>;
  /** Rows in which at least one measure cell was nulled because its count was below k. */
  maskedRows: number;
}

function segments(key: string): string[] {
  return key.split(COLUMN_SEGMENT_SEPARATOR).map(normalizeMeasureName);
}

/** Index of the privacy segment in a (possibly multi-axis) column key, or -1. */
function privacySegmentIndex(key: string): number {
  return segments(key).findIndex((segment) => segment === normalizeMeasureName(PRIVACY_COUNT_MEASURE));
}

function metadataMeasureNames(metadata: Record<string, unknown> | null | undefined): string[] {
  if (!metadata) return [];
  const names: string[] = [];
  if (Array.isArray(metadata.measures)) {
    for (const item of metadata.measures) if (typeof item === 'string') names.push(item);
  }
  if (Array.isArray(metadata.columns)) {
    for (const item of metadata.columns) {
      if (typeof item === 'string') names.push(item);
      else if (item && typeof item === 'object') {
        const { name, caption } = item as { name?: unknown; caption?: unknown };
        if (typeof caption === 'string') names.push(caption);
        if (typeof name === 'string') names.push(name);
      }
    }
  }
  return names;
}

/** Reads the numeric count of a records cell: a bare number or an AiCell `{ value }`. */
function cellCount(cell: unknown): number | null {
  const raw = cell !== null && typeof cell === 'object' ? (cell as { value?: unknown }).value : cell;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

/**
 * Applies k-anonymity to a Saiku `format=records` result and removes the privacy column.
 *
 * Records shape: one object per row; row-header (dimension) cells are plain strings keyed by
 * the level caption, measure cells are AiCell objects (`{ value, formatted, ... }`) keyed by
 * the column caption. With a columns axis the key is the joined caption (`2026-1 | Measure`),
 * so each measure column is paired with the privacy column of the same column group.
 *
 * A measure cell is published ONLY when its paired privacy count is a finite number >= PRIVACY_K;
 * otherwise (below k, zero, null, NaN, non-numeric, or no paired count) it is set to null.
 * Dimension cells are never altered.
 *
 * @throws PrivacyEnforcementError when rows exist but no privacy column is present (fail closed).
 */
export function maskRecordsBelowK(
  rows: ReadonlyArray<Record<string, unknown>>,
  options: MaskRecordsOptions = {},
): MaskRecordsResult {
  if (rows.length === 0) return { rows: [], maskedRows: 0 };

  const keys = new Set<string>();
  for (const row of rows) for (const key of Object.keys(row)) keys.add(key);

  const privacyKeys = [...keys].filter((key) => privacySegmentIndex(key) >= 0);
  if (privacyKeys.length === 0) {
    throw new PrivacyEnforcementError('The OLAP result does not include the privacy count; refusing to publish it');
  }

  const declared = new Set(
    [...(options.requestedMeasures ?? []), ...metadataMeasureNames(options.metadata)].map(normalizeMeasureName),
  );
  const privacySet = new Set(privacyKeys);
  const measureKeys = [...keys].filter((key) => {
    if (privacySet.has(key)) return false;
    if (declared.has(normalizeMeasureName(key)) || segments(key).some((segment) => declared.has(segment))) return true;
    // Row-header (dimension) cells are always plain strings; anything else is a measure cell.
    return rows.some((row) => key in row && typeof row[key] !== 'string');
  });

  // Pair each measure column with the privacy column that differs from it only in the
  // measure segment position (flat keys: the single privacy column).
  const partnerOf = new Map<string, string | null>();
  for (const key of measureKeys) {
    const keySegments = segments(key);
    const partners = privacyKeys.filter((privacyKey) => {
      const privacySegments = segments(privacyKey);
      const index = privacySegmentIndex(privacyKey);
      return privacySegments.length === keySegments.length
        && privacySegments.every((segment, i) => i === index || segment === keySegments[i]);
    });
    partnerOf.set(key, partners.length === 1 ? partners[0] : null);
  }

  let maskedRows = 0;
  const masked = rows.map((row) => {
    const out: Record<string, unknown> = {};
    let rowMasked = false;
    for (const [key, value] of Object.entries(row)) {
      if (privacySet.has(key)) continue;
      if (!partnerOf.has(key)) { out[key] = value; continue; }
      const partner = partnerOf.get(key) ?? null;
      const count = partner === null ? null : cellCount(row[partner]);
      if (count !== null && count >= PRIVACY_K) { out[key] = value; continue; }
      out[key] = null;
      rowMasked = true;
    }
    if (rowMasked) maskedRows += 1;
    return out;
  });

  return { rows: masked, maskedRows };
}

/* ------------------------------------------------------------------------------------------
 * Cellset variant (Saiku `POST query/execute`, JSON).
 *
 * Wire shape relied on (olap-service/saiku-core):
 *  - saiku-web/.../rest/objects/resultset/QueryResult.java: `cellset` (Cell[][]), `rowTotalsLists`,
 *    `colTotalsLists`, `runtime`, `error`, `status`, `code`, `ref`, `height`, `width`, `query`,
 *    `topOffset`, `leftOffset`. An error envelope has `cellset: null` and `error` set.
 *  - saiku-web/.../resultset/Cell.java: `{ value: string, type, properties }`; type enum
 *    ROW_HEADER | ROW_HEADER_HEADER | COLUMN_HEADER | DATA_CELL | EMPTY | UNKNOWN | ERROR.
 *  - saiku-web/.../rest/util/RestUtil.java `convert(CellDataSet, int)`: the first N rows are the
 *    column-header rows (all COLUMN_HEADER, or ROW_HEADER_HEADER for the top-left fillers), then one
 *    row per body row whose member cells are ROW_HEADER and whose data cells are DATA_CELL
 *    (`properties.raw` = raw number, `properties.position`). Untranslatable cells serialise as null.
 *    Member cells carry `properties.uniquename`.
 * ---------------------------------------------------------------------------------------- */

type JsonRecord = Record<string, unknown>;

/** Top-level QueryResult fields that are safe to forward. Everything else (totals, unknown keys) is dropped. */
const CELLSET_FORWARDED_KEYS = [
  'runtime', 'error', 'status', 'code', 'ref', 'height', 'width', 'topOffset', 'leftOffset', 'query',
] as const;

const HEADER_CELL_TYPES = new Set(['COLUMN_HEADER', 'ROW_HEADER_HEADER']);
const COLUMN_KEY_FIELD_SEPARATOR = '\u0001';
const COLUMN_KEY_ROW_SEPARATOR = '\u0002';

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cellType(cell: unknown): string {
  return isJsonRecord(cell) && typeof cell.type === 'string' ? cell.type : '';
}

function cellProperty(cell: unknown, name: string): string {
  if (!isJsonRecord(cell) || !isJsonRecord(cell.properties)) return '';
  const value = cell.properties[name];
  return typeof value === 'string' ? value : '';
}

/** True when a header cell names the privacy measure (caption, uniqueName, caption/name property). */
function isPrivacyHeaderCell(cell: unknown): boolean {
  if (!isJsonRecord(cell)) return false;
  if (typeof cell.value === 'string' && isPrivacyCountMeasure(cell.value)) return true;
  const needle = normalizeMeasureName(PRIVACY_COUNT_MEASURE);
  return ['uniquename', 'uniqueName', 'caption', 'name'].some((property) => {
    const text = cellProperty(cell, property);
    return text !== '' && (isPrivacyCountMeasure(text) || normalizeMeasureName(text).includes(`[${needle}]`));
  });
}

function headerCellKey(cell: unknown): string {
  const value = isJsonRecord(cell) && typeof cell.value === 'string' ? cell.value : '';
  return `${value}${COLUMN_KEY_FIELD_SEPARATOR}${cellProperty(cell, 'uniquename')}`;
}

/** Numeric count of a privacy DATA_CELL: `properties.raw` first, then a plain unformatted `value`. */
function privacyCellCount(cell: unknown): number | null {
  if (!isJsonRecord(cell) || cell.type !== 'DATA_CELL') return null;
  const raw = cellProperty(cell, 'raw').trim();
  if (raw !== '') {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  const value = typeof cell.value === 'string' ? cell.value.trim() : '';
  return /^\d+(\.\d+)?$/.test(value) ? Number(value) : null;
}

/** Same representation Saiku uses for an absent cell; CellsetTable renders it as an em dash and it is not drillable. */
function blankCell(): JsonRecord {
  return { value: '', type: 'EMPTY', properties: {} };
}

/**
 * Applies k-anonymity to a Saiku `query/execute` JSON QueryResult for a non-admin caller.
 *
 * - Every non-row-header body cell is published ONLY when the privacy cell of the same column tuple
 *   (identical caption + uniquename in every column-header row except the measure row) is a finite
 *   number >= PRIVACY_K; otherwise it is replaced by an EMPTY blank cell. No unique pair -> blank.
 * - Privacy columns are removed from every row and `width` is reduced accordingly.
 * - `rowTotalsLists` / `colTotalsLists` (and any unknown top-level key) are dropped: totals enable
 *   differencing attacks and are not masked.
 * - Error envelopes (`cellset` null/absent with a string `error`) are returned without cells.
 * Pure: the input is never mutated.
 *
 * @param input parsed QueryResult object, or its JSON text.
 * @throws PrivacyEnforcementError (fail closed) when the input is not parseable, data cells exist but no
 *   privacy column does, measures sit on the ROWS axis, or the grid layout is not recognised.
 */
export function maskCellsetBelowK(input: unknown): JsonRecord {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input) as unknown;
    } catch {
      throw new PrivacyEnforcementError('The OLAP result is not valid JSON; refusing to publish it');
    }
  }
  if (!isJsonRecord(parsed)) {
    throw new PrivacyEnforcementError('The OLAP result is not a QueryResult object; refusing to publish it');
  }

  const out: JsonRecord = {};
  for (const key of CELLSET_FORWARDED_KEYS) {
    if (key in parsed) out[key] = structuredClone(parsed[key]);
  }

  const cellset = parsed.cellset;
  if (cellset === null || cellset === undefined) {
    if (typeof parsed.error === 'string') return out;
    throw new PrivacyEnforcementError('The OLAP result has no cellset; refusing to publish it');
  }
  if (!Array.isArray(cellset) || cellset.some((row) => !Array.isArray(row))) {
    throw new PrivacyEnforcementError('The OLAP cellset layout is not recognised; refusing to publish it');
  }
  const rows = structuredClone(cellset) as unknown[][];
  const width = rows.length > 0 ? rows[0].length : 0;
  if (rows.some((row) => row.length !== width)) {
    throw new PrivacyEnforcementError('The OLAP cellset rows are ragged; refusing to publish it');
  }

  // Leading rows made only of column-header cells are the header block; the rest are body rows.
  let headerCount = 0;
  while (
    headerCount < rows.length &&
    rows[headerCount].every((cell) => cell === null || HEADER_CELL_TYPES.has(cellType(cell)))
  ) headerCount += 1;
  const headerRows = rows.slice(0, headerCount);
  const bodyRows = rows.slice(headerCount);

  // Measures on the ROWS axis (privacy shown as a row header) cannot be paired by column.
  const rowHeaderIsPrivacy = (cell: unknown) =>
    (cellType(cell) === 'ROW_HEADER' || cellType(cell) === 'ROW_HEADER_HEADER') && isPrivacyHeaderCell(cell);
  if (rows.some((row) => row.some(rowHeaderIsPrivacy))) {
    throw new PrivacyEnforcementError('Measures on the ROWS axis are not supported; refusing to publish the result');
  }

  const privacyCells: Array<{ row: number; col: number }> = [];
  headerRows.forEach((row, r) => row.forEach((cell, c) => {
    if (cellType(cell) === 'COLUMN_HEADER' && isPrivacyHeaderCell(cell)) privacyCells.push({ row: r, col: c });
  }));

  const hasDataCells = bodyRows.some((row) => row.some((cell) => cell !== null && cellType(cell) !== 'ROW_HEADER'));
  if (privacyCells.length === 0) {
    if (hasDataCells) {
      throw new PrivacyEnforcementError('The OLAP result does not include the privacy count; refusing to publish it');
    }
    out.cellset = rows;
    return out;
  }

  const measureRow = privacyCells[0].row;
  if (privacyCells.some((cell) => cell.row !== measureRow)) {
    throw new PrivacyEnforcementError('The privacy measure appears on several header rows; refusing to publish it');
  }
  const privacyColumns = new Set(privacyCells.map((cell) => cell.col));

  const columnKey = (col: number): string =>
    headerRows
      .filter((_row, r) => r !== measureRow)
      .map((row) => headerCellKey(row[col]))
      .join(COLUMN_KEY_ROW_SEPARATOR);
  const privacyByKey = new Map<string, number[]>();
  for (const col of privacyColumns) {
    const key = columnKey(col);
    privacyByKey.set(key, [...(privacyByKey.get(key) ?? []), col]);
  }
  const partnerCache = new Map<number, number>();
  const partnerOf = (col: number): number => {
    const cached = partnerCache.get(col);
    if (cached !== undefined) return cached;
    const partners = privacyByKey.get(columnKey(col)) ?? [];
    const partner = partners.length === 1 ? partners[0] : -1;
    partnerCache.set(col, partner);
    return partner;
  };

  const maskedBody = bodyRows.map((row) => {
    const next: unknown[] = [];
    row.forEach((cell, col) => {
      if (privacyColumns.has(col)) return;
      if (cell === null || cellType(cell) === 'ROW_HEADER') { next.push(cell); return; }
      const partner = partnerOf(col);
      const count = partner >= 0 ? privacyCellCount(row[partner]) : null;
      next.push(count !== null && count >= PRIVACY_K ? cell : blankCell());
    });
    return next;
  });
  const strippedHeaders = headerRows.map((row) => row.filter((_cell, col) => !privacyColumns.has(col)));

  out.cellset = [...strippedHeaders, ...maskedBody];
  if (typeof out.width === 'number') out.width = Math.max(0, out.width - privacyColumns.size);
  return out;
}
