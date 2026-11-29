#!/usr/bin/env bash
# Entrypoint de la imagen dss-keycloak: arranca kc.sh con los mismos argumentos y, si es un arranque del servidor
# (start o start-dev), aplica en segundo plano las migraciones del realm (dss-migrate.sh). El resto de comandos
# (build, export, import, --help...) pasan tal cual a kc.sh.
#
# Keycloak sigue siendo el proceso principal: las señales se le reenvían y el contenedor sale con su código.
set -u

KC=/opt/keycloak/bin/kc.sh

case "${1:-}" in
  start | start-dev) ;;
  *) exec "$KC" "$@" ;;
esac

"$KC" "$@" &
KC_PID=$!
MIGRATE_PID=

forward() { kill -TERM "$KC_PID" 2>/dev/null || true; }
trap forward TERM INT

if [ "${DSS_KEYCLOAK_MIGRATIONS:-apply}" != "off" ]; then
  /opt/keycloak/bin/dss-migrate.sh &
  MIGRATE_PID=$!
fi

# wait se interrumpe cuando llega una señal; se repite hasta que Keycloak termine de verdad.
status=0
while :; do
  wait "$KC_PID"
  status=$?
  kill -0 "$KC_PID" 2>/dev/null || break
done

if [ -n "$MIGRATE_PID" ]; then
  kill "$MIGRATE_PID" 2>/dev/null || true
fi
exit "$status"
