#!/bin/sh
# seed-loader: publica un dataset OLTP sintético ya validado en un Postgres de prueba existente.
# Una sola transacción (BEGIN ... COMMIT) con psql y ON_ERROR_STOP.
#
# Conexión: PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE (la contraseña nunca se imprime).
# Guardas: PGDATABASE debe estar en SEED_LOADER_ALLOWED_DBS (default jachasun_test,jachasun) y,
#          para cargar, SEED_LOADER_CONFIRM debe ser igual al dataset_id de la imagen.
# Opciones: DRY_RUN=1 (solo informa), FORCE_RELOAD=1 (recarga aunque el manifest ya esté cargado).
set -eu

PAYLOAD="${PAYLOAD_DIR:-/payload}"
# shellcheck disable=SC1091
. "$PAYLOAD/dataset.env"   # DATASET_ID, MANIFEST_SHA256
TABLES_TSV="$PAYLOAD/tables.tsv"  # tabla <TAB> filas <TAB> sha256_csv <TAB> archivo.csv.gz <TAB> columnas (coma)
ALLOWED="${SEED_LOADER_ALLOWED_DBS:-jachasun_test,jachasun}"
DRY_RUN="${DRY_RUN:-0}"
FORCE_RELOAD="${FORCE_RELOAD:-0}"

log() { printf '[seed-loader] %s\n' "$*"; }
die() { printf '[seed-loader] ERROR: %s\n' "$*" >&2; exit "${2:-2}"; }

: "${PGHOST:?Falta PGHOST}"
: "${PGUSER:?Falta PGUSER}"
: "${PGDATABASE:?Falta PGDATABASE}"
export PGHOST PGUSER PGDATABASE
export PGPORT="${PGPORT:-5432}"
[ -n "${PGPASSWORD:-}" ] && export PGPASSWORD

# --- Guardas ---------------------------------------------------------------
case ",$ALLOWED," in
  *",$PGDATABASE,"*) ;;
  *) die "la base '$PGDATABASE' no está en SEED_LOADER_ALLOWED_DBS ($ALLOWED). No se toca nada." ;;
esac
if [ "$DRY_RUN" != "1" ]; then
  [ -n "${SEED_LOADER_CONFIRM:-}" ] || die "falta SEED_LOADER_CONFIRM (debe ser '$DATASET_ID'). No se toca nada."
  [ "$SEED_LOADER_CONFIRM" = "$DATASET_ID" ] || die "SEED_LOADER_CONFIRM no coincide con el dataset_id de la imagen ('$DATASET_ID'). No se toca nada."
fi

PSQL="psql -X -q -v ON_ERROR_STOP=1 -v dataset_id=$DATASET_ID -v manifest_sha=$MANIFEST_SHA256 -v force=$FORCE_RELOAD"

log "dataset  : $DATASET_ID"
log "manifest : sha256 $MANIFEST_SHA256"
log "destino  : $PGUSER@$PGHOST:$PGPORT/$PGDATABASE (DRY_RUN=$DRY_RUN FORCE_RELOAD=$FORCE_RELOAD)"
tries=0
until $PSQL -At -c "select 1" >/dev/null 2>&1; do
  tries=$((tries + 1))
  [ "$tries" -le 10 ] || { $PSQL -At -c "select 1" >/dev/null || true; die "no se pudo conectar" 3; }
  log "esperando al servidor ($tries/10) ..."; sleep 3
done
log "conexión OK"


# Lista de tablas (en orden de carga) y valores esperados.
TABLES="$(cut -f1 "$TABLES_TSV")"
VALUES_SQL="$(awk -F'\t' '{printf "%s('"'"'%s'"'"', %s)", (NR>1?", ":""), $1, $2}' "$TABLES_TSV")"
TRUNCATE_LIST="$(printf '%s' "$TABLES" | tr '\n' ',' | sed 's/,$//; s/,/, /g')"

# --- DRY_RUN ---------------------------------------------------------------
if [ "$DRY_RUN" = "1" ]; then
  log "DRY_RUN: no se modifica nada."
  $PSQL <<SQL
