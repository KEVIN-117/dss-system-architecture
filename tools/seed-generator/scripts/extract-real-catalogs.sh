#!/usr/bin/env bash
# Extrae del dump jachasun_real (contenedor jachasun-ro, SOLO LECTURA) los catálogos institucionales
# permitidos en docs/seed-data/catalogs/real/_allowlist.json hacia docs/seed-data/catalogs/real/*.csv.
# Nunca se extraen tablas ni columnas de personas (alumnos, docentes, notas, etc.).
# Uso: docker start jachasun-ro; bash tools/seed-generator/scripts/extract-real-catalogs.sh; docker stop jachasun-ro
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
OUT="$ROOT/docs/seed-data/catalogs/real"
PY="$(command -v python3 || command -v python)"
CONTAINER="${REAL_DUMP_CONTAINER:-jachasun-ro}"
DB="${REAL_DUMP_DB:-jachasun_real}"
"$PY" - "$OUT/_allowlist.json" <<'PYEOF' | while IFS=$'\t' read -r table cols where; do
import json, sys
a = json.load(open(sys.argv[1], encoding='utf-8'))
for t, spec in a.items():
    if t.startswith('_'): continue
    print('\t'.join([t, ','.join(spec['columns']), spec.get('where', 'true')]))
PYEOF
  q="select $cols from $table where $where order by 1,2"
  docker exec "$CONTAINER" psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 -c "\copy ($q) to stdout with (format csv, header true, encoding 'UTF8')" > "$OUT/$table.csv"
  echo "$table: $(($(wc -l < "$OUT/$table.csv") - 1)) filas"
done
