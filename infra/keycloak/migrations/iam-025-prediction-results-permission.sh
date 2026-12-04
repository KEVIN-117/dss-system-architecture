#!/usr/bin/env bash
# EXP-011 (#670): permiso prediction:results:read para ver el riesgo de cada estudiante, en un realm
# uatf-dss-realm YA importado y en uso.
#
# Las predicciones por estudiante (lista de resultados, exportación, lote y predicción individual) exigen
# prediction:results:read además de analytics:read y el alcance académico. Este script lleva un entorno existente al
# mismo estado que infra/keycloak/realm/uatf-dss-realm-realm.json: crea el permiso y lo agrega como compuesto de
# RECTOR, DECANO y DIRECTOR. Es aditivo e idempotente: solo agrega lo que falta y nunca quita permisos. Los demás
# roles y usuarios no lo reciben (los roles propios que hoy leen resultados lo pierden hasta que un administrador se
# lo conceda desde el admin-portal). Sin alcance global (decano y director) el servicio solo devuelve estudiante,
# carrera y nivel de riesgo.
#
# Uso (desde la raíz del repo, con el contenedor de Keycloak en ejecución):
#   docker exec -i uatf-keycloak bash -s < infra/keycloak/migrations/iam-025-prediction-results-permission.sh
# Simulación (no cambia nada, muestra lo que haría):
#   docker exec -i -e DRY_RUN=1 uatf-keycloak bash -s < infra/keycloak/migrations/iam-025-prediction-results-permission.sh
# La imagen dss-keycloak lo aplica sola al arrancar (infra/keycloak/bin/dss-migrate.sh), después de iam-002 e iam-024.
# Despliega Keycloak antes que prediction-service y el BFF: sin este permiso el rector recibe 403 en las predicciones.
# Las sesiones abiertas lo reciben al renovar su token (unos 5 minutos).
#
# Variables (opcionales; por defecto toma las del contenedor):
#   KC_SERVER   URL de Keycloak vista desde donde corre el script (default http://localhost:8080)
#   KC_ADMIN / KC_ADMIN_PASSWORD   admin del realm master (default KC_BOOTSTRAP_ADMIN_USERNAME/PASSWORD)
#   KCADM       ruta a kcadm.sh (default /opt/keycloak/bin/kcadm.sh)
#   DRY_RUN     1 para solo mostrar los cambios
#
# Efectos:
#   1. Crea el permiso prediction:results:read (o actualiza su descripción).
#   2. RECTOR, DECANO y DIRECTOR lo reciben (ya tienen analytics:read).
#   Si falta un rol del sistema, el script falla antes de cambiar nada.
set -euo pipefail

REALM=uatf-dss-realm
CATALOG=dss-permissions
KCADM=${KCADM:-/opt/keycloak/bin/kcadm.sh}
KC_SERVER=${KC_SERVER:-http://localhost:8080}
KC_ADMIN=${KC_ADMIN:-${KC_BOOTSTRAP_ADMIN_USERNAME:?KC_ADMIN o KC_BOOTSTRAP_ADMIN_USERNAME requerido}}
KC_ADMIN_PASSWORD=${KC_ADMIN_PASSWORD:-${KC_BOOTSTRAP_ADMIN_PASSWORD:?KC_ADMIN_PASSWORD o KC_BOOTSTRAP_ADMIN_PASSWORD requerido}}
DRY_RUN=${DRY_RUN:-0}

# Debe coincidir con roles.client.dss-permissions del export (RealmPermissionCatalogTest).
PERMISSION="prediction:results:read"
DESCRIPTION="Ver el riesgo de cada estudiante en las predicciones: solo el nivel de riesgo, sin la probabilidad ni el detalle, salvo con alcance global."

# rol del sistema|permiso. Debe coincidir con los compuestos del export (RealmPermissionCatalogTest).
GRANTS=(
  "RECTOR|prediction:results:read"
  "DECANO|prediction:results:read"
  "DIRECTOR|prediction:results:read"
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
log() { printf '[iam-025] %s\n' "$*"; }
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

# 1. Los roles deben existir antes de cambiar nada: este script no los crea.
REALM_ROLES=$(kc get roles -r "$REALM" --fields name --format csv --noquotes)
missing=0
for entry in "${GRANTS[@]}"; do
  IFS='|' read -r role _ <<<"$entry"
  if ! printf '%s\n' "$REALM_ROLES" | grep -qxF "$role"; then
    log "ERROR falta el rol del sistema $role"
    missing=1
  fi
done
[ "$missing" = "0" ] || exit 1

# 2. El permiso: se crea si falta; si existe, se actualiza su descripción.
CATALOG_ROLES=$(kc get "clients/$CATALOG_ID/roles" -r "$REALM" --fields name --format csv --noquotes)
if printf '%s\n' "$CATALOG_ROLES" | grep -qxF "$PERMISSION"; then
  change update "clients/$CATALOG_ID/roles/$PERMISSION" -r "$REALM" -s "description=$DESCRIPTION"
else
  change create "clients/$CATALOG_ID/roles" -r "$REALM" -s "name=$PERMISSION" -s "description=$DESCRIPTION"
  [ "$DRY_RUN" = "1" ] || log "permiso $PERMISSION creado"
fi

# 3. Asignaciones, solo las que faltan. En DRY_RUN el permiso puede no existir todavía (la creación solo se simuló):
# no se vuelve a comprobar.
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
