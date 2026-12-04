/**
 * Radix modals (Sheet, Dialog) listen for Escape on `document` in the capture phase, before a popup that lives
 * in a portal can close itself. While a combobox of the modal has its list open, that first Escape belongs to the
 * list: this wraps the consumer's `onEscapeKeyDown` and cancels the modal's dismissal in that case.
 */
export function keepOpenPopupOnEscape(
  onEscapeKeyDown?: (event: KeyboardEvent) => void,
): (event: KeyboardEvent) => void {
  return (event) => {
    onEscapeKeyDown?.(event);
    const target = event.target;
    if (target instanceof Element && target.closest('[role="combobox"][aria-expanded="true"]')) {
      event.preventDefault();
    }
  };
}
