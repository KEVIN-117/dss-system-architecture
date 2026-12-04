import { NextResponse } from 'next/server';

import { invalidQuery } from './list-query';

/**
 * Query of `GET /api/prediction/v1/prediction-publications/export` (TBL-103.4): the same program, cut, event
 * type, sort, search and filters as the publication read (allowlists of prediction-service and of the
 * GraphQL `predictionPublication` query), without `limit`/`offset`: the export is not paged.
 */
const FORMATS = new Set(['csv', 'xlsx']);
const EVENT_TYPES = new Set(['program_dropout', 'student_backlog', 'student_gpa']);
const SORT_FIELDS = new Set(['event_probability', 'predicted_class', 'subject_ref', 'program_ref']);
const MAX_SORTS = 3;
const MAX_SEARCH = 64;
const MAX_FILTER_VALUES = 50;
const PROGRAM_REF = /^[A-Za-z0-9._-]{1,64}$/;
const CUT_ID = /^[A-Za-z0-9._-]{1,128}$/;
const CLASS_PATTERN = /^[A-Za-z0-9_]{1,64}$/;

export type PredictionExportQuery =
  | { ok: true; params: URLSearchParams }
  | { ok: false; response: NextResponse };

export function readPredictionExportQuery(request: Request): PredictionExportQuery {
  const source = new URL(request.url).searchParams;
  const params = new URLSearchParams();
  const errors: string[] = [];

  const programRef = source.get('program_ref') ?? '';
  const cutId = source.get('cut_id') ?? '';
  if (!PROGRAM_REF.test(programRef)) errors.push('program_ref no es válido.');
  if (!CUT_ID.test(cutId)) errors.push('cut_id no es válido.');
  params.set('program_ref', programRef);
  params.set('cut_id', cutId);

  // `format` is optional (CSV by default) but, when present, exactly once and either `csv` or `xlsx`.
  const formats = source.getAll('format');
  if (formats.length > 1) errors.push('format no puede repetirse.');
  else if (formats.length === 1) {
    if (FORMATS.has(formats[0])) params.set('format', formats[0]);
    else errors.push('format no es válido.');
  }

  const eventType = source.get('event_type');
  if (eventType !== null) {
    if (EVENT_TYPES.has(eventType)) params.set('event_type', eventType);
    else errors.push('event_type no es válido.');
  }

  const sorts = source.getAll('sort');
  if (sorts.length > MAX_SORTS) errors.push(`Se admiten como máximo ${MAX_SORTS} criterios de orden.`);
  const seen = new Set<string>();
  for (const value of sorts.slice(0, MAX_SORTS)) {
    const [field = '', direction = 'asc', ...rest] = value.split(',');
    if (!SORT_FIELDS.has(field) || rest.length > 0 || (direction !== 'asc' && direction !== 'desc')) {
      errors.push('Orden no válido.');
    } else if (seen.has(field)) {
      errors.push('Un campo de orden no puede repetirse.');
    } else {
      seen.add(field);
      params.append('sort', `${field},${direction}`);
    }
  }

  const q = source.get('q')?.trim();
  if (q) {
    if (q.length > MAX_SEARCH) errors.push(`La búsqueda admite como máximo ${MAX_SEARCH} caracteres.`);
    else params.set('q', q);
  }

  for (const [name, pattern] of [
    ['predicted_class', CLASS_PATTERN],
    ['result_program_ref', PROGRAM_REF],
  ] as const) {
    const values = source.getAll(name);
    if (values.length > MAX_FILTER_VALUES) errors.push(`Demasiados valores en ${name}.`);
    for (const value of values.slice(0, MAX_FILTER_VALUES)) {
      if (pattern.test(value)) params.append(name, value);
      else errors.push(`Valor no válido en ${name}.`);
    }
  }

  return errors.length > 0 ? { ok: false, response: invalidQuery(errors) } : { ok: true, params };
}
