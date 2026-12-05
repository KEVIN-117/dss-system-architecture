'use client';

import { useMemo, type MouseEvent } from 'react';
import { forecastPeriodLabel } from '@dss-monorepo/charts';
import { DataTable, MAX_PAGE_SIZE } from '@dss-monorepo/design-system';

import { AcademicSparkline } from '../academic-sparkline';
import { numberColumn, textColumn, type ReportColumn } from '../report-table';
import type { ForecastCadence, RankingRow } from './forecast-data';
import { NO_VALUE, integer, percent, signedPercent } from './forecast-format';

export interface ForecastRankingTableProps {
  rows: RankingRow[];
  cadence: ForecastCadence;
  /** Header of the first column: "Facultad" or "Carrera". */
  header: string;
  caption: string;
  /** Address of the next level for a row, so the link also works in a new tab. */
  hrefFor: (row: RankingRow) => string;
  onOpen: (row: RankingRow) => void;
}

const DEFAULT_STATE = { sorting: [{ id: 'projected', desc: true }], pageSize: 20 };

/** Clicks with a modifier key keep the browser's default (new tab, new window). */
const isPlainClick = (event: MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

const orNoValue = (format: (value: number) => string) => (value: number | null) => (value === null ? NO_VALUE : format(value));

/** Ranking of faculties or careers by their projection, with the trend of each and a link to the next level. */
export function ForecastRankingTable({ rows, cadence, header, caption, hrefFor, onOpen }: ForecastRankingTableProps) {
  const showBand = rows.some((row) => row.band80 !== null);
  const showMape = rows.some((row) => row.kind === 'program');

  const columns = useMemo<ReportColumn<RankingRow>[]>(() => {
    const name: ReportColumn<RankingRow> = {
      ...textColumn<RankingRow>('label', header, (row) => row.label, { mobile: 'title' }),
      cell: ({ row }) => (
        <a
          href={hrefFor(row.original)}
          onClick={(event) => {
            if (!isPlainClick(event)) return;
            event.preventDefault();
            onOpen(row.original);
          }}
          className="font-medium text-primary underline-offset-2 hover:underline focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none"
        >
          {row.original.label}
        </a>
      ),
    };
    const trend: ReportColumn<RankingRow> = {
      id: 'trend',
      accessorFn: () => 0,
      enableSorting: false,
      meta: { label: 'Tendencia', mobile: 'meta', csv: false, searchable: false },
      cell: ({ row }) => (
        <AcademicSparkline
          label={`Tendencia de ${row.original.label}`}
          data={row.original.points.map((point) => ({ label: forecastPeriodLabel(point, cadence), value: point.value }))}
          formatValue={integer}
          className="h-7 w-28 text-role-accent"
        />
      ),
    };
    const bandText = (row: RankingRow) => (row.band80 ? `${integer(row.band80.lower)} – ${integer(row.band80.upper)}` : NO_VALUE);
    const band: ReportColumn<RankingRow> = {
      id: 'band80',
      accessorFn: (row) => row.band80?.upper ?? undefined,
      sortingFn: 'basic',
      sortUndefined: 'last',
      meta: { label: 'Banda 80 %', align: 'right', mobile: 'meta', searchable: false, csv: bandText },
      cell: ({ row }) => <span className="tabular-nums">{bandText(row.original)}</span>,
    };
    const lastObservedText = (row: RankingRow) =>
      row.lastObserved === null
        ? NO_VALUE
        : `${integer(row.lastObserved)}${row.lastObservedPoint ? ` · ${forecastPeriodLabel(row.lastObservedPoint, cadence)}` : ''}`;
    const lastObserved: ReportColumn<RankingRow> = {
      ...numberColumn<RankingRow>('lastObserved', 'Último observado', (row) => row.lastObserved, orNoValue(integer)),
      meta: { label: 'Último observado', align: 'right', mobile: 'meta', searchable: false, csv: lastObservedText },
      cell: ({ row }) => <span className="tabular-nums">{lastObservedText(row.original)}</span>,
    };
    return [
      name,
      lastObserved,
      numberColumn<RankingRow>('projected', 'Proyección', (row) => row.projected, orNoValue(integer)),
      ...(showBand ? [band] : []),
      numberColumn<RankingRow>('change', 'Variación anual', (row) => row.change, orNoValue(signedPercent), { percent: 'fraction' }),
      ...(showMape
        ? [numberColumn<RankingRow>('mape', 'MAPE', (row) => row.mape, orNoValue(percent), { percent: 'fraction' })]
        : []),
      trend,
    ];
  }, [header, cadence, hrefFor, onOpen, showBand, showMape]);

  return (
    <DataTable<RankingRow>
      caption={caption}
      columns={columns}
      data={rows}
      getRowId={(row) => row.id}
      defaultState={DEFAULT_STATE}
      pageSizeMode="free"
      maxPageSize={MAX_PAGE_SIZE}
      search={{ placeholder: `Buscar ${header.toLocaleLowerCase('es')}` }}
      showColumnFilters={false}
      exportCsv={false}
      exportXlsx={false}
      emptyMessage="No hay filas para mostrar."
      hidePaginationWhenSinglePage
    />
  );
}
