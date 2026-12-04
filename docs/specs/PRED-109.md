# Spec: PRED-109 — Ejecutar ruff y mypy en la CI de prediction-service

Issue: #645 · Rama: `feature/PRED-109` · Depende de: nada abierto

## Objetivo
La CI de `prediction-service` rechaza los errores nuevos de estilo y de tipos, sin obligar a corregir primero los que ya existen.

## Criterios de aceptación
- [ ] C1: Dado el código actual de `main`, cuando corre la CI, entonces `ruff` y `mypy` pasan.
- [ ] C2: Dado un archivo nuevo con un error de `ruff`, de formato o de tipos, cuando corren los comandos de la CI, entonces fallan y muestran el archivo. Los errores de lint y de tipos muestran también la línea.
- [ ] C3: Dado un desarrollador con el repo recién clonado, cuando ejecuta los comandos de `CLAUDE.md`, entonces obtiene el mismo resultado que la CI.
- [ ] C4: Dadas las imágenes de producción, cuando se construyen, entonces no incluyen `ruff` ni `mypy`.
- [ ] C5: Dado un archivo existente sin formatear, cuando alguien lo edita y corre el hook del repo, entonces el archivo no se reformatea entero.
- [ ] Seguridad: no aplica. No cambia ningún endpoint, vista ni permiso.

## Fuera de alcance
- Corregir o reformatear el código existente. Ningún archivo `.py` cambia.
- Cambiar el hook `.claude/hooks/format-and-lint.sh`.
- Otros servicios.

## Punto de partida (79 archivos `.py`)
| Herramienta | Errores actuales |
|---|---|
| `ruff check` 0.17.6, reglas por defecto | 199 en 57 archivos |
| `ruff format` | La mayoría de los archivos |
| `mypy` 2.4.1 | 144 en 34 archivos; 711 en 48 con `--strict` |

## Diseño
**`prediction-service/pyproject.toml`**
- Grupo `dev` en `[dependency-groups]` con `ruff` y `mypy`. Es un grupo y no un extra porque los Dockerfiles instalan con `--no-dev` (C4).
- **`ruff`:** reglas por defecto y líneas de hasta 120 caracteres.
  - Lint: cada archivo con errores queda en `per-file-ignores`, solo con las reglas que hoy incumple.
  - Formato: los archivos sin formatear quedan en `format.exclude`. Con `force-exclude = true`, el hook también los respeta (C5).
- **`mypy`:** modo `strict` con `explicit_package_bases`.
  - Cada módulo con errores tiene su excepción, solo con los códigos que hoy incumple (`disable_error_code`).
  - Los tests no necesitan anotar sus funciones.
  - Las librerías sin tipos (`celery`, `sklearn`, `pandas`, …) se listan una por una. No se ignoran todos los imports.
  - No se exigen tipos en los decoradores, porque los de Celery no los tienen.

**`prediction-service/uv.lock`:** se actualiza con uv 0.11.32, la versión de la CI y de los Dockerfiles. Solo se agregan `ruff`, `mypy` y sus dependencias.

**`.github/workflows/prediction-service-ci-cd.yml`, job `verify`:** la instalación incluye el grupo `dev`. Antes de los tests hay dos pasos nuevos:
- `ruff check .` y `ruff format --check .`
- `mypy .`

**`CLAUDE.md`:** los comandos de Python pasan a ser los de la CI, sin el `TODO` de `mypy`.

Contrato y migraciones: ninguno.

## Tests a escribir primero
No hay tests de código, porque solo cambia la configuración. C2 se comprueba con un archivo temporal que tiene un error de cada tipo: los tres comandos deben fallar y, al borrarlo, pasar.

## Verificación (project-explorer, de a uno y desde `prediction-service/`)
1. `uv run --extra test ruff check .`
2. `uv run --extra test ruff format --check .`
3. `uv run --extra test mypy .`
4. `uvx uv@0.11.32 lock --check`
5. `uvx uv@0.11.32 sync --locked --extra worker --no-dev --no-install-project --dry-run`, sin `ruff` ni `mypy` en lo que instalaría (C4). Igual con `--extra ml`.
6. Un test existente: `uv run --extra test pytest tests/test_access_policy.py -x`
7. CI del PR: `gh pr checks <n>`

## Riesgos / notas
- **Límite de las excepciones:** en un archivo existente, un error nuevo de una regla que ese archivo ya incumple no se detecta. Los de otras reglas sí, y en los archivos nuevos se detectan todos.
- Las listas de excepciones son largas, pero solo deben reducirse: quien corrige un archivo borra su entrada.
- Actualizar `ruff` o `mypy` puede traer reglas nuevas. Como están fijados en `uv.lock`, solo afecta a la PR que los actualice.
