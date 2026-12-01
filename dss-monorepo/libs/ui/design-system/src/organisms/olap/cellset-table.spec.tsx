import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CellEntry, QueryResult } from '@dss-monorepo/olap-models';
import { CellsetTable } from './cellset-table';

const member = (value: string, uniquename?: string): CellEntry => ({
  value,
  type: 'ROW_HEADER',
  properties: uniquename
    ? {
        uniquename,
        level: '[Programa].[Facultad y carrera].[Facultad]',
        hierarchy: '[Programa].[Facultad y carrera]',
        dimension: 'Programa',
      }
    : {},
});

const RESULT = {
  cellset: [
    [
      { value: 'Facultad', type: 'ROW_HEADER_HEADER' },
      { value: 'Inscripciones en materias', type: 'COLUMN_HEADER' },
    ],
    [
      member('Facultad de Tecnología', '[Programa].[Facultad y carrera].[Facultad de Tecnología]'),
      { value: '102', type: 'DATA_CELL', properties: { raw: '102' } },
    ],
    [member('Sin dato'), { value: '3', type: 'DATA_CELL', properties: { raw: '3' } }],
  ],
} as unknown as QueryResult;

afterEach(cleanup);

describe('CellsetTable member click', () => {
  it('renders a keyboard-reachable button only for row headers with a uniquename', () => {
    render(<CellsetTable result={RESULT} onMemberClick={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Facultad de Tecnología' });
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(screen.queryByRole('button', { name: 'Sin dato' })).toBeNull();
  });

  it('calls onMemberClick with the cell and its coordinates', () => {
    const onMemberClick = vi.fn();
    render(<CellsetTable result={RESULT} onMemberClick={onMemberClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Facultad de Tecnología' }));
    expect(onMemberClick).toHaveBeenCalledTimes(1);
    expect(onMemberClick.mock.calls[0][0].properties.uniquename).toBe(
      '[Programa].[Facultad y carrera].[Facultad de Tecnología]',
    );
    expect(onMemberClick.mock.calls[0][1]).toEqual({ row: 1, col: 0 });
  });

  it('exposes expanded state and the collapse action', () => {
    render(<CellsetTable result={RESULT} onMemberClick={vi.fn()} getMemberState={() => 'collapse'} />);
    const button = screen.getByRole('button', { name: 'Facultad de Tecnología' });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('title')).toBe('Colapsar Facultad de Tecnología');
  });

  it('is aria-disabled with a default cursor and does not fire on the deepest level', () => {
    const onMemberClick = vi.fn();
    render(<CellsetTable result={RESULT} onMemberClick={onMemberClick} getMemberState={() => 'none'} />);
    const button = screen.getByRole('button', { name: 'Facultad de Tecnología' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.className).toContain('cursor-default');
    fireEvent.click(button);
    expect(onMemberClick).not.toHaveBeenCalled();
  });

  it('keeps plain headers when onMemberClick is not provided (non-drill callers)', () => {
    render(<CellsetTable result={RESULT} />);
    expect(screen.queryByRole('button', { name: 'Facultad de Tecnología' })).toBeNull();
    expect(screen.getByText('Facultad de Tecnología').tagName).toBe('TH');
  });
});
