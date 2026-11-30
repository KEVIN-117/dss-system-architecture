import { describe, expect, it } from 'vitest';

import { isDefaultSort, parseListQuery, serializeListQuery, toPage, type ListQueryPolicy } from '../index.js';

const policy: ListQueryPolicy = {
  defaultSize: 20,
  maxSize: 100,
  sortable: ['username', 'createdAt'],
  defaultSort: [{ field: 'username', direction: 'asc' }],
  search: { maxLength: 10 },
  filters: {
    status: { kind: 'enum', values: ['OPEN', 'FAILED', 'DONE'], multiple: true },
    kind: { kind: 'enum', values: ['A', 'B'] },
    name: { kind: 'text', maxLength: 5 },
    active: { kind: 'boolean' },
    careerId: { kind: 'id', pattern: /^[A-Za-z0-9]{3}$/ },
    ref: { kind: 'id' },
    from: { kind: 'date' },
    at: { kind: 'date', format: 'datetime' },
    day: { kind: 'date', format: 'date' },
  },
};

const parse = (query: string, p: ListQueryPolicy = policy) => parseListQuery(new URLSearchParams(query), p);
const errorsOf = (query: string): string[] => {
  const result = parse(query);
  if (result.ok) throw new Error('expected errors');
  return result.errors;
};

describe('parseListQuery', () => {
  it('applies defaults when nothing is given', () => {
    expect(parse('')).toEqual({
      ok: true,
      query: { page: 0, size: 20, sort: [{ field: 'username', direction: 'asc' }], filters: {} },
    });
  });

  it('reads page, size, q and filters', () => {
    const result = parse('page=2&size=50&q=ana&kind=B&active=true&careerId=ABC&name=hola');
    expect(result).toEqual({
      ok: true,
      query: {
        page: 2,
        size: 50,
        sort: [{ field: 'username', direction: 'asc' }],
        q: 'ana',
        filters: { kind: 'B', active: 'true', careerId: 'ABC', name: 'hola' },
      },
    });
  });

  it('rejects instead of clamping the size', () => {
    expect(errorsOf('size=101')).toEqual(['"size" debe estar entre 1 y 100.']);
    expect(errorsOf('size=0')).toHaveLength(1);
    expect(parse('size=100').ok).toBe(true);
  });

  it('rejects malformed or repeated page and size', () => {
    expect(errorsOf('page=-1')).toHaveLength(1);
    expect(errorsOf('page=1.5')).toHaveLength(1);
    expect(errorsOf('page=abc')).toHaveLength(1);
    expect(errorsOf('size=10&size=20')).toHaveLength(1);
    expect(errorsOf('page=99999999999999999999')).toHaveLength(1);
  });

  it('ignores unknown parameters but validates known ones', () => {
    expect(parse('utm=1&other=x').ok).toBe(true);
    expect(errorsOf('utm=1&size=999')).toHaveLength(1);
  });

  it('treats empty values as absent', () => {
    expect(parse('q=&kind=&page=&size=&sort=')).toEqual(parse(''));
  });

  it('collects every error', () => {
    expect(errorsOf('page=x&size=0&kind=Z')).toHaveLength(3);
  });

  describe('sort', () => {
    it('accepts allowed fields and defaults the direction to asc', () => {
      const result = parse('sort=createdAt,desc');
      expect(result.ok && result.query.sort).toEqual([{ field: 'createdAt', direction: 'desc' }]);
      const bare = parse('sort=createdAt');
      expect(bare.ok && bare.query.sort).toEqual([{ field: 'createdAt', direction: 'asc' }]);
    });

    it('supports several sort parameters in order', () => {
      const result = parse('sort=createdAt,desc&sort=username,asc');
      expect(result.ok && result.query.sort).toEqual([
        { field: 'createdAt', direction: 'desc' },
        { field: 'username', direction: 'asc' },
      ]);
    });

    it('rejects fields outside the allowlist, bad directions and duplicates', () => {
      expect(errorsOf('sort=password,asc')).toEqual(['No se puede ordenar por "password".']);
      expect(errorsOf('sort=username,up')).toHaveLength(1);
      expect(errorsOf('sort=username,asc,extra')).toHaveLength(1);
      expect(errorsOf('sort=username,asc&sort=username,desc')).toHaveLength(1);
    });

    it('does not echo more than 60 characters of raw input', () => {
      const [message] = errorsOf(`sort=${'x'.repeat(500)},asc`);
      expect(message.length).toBeLessThan(120);
    });
  });

  describe('filters', () => {
    it('accepts several values of a multiple enum and drops duplicates', () => {
      const result = parse('status=FAILED&status=OPEN&status=FAILED');
      expect(result.ok && result.query.filters.status).toEqual(['FAILED', 'OPEN']);
    });

    it('rejects values outside a multiple enum', () => {
      expect(errorsOf('status=FAILED&status=NOPE')).toHaveLength(1);
    });

    it('rejects repeated single-valued filters and values outside the enum', () => {
      expect(errorsOf('kind=A&kind=B')).toHaveLength(1);
      expect(errorsOf('kind=C')).toHaveLength(1);
    });

    it('validates text length, booleans and id patterns', () => {
      expect(errorsOf('name=abcdef')).toHaveLength(1);
      expect(errorsOf('active=yes')).toHaveLength(1);
      expect(errorsOf('careerId=AB')).toHaveLength(1);
      expect(parse('ref=anything-goes').ok).toBe(true);
    });

    it('validates dates by format', () => {
      expect(parse('from=2026-11-01&at=2026-11-01T00:00:00Z&day=2026-11-01').ok).toBe(true);
      expect(parse('from=2026-11-01T10:00:00-04:00').ok).toBe(true);
      expect(errorsOf('from=ayer')).toHaveLength(1);
      expect(errorsOf('from=2026-02-30')).toHaveLength(1);
      expect(errorsOf('at=2026-11-01')).toHaveLength(1);
      expect(errorsOf('day=2026-11-01T00:00:00Z')).toHaveLength(1);
      expect(errorsOf(`at=2026-11-01T${'0'.repeat(40)}`)).toHaveLength(1);
    });
  });

  describe('q', () => {
    it('enforces the maximum length', () => {
      expect(errorsOf('q=12345678901')).toEqual(['"q" no puede superar 10 caracteres.']);
      expect(parse('q=1234567890').ok).toBe(true);
    });

    it('ignores q when the policy does not accept it', () => {
      const result = parse('q=anything', { ...policy, search: false });
      expect(result.ok && result.query.q).toBeUndefined();
    });
  });
});

