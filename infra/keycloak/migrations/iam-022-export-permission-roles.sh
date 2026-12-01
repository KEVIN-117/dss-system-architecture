#!/usr/bin/env bash
# #560: asigna los permisos de exportación CSV a los roles del sistema en un realm uatf-dss-realm YA importado y en uso.
#
# iam-021 crea iam:users:export, iam:audit:export y prediction:export sin asignarlos a ningún rol. Este script los
# agrega como compuestos de los roles del sistema que corresponden (mínimo privilegio), para que la asignación sea
# versionada y reproducible, y lleva un entorno existente al mismo estado que
# infra/keycloak/realm/uatf-dss-realm-realm.json. Es aditivo e idempotente: solo agrega lo que falta y nunca quita
# permisos. Los roles propios no reciben nada; un administrador puede concederlos desde el admin-portal.
#
# Uso (desde la raíz del repo, con el contenedor de Keycloak en ejecución):
#   docker exec -i uatf-keycloak bash -s < infra/keycloak/migrations/iam-022-export-permission-roles.sh
# Simulación (no cambia nada, muestra lo que haría):
#   docker exec -i -e DRY_RUN=1 uatf-keycloak bash -s < infra/keycloak/migrations/iam-022-export-permission-roles.sh
# La imagen dss-keycloak lo aplica sola al arrancar (infra/keycloak/bin/dss-migrate.sh), después de iam-021.
#
# Variables (opcionales; por defecto toma las del contenedor):
#   KC_SERVER   URL de Keycloak vista desde donde corre el script (default http://localhost:8080)
#   KC_ADMIN / KC_ADMIN_PASSWORD   admin del realm master (default KC_BOOTSTRAP_ADMIN_USERNAME/PASSWORD)
#   KCADM       ruta a kcadm.sh (default /opt/keycloak/bin/kcadm.sh)
#   DRY_RUN     1 para solo mostrar los cambios
#
# Efectos:
#   1. SUPERADMIN recibe iam:users:export e iam:audit:export (ya tiene iam:users:read e iam:audit:read).
#   2. RECTOR, DECANO y DIRECTOR reciben prediction:export (ya tienen prediction:forecast:read; prediction-service
#      sigue autorizando cada exportación contra el alcance académico del programa y la audita).
#   Si falta un permiso (iam-021 sin aplicar) o un rol, el script falla sin cambiar nada de ese par: no crea permisos.
set -euo pipefail

REALM=uatf-dss-realm
CATALOG=dss-permissions
KCADM=${KCADM:-/opt/keycloak/bin/kcadm.sh}
KC_SERVER=${KC_SERVER:-http://localhost:8080}
KC_ADMIN=${KC_ADMIN:-${KC_BOOTSTRAP_ADMIN_USERNAME:?KC_ADMIN o KC_BOOTSTRAP_ADMIN_USERNAME requerido}}
KC_ADMIN_PASSWORD=${KC_ADMIN_PASSWORD:-${KC_BOOTSTRAP_ADMIN_PASSWORD:?KC_ADMIN_PASSWORD o KC_BOOTSTRAP_ADMIN_PASSWORD requerido}}
DRY_RUN=${DRY_RUN:-0}

# rol del sistema|permiso. Debe coincidir con los compuestos del export (RealmPermissionCatalogTest).
GRANTS=(
  "SUPERADMIN|iam:users:export"
  "SUPERADMIN|iam:audit:export"
  "RECTOR|prediction:export"
  "DECANO|prediction:export"
  "DIRECTOR|prediction:export"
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
log() { printf '[iam-022] %s\n' "$*"; }
# Cambios: en DRY_RUN solo se muestran.
change() {
  if [ "$DRY_RUN" = "1" ]; then
    log "(simulación) $*"
  else
    kc "$@" >/dev/null 2>&1 || kc "$@" >/dev/null # el reintento muestra el error si de verdad falla
  fi
}
client_uuid() { kc get clients -r "$REALM" -q "clientId=$1" --fields id --format csv --noquotes; }
# Permisos del catálogo que el rol agrupa directamente.
role_permissions() {
  kc get-roles -r "$REALM" --rname "$1" --cclientid "$CATALOG" --fields name --format csv --noquotes 2>/dev/null || true
}

login
[ "$DRY_RUN" = "1" ] && log "DRY_RUN=1: no se cambia nada"

CATALOG_ID=$(client_uuid "$CATALOG")
if [ -z "$CATALOG_ID" ]; then
  log "falta el cliente $CATALOG: aplica primero iam-002-permission-catalog.sh"
  exit 1
fi

CATALOG_ROLES=$(kc get "clients/$CATALOG_ID/roles" -r "$REALM" --fields name --format csv --noquotes)
REALM_ROLES=$(kc get roles -r "$REALM" --fields name --format csv --noquotes)

# 1. Todo debe existir antes de cambiar nada: este script no crea permisos ni roles.
missing=0
for entry in "${GRANTS[@]}"; do
  IFS='|' read -r role permission <<<"$entry"
  if ! printf '%s\n' "$CATALOG_ROLES" | grep -qxF "$permission"; then
    log "ERROR falta el permiso $permission: aplica primero iam-021-export-permissions.sh"
    missing=1
  fi
  if ! printf '%s\n' "$REALM_ROLES" | grep -qxF "$role"; then
    log "ERROR falta el rol del sistema $role"
    missing=1
  fi
done
[ "$missing" = "0" ] || exit 1

# 2. Asignaciones, solo las que faltan.
added=0
for entry in "${GRANTS[@]}"; do
  IFS='|' read -r role permission <<<"$entry"
  if role_permissions "$role" | grep -qxF "$permission"; then
    log "rol $role ya tiene $permission"
    continue
  fi
  change add-roles -r "$REALM" --rname "$role" --cclientid "$CATALOG" --rolename "$permission"
  log "rol $role recibe $permission"
  added=$((added + 1))
done
log "listo: $added asignaciones agregadas"
