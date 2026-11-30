import { describe, expect, it } from 'vitest';
import { digitsOnly, matchesDateRange, nextSorting, normalizeText, setColumnFilter } from './filters';
import { findMatch } from './highlight';

describe('filters', () => {
  it('normalizes accents and case', () => {
    expect(normalizeText('Contraseña ÁÉÍ')).toBe('contrasena aei');
  });

  it('matches date ranges inclusive by day', () => {
    const noon = new Date(2026, 0, 5, 12);
    const lateNight = new Date(2026, 0, 5, 23, 59);
    expect(matchesDateRange(noon, { from: '2026-01-05', to: '2026-01-05' })).toBe(true);
    expect(matchesDateRange(lateNight, { to: '2026-01-05' })).toBe(true);
    expect(matchesDateRange(lateNight, { from: '2026-01-06' })).toBe(false);
    expect(matchesDateRange(noon, { to: '2026-01-04' })).toBe(false);
    expect(matchesDateRange('not a date', { from: '2026-01-01' })).toBe(false);
    expect(matchesDateRange(null, {})).toBe(true);
  });

  it('sets and removes column filters', () => {
    const one = setColumnFilter([], 'a', 'x');
    expect(one).toEqual([{ id: 'a', value: 'x' }]);
    expect(setColumnFilter(one, 'a', '  ')).toEqual([]);
    expect(setColumnFilter(one, 'a', { from: undefined })).toEqual([]);
  });

  it('cycles sorting', () => {
    expect(nextSorting([], 'a')).toEqual([{ id: 'a', desc: false }]);
    expect(nextSorting([{ id: 'a', desc: false }], 'a')).toEqual([{ id: 'a', desc: true }]);
    expect(nextSorting([{ id: 'a', desc: true }], 'a')).toEqual([]);
    const def = { id: 'at', desc: true };
    expect(nextSorting([], 'at', def)).toEqual([{ id: 'at', desc: true }]);
    expect(nextSorting([{ id: 'at', desc: true }], 'at', def)).toEqual([{ id: 'at', desc: false }]);
    expect(nextSorting([{ id: 'at', desc: false }], 'at', def)).toEqual([{ id: 'at', desc: true }]);
  });

  it('limits sorting to the allowed directions', () => {
    expect(nextSorting([], 'a', undefined, ['desc'])).toEqual([{ id: 'a', desc: true }]);
    expect(nextSorting([{ id: 'a', desc: true }], 'a', { id: 'a', desc: true }, ['desc'])).toEqual([
      { id: 'a', desc: true },
    ]);
    expect(nextSorting([], 'a', undefined, ['asc'])).toEqual([{ id: 'a', desc: false }]);
  });

  it('keeps only digits', () => {
    expect(digitsOnly('20a2-6 ')).toBe('2026');
  });

  it('finds highlight ranges ignoring accents', () => {
    expect(findMatch('Contraseña temporal', 'CONTRASENA')).toEqual([0, 10]);
    expect(findMatch('abc', 'zz')).toBeNull();
    expect(findMatch('abc', '  ')).toBeNull();
  });
});
