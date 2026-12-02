#!/usr/bin/env bash
# PreToolUse (Bash): bloquea comandos demasiado pesados para el host.
# Exit 2 = bloquear; el mensaje en stderr le llega al agente para que corrija el comando.
set -uo pipefail

input="$(cat)"
if command -v jq >/dev/null 2>&1; then
  cmd="$(printf '%s' "$input" | jq -r '.tool_input.command // ""')"
else
  cmd="$(printf '%s' "$input" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("tool_input",{}).get("command",""))')"
fi

block() {
  echo "BLOQUEADO por recursos del host: $1" >&2
  echo "Ver 'Recursos del host' en CLAUDE.md." >&2
  exit 2
}

# Nx: run-many / affected exigen --parallel=1
if [[ "$cmd" =~ nx[[:space:]]+(run-many|affected) ]] && [[ ! "$cmd" =~ --parallel(=|[[:space:]]+)1 ]]; then
  block "usa 'nx $(echo "${BASH_REMATCH[1]}") ... --parallel=1'."
fi

# Maven: nada de builds en paralelo
if [[ "$cmd" =~ mvnw?[[:space:]].*(-T[[:space:]]*[0-9]|--threads) ]]; then
  block "no uses -T/--threads con Maven."
fi

# Maven: test/verify/install sin -Dtest ni -DskipTests = suite completa
if [[ "$cmd" =~ mvnw?[[:space:]].*(^|[[:space:]])(test|verify|install|package)([[:space:]]|$) ]] \
   && [[ ! "$cmd" =~ -Dtest= ]] && [[ ! "$cmd" =~ -DskipTests ]]; then
  block "suite completa de Maven. Usa -Dtest=Clase[#metodo] o deja la suite a la CI."
fi

# Gradle: siempre --no-daemon, sin paralelismo, y nada de suites completas
if [[ "$cmd" =~ (^|[[:space:]\;\&\|/])gradlew?[[:space:]] ]]; then
  if [[ ! "$cmd" =~ --no-daemon ]]; then
    block "usa './gradlew --no-daemon ...' (el daemon queda ocupando memoria)."
  fi
  if [[ "$cmd" =~ --parallel([[:space:]]|$) ]]; then
    block "no uses --parallel con Gradle."
  fi
  if [[ "$cmd" =~ --max-workers(=|[[:space:]]+)([0-9]+) ]] && (( BASH_REMATCH[2] > 1 )); then
    block "--max-workers mayor a 1."
  fi
  # "-x test" excluye la tarea test: no cuenta como correr tests
  gcmd="$(printf '%s' "$cmd" | sed -E 's/(-x|--exclude-task)[[:space:]]+test([[:space:]]|$)/ /g')"
  if [[ "$gcmd" =~ (^|[[:space:]])(build|check)([[:space:]]|$) ]] && [[ ! "$cmd" =~ (-x|--exclude-task)[[:space:]]+test ]]; then
    block "'build'/'check' corren la suite completa. Usa 'test --tests ...' o 'bootJar'; la suite completa la corre la CI."
  fi
  if [[ "$gcmd" =~ (^|[[:space:]])test([[:space:]]|$) ]] && [[ ! "$cmd" =~ --tests ]]; then
    block "Gradle 'test' sin --tests. Indica la clase: test --tests 'chronos.dw.admin.MiClaseTest'."
  fi
fi

# pytest sin ruta de test, o con xdist
if [[ "$cmd" =~ pytest ]]; then
  if [[ "$cmd" =~ (^|[[:space:]])-n[[:space:]]*[0-9a-z] ]]; then
    block "no uses pytest -n (xdist)."
  fi
  if [[ ! "$cmd" =~ pytest[^|\;\&]*[[:space:]][^-[:space:]][^[:space:]]* ]]; then
    block "pytest sin archivo de test. Indica tests/ruta/test_x.py[::caso]."
  fi
fi

# Playwright sin archivo concreto ni --grep
if [[ "$cmd" =~ playwright[[:space:]]+test ]] && [[ ! "$cmd" =~ \.spec\.(ts|mts|js) ]] && [[ ! "$cmd" =~ --grep[[:space:]=] ]]; then
  block "Playwright sin archivo .spec ni --grep. Corre un spec por vez."
fi

exit 0