describe('serializeListQuery', () => {
  it('writes every given value without a policy', () => {
    const params = serializeListQuery({
      page: 0,
      size: 20,
      sort: [{ field: 'createdAt', direction: 'desc' }],
      q: 'ana',
      filters: { status: ['OPEN', 'FAILED'], kind: 'A', empty: '' },
    });
    expect(params.toString()).toBe('page=0&size=20&sort=createdAt%2Cdesc&q=ana&status=OPEN&status=FAILED&kind=A');
  });

  it('omits defaults when a policy is given', () => {
    const params = serializeListQuery(
      { page: 0, size: 20, sort: [{ field: 'username', direction: 'asc' }], filters: {} },
      policy,
    );
    expect(params.toString()).toBe('');
    expect(serializeListQuery({ page: 3, size: 50 }, policy).toString()).toBe('page=3&size=50');
  });

  it('round-trips through parseListQuery', () => {
    const query = {
      page: 4,
      size: 50,
      sort: [
        { field: 'createdAt', direction: 'desc' as const },
        { field: 'username', direction: 'asc' as const },
      ],
      q: 'ana',
      filters: { status: ['OPEN', 'DONE'], kind: 'B', active: 'false' },
    };
    for (const withPolicy of [undefined, policy]) {
      const result = parseListQuery(serializeListQuery(query, withPolicy), policy);
      expect(result).toEqual({ ok: true, query });
    }
  });

  it('round-trips the defaults', () => {
    const defaults = parse('');
    if (!defaults.ok) throw new Error('unreachable');
    expect(parseListQuery(serializeListQuery(defaults.query, policy), policy)).toEqual(defaults);
  });
});

describe('isDefaultSort', () => {
  it('compares field and direction in order', () => {
    expect(isDefaultSort([{ field: 'username', direction: 'asc' }], policy)).toBe(true);
    expect(isDefaultSort([{ field: 'username', direction: 'desc' }], policy)).toBe(false);
    expect(isDefaultSort([], policy)).toBe(false);
  });
});

describe('toPage', () => {
  const sort = [{ field: 'username', direction: 'asc' as const }];

  it('reads the auth-service envelope (content)', () => {
    expect(toPage({ content: ['a'], page: 1, size: 20, totalElements: 21, totalPages: 2 }, sort)).toEqual({
      items: ['a'],
      page: 1,
      size: 20,
      totalElements: 21,
      totalPages: 2,
      sort,
    });
  });

  it('reads the dw-control-service envelope (items)', () => {
    expect(toPage({ items: ['b'], page: 0, size: 5, totalElements: 1, totalPages: 1 }, sort).items).toEqual(['b']);
  });

  it('does not share the sort array with the caller', () => {
    const page = toPage({ items: [], page: 0, size: 5, totalElements: 0, totalPages: 0 }, sort);
    expect(page.sort).toEqual(sort);
    expect(page.sort).not.toBe(sort);
  });
});
