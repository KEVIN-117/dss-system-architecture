import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TopBottomCountModal } from './filter-modals';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {
        /* noop */
      }
      unobserve() {
        /* noop */
      }
      disconnect() {
        /* noop */
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MEASURES = [
  { uniqueName: '[Measures].[Inscripciones en materias]', name: 'Inscripciones en materias' },
  { uniqueName: '[Measures].[Tasa de reprobación]', name: 'Tasa de reprobación' },
];

describe('TopBottomCountModal', () => {
  it('saves "N, measure" and can hide the MDX tab for portal users', () => {
    const onSave = vi.fn();
    render(
      <TopBottomCountModal
        open
        axis="ROWS"
        variant="top"
        measures={MEASURES}
        initialCount={10}
        initialMeasure=""
        allowMdx={false}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByText('MDX')).toBeNull();
    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Medida'), { target: { value: '[Measures].[Tasa de reprobación]' } });
    fireEvent.click(screen.getByRole('button', { name: /aplicar/i }));
    expect(onSave).toHaveBeenCalledWith('5, [Measures].[Tasa de reprobación]');
  });

  it('shows the MDX tab by default and a Top/Bottom selector when onVariantChange is given', () => {
    const onVariantChange = vi.fn();
    render(
      <TopBottomCountModal
        open
        axis="ROWS"
        variant="top"
        measures={MEASURES}
        initialCount={10}
        initialMeasure=""
        onVariantChange={onVariantChange}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText('MDX')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'bottom' } });
    expect(onVariantChange).toHaveBeenCalledWith('bottom');
  });
});
