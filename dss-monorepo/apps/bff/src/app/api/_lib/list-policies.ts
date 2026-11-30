import { ETL_LAUNCH_STATUSES, ETL_LAUNCH_TRIGGERS } from '@dss-monorepo/dw-control-connector/server';

import type { BffListPolicy } from './list-query';

/**
 * One policy per list resource, reproducing what each route accepted before the shared contract.
 * Services sort with a fixed ORDER BY today (`upstreamSort: 'fixed'`), so `sortable` and `defaultSort`
 * describe that order. TBL-103 widens a resource by listing more fields in `sortable` and switching
 * `upstreamSort` to `'forwarded'`.
 */

const SAFE_INTEGER = /^\d{1,15}$/;

/** GET /api/admin/users (auth-service: username, id). */
export const USERS_LIST_POLICY: BffListPolicy = {
  defaultSize: 20,
  maxSize: 100,
  sortable: ['username'],
  defaultSort: [{ field: 'username', direction: 'asc' }],
  search: { maxLength: 120 },
  filters: {
    role: { kind: 'text', maxLength: 50 },
    active: { kind: 'boolean' },
    facultyId: { kind: 'id', pattern: SAFE_INTEGER },
    careerId: { kind: 'id', pattern: /^[A-Za-z0-9]{3}$/ },
  },
  upstreamSort: 'fixed',
};

/** GET /api/admin/iam/audit (auth-service: occurred_at DESC, id DESC). */
export const AUDIT_LIST_POLICY: BffListPolicy = {
  defaultSize: 20,
  maxSize: 100,
  sortable: ['occurredAt'],
  defaultSort: [{ field: 'occurredAt', direction: 'desc' }],
  search: false,
  filters: {
    actor: { kind: 'text', maxLength: 255 },
    action: { kind: 'text', maxLength: 100 },
    targetType: { kind: 'enum', values: ['USER', 'ROLE', 'PERMISSION', 'CLIENT'] },
    targetId: { kind: 'text', maxLength: 255 },
    outcome: { kind: 'enum', values: ['PENDING', 'SUCCESS', 'FAILURE'] },
    from: { kind: 'date', format: 'datetime' },
    to: { kind: 'date', format: 'datetime' },
  },
  upstreamSort: 'fixed',
  rejectUnknownParams: true,
};

/** GET /api/admin/dw/etl/executions (dw-control: requested_at DESC, run_id DESC). */
export const ETL_EXECUTIONS_LIST_POLICY: BffListPolicy = {
  defaultSize: 20,
  maxSize: 100,
  sortable: ['requestedAt'],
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
  upstreamSort: 'fixed',
  rejectUnknownParams: true,
};

/** GET /api/admin/dw/etl/launches (dw-control: requested_at DESC, launch_id DESC). */
export const ETL_LAUNCHES_LIST_POLICY: BffListPolicy = {
  defaultSize: 20,
  maxSize: 100,
  sortable: ['requestedAt'],
  defaultSort: [{ field: 'requestedAt', direction: 'desc' }],
  search: false,
  filters: {
    processCode: { kind: 'id', pattern: /^[A-Z][A-Z0-9_]{1,31}$/ },
    status: { kind: 'enum', values: ETL_LAUNCH_STATUSES },
    trigger: { kind: 'enum', values: ETL_LAUNCH_TRIGGERS },
    scheduleId: { kind: 'id', pattern: SAFE_INTEGER },
  },
  upstreamSort: 'fixed',
  rejectUnknownParams: true,
};

/** GET /api/admin/dw/academic-closures (dw-control: gestion DESC, periodo DESC, closure_id DESC). */
export const ACADEMIC_CLOSURES_LIST_POLICY: BffListPolicy = {
  defaultSize: 20,
  maxSize: 100,
  sortable: ['gestion', 'periodo'],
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
  upstreamSort: 'fixed',
  rejectUnknownParams: true,
};

/** GET /api/admin/dw/academic-closures/{id}/events (dw-control: occurred_at DESC, event_id DESC). */
export const CLOSURE_EVENTS_LIST_POLICY: BffListPolicy = {
  defaultSize: 20,
  maxSize: 100,
  sortable: ['occurredAt'],
  defaultSort: [{ field: 'occurredAt', direction: 'desc' }],
  search: false,
  filters: {},
  upstreamSort: 'fixed',
  rejectUnknownParams: true,
};
