import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ChartFrame } from './chart-frame';

afterEach(cleanup);

describe('ChartFrame heading level', () => {
  it('renders the title as an h2 by default', () => {
    render(<ChartFrame title="Matrícula proyectada" />);
    const heading = screen.getByRole('heading', { level: 2, name: 'Matrícula proyectada' });
    expect(heading.tagName).toBe('H2');
    expect(screen.getByLabelText('Matrícula proyectada').getAttribute('data-slot')).toBe('chart-frame');
  });

  it('renders the title at the requested heading level', () => {
    render(<ChartFrame title="Matrícula proyectada" headingLevel={3} />);
    expect(screen.getByRole('heading', { level: 3, name: 'Matrícula proyectada' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(screen.getByLabelText('Matrícula proyectada').getAttribute('data-slot')).toBe('chart-frame');
  });
});
