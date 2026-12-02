import type * as React from 'react';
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

describe('PaginationBar (free page size)', () => {
  const setup = (props: Partial<React.ComponentProps<typeof PaginationBar>> = {}) => {
    const onPageSizeChange = vi.fn();
    render(
      <PaginationBar
        numbered
        page={0}
        pageSize={20}
        total={900}
        pageSizeMode="free"
        onPageSizeChange={onPageSizeChange}
        onPageChange={() => undefined}
        {...props}
      />,
    );
    const input = screen.getByLabelText('Filas por página') as HTMLInputElement;
    return { input, onPageSizeChange };
  };

  it('draws a numeric input instead of the select and confirms any size with Enter', () => {
    const { input, onPageSizeChange } = setup({ pageSizeOptions: [10, 20, 50] });
    expect(input.tagName).toBe('INPUT');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.value).toBe('20');

    fireEvent.change(input, { target: { value: '37' } });
    expect(onPageSizeChange).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onPageSizeChange).toHaveBeenCalledTimes(1);
    expect(onPageSizeChange).toHaveBeenCalledWith(37);
    expect(screen.queryByText(/Máximo|Mínimo/)).toBeNull();
  });

  it('confirms on blur, once even if Enter came first', () => {
    const { input, onPageSizeChange } = setup();
    fireEvent.change(input, { target: { value: '37' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    expect(onPageSizeChange).toHaveBeenCalledTimes(1);
    expect(onPageSizeChange).toHaveBeenCalledWith(37);
  });

  it('adjusts 1000 to 500 and 0 to 1 and says so', () => {
    const { input, onPageSizeChange } = setup();

    fireEvent.change(input, { target: { value: '1000' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onPageSizeChange).toHaveBeenLastCalledWith(500);
    expect(input.value).toBe('500');
    expect(screen.getByText('Máximo 500 filas por página')).toBeTruthy();

    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onPageSizeChange).toHaveBeenLastCalledWith(1);
    expect(input.value).toBe('1');
    expect(screen.getByText('Mínimo 1 fila por página')).toBeTruthy();
  });

  it('keeps the notice when blur follows the Enter that adjusted the size', () => {
    const { input, onPageSizeChange } = setup();
    fireEvent.change(input, { target: { value: '1000' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    expect(screen.getByText('Máximo 500 filas por página')).toBeTruthy();
    expect(onPageSizeChange).toHaveBeenCalledTimes(1);
    expect(onPageSizeChange).toHaveBeenCalledWith(500);
  });

  it('uses maxPageSize in the limit and in the notice', () => {
    const { input, onPageSizeChange } = setup({ maxPageSize: 200 });
    fireEvent.change(input, { target: { value: '300' } });
    fireEvent.blur(input);
    expect(onPageSizeChange).toHaveBeenCalledWith(200);
    expect(screen.getByText('Máximo 200 filas por página')).toBeTruthy();
  });

  it('restores the previous value without calling back on empty or non numeric text', () => {
    const { input, onPageSizeChange } = setup();
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(input.value).toBe('20');
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('20');
    expect(onPageSizeChange).not.toHaveBeenCalled();
  });

  it('shows an adjustment made outside the bar, such as one in the URL', () => {
    setup({ pageSize: 500, pageSizeAdjusted: 'max' });
    expect(screen.getByText('Máximo 500 filas por página')).toBeTruthy();
  });

  it('keeps the select by default (no visual or behaviour change)', () => {
    const onPageSizeChange = vi.fn();
    render(
      <PaginationBar page={0} pageSize={20} total={100} pageSizeOptions={[10, 20, 50]}
        onPageSizeChange={onPageSizeChange} onPageChange={() => undefined} />,
    );
    const select = screen.getByLabelText('Filas por página');
    expect(select.tagName).toBe('SELECT');
    fireEvent.change(select, { target: { value: '50' } });
    expect(onPageSizeChange).toHaveBeenCalledWith(50);
  });
});
