import { ETL_LAUNCH_STATUSES, ETL_LAUNCH_TRIGGERS } from '@dss-monorepo/dw-control-connector/server';

import type { BffListPolicy } from './list-query';

/**
 * One policy per list resource, reproducing what each route accepted before the shared contract.
 * Services that sort with a fixed ORDER BY use `upstreamSort: 'fixed'`, so `sortable` and `defaultSort`
 * describe that order. TBL-103 widens a resource by listing more fields in `sortable` and switching
 * `upstreamSort` to `'forwarded'` (done for users, audit and IAM clients in TBL-103.1 and for the four
 * dw-control listings in TBL-103.2; the `sortable` names are the allowlist each service enforces).
 */

const SAFE_INTEGER = /^\d{1,15}$/;

/** GET /api/admin/users (auth-service: sort allowlist username, name, email, active; ties by id). */
export const USERS_LIST_POLICY: BffListPolicy = {
  defaultSize: 20,
  maxSize: 500,
  sortable: ['username', 'name', 'email', 'active'],
  defaultSort: [{ field: 'username', direction: 'asc' }],
  search: { maxLength: 120 },
  filters: {
    role: { kind: 'text', maxLength: 50 },
    active: { kind: 'boolean' },
    facultyId: { kind: 'id', pattern: SAFE_INTEGER },
    careerId: { kind: 'id', pattern: /^[A-Za-z0-9]{3}$/ },
  },
  upstreamSort: 'forwarded',
};

/** GET /api/admin/iam/audit (auth-service: sort allowlist occurredAt, actor, action, outcome; ties by id DESC). */
export const AUDIT_LIST_POLICY: BffListPolicy = {
  defaultSize: 20,
  maxSize: 500,
  sortable: ['occurredAt', 'actor', 'action', 'outcome'],
  defaultSort: [{ field: 'occurredAt', direction: 'desc' }],
  search: { maxLength: 120 },
  filters: {
    actor: { kind: 'text', maxLength: 255 },
    action: { kind: 'text', maxLength: 100 },
    targetType: { kind: 'enum', values: ['USER', 'ROLE', 'PERMISSION', 'CLIENT'], multiple: true },
    targetId: { kind: 'text', maxLength: 255 },
    outcome: { kind: 'enum', values: ['PENDING', 'SUCCESS', 'FAILURE'] },
    from: { kind: 'date', format: 'datetime' },
    to: { kind: 'date', format: 'datetime' },
  },
  upstreamSort: 'forwarded',
  rejectUnknownParams: true,
};

/** GET /api/admin/iam/clients (auth-service: sort allowlist clientId, name, type, enabled; sorted and paged in memory). */
export const IAM_CLIENTS_LIST_POLICY: BffListPolicy = {
  defaultSize: 50,
  maxSize: 500,
  sortable: ['clientId', 'name', 'type', 'enabled'],
  defaultSort: [{ field: 'clientId', direction: 'asc' }],
  search: { maxLength: 64 },
  filters: {},
  upstreamSort: 'forwarded',
  rejectUnknownParams: true,
  upstreamSearchParam: 'search',
};

/** GET /api/admin/dw/etl/executions (dw-control: sort allowlist requestedAt, startedAt, endedAt, status, executionKind, gestion, periodo; ties by run_id; NULLS LAST). */
export const ETL_EXECUTIONS_LIST_POLICY: BffListPolicy = {
  defaultSize: 20,
  maxSize: 500,
  sortable: ['requestedAt', 'startedAt', 'endedAt', 'status', 'executionKind', 'gestion', 'periodo'],
  defaultSort: [{ field: 'requestedAt', direction: 'desc' }],
  search: false,
  filters: {
    status: {
      kind: 'enum',
      values: ['SOLICITADA', 'EN_EJECUCION', 'PUBLICANDO', 'EXITOSA', 'FALLIDA', 'CANCELADA'],
    },
    executionKind: { kind: 'enum', values: ['HISTORICA', 'CIERRE_ACADEMICO', 'REPROCESO'] },
    gestion: { kind: 'id', pattern: SAFE_INTEGER },
    periodo: { kind: 'id', pattern: SAFE_INTEGER },
    closureId: { kind: 'id', pattern: SAFE_INTEGER },
  },
  upstreamSort: 'forwarded',
  rejectUnknownParams: true,
};

