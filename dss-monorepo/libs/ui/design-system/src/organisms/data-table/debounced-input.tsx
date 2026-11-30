import * as React from 'react';
import { Input, type InputProps } from '../../atoms/input';

export const DATA_TABLE_DEBOUNCE_MS = 300;

type Props = Omit<InputProps, 'value' | 'defaultValue' | 'onChange'> & {
  /** Committed value (from the table state). */
  value: string;
  onCommit: (value: string) => void;
  delay?: number;
  /** Cleans what the user types before it is shown and committed. */
  sanitize?: (value: string) => string;
};

/**
 * Shows what the user types at once and commits it `delay` ms after the last
 * keystroke. A value changed from outside (clearing a tag) replaces the draft.
 */
export function DebouncedInput({
  value,
  onCommit,
  delay = DATA_TABLE_DEBOUNCE_MS,
  sanitize,
  ...props
}: Props) {
  const [draft, setDraft] = React.useState(value);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commit = React.useRef(onCommit);
  const committed = React.useRef(value);

  React.useEffect(() => {
    commit.current = onCommit;
  });

  React.useEffect(() => {
    if (value !== committed.current) {
      committed.current = value;
      clearTimeout(timer.current);
      setDraft(value);
    }
  }, [value]);

  React.useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <Input
      {...props}
      value={draft}
      onChange={(event) => {
        const next = sanitize ? sanitize(event.target.value) : event.target.value;
        setDraft(next);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          const trimmed = next.trim();
          if (trimmed === committed.current) return;
          committed.current = trimmed;
          commit.current(trimmed);
        }, delay);
      }}
    />
  );
}
