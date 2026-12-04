import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog';
import { PaginationBar } from './feedback';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../atoms/sheet';

afterEach(cleanup);

// jsdom does not load Tailwind: the one utility that matters here is declared by hand so that
// `getComputedStyle` can resolve the inherited `pointer-events`.
beforeAll(() => {
  const style = document.createElement('style');
  style.textContent = '.pointer-events-auto { pointer-events: auto; }';
  document.head.append(style);
});

type Shell = 'sheet' | 'dialog';

function Bar() {
  return (
    <PaginationBar
      numbered
      page={0}
      pageSize={20}
      total={900}
      pageSizeMode="free"
      onPageSizeChange={() => undefined}
      onPageChange={() => undefined}
    />
  );
}

function renderShell(shell: Shell, onEscapeKeyDown?: (event: KeyboardEvent) => void) {
  const onOpenChange = vi.fn();
  render(
    shell === 'sheet' ? (
      <Sheet open onOpenChange={onOpenChange}>
        <SheetContent onEscapeKeyDown={onEscapeKeyDown}>
          <SheetTitle>Panel</SheetTitle>
          <SheetDescription>Detalle</SheetDescription>
          <Bar />
        </SheetContent>
      </Sheet>
    ) : (
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent onEscapeKeyDown={onEscapeKeyDown}>
          <DialogTitle>Panel</DialogTitle>
          <DialogDescription>Detalle</DialogDescription>
          <Bar />
        </DialogContent>
      </Dialog>
    ),
  );
  const input = screen.getByRole('combobox', { name: 'Filas por página' }) as HTMLInputElement;
  return { input, onOpenChange };
}

const openList = (input: HTMLInputElement) => {
  fireEvent.focus(input);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(screen.getByRole('listbox')).toBeTruthy();
};

describe.each<Shell>(['sheet', 'dialog'])('page size shortcuts inside a modal %s', (shell) => {
  it('lets the shortcuts receive pointer events although the modal blocks the body', () => {
    const { input } = renderShell(shell);
    expect(document.body.style.pointerEvents).toBe('none');
    openList(input);
    const option = screen.getByRole('option', { name: '50' });
    expect(getComputedStyle(option).pointerEvents).toBe('auto');
  });

  it('leaves nothing capturing clicks once the list is closed', () => {
    const { input } = renderShell(shell);
    openList(input);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.querySelector('[data-slot="autocomplete-content"]')).toBeNull();
    expect(document.body.querySelector('.pointer-events-auto')).toBeNull();
  });

  it('closes only the list with the first Escape and the modal with the second', () => {
    const { input, onOpenChange } = renderShell(shell);
    openList(input);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('still calls the onEscapeKeyDown of the consumer', () => {
    const onEscapeKeyDown = vi.fn();
    const { input, onOpenChange } = renderShell(shell, onEscapeKeyDown);
    openList(input);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onEscapeKeyDown).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('lets the consumer keep the modal open on Escape with the list closed', () => {
    const { input, onOpenChange } = renderShell(shell, (event) => event.preventDefault());
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('does not count pressing a shortcut as a click outside the modal', async () => {
    const { input, onOpenChange } = renderShell(shell);
    openList(input);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    const option = screen.getByRole('option', { name: '50' });
    fireEvent.pointerDown(option);
    fireEvent.mouseDown(option);
    fireEvent.pointerUp(option);
    fireEvent.click(option);
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
