import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EMPTY_TIME_BAR, OlapTimeBar, type TimeBarValue } from './olap-time-bar';
import type { SelectedMember } from './olap-query-model';

vi.mock('@dss-monorepo/design-system', () => ({
  Button: ({ children, ...p }: React.ComponentProps<'button'>) => <button {...p}>{children}</button>,
  Select: ({ children, ...p }: React.ComponentProps<'select'>) => <select {...p}>{children}</select>,
}));

const TIME = '[Periodo].[Gestión y periodo]';
const year = (y: number): SelectedMember => ({ uniqueName: `${TIME}.[${y}]`, name: String(y), caption: String(y) });
const period = (y: number, n: number): SelectedMember => ({
  uniqueName: `${TIME}.[${y}].[Periodo ${n}]`,
  name: `Periodo ${n}`,
  caption: `Periodo ${n}`,
});
const GESTIONES = [year(2023), year(2024), year(2025)];
const PERIODOS = [period(2024, 1), period(2024, 2), period(2025, 1), period(2025, 2)];

const loadMembers = vi.fn(async (level: string) => (level === 'Gestión' ? GESTIONES : PERIODOS));

function Harness({ onChange }: { onChange: (value: TimeBarValue) => void }) {
  const [value, setValue] = useState<TimeBarValue>(EMPTY_TIME_BAR);
  return (
    <OlapTimeBar
      value={value}
      loadMembers={loadMembers}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

afterEach(() => {
  cleanup();
  loadMembers.mockClear();
});

describe('OlapTimeBar', () => {
  it('selects a single gestión', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await waitFor(() => expect(screen.getByLabelText('Gestión desde')).toHaveProperty('disabled', false));
    fireEvent.change(screen.getByLabelText('Gestión desde'), { target: { value: GESTIONES[2].uniqueName } });
    const value = onChange.mock.calls.at(-1)?.[0] as TimeBarValue;
    expect(value.selection.gestiones.map((m) => m.name)).toEqual(['2025']);
    expect(value.selection.periodos).toEqual([]);
  });

  it('expands a from-to range into every gestión in between, whatever the order picked', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await waitFor(() => expect(screen.getByLabelText('Gestión desde')).toHaveProperty('disabled', false));
    fireEvent.change(screen.getByLabelText('Gestión desde'), { target: { value: GESTIONES[2].uniqueName } });
    fireEvent.change(screen.getByLabelText('Gestión hasta'), { target: { value: GESTIONES[0].uniqueName } });
    const value = onChange.mock.calls.at(-1)?.[0] as TimeBarValue;
    expect(value.selection.gestiones.map((m) => m.name)).toEqual(['2023', '2024', '2025']);
  });

  it('applies the same periodo of every gestión and can be cleared', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await waitFor(() => expect(screen.getByLabelText('Periodo')).toHaveProperty('disabled', false));
    fireEvent.change(screen.getByLabelText('Periodo'), { target: { value: 'Periodo 1' } });
    const value = onChange.mock.calls.at(-1)?.[0] as TimeBarValue;
    expect(value.selection.periodos.map((m) => m.uniqueName)).toEqual([
      PERIODOS[0].uniqueName,
      PERIODOS[2].uniqueName,
    ]);
    fireEvent.click(screen.getByText('Limpiar'));
    expect(onChange.mock.calls.at(-1)?.[0]).toEqual(EMPTY_TIME_BAR);
  });

  it('keeps only the latest members load when the loader changes (requestId guard)', async () => {
    let resolveFirst!: (value: SelectedMember[]) => void;
    const slow = vi
      .fn()
      .mockImplementationOnce(() => new Promise<SelectedMember[]>((r) => (resolveFirst = r)))
      .mockResolvedValue([]);
    const fast = vi.fn(async (level: string) => (level === 'Gestión' ? [year(2025)] : []));
    const { rerender } = render(<OlapTimeBar value={EMPTY_TIME_BAR} onChange={vi.fn()} loadMembers={slow} />);
    rerender(<OlapTimeBar value={EMPTY_TIME_BAR} onChange={vi.fn()} loadMembers={fast} />);
    await waitFor(() => expect(screen.getAllByText('2025', { selector: 'option' }).length).toBeGreaterThan(0));
    resolveFirst([year(1999)]);
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByText('1999', { selector: 'option' })).toBeNull();
  });

  it('reports a load failure', async () => {
    render(
      <OlapTimeBar
        value={EMPTY_TIME_BAR}
        onChange={vi.fn()}
        loadMembers={() => Promise.reject(new Error('403'))}
      />,
    );
    expect((await screen.findByRole('alert')).textContent).toContain('No se pudieron cargar');
  });
});
