#!/usr/bin/env bash
# Aplica los scripts de /opt/keycloak/migrations (infra/keycloak/migrations) cuando Keycloak termina de arrancar.
#
# --import-realm solo crea el realm la primera vez; los cambios de modelo de un realm ya importado viven en esos
# scripts idempotentes. dss-entrypoint.sh lanza este runner en segundo plano en cada arranque (start, start-dev).
#
# Registro: cada script aplicado se guarda como atributo del realm, "dssMigration.<script sin .sh>" = sha256 de su
# contenido. Un script se ejecuta si es nuevo o si su contenido cambió desde la última vez (así siguen valiendo los
# cambios hechos editando un script existente, como LM-005 con iam-002). Un script ya registrado con el mismo
# contenido no se repite: volver a aplicarlo en cada reinicio desharía lo editado después desde el admin-portal.
#
# Orden: nombre de archivo (sort -V). Si un script falla, se detiene aquí, no se registra y se reintenta en el
# próximo arranque; Keycloak sigue en marcha.
#
# Variables:
#   DSS_KEYCLOAK_MIGRATIONS          apply (default) | dry-run (DRY_RUN=1, no registra nada) | off
#   DSS_KEYCLOAK_MIGRATIONS_BASELINE ids o prefijos (p. ej. "iam-002 iam-020") que se dan por aplicados sin
#                                    ejecutarlos, para un entorno donde ya se aplicaron a mano. Solo se registran
#                                    si aún no tienen registro.
#   DSS_KEYCLOAK_MIGRATIONS_TIMEOUT  segundos de espera a que Keycloak responda (default 300)
#   DSS_KEYCLOAK_MIGRATIONS_DIR      carpeta de scripts (default /opt/keycloak/migrations)
#   DSS_KEYCLOAK_MIGRATIONS_REALM    realm donde se registra (default uatf-dss-realm)
#   KC_SERVER, KC_ADMIN, KC_ADMIN_PASSWORD, KCADM   igual que en los scripts (default: bootstrap admin del contenedor)
set -uo pipefail

MODE=${DSS_KEYCLOAK_MIGRATIONS:-apply}
DIR=${DSS_KEYCLOAK_MIGRATIONS_DIR:-/opt/keycloak/migrations}
TIMEOUT=${DSS_KEYCLOAK_MIGRATIONS_TIMEOUT:-300}
BASELINE=${DSS_KEYCLOAK_MIGRATIONS_BASELINE:-}
REALM=${DSS_KEYCLOAK_MIGRATIONS_REALM:-uatf-dss-realm}
KCADM=${KCADM:-/opt/keycloak/bin/kcadm.sh}
KC_SERVER=${KC_SERVER:-http://localhost:8080}
KC_ADMIN=${KC_ADMIN:-${KC_BOOTSTRAP_ADMIN_USERNAME:-}}
KC_ADMIN_PASSWORD=${KC_ADMIN_PASSWORD:-${KC_BOOTSTRAP_ADMIN_PASSWORD:-}}
ATTRIBUTE_PREFIX=dssMigration.

log() { printf '[dss-migrate] %s\n' "$*"; }

case $MODE in
  apply | dry-run) ;;
  off)
    log "DSS_KEYCLOAK_MIGRATIONS=off: no se aplican migraciones"
    exit 0
    ;;
  *)
    log "ERROR DSS_KEYCLOAK_MIGRATIONS='$MODE' no es apply, dry-run ni off; no se aplican migraciones"
    exit 1
    ;;
esac

if [ -z "$KC_ADMIN" ] || [ -z "$KC_ADMIN_PASSWORD" ]; then
  log "AVISO faltan KC_ADMIN/KC_ADMIN_PASSWORD (o KC_BOOTSTRAP_ADMIN_*): no se aplican migraciones"
  exit 0
fi

