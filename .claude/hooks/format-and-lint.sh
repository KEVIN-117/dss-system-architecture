#!/usr/bin/env bash
# PostToolUse (Edit|MultiEdit|Write): formatea y lintea SOLO el archivo editado.
# Exit 2 = le devuelve los errores al agente para que los corrija.
set -uo pipefail

input="$(cat)"
if command -v jq >/dev/null 2>&1; then
  file="$(printf '%s' "$input" | jq -r '.tool_input.file_path // ""')"
else
  file="$(printf '%s' "$input" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("tool_input",{}).get("file_path",""))')"
fi
[[ -z "$file" || ! -f "$file" ]] && exit 0

# Busca hacia arriba el directorio que contiene el archivo marcador ($2)
find_up() {
  local dir; dir="$(cd "$(dirname "$1")" && pwd)"
  while [[ "$dir" != "/" ]]; do
    [[ -e "$dir/$2" ]] && { echo "$dir"; return 0; }
    dir="$(dirname "$dir")"
  done
  return 1
}

fail() { echo "$1" >&2; exit 2; }

case "$file" in
  *.java)
    # Solo formatea si el módulo tiene Spotless configurado.
    # Hoy: dw-control-service (Gradle) sí; auth-service (Maven) no (deuda D10); olap/webhook no.
    abs="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
    if gmod="$(find_up "$file" build.gradle.kts || find_up "$file" build.gradle)"; then
      gfile="$gmod/build.gradle.kts"; [[ -f "$gfile" ]] || gfile="$gmod/build.gradle"
      grep -q "spotless" "$gfile" || exit 0
      gw_dir="$(find_up "$gfile" gradlew)" || exit 0
      # IDE hook de Spotless: formatea solo este archivo
      out="$(cd "$gmod" && "$gw_dir/gradlew" --no-daemon -q spotlessApply -PspotlessIdeHook="$abs" 2>&1)" \
        || fail "Spotless (Gradle) falló en $file:
$out"
    elif mod="$(find_up "$file" pom.xml)"; then
      grep -q "spotless-maven-plugin" "$mod/pom.xml" || exit 0
      mvnw_dir="$(find_up "$mod/pom.xml" mvnw)" || exit 0
      regex="$(printf '%s' "$abs" | sed 's/[.[\*^$()+?{|]/\\&/g')"
      out="$(cd "$mod" && "$mvnw_dir/mvnw" -q spotless:apply -DspotlessFiles="$regex" 2>&1)" \
        || fail "Spotless (Maven) falló en $file:
$out"
    fi
    ;;

  *.ts|*.tsx|*.mts|*.js|*.jsx|*.mjs)
    root="$(find_up "$file" nx.json)" || exit 0
    cd "$root"
    if ls .prettierrc* prettier.config.* >/dev/null 2>&1; then
      bunx prettier --write --log-level warn "$file" >/dev/null 2>&1 || true
    fi
    out="$(bunx eslint --fix --max-warnings=0 "$file" 2>&1)" \
      || fail "ESLint encontró problemas en $file:
$out"
    ;;

  *.py)
    proj="$(find_up "$file" pyproject.toml)" || exit 0
    cd "$proj"
    uv run ruff format --quiet "$file" >/dev/null 2>&1 || true
    out="$(uv run ruff check --fix --quiet "$file" 2>&1)" \
      || fail "Ruff encontró problemas en $file:
$out"
    ;;
esac

exit 0