\\pset footer off
\\echo '== Registro actual en seed_control.dataset_load'
SELECT to_regclass('seed_control.dataset_load') IS NOT NULL AS has_ctl \\gset
\\if :has_ctl
SELECT dataset_id, left(manifest_sha256, 16) || '...' AS manifest_sha256, loaded_at, loaded_by
FROM seed_control.dataset_load ORDER BY loaded_at DESC LIMIT 1;
SELECT (SELECT manifest_sha256 FROM seed_control.dataset_load ORDER BY loaded_at DESC LIMIT 1) = :'manifest_sha' AS mismo_manifest_que_la_imagen;
\\else
\\echo '(sin registro: seed_control.dataset_load no existe)'
\\endif
\\echo '== Tablas del manifest que se truncarían (TRUNCATE ... CASCADE) y filas actuales'
WITH t(tbl, esperado) AS (VALUES $VALUES_SQL)
SELECT tbl AS tabla, esperado AS filas_dataset,
       CASE WHEN to_regclass(tbl) IS NULL THEN NULL
            ELSE (xpath('/row/c/text()', query_to_xml('select count(*) as c from ' || tbl, false, true, '')))[1]::text::bigint
       END AS filas_actuales
FROM t;
\\echo '== Tablas FUERA del manifest alcanzadas por CASCADE que tienen filas'
WITH RECURSIVE m AS (
  SELECT to_regclass(tbl)::oid AS oid FROM (VALUES $(printf '%s' "$TABLES" | awk '{printf "%s('"'"'%s'"'"')", (NR>1?", ":""), $1}')) v(tbl) WHERE to_regclass(tbl) IS NOT NULL
), dep AS (
  SELECT oid FROM m
  UNION
  SELECT c.conrelid FROM pg_constraint c JOIN dep d ON c.confrelid = d.oid WHERE c.contype = 'f'
), extra AS (
  SELECT n.nspname || '.' || cl.relname AS tabla,
         (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, cl.relname), false, true, '')))[1]::text::bigint AS filas
  FROM dep JOIN pg_class cl ON cl.oid = dep.oid JOIN pg_namespace n ON n.oid = cl.relnamespace
  WHERE dep.oid NOT IN (SELECT oid FROM m)
)
SELECT tabla, filas FROM extra WHERE filas > 0 ORDER BY filas DESC, tabla;
SELECT count(*) AS tablas_fuera_del_manifest_alcanzadas_por_cascade FROM (
  WITH RECURSIVE m AS (SELECT to_regclass(tbl)::oid AS oid FROM (VALUES $(printf '%s' "$TABLES" | awk '{printf "%s('"'"'%s'"'"')", (NR>1?", ":""), $1}')) v(tbl) WHERE to_regclass(tbl) IS NOT NULL),
  dep AS (SELECT oid FROM m UNION SELECT c.conrelid FROM pg_constraint c JOIN dep d ON c.confrelid = d.oid WHERE c.contype = 'f')
  SELECT oid FROM dep WHERE oid NOT IN (SELECT oid FROM m)) x;
SQL
  exit 0
fi

# --- Carga (una sola transacción) -----------------------------------------
SCRIPT="$(mktemp /tmp/seed-load.XXXXXX)"
trap 'rm -f "$SCRIPT"' EXIT

