import { describe, expect, it } from 'vitest';

import { IAM_OPERATIONS, matchIamOperation, validateIamQuery } from './iam-operations';
import { AUDIT_LIST_POLICY, IAM_CLIENTS_LIST_POLICY } from './list-policies';

const USER = '6acb7476-663d-4c94-b3bd-9e5ac6db7f31';

describe('IAM operation table (IAM-015)', () => {
  it('covers every IAM operation of the auth-service contract once', () => {
    const keys = IAM_OPERATIONS.map((operation) =>
      `${operation.method} ${operation.segments.map((segment) => typeof segment === 'string' ? segment : `{${segment.param}}`).join('/')}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(27);
    expect(IAM_OPERATIONS.every((operation) => /^iam:(users|roles|clients|audit):(read|write|credentials)$/.test(operation.permission)))
      .toBe(true);
    // Writes need a write permission, reads a read permission.
    for (const operation of IAM_OPERATIONS) {
      if (operation.permission === 'iam:users:credentials') continue; // IAM-027: its own permission
      expect(operation.permission.endsWith(operation.method === 'GET' ? ':read' : ':write')).toBe(true);
    }
  });

  it('maps paths to auth-service paths, encoding identifiers', () => {
    expect(matchIamOperation('GET', ['users', USER, 'roles'])).toMatchObject({
      kind: 'operation', upstreamPath: `/admin/iam/users/${USER}/roles`, operation: { permission: 'iam:users:read' },
    });
    expect(matchIamOperation('DELETE', ['permissions', 'reports:export'])).toMatchObject({
      kind: 'operation', upstreamPath: '/admin/iam/permissions/reports%3Aexport',
    });
    expect(matchIamOperation('GET', ['roles', 'default-roles-uatf-dss-realm'])).toMatchObject({ kind: 'operation' });
    expect(matchIamOperation('POST', ['clients', 'portal-becas', 'secret'])).toMatchObject({
      kind: 'operation', operation: { secret: true },
    });
  });

  it('prefers literal segments over identifiers', () => {
    expect(matchIamOperation('POST', ['users', 'resync'])).toMatchObject({
      kind: 'operation', upstreamPath: '/admin/iam/users/resync',
    });
    expect(matchIamOperation('GET', ['permissions', 'matrix'])).toMatchObject({
      kind: 'operation', upstreamPath: '/admin/iam/permissions/matrix',
    });
  });

  it('rejects invalid identifiers and unknown routes or methods', () => {
    expect(matchIamOperation('PATCH', ['users', 'not-a-uuid'])).toEqual({ kind: 'invalid-param', param: 'userId' });
    expect(matchIamOperation('PATCH', ['permissions', 'NOT VALID'])).toEqual({ kind: 'invalid-param', param: 'permissionName' });
    expect(matchIamOperation('GET', ['roles', '../users'])).toEqual({ kind: 'invalid-param', param: 'roleName' });
    expect(matchIamOperation('GET', ['users'])).toEqual({ kind: 'not-found' });
    expect(matchIamOperation('DELETE', ['clients', 'portal-becas'])).toEqual({ kind: 'not-found' });
    expect(matchIamOperation('GET', ['roles', 'DECANO', 'permissions', 'x'])).toEqual({ kind: 'not-found' });
    expect(matchIamOperation('GET', [])).toEqual({ kind: 'not-found' });
  });

  it('accepts only declared, valid, single-valued query parameters', () => {
    const deleteRole = IAM_OPERATIONS.find((operation) => operation.method === 'DELETE' && operation.segments[0] === 'roles' && operation.segments.length === 2);
    const roles = IAM_OPERATIONS.find((operation) => operation.method === 'GET' && operation.segments.join() === 'roles');
    if (!deleteRole || !roles) throw new Error('missing operations');

    expect(validateIamQuery(deleteRole, new URLSearchParams('force=true'))).not.toBeNull();
    expect(validateIamQuery(deleteRole, new URLSearchParams('force=maybe'))).toBeNull();
    expect(validateIamQuery(roles, new URLSearchParams(''))).not.toBeNull();
    expect(validateIamQuery(roles, new URLSearchParams('force=true'))).toBeNull();
  });

  it('validates the audit list with the shared list contract instead of a query table', () => {
    const audit = IAM_OPERATIONS.find((operation) => operation.segments[0] === 'audit');
    expect(audit?.list).toBe(AUDIT_LIST_POLICY);
    expect(audit?.query).toBeUndefined();
  });

  it('validates the clients list with its own list policy: forwarded sort, q sent upstream as search', () => {
    const clients = IAM_OPERATIONS.find((operation) => operation.method === 'GET' && operation.segments.join() === 'clients');
    expect(clients?.list).toBe(IAM_CLIENTS_LIST_POLICY);
    expect(clients?.query).toBeUndefined();
    expect(IAM_CLIENTS_LIST_POLICY).toMatchObject({
      upstreamSort: 'forwarded',
      maxSize: 500,
      sortable: ['clientId', 'name', 'type', 'enabled'],
      defaultSort: [{ field: 'clientId', direction: 'asc' }],
      upstreamSearchParam: 'search',
    });
  });
});
