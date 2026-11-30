import { describe, expect, it } from 'vitest';

import { invalidQuery, isRawPage, readListQuery, upstreamListParams, type BffListPolicy } from './list-query';

const policy: BffListPolicy = {
  defaultSize: 20,
  maxSize: 50,
  sortable: ['name', 'createdAt'],
  defaultSort: [{ field: 'createdAt', direction: 'desc' }],
  search: { maxLength: 10 },
  filters: { status: { kind: 'enum', values: ['OPEN', 'DONE'] } },
  upstreamSort: 'fixed',
};

const read = (query: string, overrides: Partial<BffListPolicy> = {}) =>
  readListQuery(new Request(`http://bff/api/x${query}`), { ...policy, ...overrides });

describe('readListQuery', () => {
  it('returns the parsed query', () => {
    expect(read('?page=1&size=10&q=ana&status=OPEN')).toEqual({
      ok: true,
      query: { page: 1, size: 10, sort: policy.defaultSort, q: 'ana', filters: { status: 'OPEN' } },
    });
  });

  it('answers 400 INVALID_QUERY with the reasons', async () => {
    const result = read('?size=51&status=NOPE');
    if (result.ok) throw new Error('expected 400');
    expect(result.response.status).toBe(400);
    const body = await result.response.json();
    expect(body.code).toBe('INVALID_QUERY');
    expect(body.error).toMatch(/^Parámetros de consulta no válidos: /);
    expect(body.details).toHaveLength(2);
  });

  it('accepts only the upstream order while the service does not sort', () => {
    expect(read('?sort=createdAt,desc').ok).toBe(true);
    expect(read('?sort=createdAt,asc').ok).toBe(false);
    expect(read('?sort=name,asc').ok).toBe(false);
    expect(read('?sort=password,asc').ok).toBe(false);
  });

  it('accepts any allowed sort once the service forwards it', () => {
    const result = read('?sort=name,asc&sort=createdAt,desc', { upstreamSort: 'forwarded' });
    expect(result.ok && result.query.sort).toEqual([
      { field: 'name', direction: 'asc' },
      { field: 'createdAt', direction: 'desc' },
    ]);
    expect(read('?sort=password,asc', { upstreamSort: 'forwarded' }).ok).toBe(false);
  });

  it('ignores unknown parameters unless the route rejected them before', () => {
    expect(read('?utm=1').ok).toBe(true);
    expect(read('?utm=1', { rejectUnknownParams: true }).ok).toBe(false);
    expect(read('?q=a', { rejectUnknownParams: true, search: false }).ok).toBe(false);
    expect(read('?page=1&size=5&sort=createdAt,desc&status=OPEN', { rejectUnknownParams: true }).ok).toBe(true);
  });

  it('does not echo long unknown parameter names', async () => {
    const result = read(`?${'x'.repeat(500)}=1`, { rejectUnknownParams: true });
    if (result.ok) throw new Error('expected 400');
    const body = JSON.stringify(await result.response.json());
    expect(body).not.toContain('x'.repeat(61));
    expect(body.length).toBeLessThan(400);
  });
});

describe('upstreamListParams', () => {
  const query = { page: 1, size: 10, sort: [{ field: 'name', direction: 'asc' as const }], q: 'ana', filters: { status: 'OPEN' } };

  it('sends page, size, q and filters but not sort while the order is fixed', () => {
    expect(upstreamListParams(query, policy).toString()).toBe('page=1&size=10&q=ana&status=OPEN');
  });

  it('sends sort once the service takes it', () => {
    expect(upstreamListParams(query, { ...policy, upstreamSort: 'forwarded' }).toString()).toBe(
      'page=1&size=10&sort=name%2Casc&q=ana&status=OPEN',
    );
  });

  it('sends the search under the name the service uses when it is not q', () => {
    const params = upstreamListParams(query, { ...policy, upstreamSearchParam: 'search' });
    expect(params.get('search')).toBe('ana');
    expect(params.has('q')).toBe(false);
    expect(upstreamListParams({ ...query, q: undefined }, { ...policy, upstreamSearchParam: 'search' }).has('search')).toBe(false);
  });
});

describe('invalidQuery', () => {
  it('uses the INVALID_QUERY shape', async () => {
    const response = invalidQuery(['uno']);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Parámetros de consulta no válidos: uno', code: 'INVALID_QUERY', details: ['uno'] });
  });
});

describe('isRawPage', () => {
  it('accepts both envelopes and rejects anything else', () => {
    const totals = { page: 0, size: 20, totalElements: 0, totalPages: 0 };
    expect(isRawPage({ content: [], ...totals })).toBe(true);
    expect(isRawPage({ items: [], ...totals })).toBe(true);
    expect(isRawPage({ ...totals })).toBe(false);
    expect(isRawPage({ content: [], page: 0 })).toBe(false);
    expect(isRawPage(null)).toBe(false);
    expect(isRawPage([])).toBe(false);
  });
});