{
  cat <<'SQL'
\set ON_ERROR_STOP 1
BEGIN;
CREATE SCHEMA IF NOT EXISTS seed_control;
CREATE TABLE IF NOT EXISTS seed_control.dataset_load (
  dataset_id text NOT NULL,
  manifest_sha256 text NOT NULL,
  loaded_at timestamptz NOT NULL DEFAULT now(),
  loaded_by text,
  row_counts jsonb
);
SELECT (:'force' <> '1' AND coalesce(
         (SELECT manifest_sha256 FROM seed_control.dataset_load ORDER BY loaded_at DESC LIMIT 1) = :'manifest_sha', false)) AS skip \gset
\if :skip
\echo '[seed-loader] El manifest ya está cargado (mismo sha256) y FORCE_RELOAD<>1: nada que hacer.'
ROLLBACK;
\quit
\endif
SELECT rolsuper AS is_super FROM pg_roles WHERE rolname = current_user \gset
\if :is_super
-- Superusuario: sin triggers ni FKs durante la carga (solo dentro de esta transacción).
SET LOCAL session_replication_role = replica;
\endif
SQL
  printf 'TRUNCATE TABLE %s CASCADE;\n' "$TRUNCATE_LIST"
  # \copy con el archivo comprimido, en orden de dependencias.
  while IFS="$(printf '\t')" read -r tbl rows sha file cols; do
    printf '\\echo [seed-loader] COPY %s (%s filas)\n' "$tbl" "$rows"
    printf '\\copy %s (%s) FROM PROGRAM '"'"'zcat %s/oltp/%s'"'"' WITH (FORMAT csv, HEADER true, ENCODING '"'"'UTF8'"'"')\n' "$tbl" "$cols" "$PAYLOAD" "$file"
  done < "$TABLES_TSV"
  cat <<SQL
-- Secuencias: setval al máximo de cada columna con default nextval() de las tablas cargadas.
DO \$\$
DECLARE r record; seq text; mx bigint;
BEGIN
  FOR r IN
    SELECT c.oid::regclass AS tbl, a.attname AS col, pg_get_expr(d.adbin, d.adrelid) AS def
    FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
    JOIN pg_class c ON c.oid = d.adrelid
    WHERE c.oid IN (SELECT to_regclass(x)::oid FROM unnest(ARRAY[$(printf '%s' "$TABLES" | awk '{printf "%s'"'"'%s'"'"'", (NR>1?", ":""), $1}')]) x)
      AND pg_get_expr(d.adbin, d.adrelid) LIKE 'nextval(%'
  LOOP
    seq := (regexp_match(r.def, 'nextval\\(\\(*''(.*?)''::'))[1];
    seq := replace(seq, '"', '');
    IF seq IS NOT NULL AND to_regclass(seq) IS NOT NULL THEN
      EXECUTE format('select max(%I) from %s', r.col, r.tbl) INTO mx;
      IF mx IS NOT NULL THEN PERFORM setval(to_regclass(seq), mx, true); END IF;
    END IF;
  END LOOP;
END \$\$;
-- Conteos contra el manifest (dentro de la transacción: si no cuadran se revierte todo).
CREATE TEMP TABLE _seed_expected(tbl text, esperado bigint) ON COMMIT DROP;
INSERT INTO _seed_expected VALUES $VALUES_SQL;
CREATE TEMP TABLE _seed_actual(tbl text, filas bigint) ON COMMIT DROP;
DO \$\$
DECLARE r record; n bigint; bad text := '';
BEGIN
  FOR r IN SELECT tbl, esperado FROM _seed_expected LOOP
    EXECUTE format('select count(*) from %s', r.tbl) INTO n;
    INSERT INTO _seed_actual VALUES (r.tbl, n);
    IF n <> r.esperado THEN bad := bad || format(' %s=%s (esperado %s)', r.tbl, n, r.esperado); END IF;
  END LOOP;
  IF bad <> '' THEN RAISE EXCEPTION 'Conteos distintos al manifest:%', bad; END IF;
END \$\$;
INSERT INTO seed_control.dataset_load (dataset_id, manifest_sha256, loaded_by, row_counts)
SELECT :'dataset_id', :'manifest_sha', current_user || '@' || coalesce(inet_client_addr()::text, 'local'),
       (SELECT jsonb_object_agg(tbl, filas) FROM _seed_actual);
COMMIT;
SQL
} > "$SCRIPT"

# Pre-chequeo (solo lectura): mismo manifest ya cargado y sin FORCE_RELOAD => no se toca nada.
if [ "$FORCE_RELOAD" != "1" ]; then
  SAME=false
  if [ "$($PSQL -At -c "select to_regclass('seed_control.dataset_load') is not null")" = "t" ]; then
    SAME="$($PSQL -At -c "select coalesce((select (manifest_sha256 = '$MANIFEST_SHA256')::text from seed_control.dataset_load order by loaded_at desc limit 1), 'false')")"
  fi
  if [ "$SAME" = "true" ]; then
    log "El manifest ya está cargado (mismo sha256) y FORCE_RELOAD<>1: nada que hacer (exit 0)."
    exit 0
  fi
fi

START="$(date +%s)"
log "cargando (una transacción) ..."
$PSQL -f "$SCRIPT"
ELAPSED=$(( $(date +%s) - START ))

log "ANALYZE ..."
$PSQL -c "ANALYZE $TRUNCATE_LIST"

# Chequeo final de conteos contra el manifest (tras COMMIT).
log "verificando conteos contra el manifest ..."
FAIL=0
while IFS="$(printf '\t')" read -r tbl rows sha file cols; do
  n="$($PSQL -At -c "select count(*) from $tbl")"
  if [ "$n" != "$rows" ]; then log "CONTEO DISTINTO $tbl: $n (esperado $rows)"; FAIL=1; fi
done < "$TABLES_TSV"
[ "$FAIL" = "0" ] || die "los conteos no cuadran con el manifest" 4
log "OK: carga completada en ${ELAPSED}s; $(cut -f1 "$TABLES_TSV" | wc -l) tablas coinciden con el manifest."
