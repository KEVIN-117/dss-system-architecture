#!/usr/bin/env bash
# TBL-103.4 (#534): permisos de exportación a CSV en un realm uatf-dss-realm YA importado y en uso.
#
# Cada exportación tiene su permiso propio en dss-permissions, distinto del de lectura: poder ver una tabla no
# autoriza a descargarla. Este script lleva un entorno existente al mismo estado que
# infra/keycloak/realm/uatf-dss-realm-realm.json. Es aditivo e idempotente: los permisos se crean sin asignarlos a
# ningún rol; un administrador los concede desde el admin-portal (roles o usuarios) cuando corresponda.
#
# Uso (desde la raíz del repo, con el contenedor de Keycloak en ejecución):
#   docker exec -i uatf-keycloak bash -s < infra/keycloak/migrations/iam-021-export-permissions.sh
# Simulación (no cambia nada, muestra lo que haría):
#   docker exec -i -e DRY_RUN=1 uatf-keycloak bash -s < infra/keycloak/migrations/iam-021-export-permissions.sh
# La imagen dss-keycloak lo aplica sola al arrancar (infra/keycloak/bin/dss-migrate.sh).
#
# Variables (opcionales; por defecto toma las del contenedor):
#   KC_SERVER   URL de Keycloak vista desde donde corre el script (default http://localhost:8080)
#   KC_ADMIN / KC_ADMIN_PASSWORD   admin del realm master (default KC_BOOTSTRAP_ADMIN_USERNAME/PASSWORD)
#   KCADM       ruta a kcadm.sh (default /opt/keycloak/bin/kcadm.sh)
#   DRY_RUN     1 para solo mostrar los cambios
#
# Efectos:
#   1. Crea los permisos iam:users:export, iam:audit:export y prediction:export (o actualiza su descripción).
#   Ningún rol los recibe.
set -euo pipefail

REALM=uatf-dss-realm
CATALOG=dss-permissions
KCADM=${KCADM:-/opt/keycloak/bin/kcadm.sh}
KC_SERVER=${KC_SERVER:-http://localhost:8080}
KC_ADMIN=${KC_ADMIN:-${KC_BOOTSTRAP_ADMIN_USERNAME:?KC_ADMIN o KC_BOOTSTRAP_ADMIN_USERNAME requerido}}
KC_ADMIN_PASSWORD=${KC_ADMIN_PASSWORD:-${KC_BOOTSTRAP_ADMIN_PASSWORD:?KC_ADMIN_PASSWORD o KC_BOOTSTRAP_ADMIN_PASSWORD requerido}}
DRY_RUN=${DRY_RUN:-0}

# nombre|descripción. Debe coincidir con roles.client.dss-permissions del export (RealmPermissionCatalogTest).
EXPORTS=(
  "iam:users:export|Exportar a CSV el listado de usuarios del admin-portal."
  "iam:audit:export|Exportar a CSV la auditoría de operaciones administrativas."
  "prediction:export|Exportar a CSV los resultados de predicción publicados dentro del alcance académico."
)

login() {
  "$KCADM" config credentials --server "$KC_SERVER" --realm master \
    --user "$KC_ADMIN" --password "$KC_ADMIN_PASSWORD" >/dev/null
}
# Cada llamada a kcadm arranca una JVM; si la sesión de master caduca a mitad, se vuelve a iniciar sesión y se
# reintenta la llamada (que no llegó a ejecutarse).
kc() {
  local err status
  err=$(mktemp)
  "$KCADM" "$@" 2>"$err" && status=0 || status=$?
  if [ "$status" -eq 0 ]; then
    cat "$err" >&2
    rm -f "$err"
    return 0
  fi
  if grep -q 'Session has expired' "$err"; then
    rm -f "$err"
    login
    "$KCADM" "$@"
    return
  fi
  cat "$err" >&2
  rm -f "$err"
  return "$status"
}
log() { printf '[iam-021] %s\n' "$*"; }
# Cambios: en DRY_RUN solo se muestran.
change() {
  if [ "$DRY_RUN" = "1" ]; then
    log "(simulación) $*"
  else
    kc "$@" >/dev/null 2>&1 || kc "$@" >/dev/null # el reintento muestra el error si de verdad falla
  fi
}
client_uuid() { kc get clients -r "$REALM" -q "clientId=$1" --fields id --format csv --noquotes; }

login
[ "$DRY_RUN" = "1" ] && log "DRY_RUN=1: no se cambia nada"

CATALOG_ID=$(client_uuid "$CATALOG")
if [ -z "$CATALOG_ID" ]; then
  log "falta el cliente $CATALOG: aplica primero iam-002-permission-catalog.sh"
  exit 1
fi

EXISTING=$(kc get "clients/$CATALOG_ID/roles" -r "$REALM" --fields name --format csv --noquotes)
for entry in "${EXPORTS[@]}"; do
  IFS='|' read -r name description <<<"$entry"
  if printf '%s\n' "$EXISTING" | grep -qxF "$name"; then
    change update "clients/$CATALOG_ID/roles/$name" -r "$REALM" -s "description=$description"
  else
    change create "clients/$CATALOG_ID/roles" -r "$REALM" -s "name=$name" -s "description=$description"
    [ "$DRY_RUN" = "1" ] || log "permiso $name creado"
  fi
done
log "listo"