shopt -s nullglob
FILES=("$DIR"/*.sh)
shopt -u nullglob
SCRIPTS=()
if [ "${#FILES[@]}" -gt 0 ]; then
  mapfile -t SCRIPTS < <(printf '%s\n' "${FILES[@]}" | sort -V)
fi
if [ "${#SCRIPTS[@]}" -eq 0 ]; then
  log "no hay scripts en $DIR"
  exit 0
fi

# 1. Esperar a que Keycloak atienda peticiones (el realm importado con --import-realm ya existe para entonces).
deadline=$((SECONDS + TIMEOUT))
until curl -sf -o /dev/null "$KC_SERVER/realms/master"; do
  if [ "$SECONDS" -ge "$deadline" ]; then
    log "ERROR Keycloak no respondió en $KC_SERVER tras ${TIMEOUT}s: no se aplican migraciones"
    exit 1
  fi
  sleep 3
done

if ! "$KCADM" config credentials --server "$KC_SERVER" --realm master \
    --user "$KC_ADMIN" --password "$KC_ADMIN_PASSWORD" >/dev/null; then
  log "ERROR no se pudo iniciar sesión en el realm master como $KC_ADMIN: no se aplican migraciones"
  exit 1
fi

if ! REALM_JSON=$("$KCADM" get "realms/$REALM" 2>/dev/null); then
  log "AVISO no existe el realm $REALM: no hay nada que migrar"
  exit 0
fi

# sha256 registrado de un script; vacío si nunca se aplicó.
recorded() {
  local key="${ATTRIBUTE_PREFIX}$1"
  key=${key//./\\.}
  printf '%s\n' "$REALM_JSON" | sed -n "s/^ *\"$key\" *: *\"\([0-9a-f]*\)\".*/\1/p" | head -n 1
}
record() {
  "$KCADM" update "realms/$REALM" -s "attributes.\"${ATTRIBUTE_PREFIX}$1\"=$2"
}
checksum() { sha256sum "$1" | cut -d ' ' -f 1; }
in_baseline() {
  local id=$1 entry
  for entry in $BASELINE; do
    if [ "$id" = "$entry" ] || [[ $id == "$entry"-* ]]; then
      return 0
    fi
  done
  return 1
}

log "modo $MODE; ${#SCRIPTS[@]} scripts en $DIR"

# 2. Baseline: scripts ya aplicados a mano en este entorno.
if [ -n "$BASELINE" ]; then
  for script in "${SCRIPTS[@]}"; do
    id=$(basename "$script" .sh)
    in_baseline "$id" || continue
    if [ -n "$(recorded "$id")" ]; then
      continue
    fi
    if [ "$MODE" = "dry-run" ]; then
      log "(simulación) $id se registraría como aplicado (baseline) sin ejecutarlo"
      continue
    fi
    if ! record "$id" "$(checksum "$script")"; then
      log "ERROR no se pudo registrar $id (baseline)"
      exit 1
    fi
    log "$id registrado como aplicado (baseline), sin ejecutarlo"
  done
  REALM_JSON=$("$KCADM" get "realms/$REALM")
fi

# 3. Scripts nuevos o modificados, en orden.
applied=0
for script in "${SCRIPTS[@]}"; do
  id=$(basename "$script" .sh)
  sum=$(checksum "$script")
  previous=$(recorded "$id")
  if [ "$previous" = "$sum" ]; then
    continue
  fi
  if [ "$MODE" = "dry-run" ] && in_baseline "$id" && [ -z "$previous" ]; then
    continue
  fi
  if [ -z "$previous" ]; then reason="nuevo"; else reason="contenido modificado"; fi

  if [ "$MODE" = "dry-run" ]; then
    log "$id ($reason): simulación"
    DRY_RUN=1 KC_SERVER=$KC_SERVER KC_ADMIN=$KC_ADMIN KC_ADMIN_PASSWORD=$KC_ADMIN_PASSWORD KCADM=$KCADM \
      bash "$script" || log "AVISO la simulación de $id terminó con error"
    continue
  fi

  log "$id ($reason): aplicando"
  if ! DRY_RUN=0 KC_SERVER=$KC_SERVER KC_ADMIN=$KC_ADMIN KC_ADMIN_PASSWORD=$KC_ADMIN_PASSWORD KCADM=$KCADM \
      bash "$script"; then
    log "ERROR $id falló: se detienen las migraciones (no se registra; se reintenta en el próximo arranque)"
    exit 1
  fi
  # El script vuelve a iniciar sesión por su cuenta; la sesión de kcadm sigue sirviendo para registrar.
  if ! record "$id" "$sum"; then
    log "ERROR $id se aplicó pero no se pudo registrar; se volverá a ejecutar en el próximo arranque"
    exit 1
  fi
  log "$id aplicado y registrado"
  applied=$((applied + 1))
done

if [ "$MODE" = "dry-run" ]; then
  log "simulación terminada: no se cambió ni registró nada"
elif [ "$applied" -eq 0 ]; then
  log "todas las migraciones ya estaban aplicadas"
else
  log "$applied migraciones aplicadas"
fi
