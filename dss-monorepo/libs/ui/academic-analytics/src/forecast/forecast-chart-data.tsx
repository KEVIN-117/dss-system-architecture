'use client';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  type HeadingLevel,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@dss-monorepo/design-system';
import { forecastPeriodLabel, type ForecastBandPoint } from '@dss-monorepo/charts';

import type { ForecastCadence, RankingRow } from './forecast-data';
import { NO_VALUE, integer } from './forecast-format';

type ForecastChartDataProps =
  | {
      kind: 'series';
      /** Name of the chart the table stands for. */
      title: string;
      points: readonly ForecastBandPoint[];
      cadence: ForecastCadence;
      /** A career has prediction bands; a faculty aggregate has none. */
      withBands: boolean;
    }
  | {
      kind: 'ranking';
      title: string;
      rows: readonly RankingRow[];
      /** Rows the chart draws; the table lists the same ones. */
      limit: number;
    };

const bandText = (point: ForecastBandPoint, level: string): string => {
  if (point.kind === 'HISTORY') return '';
  const band = point.interval?.[level];
  return band ? `${integer(band.lower)} – ${integer(band.upper)}` : NO_VALUE;
};

function SeriesTable({ title, points, cadence, withBands }: Extract<ForecastChartDataProps, { kind: 'series' }>) {
  return (
    <Table>
      <TableCaption>{`Datos de ${title}`}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Periodo</TableHead>
          <TableHead scope="col">Tipo</TableHead>
          <TableHead scope="col">Valor</TableHead>
          {withBands ? <TableHead scope="col">Banda 80 %</TableHead> : null}
          {withBands ? <TableHead scope="col">Banda 95 %</TableHead> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {points.map((point) => (
          <TableRow key={`${point.year}-${point.period}`}>
            <TableHead scope="row">{forecastPeriodLabel(point, cadence)}</TableHead>
            <TableCell>{point.kind === 'HISTORY' ? 'Histórico' : 'Proyección'}</TableCell>
            <TableCell>{integer(point.value)}</TableCell>
            {withBands ? <TableCell>{bandText(point, '0.8')}</TableCell> : null}
            {withBands ? <TableCell>{bandText(point, '0.95')}</TableCell> : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function RankingDataTable({ title, rows, limit }: Extract<ForecastChartDataProps, { kind: 'ranking' }>) {
  return (
    <Table>
      <TableCaption>{`Datos de la comparación: ${title}`}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Posición</TableHead>
          <TableHead scope="col">Nombre</TableHead>
          <TableHead scope="col">Proyección</TableHead>
          <TableHead scope="col">Último observado</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.slice(0, Math.max(limit, 0)).map((row, index) => (
          <TableRow key={row.id}>
            <TableCell>{index + 1}</TableCell>
            <TableHead scope="row">{row.label}</TableHead>
            <TableCell>{row.projected === null ? NO_VALUE : integer(row.projected)}</TableCell>
            <TableCell>{row.lastObserved === null ? NO_VALUE : integer(row.lastObserved)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Table with the same data as a forecast chart, collapsed under "Ver datos en tabla" for keyboard and screen-reader users. */
export function ForecastChartData({ headingLevel, ...props }: ForecastChartDataProps & { headingLevel?: HeadingLevel }) {
  return (
    <Accordion type="single" collapsible>
      <AccordionItem value="data">
        <AccordionTrigger headingLevel={headingLevel}>
          <span>
            Ver datos en tabla<span className="sr-only">{`: ${props.title}`}</span>
          </span>
        </AccordionTrigger>
        <AccordionContent>
          {props.kind === 'series' ? <SeriesTable {...props} /> : <RankingDataTable {...props} />}
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
