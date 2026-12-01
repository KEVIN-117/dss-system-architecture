#!/usr/bin/env bash
# OLAP-105 smoke: disposable DW (all migrations + synthetic fixture) + real olap-service loading
# infra/olap/schemas/uatf-rendimiento-academico.xml, then MDX assertions against SQL.
#
#   bash infra/olap/tests/run-smoke.sh
#
# Needs Docker, python3 and the olap-service image (default local/dss-olap-service:local; build it
# with `docker compose build olap-service` at the repo root, or set OLAP_SMOKE_IMAGE).
# Ports are loopback-only and must be free: DW 15433, Saiku 18088 (override with
# OLAP_SMOKE_DW_PORT / OLAP_SMOKE_SAIKU_PORT). Everything it creates is removed on exit;
# set OLAP_SMOKE_KEEP=1 to keep the stack for debugging.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE=(docker compose -p dss-olap-smoke -f "$HERE/olap-smoke.yml")
export OLAP_SMOKE_DW_PORT="${OLAP_SMOKE_DW_PORT:-15433}"
export OLAP_SMOKE_SAIKU_PORT="${OLAP_SMOKE_SAIKU_PORT:-18088}"
export PYTHONIOENCODING=utf-8
PYTHON="${PYTHON:-python}"
command -v "$PYTHON" >/dev/null 2>&1 || PYTHON=python3

cleanup() {
  if [ "${OLAP_SMOKE_KEEP:-0}" = "1" ]; then
    echo "OLAP_SMOKE_KEEP=1: leaving the stack running (docker compose -p dss-olap-smoke down -v --rmi local to remove it)."
  else
    "${COMPOSE[@]}" down -v --remove-orphans --rmi local >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

"${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
"${COMPOSE[@]}" up -d --build olap-service

echo "Waiting for olap-service on port $OLAP_SMOKE_SAIKU_PORT ..."
for _ in $(seq 1 60); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$OLAP_SMOKE_SAIKU_PORT/rest/saiku/info" || true)" = "200" ]; then
    ready=1
    break
  fi
  sleep 4
done
if [ "${ready:-0}" != "1" ]; then
  echo "olap-service did not become ready" >&2
  "${COMPOSE[@]}" logs --tail 80 olap-service >&2 || true
  exit 1
fi

# The schema is parsed when the connection is first used. /etc/.repo_version is a known
# benign startup error of the Saiku repository (it also appears in the dev stack).
"$PYTHON" "$HERE/smoke_assert.py" || { "${COMPOSE[@]}" logs --tail 60 olap-service >&2 || true; exit 1; }
if "${COMPOSE[@]}" logs olap-service 2>&1 | grep -E " ERROR |MondrianException|Mondrian Error" | grep -v "PiiScanner" | grep -v "/etc/.repo_version"; then
  echo "olap-service logged errors while loading the schema" >&2
  exit 1
fi
echo "OLAP smoke OK"
