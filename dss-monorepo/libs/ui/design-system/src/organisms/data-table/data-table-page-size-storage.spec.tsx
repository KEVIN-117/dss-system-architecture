import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataTable } from './data-table';
import { COLUMNS, ROWS, stubBrowserApis, type AuditRow } from './test-utils';
import type { DataTableClientProps } from './types';

const KEY = 'dss:table-size:test:audit';

function Table(
  props: Partial<
    Pick<DataTableClientProps<AuditRow>, 'caption' | 'pageSizeMode' | 'maxPageSize' | 'pageSizeStorageKey' | 'state'>
  >,
) {
  return (
    <DataTable<AuditRow>
      caption="Auditoría"
      columns={COLUMNS}
      data={ROWS}
      getRowId={(r) => r.id}
      pageSizeMode="free"
      maxPageSize={500}
      {...props}
    />
  );
}

const bodyRows = () => document.querySelectorAll('tbody tr').length;
const sizeInput = () => screen.getByLabelText('Filas por página') as HTMLInputElement;

function choose(size: string, input: HTMLInputElement = sizeInput()) {
  fireEvent.change(input, { target: { value: size } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

beforeEach(() => {
  stubBrowserApis();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('DataTable: remembered page size (pageSizeStorageKey)', () => {
  it('shows 20 rows when nothing is remembered', () => {
    render(<Table pageSizeStorageKey="test:audit" />);
    expect(bodyRows()).toBe(20);
    expect(sizeInput().value).toBe('20');
  });

  it('keeps the size the user chose after the table is unmounted and mounted again', () => {
    const first = render(<Table pageSizeStorageKey="test:audit" />);
    choose('37');
    expect(bodyRows()).toBe(37);
    expect(window.localStorage.getItem(KEY)).toBe('37');
    first.unmount();

    render(<Table pageSizeStorageKey="test:audit" />);
    expect(bodyRows()).toBe(37);
    expect(sizeInput().value).toBe('37');
  });

  it('uses the size remembered for the new key when the key changes without remounting', () => {
    window.localStorage.setItem('dss:table-size:test:other', '15');
    const view = render(<Table pageSizeStorageKey="test:audit" />);
    choose('37');
    expect(bodyRows()).toBe(37);

    view.rerender(<Table pageSizeStorageKey="test:other" />);
    expect(bodyRows()).toBe(15);
    expect(sizeInput().value).toBe('15');
    expect(window.localStorage.getItem(KEY)).toBe('37');
  });

  it('keeps the size of each table apart', () => {
    render(
      <>
        <Table caption="Uno" pageSizeStorageKey="test:one" />
        <Table caption="Dos" pageSizeStorageKey="test:two" />
      </>,
    );
    const [one, two] = screen.getAllByLabelText('Filas por página') as HTMLInputElement[];
    choose('10', one);
    choose('30', two);
    cleanup();

    render(
      <>
        <Table caption="Uno" pageSizeStorageKey="test:one" />
        <Table caption="Dos" pageSizeStorageKey="test:two" />
      </>,
    );
    const [again, otherAgain] = screen.getAllByLabelText('Filas por página') as HTMLInputElement[];
    expect(again.value).toBe('10');
    expect(otherAgain.value).toBe('30');
  });

  it.each(['abc', '0', '9999', '-5', '12.5', ''])('ignores the stored value %j without a notice or errors', (stored) => {
    window.localStorage.setItem(KEY, stored);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<Table pageSizeStorageKey="test:audit" />);
    expect(bodyRows()).toBe(20);
    expect(screen.queryByText(/Máximo|Mínimo/)).toBeNull();
    expect(error).not.toHaveBeenCalled();
  });

  it('ignores a stored value above maxPageSize', () => {
    window.localStorage.setItem(KEY, '300');
    render(<Table pageSizeStorageKey="test:audit" maxPageSize={200} />);
    expect(bodyRows()).toBe(20);
  });

  it('works when localStorage is blocked', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    try {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      render(<Table pageSizeStorageKey="test:audit" />);
      expect(bodyRows()).toBe(20);
      choose('37');
      expect(bodyRows()).toBe(37);
      expect(error).not.toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(window, 'localStorage', original);
    }
  });

  it('does not store a size that was only remembered, only the one the user chooses', () => {
    window.localStorage.setItem(KEY, '37');
    render(<Table pageSizeStorageKey="test:audit" />);
    expect(bodyRows()).toBe(37);
    fireEvent.click(screen.getByRole('button', { name: /siguiente/i }));
    expect(window.localStorage.getItem(KEY)).toBe('37');
    choose('10');
    expect(window.localStorage.getItem(KEY)).toBe('10');
  });

  it('lets a controlled pageSize win over the remembered one', () => {
    window.localStorage.setItem(KEY, '37');
    render(<Table pageSizeStorageKey="test:audit" state={{ pageSize: 10 }} />);
    expect(bodyRows()).toBe(10);
  });

  it('without a key it neither reads nor writes localStorage', () => {
    window.localStorage.setItem(KEY, '37');
    const reads = vi.spyOn(Storage.prototype, 'getItem');
    const writes = vi.spyOn(Storage.prototype, 'setItem');
    render(<Table />);
    expect(bodyRows()).toBe(20);
    choose('50');
    expect(reads).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
  });

  it('without pageSizeMode="free" the key has no effect', () => {
    window.localStorage.setItem(KEY, '37');
    const reads = vi.spyOn(Storage.prototype, 'getItem');
    render(<Table pageSizeMode="options" pageSizeStorageKey="test:audit" />);
    expect(bodyRows()).toBe(20);
    expect(reads).not.toHaveBeenCalled();
  });

  it('renders 20 on the server, hydrates without differences and then shows the remembered size', async () => {
    window.localStorage.setItem(KEY, '37');
    const reads = vi.spyOn(Storage.prototype, 'getItem');
    const html = renderToString(<Table pageSizeStorageKey="test:audit" />);
    expect(html.match(/<tbody[\s\S]*<\/tbody>/)?.[0].match(/<tr/g)).toHaveLength(20);
    expect(reads).not.toHaveBeenCalled();

    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(container, <Table pageSizeStorageKey="test:audit" />);
    });
    expect(error).not.toHaveBeenCalled();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(37);
    act(() => root?.unmount());
    container.remove();
  });
});
