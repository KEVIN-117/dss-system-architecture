import { describe, expect, it } from 'vitest';

import {
  ACADEMIC_CLOSURES_LIST_POLICY,
  AUDIT_LIST_POLICY,
  CLOSURE_EVENTS_LIST_POLICY,
  ETL_EXECUTIONS_LIST_POLICY,
  ETL_LAUNCHES_LIST_POLICY,
  IAM_CLIENTS_LIST_POLICY,
  ML_JOBS_LIST_POLICY,
  USERS_LIST_POLICY,
} from './list-policies';
import { readListQuery, type BffListPolicy } from './list-query';

const accepts = (policy: BffListPolicy, query: string) =>
  readListQuery(new Request(`http://bff/api/x?${query}`), policy).ok;

describe('list policies reproduce what each route accepted', () => {
  it('users: q up to 120, role up to 50, active, facultyId, careerId, size up to 500', () => {
    expect(accepts(USERS_LIST_POLICY, `q=${'a'.repeat(120)}&role=DECANO&active=false&facultyId=4&careerId=INF&page=2&size=100`)).toBe(true);
    expect(accepts(USERS_LIST_POLICY, 'size=500')).toBe(true);
    expect(accepts(USERS_LIST_POLICY, `q=${'a'.repeat(121)}`)).toBe(false);
    expect(accepts(USERS_LIST_POLICY, `role=${'a'.repeat(51)}`)).toBe(false);
    expect(accepts(USERS_LIST_POLICY, 'active=yes')).toBe(false);
    expect(accepts(USERS_LIST_POLICY, 'facultyId=-1')).toBe(false);
    expect(accepts(USERS_LIST_POLICY, 'careerId=INFO')).toBe(false);
    expect(accepts(USERS_LIST_POLICY, 'size=501')).toBe(false);
    expect(accepts(USERS_LIST_POLICY, 'page=-1')).toBe(false);
  });

  it('users: the sort allowlist is username, name, email and active, forwarded to auth-service', () => {
    expect(USERS_LIST_POLICY.upstreamSort).toBe('forwarded');
    for (const field of ['username', 'name', 'email', 'active']) {
      expect(accepts(USERS_LIST_POLICY, `sort=${field},desc`)).toBe(true);
    }
    expect(accepts(USERS_LIST_POLICY, 'sort=email,asc&sort=username,desc')).toBe(true);
    expect(accepts(USERS_LIST_POLICY, 'sort=password,asc')).toBe(false);
    expect(accepts(USERS_LIST_POLICY, 'sort=roles,asc')).toBe(false);
    expect(accepts(USERS_LIST_POLICY, 'sort=username,sideways')).toBe(false);
  });

  it('audit: sort allowlist, q up to 120 and several targetType values, forwarded to auth-service', () => {
    expect(AUDIT_LIST_POLICY.upstreamSort).toBe('forwarded');
    for (const field of ['occurredAt', 'actor', 'action', 'outcome']) {
      expect(accepts(AUDIT_LIST_POLICY, `sort=${field},asc`)).toBe(true);
    }
    expect(accepts(AUDIT_LIST_POLICY, 'sort=ipAddress,asc')).toBe(false);
    expect(accepts(AUDIT_LIST_POLICY, 'sort=targetId,asc')).toBe(false);
    expect(accepts(AUDIT_LIST_POLICY, `q=${'a'.repeat(120)}`)).toBe(true);
    expect(accepts(AUDIT_LIST_POLICY, `q=${'a'.repeat(121)}`)).toBe(false);
    expect(accepts(AUDIT_LIST_POLICY, 'targetType=USER&targetType=CLIENT')).toBe(true);
    expect(accepts(AUDIT_LIST_POLICY, 'targetType=USER&targetType=GROUP')).toBe(false);
    expect(accepts(AUDIT_LIST_POLICY, 'targetType=USER&actor=a&actor=b')).toBe(false);
    expect(accepts(AUDIT_LIST_POLICY, 'foo=1')).toBe(false);
  });

  it('IAM clients: q up to 64, size up to 500, sort allowlist, no other parameters', () => {
    expect(IAM_CLIENTS_LIST_POLICY.upstreamSort).toBe('forwarded');
    expect(accepts(IAM_CLIENTS_LIST_POLICY, `q=${'a'.repeat(64)}&page=1&size=200&sort=name,desc`)).toBe(true);
    expect(accepts(IAM_CLIENTS_LIST_POLICY, 'size=500')).toBe(true);
    for (const field of ['clientId', 'name', 'type', 'enabled']) {
      expect(accepts(IAM_CLIENTS_LIST_POLICY, `sort=${field},asc`)).toBe(true);
    }
    expect(accepts(IAM_CLIENTS_LIST_POLICY, `q=${'a'.repeat(65)}`)).toBe(false);
    expect(accepts(IAM_CLIENTS_LIST_POLICY, 'size=501')).toBe(false);
    expect(accepts(IAM_CLIENTS_LIST_POLICY, 'sort=secret,asc')).toBe(false);
    expect(accepts(IAM_CLIENTS_LIST_POLICY, 'search=x')).toBe(false);
  });

  it('audit: filters, ISO date-times, size up to 500, no unknown parameters', () => {
    expect(accepts(AUDIT_LIST_POLICY, 'targetType=USER&outcome=FAILURE&from=2026-11-01T00:00:00Z&page=0&size=500')).toBe(true);
    expect(accepts(AUDIT_LIST_POLICY, 'size=501')).toBe(false);
    expect(accepts(AUDIT_LIST_POLICY, 'targetType=GROUP')).toBe(false);
    expect(accepts(AUDIT_LIST_POLICY, 'from=yesterday')).toBe(false);
    expect(accepts(AUDIT_LIST_POLICY, 'from=2026-11-01')).toBe(false);
    expect(accepts(AUDIT_LIST_POLICY, 'page=0&page=1')).toBe(false);
    expect(accepts(AUDIT_LIST_POLICY, 'actor=' + 'a'.repeat(256))).toBe(false);
  });

  it.each([
    ['ETL executions', ETL_EXECUTIONS_LIST_POLICY],
    ['ETL launches', ETL_LAUNCHES_LIST_POLICY],
    ['academic closures', ACADEMIC_CLOSURES_LIST_POLICY],
    ['closure events', CLOSURE_EVENTS_LIST_POLICY],
  ])('%s: size up to 500, 501 rejected', (_name, policy) => {
    expect(accepts(policy, 'size=500')).toBe(true);
    expect(accepts(policy, 'size=501')).toBe(false);
  });

  it('ETL executions: status, kind, gestion, periodo, closureId', () => {
    expect(accepts(ETL_EXECUTIONS_LIST_POLICY, 'status=FALLIDA&executionKind=REPROCESO&gestion=2026&periodo=1&closureId=3&size=100')).toBe(true);
    expect(accepts(ETL_EXECUTIONS_LIST_POLICY, 'status=FAILED')).toBe(false);
    expect(accepts(ETL_EXECUTIONS_LIST_POLICY, 'gestion=20x6')).toBe(false);
    expect(accepts(ETL_EXECUTIONS_LIST_POLICY, 'foo=1')).toBe(false);
    expect(accepts(ETL_EXECUTIONS_LIST_POLICY, 'status=FALLIDA&status=EXITOSA')).toBe(false);
  });

  it('ETL launches: processCode, status, trigger, scheduleId', () => {
    expect(accepts(ETL_LAUNCHES_LIST_POLICY, 'processCode=LOAD_DW&status=FAILED&trigger=MANUAL&scheduleId=9')).toBe(true);
    expect(accepts(ETL_LAUNCHES_LIST_POLICY, 'processCode=lower')).toBe(false);
    expect(accepts(ETL_LAUNCHES_LIST_POLICY, 'status=FALLIDA')).toBe(false);
    expect(accepts(ETL_LAUNCHES_LIST_POLICY, 'trigger=CRON')).toBe(false);
  });

  it('ETL launches: requestedFrom and requestedTo take ISO datetimes only', () => {
    expect(accepts(ETL_LAUNCHES_LIST_POLICY, 'requestedFrom=2026-01-01T04:00:00.000Z&requestedTo=2026-01-02T04:00:00.000Z')).toBe(true);
    expect(accepts(ETL_LAUNCHES_LIST_POLICY, 'requestedFrom=yesterday')).toBe(false);
    expect(accepts(ETL_LAUNCHES_LIST_POLICY, 'requestedTo=2026-13-45T00:00:00Z')).toBe(false);
    expect(accepts(ETL_LAUNCHES_LIST_POLICY, 'requestedFrom=2026-01-01')).toBe(false);
  });

  it('academic closures: gestion, periodo, status filters', () => {
    expect(accepts(ACADEMIC_CLOSURES_LIST_POLICY, 'gestion=2026&periodo=2&status=CERRADO&sort=gestion,desc&sort=periodo,desc')).toBe(true);
    expect(accepts(ACADEMIC_CLOSURES_LIST_POLICY, 'status=OPEN')).toBe(false);
  });

  it('closure events: only page, size and sort', () => {
    expect(accepts(CLOSURE_EVENTS_LIST_POLICY, 'page=1&size=100')).toBe(true);
    expect(accepts(CLOSURE_EVENTS_LIST_POLICY, 'size=0')).toBe(false);
    expect(accepts(CLOSURE_EVENTS_LIST_POLICY, 'status=x')).toBe(false);
  });

  it.each([
    ['ETL executions', ETL_EXECUTIONS_LIST_POLICY, ['requestedAt', 'startedAt', 'endedAt', 'status', 'executionKind', 'gestion', 'periodo'], ['requestedBy', 'closureId', 'durationMs']],
    ['ETL launches', ETL_LAUNCHES_LIST_POLICY, ['requestedAt', 'startedAt', 'finishedAt', 'status', 'processCode', 'trigger'], ['hopExecutionId', 'scheduleId', 'resultSummary']],
    ['academic closures', ACADEMIC_CLOSURES_LIST_POLICY, ['gestion', 'periodo', 'status', 'effectiveAt', 'updatedAt'], ['closureReason', 'createdBySubject', 'version']],
    ['closure events', CLOSURE_EVENTS_LIST_POLICY, ['occurredAt', 'fromStatus', 'toStatus', 'actorSubject'], ['reason', 'runId', 'eventId']],
  ])('%s: sort allowlist forwarded to dw-control-service', (_name, policy, allowed, rejected) => {
    expect(policy.upstreamSort).toBe('forwarded');
    expect([...policy.sortable].sort()).toEqual([...allowed].sort());
    for (const field of allowed) {
      expect(accepts(policy, `sort=${field},asc`)).toBe(true);
      expect(accepts(policy, `sort=${field},desc`)).toBe(true);
    }
    for (const field of rejected) expect(accepts(policy, `sort=${field},asc`)).toBe(false);
    expect(accepts(policy, `sort=${allowed[0]},sideways`)).toBe(false);
    expect(accepts(policy, `sort=${allowed[0]},asc&sort=${allowed[0]},desc`)).toBe(false);
  });

  it('every list orders by what its service orders by', () => {
    expect(USERS_LIST_POLICY.defaultSort).toEqual([{ field: 'username', direction: 'asc' }]);
    expect(AUDIT_LIST_POLICY.defaultSort).toEqual([{ field: 'occurredAt', direction: 'desc' }]);
    expect(IAM_CLIENTS_LIST_POLICY.defaultSort).toEqual([{ field: 'clientId', direction: 'asc' }]);
    expect(ETL_EXECUTIONS_LIST_POLICY.defaultSort).toEqual([{ field: 'requestedAt', direction: 'desc' }]);
    expect(ETL_LAUNCHES_LIST_POLICY.defaultSort).toEqual([{ field: 'requestedAt', direction: 'desc' }]);
    expect(ACADEMIC_CLOSURES_LIST_POLICY.defaultSort).toEqual([
      { field: 'gestion', direction: 'desc' },
      { field: 'periodo', direction: 'desc' },
    ]);
    expect(CLOSURE_EVENTS_LIST_POLICY.defaultSort).toEqual([{ field: 'occurredAt', direction: 'desc' }]);
  });

  it('ML jobs: kind, status and study_id filters, size up to 200, fixed createdAt,desc order, no other parameters', () => {
    expect(ML_JOBS_LIST_POLICY.upstreamSort).toBe('fixed');
    expect(accepts(ML_JOBS_LIST_POLICY, `kind=FORECAST&status=RUNNING&study_id=${'f'.repeat(32)}&page=3&size=200&sort=createdAt,desc`)).toBe(true);
    expect(accepts(ML_JOBS_LIST_POLICY, '')).toBe(true);
    expect(accepts(ML_JOBS_LIST_POLICY, 'kind=OTHER')).toBe(false);
    expect(accepts(ML_JOBS_LIST_POLICY, 'status=DONE')).toBe(false);
    expect(accepts(ML_JOBS_LIST_POLICY, `study_id=${'f'.repeat(31)}`)).toBe(false);
    expect(accepts(ML_JOBS_LIST_POLICY, `study_id=${'F'.repeat(32)}`)).toBe(false);
    expect(accepts(ML_JOBS_LIST_POLICY, 'size=201')).toBe(false);
    expect(accepts(ML_JOBS_LIST_POLICY, 'sort=createdAt,asc')).toBe(false);
    expect(accepts(ML_JOBS_LIST_POLICY, 'sort=status,desc')).toBe(false);
    expect(accepts(ML_JOBS_LIST_POLICY, 'limit=10')).toBe(false);
  });

  it('ML jobs: q (120), submitted_by (255) and created_from/created_to datetimes', () => {
    expect(accepts(ML_JOBS_LIST_POLICY, `q=${'a'.repeat(120)}&submitted_by=${'b'.repeat(255)}`)).toBe(true);
    expect(accepts(ML_JOBS_LIST_POLICY, `q=${'a'.repeat(121)}`)).toBe(false);
    expect(accepts(ML_JOBS_LIST_POLICY, `submitted_by=${'b'.repeat(256)}`)).toBe(false);
    expect(accepts(ML_JOBS_LIST_POLICY, 'created_from=2026-01-01T04:00:00.000Z&created_to=2026-01-02T04:00:00.000Z')).toBe(true);
    expect(accepts(ML_JOBS_LIST_POLICY, 'created_from=nope')).toBe(false);
    expect(accepts(ML_JOBS_LIST_POLICY, 'created_to=2026-01-01')).toBe(false);
  });
});
