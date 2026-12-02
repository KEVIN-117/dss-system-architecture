#!/usr/bin/env bash
# #594: crea el cliente de cuenta de servicio con el que dw-control-service refresca la caché de olap-service, en un
# realm uatf-dss-realm YA importado y en uso.
#
# Tras cada carga del DW, dw-control-service pide a olap-service que refresque su caché. Para eso necesita su propio
# client_credentials: este script crea el cliente confidencial dw-control-olap-refresh (solo cuenta de servicio, sin
# login interactivo ni redirect URIs) y lleva un entorno existente al mismo estado que
# infra/keycloak/realm/uatf-dss-realm-realm.json. Aplica iam-002 antes. Es idempotente: si el cliente existe,
# reconcilia ajustes, audiencia y permiso. El secreto lo genera Keycloak; el script no lo lee ni lo imprime.
#
# Uso (desde la raíz del repo, con el contenedor de Keycloak en ejecución):
#   docker exec -i uatf-keycloak bash -s < infra/keycloak/migrations/iam-023-olap-refresh-client.sh
# Simulación (no cambia nada, muestra lo que haría):
#   docker exec -i -e DRY_RUN=1 uatf-keycloak bash -s < infra/keycloak/migrations/iam-023-olap-refresh-client.sh
# La imagen dss-keycloak lo aplica sola al arrancar (infra/keycloak/bin/dss-migrate.sh), después de iam-022.
#
# Variables (opcionales; por defecto toma las del contenedor):
#   KC_SERVER   URL de Keycloak vista desde donde corre el script (default http://localhost:8080)
#   KC_ADMIN / KC_ADMIN_PASSWORD   admin del realm master (default KC_BOOTSTRAP_ADMIN_USERNAME/PASSWORD)
#   KCADM       ruta a kcadm.sh (default /opt/keycloak/bin/kcadm.sh)
#   DRY_RUN     1 para solo mostrar los cambios
#
# Efectos:
#   1. Cliente dw-control-olap-refresh: confidencial, serviceAccountsEnabled, sin standard/implicit/direct grants.
#   2. Mapper de audiencia: el token incluye olap-service en aud.
#   3. La cuenta de servicio recibe SOLO el permiso olap:user de dss-permissions (llega a
#      resource_access.dss-permissions.roles). Ningún otro permiso ni rol del realm fuera de los por defecto.
# El secreto se obtiene en la consola de administración: realm uatf-dss-realm → Clients → dw-control-olap-refresh →
# Credentials → Client secret, y se entrega a dw-control-service como variable de entorno (nunca en el repo).
set -euo pipefail

REALM=uatf-dss-realm
CATALOG=dss-permissions
CLIENT=dw-control-olap-refresh
AUDIENCE=olap-service
PERMISSION=olap:user
KCADM=${KCADM:-/opt/keycloak/bin/kcadm.sh}
KC_SERVER=${KC_SERVER:-http://localhost:8080}
KC_ADMIN=${KC_ADMIN:-${KC_BOOTSTRAP_ADMIN_USERNAME:?KC_ADMIN o KC_BOOTSTRAP_ADMIN_USERNAME requerido}}
KC_ADMIN_PASSWORD=${KC_ADMIN_PASSWORD:-${KC_BOOTSTRAP_ADMIN_PASSWORD:?KC_ADMIN_PASSWORD o KC_BOOTSTRAP_ADMIN_PASSWORD requerido}}
DRY_RUN=${DRY_RUN:-0}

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
log() { printf '[iam-023] %s
' "$*"; }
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
if ! kc get "clients/$CATALOG_ID/roles" -r "$REALM" --fields name --format csv --noquotes | grep -qxF "$PERMISSION"; then
  log "ERROR falta el permiso $PERMISSION en $CATALOG: aplica primero iam-002-permission-catalog.sh"
  exit 1
fi
if [ -z "$(client_uuid "$AUDIENCE")" ]; then
  log "ERROR falta el cliente $AUDIENCE (audiencia del token)"
  exit 1
fi

# 1. Cliente: se crea o se reconcilian sus ajustes. Sin -s secret: lo genera Keycloak.
CLIENT_SETTINGS=(
  -s enabled=true -s protocol=openid-connect -s publicClient=false -s bearerOnly=false
  -s clientAuthenticatorType=client-secret -s serviceAccountsEnabled=true
  -s standardFlowEnabled=false -s implicitFlowEnabled=false -s directAccessGrantsEnabled=false
  -s 'redirectUris=[]' -s 'webOrigins=[]'
  -s 'description=Cuenta de servicio con la que dw-control-service refresca la cache de olap-service (iam-023)'
)
CLIENT_ID=$(client_uuid "$CLIENT")
if [ -z "$CLIENT_ID" ]; then
  change create clients -r "$REALM" -s "clientId=$CLIENT" "${CLIENT_SETTINGS[@]}"
  log "cliente $CLIENT $([ "$DRY_RUN" = "1" ] && echo 'se crearía' || echo creado)"
  CLIENT_ID=$(client_uuid "$CLIENT")
else
  change update "clients/$CLIENT_ID" -r "$REALM" "${CLIENT_SETTINGS[@]}"
  log "cliente $CLIENT reconciliado"
fi

if [ -z "$CLIENT_ID" ]; then
  log "listo (simulación): el audience y el permiso se aplicarían tras crear el cliente"
  exit 0
fi

# 2. Audiencia olap-service en el access token
if kc get "clients/$CLIENT_ID/protocol-mappers/models" -r "$REALM" --fields name --format csv --noquotes     | grep -qxF "audience-$AUDIENCE"; then
  log "audience $AUDIENCE ya presente en $CLIENT"
else
  change create "clients/$CLIENT_ID/protocol-mappers/models" -r "$REALM"     -s "name=audience-$AUDIENCE" -s protocol=openid-connect -s protocolMapper=oidc-audience-mapper     -s "config.\"included.client.audience\"=$AUDIENCE"     -s 'config."id.token.claim"=false' -s 'config."access.token.claim"=true' -s 'config."userinfo.token.claim"=false'
  log "audience $AUDIENCE agregada a $CLIENT"
fi

# 3. Permiso olap:user para la cuenta de servicio
SA_USER="service-account-$CLIENT"
if kc get-roles -r "$REALM" --uusername "$SA_USER" --cclientid "$CATALOG" --fields name --format csv --noquotes     2>/dev/null | grep -qxF "$PERMISSION"; then
  log "$SA_USER ya tiene $PERMISSION"
else
  change add-roles -r "$REALM" --uusername "$SA_USER" --cclientid "$CATALOG" --rolename "$PERMISSION"
  log "$SA_USER recibe $PERMISSION"
fi

log "listo"
