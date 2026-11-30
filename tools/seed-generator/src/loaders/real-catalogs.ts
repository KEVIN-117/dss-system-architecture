import fs from 'node:fs';
import path from 'node:path';

/** Fila de un catálogo institucional extraído del dump (valores como texto; '' = NULL). */
export type CatalogRow = Record<string, string>;
export type RealCatalogs = Record<string, CatalogRow[]>;

/** Parser CSV RFC 4180 mínimo (comillas dobles, saltos de línea dentro de comillas). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const NL = String.fromCharCode(10);
  const CR = String.fromCharCode(13);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === NL) { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== CR) field += ch;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

/**
 * Carga los catálogos institucionales de `<catalogs>/real/*.csv` (extraídos del dump con
 * scripts/extract-real-catalogs.sh; ver docs/real-catalogs.md). Si el directorio no existe
 * devuelve un objeto vacío y los generadores usan sus catálogos JSON de respaldo.
 * Los valores de columnas char(n) se recortan (el dump las rellena con espacios).
 */
export function loadRealCatalogs(catalogDir: string): RealCatalogs {
  const dir = path.join(catalogDir, 'real');
  const out: RealCatalogs = {};
  if (!fs.existsSync(dir)) return out;
  for (const file of fs.readdirSync(dir).sort()) {
    if (!file.endsWith('.csv')) continue;
    const table = file.slice(0, -4);
    const [header, ...body] = parseCsv(fs.readFileSync(path.join(dir, file), 'utf-8'));
    if (!header) continue;
    out[table] = body
      .filter((r) => r.length === header.length)
      .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i].trim()])));
  }
  return out;
}
