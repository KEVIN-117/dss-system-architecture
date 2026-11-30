import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaginationBar, getPageItems } from './feedback';

afterEach(cleanup);

describe('PaginationBar (backwards compatible)', () => {
  it('keeps Anterior/Siguiente and the range text', () => {
    const onPageChange = vi.fn();
    render(<PaginationBar page={1} pageSize={20} total={100} onPageChange={onPageChange} />);
    expect(screen.getByRole('status').textContent).toBe('Mostrando 21–40 de 100');
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(onPageChange.mock.calls).toEqual([[0], [2]]);
    expect(screen.queryByLabelText('Filas por página')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Página 1' })).toBeNull();
  });

  it('supports an unknown total with hasNextPage', () => {
    render(<PaginationBar page={0} pageSize={10} hasNextPage onPageChange={() => undefined} />);
    expect(screen.getByRole('status').textContent).toBe('Mostrando 1–10');
    expect((screen.getByRole('button', { name: 'Anterior' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Siguiente' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('disables both buttons when disabled', () => {
    render(<PaginationBar page={1} pageSize={10} total={50} disabled onPageChange={() => undefined} />);
    expect((screen.getByRole('button', { name: 'Anterior' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Siguiente' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('PaginationBar (numbered)', () => {
  it('marks the current page and reports page size changes', () => {
    const onPageSizeChange = vi.fn();
    render(
      <PaginationBar numbered page={1} pageSize={10} total={35} unfilteredTotal={200}
        pageSizeOptions={[10, 20]} onPageSizeChange={onPageSizeChange} onPageChange={() => undefined} />,
    );
    expect(screen.getByRole('button', { name: 'Página 2' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('status').textContent).toBe('Mostrando 11–20 de 35 (filtrado de 200)');
    fireEvent.change(screen.getByLabelText('Filas por página'), { target: { value: '20' } });
    expect(onPageSizeChange).toHaveBeenCalledWith(20);
  });

  it('builds first, last, current ±1 with ellipses', () => {
    expect(getPageItems(0, 3)).toEqual([0, 1, 2]);
    expect(getPageItems(5, 20)).toEqual([0, 'ellipsis-start', 4, 5, 6, 'ellipsis-end', 19]);
    expect(getPageItems(0, 20)).toEqual([0, 1, 'ellipsis-end', 19]);
  });
});
