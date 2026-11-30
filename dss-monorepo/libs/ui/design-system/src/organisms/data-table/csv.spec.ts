import { describe, expect, it } from 'vitest';
import { neutralizeFormula, toCsv } from './csv';

const cols = [
  { header: 'Nombre', get: (r: { n: string; v: string }) => r.n },
  { header: 'Valor', get: (r: { n: string; v: string }) => r.v },
];

describe('toCsv', () => {
  it('starts with a UTF-8 BOM and ends lines with CRLF', () => {
    const csv = toCsv([{ n: 'a', v: 'b' }], cols);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toBe('﻿Nombre,Valor\r\na,b\r\n');
  });

  it('quotes commas, quotes and line breaks (RFC 4180)', () => {
    const csv = toCsv([{ n: 'a,b', v: 'dice "hola"\nadiós' }], cols);
    expect(csv).toBe('﻿Nombre,Valor\r\n"a,b","dice ""hola""\nadiós"\r\n');
  });

  it.each(['=SUM(A1)', '+1', '-1', '@cmd', '\tx', '\rx'])(
    'neutralizes a cell starting with %j',
    (value) => {
      expect(neutralizeFormula(value)).toBe(`'${value}`);
      const line = toCsv([{ n: value, v: 'ok' }], cols).split('\r\n')[1];
      expect(line.replace(/^"|"(?=,)/g, '').startsWith(`'${value.charAt(0)}`)).toBe(true);
    },
  );

  it('leaves normal cells alone and neutralizes headers too', () => {
    expect(neutralizeFormula('hola=1')).toBe('hola=1');
    const csv = toCsv([], [{ header: '=evil', get: () => '' }]);
    expect(csv).toBe("﻿'=evil\r\n");
  });

  it('neutralizes before quoting', () => {
    const csv = toCsv([{ n: '=A1,B1', v: '' }], cols);
    expect(csv).toBe('﻿Nombre,Valor\r\n"\'=A1,B1",\r\n');
  });
});
