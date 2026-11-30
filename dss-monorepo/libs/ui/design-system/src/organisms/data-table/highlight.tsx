import * as React from 'react';
import { normalizeText } from './filters';

export interface DataTableHighlightContextValue {
  globalQuery: string;
  /** Text filters by column id. */
  columnQueries: Record<string, string>;
}

export const DataTableHighlightContext =
  React.createContext<DataTableHighlightContextValue>({
    globalQuery: '',
    columnQueries: {},
  });

/** Finds `query` in `text` ignoring case and accents; returns [start, end) or null. */
export function findMatch(text: string, query: string): [number, number] | null {
  const needle = normalizeText(query.trim());
  if (!needle) return null;
  let normalized = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let index = 0;
  for (const char of text) {
    const piece = normalizeText(char);
    for (let i = 0; i < piece.length; i += 1) {
      starts.push(index);
      ends.push(index + char.length);
    }
    normalized += piece;
    index += char.length;
  }
  const at = normalized.indexOf(needle);
  if (at < 0) return null;
  return [starts[at], ends[at + needle.length - 1]];
}

export interface HighlightTextProps {
  text: string | null | undefined;
  /** Overrides the query taken from the table's search. */
  query?: string;
  /** Also highlights this column's text filter. */
  columnId?: string;
}

/** Wraps the searched substring in `<mark>`. Use it inside cells that opt in. */
export function HighlightText({ text, query, columnId }: HighlightTextProps) {
  const ctx = React.useContext(DataTableHighlightContext);
  const value = text ?? '';
  const effective =
    query ?? ((columnId ? ctx.columnQueries[columnId] : '') || ctx.globalQuery);
  const match = effective ? findMatch(value, effective) : null;
  if (!match) return value;
  return (
    <>
      {value.slice(0, match[0])}
      <mark className="rounded-sm bg-ring/30 px-px text-inherit">
        {value.slice(match[0], match[1])}
      </mark>
      {value.slice(match[1])}
    </>
  );
}