/** GET /api/admin/dw/etl/launches (dw-control: sort allowlist requestedAt, startedAt, finishedAt, status, processCode, trigger; ties by launch_id; NULLS LAST; `requestedFrom` inclusive and `requestedTo` exclusive over the request instant). */
export const ETL_LAUNCHES_LIST_POLICY: BffListPolicy = {
  defaultSize: 20,
  maxSize: 500,
  sortable: ['requestedAt', 'startedAt', 'finishedAt', 'status', 'processCode', 'trigger'],
  defaultSort: [{ field: 'requestedAt', direction: 'desc' }],
  search: false,
  filters: {
    processCode: { kind: 'id', pattern: /^[A-Z][A-Z0-9_]{1,31}$/ },
    status: { kind: 'enum', values: ETL_LAUNCH_STATUSES },
    trigger: { kind: 'enum', values: ETL_LAUNCH_TRIGGERS },
    scheduleId: { kind: 'id', pattern: SAFE_INTEGER },
    requestedFrom: { kind: 'date', format: 'datetime' },
    requestedTo: { kind: 'date', format: 'datetime' },
  },
  upstreamSort: 'forwarded',
  rejectUnknownParams: true,
};

/** GET /api/admin/dw/academic-closures (dw-control: sort allowlist gestion, periodo, status, effectiveAt, updatedAt; gestion implies periodo as secondary; ties by closure_id). */
export const ACADEMIC_CLOSURES_LIST_POLICY: BffListPolicy = {
  defaultSize: 20,
  maxSize: 500,
  sortable: ['gestion', 'periodo', 'status', 'effectiveAt', 'updatedAt'],
  defaultSort: [
    { field: 'gestion', direction: 'desc' },
    { field: 'periodo', direction: 'desc' },
  ],
  search: false,
  filters: {
    gestion: { kind: 'id', pattern: SAFE_INTEGER },
    periodo: { kind: 'id', pattern: SAFE_INTEGER },
    status: { kind: 'enum', values: ['PENDIENTE', 'CERRADO', 'REABIERTO', 'PROCESADO'] },
  },
  upstreamSort: 'forwarded',
  rejectUnknownParams: true,
};

/** GET /api/admin/dw/academic-closures/{id}/events (dw-control: sort allowlist occurredAt, fromStatus, toStatus, actorSubject; ties by event_id). */
export const CLOSURE_EVENTS_LIST_POLICY: BffListPolicy = {
  defaultSize: 20,
  maxSize: 500,
  sortable: ['occurredAt', 'fromStatus', 'toStatus', 'actorSubject'],
  defaultSort: [{ field: 'occurredAt', direction: 'desc' }],
  search: false,
  filters: {},
  upstreamSort: 'forwarded',
  rejectUnknownParams: true,
};

/**
 * GET /api/admin/ml/jobs (prediction-service: always newest first, ties by job_id, so only createdAt,desc is accepted; the
 * BFF maps page/size to limit/offset). Server filters: `q` (subject: dataset, algorithm, task, cadence), `submitted_by`
 * (operator, contains) and `created_from` inclusive / `created_to` exclusive.
 */
export const ML_JOBS_LIST_POLICY: BffListPolicy = {
  defaultSize: 50,
  maxSize: 200,
  sortable: ['createdAt'],
  defaultSort: [{ field: 'createdAt', direction: 'desc' }],
  search: { maxLength: 120 },
  filters: {
    kind: { kind: 'enum', values: ['TRAIN', 'EXTRACT_DATASET', 'FORECAST'] },
    status: { kind: 'enum', values: ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED'] },
    study_id: { kind: 'id', pattern: /^[0-9a-f]{32}$/ },
    submitted_by: { kind: 'text', maxLength: 255 },
    created_from: { kind: 'date', format: 'datetime' },
    created_to: { kind: 'date', format: 'datetime' },
  },
  upstreamSort: 'fixed',
  rejectUnknownParams: true,
};
