import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AcademicScopeProvider,
  useAcademicScope,
  useScopePeriod,
  useScopeYear,
} from './academic-scope';

vi.mock('@dss-monorepo/design-system/page', () => ({
  AcademicContextBadge: () => null,
  NativeSelect: () => null,
}));

type Probe = ReturnType<typeof useAcademicScope> & ReturnType<typeof useScopePeriod>;
let probe: Probe;

function Panel({ years, periods }: { years: string[]; periods: string[] }) {
  const scope = useAcademicScope();
  const yearState = useScopeYear(years, years.at(-1) ?? '');
  const periodState = useScopePeriod(periods);
  probe = { ...scope, ...periodState, ...({ yearState } as object) } as Probe;
  return null;
}

const mount = (props: { years: string[]; periods: string[] }) =>
  render(
    <AcademicScopeProvider roleLabel="Director">
      <Panel {...props} />
    </AcademicScopeProvider>,
  );

describe('useScopePeriod (OLAP-107)', () => {
  beforeEach(() => window.sessionStorage.clear());
  afterEach(cleanup);

  it('publishes the periods and keeps a valid choice, stored per tab', () => {
    mount({ years: ['2024', '2025'], periods: ['Periodo 1', 'Periodo 2'] });
    expect(probe.periods).toEqual(['Periodo 1', 'Periodo 2']);
    act(() => probe.setPeriod('Periodo 2'));
    expect(probe.period).toBe('Periodo 2');
    expect(JSON.parse(window.sessionStorage.getItem('dss-academic-scope:Director') ?? '{}')).toMatchObject({
      year: '2025',
      period: 'Periodo 2',
    });
  });

  it('clears the periodo when the gestión changes', () => {
    mount({ years: ['2024', '2025'], periods: ['Periodo 1', 'Periodo 2'] });
    act(() => probe.setPeriod('Periodo 2'));
    act(() => probe.setYear('2024'));
    expect(probe.period).toBe('');
  });

  it('clears a periodo the gestión does not offer, but keeps it while the list is still loading', () => {
    const view = mount({ years: ['2024', '2025'], periods: [] });
    act(() => probe.setPeriod('Periodo 2'));
    expect(probe.period).toBe('');
    expect(JSON.parse(window.sessionStorage.getItem('dss-academic-scope:Director') ?? '{}').period).toBe('Periodo 2');
    view.rerender(
      <AcademicScopeProvider roleLabel="Director">
        <Panel years={['2024', '2025']} periods={['Periodo 1']} />
      </AcademicScopeProvider>,
    );
    expect(probe.period).toBe('');
    expect(JSON.parse(window.sessionStorage.getItem('dss-academic-scope:Director') ?? '{}').period).toBe('');
  });
});
