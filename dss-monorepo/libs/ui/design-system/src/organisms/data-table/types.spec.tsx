import { describe, expect, it, vi } from 'vitest';
import { DataTable } from './data-table';
import type { AuditRow } from './test-utils';
import { COLUMNS, ROWS } from './test-utils';

/**
 * Compile-time tests: the `@ts-expect-error` directives fail the typecheck when the invalid
 * combination stops being rejected. The elements are created, never rendered.
 */
const common = {
  caption: 'Registros',
  columns: COLUMNS,
  data: ROWS,
  getRowId: (r: AuditRow) => r.id,
};
const onServerExport = vi.fn();

describe('DataTable props: exportXlsx combinations', () => {
  it('rejects the invalid combinations at compile time', () => {
    const invalid = [
      // C1: server mode with `true`
      // @ts-expect-error exportXlsx={true} needs client mode
      <DataTable<AuditRow>
        key="c1"
        {...common}
        mode="server"
        totalRows={1}
        exportXlsx
      />,
      // C2: client mode with a server handler (explicit mode)
      // @ts-expect-error the { onServerExport } object needs server mode
      <DataTable<AuditRow>
        key="c2a"
        {...common}
        mode="client"
        exportCsv={{ filename: 'x' }}
        exportXlsx={{ onServerExport }}
      />,
      // C2: client mode with a server handler (mode omitted)
      // @ts-expect-error the { onServerExport } object needs server mode
      <DataTable<AuditRow>
        key="c2b"
        {...common}
        exportCsv={{ filename: 'x' }}
        exportXlsx={{ onServerExport }}
      />,
      // C3: client mode, `true`, without exportCsv
      // @ts-expect-error exportXlsx={true} needs exportCsv
      <DataTable<AuditRow> key="c3a" {...common} exportXlsx />,
      // C3: same with explicit client mode
      // @ts-expect-error exportXlsx={true} needs exportCsv
      <DataTable<AuditRow> key="c3b" {...common} mode="client" exportXlsx />,
    ];
    expect(invalid).toHaveLength(5);
  });

  it('accepts the valid combinations', () => {
    const canExport: boolean = ROWS.length > 0;
    const valid = [
      <DataTable<AuditRow> key="v1" {...common} />,
      <DataTable<AuditRow> key="v2" {...common} exportXlsx={false} />,
      <DataTable<AuditRow>
        key="v3"
        {...common}
        exportCsv={{ filename: 'x' }}
        exportXlsx
      />,
      <DataTable<AuditRow>
        key="v4"
        {...common}
        mode="client"
        exportCsv={{ filename: 'x' }}
        exportXlsx
      />,
      <DataTable<AuditRow>
        key="v5"
        {...common}
        exportCsv={canExport ? { filename: 'x' } : false}
        exportXlsx={canExport}
      />,
      <DataTable<AuditRow>
        key="v6"
        {...common}
        mode="server"
        totalRows={1}
        exportXlsx={{ onServerExport }}
      />,
      <DataTable<AuditRow>
        key="v7"
        {...common}
        mode="server"
        totalRows={1}
        exportXlsx={false}
      />,
      <DataTable<AuditRow>
        key="v8"
        {...common}
        mode="server"
        totalRows={1}
        exportCsv={{ filename: 'x', onServerExport }}
        exportXlsx={{ onServerExport }}
      />,
    ];
    expect(valid).toHaveLength(8);
  });
});
