'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Select } from '@dss-monorepo/design-system';
import {
  GESTION_LEVEL,
  PERIODO_LEVEL,
  type SelectedMember,
  type TimeSelection,
} from './olap-query-model';

export interface TimeBarValue {
  /** Gestión member unique name (first year of the range, or the single year). */
  from: string;
  /** Last year of the range; empty for a single year. */
  to: string;
  /** Periodo name (e.g. "Periodo 1"); empty for every periodo. */
  periodo: string;
  /** Resolved members written to the query. */
  selection: TimeSelection;
}

export const EMPTY_TIME_BAR: TimeBarValue = {
  from: '',
  to: '',
  periodo: '',
  selection: { gestiones: [], periodos: [] },
};

export interface OlapTimeBarProps {
  value: TimeBarValue;
  onChange: (value: TimeBarValue) => void;
  /** Loads the members of the Gestión or Periodo level (through the BFF). */
  loadMembers: (levelName: string) => Promise<SelectedMember[]>;
}

function resolveSelection(
  gestiones: SelectedMember[],
  periodos: SelectedMember[],
  from: string,
  to: string,
  periodo: string,
): TimeSelection {
  const start = gestiones.findIndex((member) => member.uniqueName === from);
  const end = to ? gestiones.findIndex((member) => member.uniqueName === to) : start;
  let selectedGestiones: SelectedMember[] = [];
  if (start >= 0) {
    const [low, high] = end >= 0 ? [Math.min(start, end), Math.max(start, end)] : [start, start];
    selectedGestiones = gestiones.slice(low, high + 1);
  }
  const selectedPeriodos = periodo
    ? periodos.filter((member) => (member.name ?? member.caption) === periodo)
    : [];
  return { gestiones: selectedGestiones, periodos: selectedPeriodos };
}

/**
 * Sticky Gestión (single year or from-to range) and Periodo selector. It only edits the value;
 * the workspace stores it per cube and writes it into every query of that cube.
 */
export function OlapTimeBar({ value, onChange, loadMembers }: OlapTimeBarProps) {
  const [gestiones, setGestiones] = useState<SelectedMember[]>([]);
  const [periodos, setPeriodos] = useState<SelectedMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    Promise.all([loadMembers(GESTION_LEVEL), loadMembers(PERIODO_LEVEL)])
      .then(([loadedGestiones, loadedPeriodos]) => {
        if (id !== requestId.current) return;
        setGestiones(loadedGestiones);
        setPeriodos(loadedPeriodos);
      })
      .catch(() => {
        if (id === requestId.current) setError('No se pudieron cargar las gestiones y periodos.');
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
    return () => {
      requestId.current++;
    };
  }, [loadMembers]);

  const periodoNames = useMemo(
    () => [...new Set(periodos.map((member) => member.name ?? member.caption ?? ''))].filter(Boolean),
    [periodos],
  );

  const update = (patch: Partial<Pick<TimeBarValue, 'from' | 'to' | 'periodo'>>) => {
    const next = { from: value.from, to: value.to, periodo: value.periodo, ...patch };
    if (!next.from) next.to = '';
    onChange({
      ...next,
      selection: resolveSelection(gestiones, periodos, next.from, next.to, next.periodo),
    });
  };

  const empty = !value.from && !value.periodo;

  return (
    <fieldset
      aria-label="Barra temporal"
      className="sticky top-0 z-10 -mx-2 mb-4 space-y-2 border-b border-border bg-card px-2 pb-3 pt-1"
    >
      <legend className="sr-only">Gestión y periodo</legend>
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Gestión y periodo
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-xs"
          disabled={empty}
          onClick={() => onChange(EMPTY_TIME_BAR)}
        >
          Limpiar
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs text-muted-foreground">
          Gestión desde
          <Select
            aria-label="Gestión desde"
            value={value.from}
            disabled={loading}
            onChange={(event) => update({ from: event.target.value })}
            className="h-8 py-0 pl-2 text-xs"
          >
            <option value="">Todas</option>
            {gestiones.map((member) => (
              <option key={member.uniqueName} value={member.uniqueName}>
                {member.caption ?? member.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Gestión hasta
          <Select
            aria-label="Gestión hasta"
            value={value.to}
            disabled={loading || !value.from}
            onChange={(event) => update({ to: event.target.value })}
            className="h-8 py-0 pl-2 text-xs"
          >
            <option value="">Solo una</option>
            {gestiones.map((member) => (
              <option key={member.uniqueName} value={member.uniqueName}>
                {member.caption ?? member.name}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <label className="grid gap-1 text-xs text-muted-foreground">
        Periodo
        <Select
          aria-label="Periodo"
          value={value.periodo}
          disabled={loading}
          onChange={(event) => update({ periodo: event.target.value })}
          className="h-8 py-0 pl-2 text-xs"
        >
          <option value="">Todos</option>
          {periodoNames.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
      </label>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
}
