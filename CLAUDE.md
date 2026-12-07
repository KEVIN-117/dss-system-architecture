# DSS-Chronos — guía para agentes

Lee este archivo completo antes de escribir o revisar código. Si algo aquí contradice tu conocimiento previo, gana este archivo: las versiones del stack son recientes y muchas APIs cambiaron.

## Stack (versiones fijas)

| Área                  | Tecnología                                                                                                                                          |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Servicios Spring Boot | JDK 21, Spring Boot 4.1 (Spring Framework 7): `auth-service` (Maven) y `dw-control-service` (**Gradle**)                                            |
| OLAP                  | `olap-service`: Saiku 4.8, Spring Framework 6.2 + Security 6.5 con XML, Jersey 3.1, **sin Boot**                                                    |
| Keycloak              | `keycloak-webhook`: SPI de Keycloak 26.7, sin Spring                                                                                                |
| Web y BFF             | Next.js 16.1, React 19, Nx 23.2, Bun 1.3 (build), Node 22 (runtime)                                                                                 |
| Predictivo            | Python 3.14, FastAPI 0.141, Celery 5.6, scikit-learn 1.9, XGBoost 3.4, imbalanced-learn 0.14, pandas 3.1, NumPy 2.5, joblib 1.6 (deps en `uv.lock`) |
| Infra                 | PostgreSQL 15, Keycloak 26.7, RabbitMQ 4.3, Apache Hop 2.19                                                                                         |

## Estructura

<!-- TODO: ajusta las rutas a las reales del repo -->

- `dss-monorepo/` (Nx)
  - `apps/`: portales Next.js (admin, landing, decano, director, rector), BFF y sus `*-e2e` (Playwright)
  - `libs/`: `ui` (shadcn/ui + Tailwind), gráficos (ECharts tipado), clientes de API, modelos compartidos
- Servicios: `auth-service` y `dw-control-service` (Boot 4, hexagonales), `olap-service` (Spring 6.2 sin Boot), `keycloak-webhook` (SPI), `prediction-service` (Python)
- Patrones de referencia (cópialos antes de inventar uno nuevo):
  - Endpoint Java: `AcademicClosureController` (dw-control-service)
  - Página Next.js con Server Component + Server Action: apps/admin-portal/src/app/etl-schedules/page.tsx`→`components/AdminEtlSchedulesPage.tsx`('use client') →`data-access/load-manager.ts`→ BFF`apps/bff/src/app/api/admin/dw/etl/schedules/route.ts`
  - Endpoint FastAPI + tarea Celery: `prediction-service/main.py` (`submit_dataset_extraction`) + `training/tasks.py` (`extract_dataset_task`, `dispatch_job`) + `tests/test_dataset_extraction_job.py`

## Recursos del host: regla dura

El host tiene pocos recursos.

- **Un comando pesado por vez.** Nunca lances dos builds o suites en paralelo.
- **Nunca la suite completa en local.** Solo los tests de lo que tocaste. La suite completa la corre GitHub Actions.
- Nx siempre con `--parallel=1`. Maven sin `-T`. Gradle con `--no-daemon`, sin `--parallel` ni `--max-workers` mayor a 1. pytest sin `-n` (xdist).
- Testcontainers y E2E de Playwright: solo cuando la spec lo pida explícitamente, de a un archivo.

Un hook (`.claude/hooks/guard-heavy-commands.sh`) bloquea los comandos que rompen esta regla.

## Comandos

### Java: auth-service (Maven, desde `auth-service/`)

```bash
./mvnw -q -DskipTests compile
./mvnw -q test -Dtest='MiClaseTest'   # deja target/site/jacoco/index.html (con un solo test, el % es parcial)
./mvnw -q test -Dtest='MiClaseTest#metodo'
./mvnw -q test -Dtest='ArchitectureTest'
# formato: todavía no hay Spotless (deuda D10). No corras spotless:apply.
```

### Java: dw-control-service (Gradle, desde `dw-control-service/`)

```bash
./gradlew --no-daemon compileJava
./gradlew --no-daemon test --tests 'chronos.dw.admin.MiClaseTest'   # deja build/reports/jacoco/test/html/index.html (con un solo test, el % es parcial)
./gradlew --no-daemon test --tests 'chronos.dw.admin.MiClaseTest.metodo'
./gradlew --no-daemon spotlessApply
./gradlew --no-daemon lint
```

### Web (desde `dss-monorepo/`)

```bash
bunx nx lint <proyecto>
bunx nx typecheck <proyecto>
bunx vitest run <ruta/archivo.spec.ts> --config <apps|libs>/<proyecto>/{vite,vitest}.config.mts
bunx vitest run <ruta/archivo.spec.ts> --coverage --config <…>   # deja <proyecto>/test-output/vitest/coverage/index.html (con un solo spec, el % es parcial)
bunx nx affected -t lint typecheck test --parallel=1   # solo antes de abrir PR
bunx playwright test --config apps/<app>-e2e/playwright.config.mts <archivo.spec.ts>
```

### Python (desde `prediction-service/`)

```bash
uv run --extra test python -m pytest tests/ruta/test_x.py::test_caso -x
uv run --extra test python -m coverage run -m unittest tests/test_x.py   # mide un archivo de test
uv run --extra test python -m coverage report   # % en consola; `coverage html` deja htmlcov/index.html (con un solo test, el % es parcial)
uv run --extra test ruff check .
uv run --extra test ruff format --check .
uv run --extra test mypy .
# archivo suelto: uv run ruff format <archivo> && uv run ruff check --fix <archivo>
# las excepciones heredadas viven en pyproject.toml y solo deben reducirse
```

### CI

```bash
gh pr checks <n>
gh run list --branch <rama> --limit 5
gh run watch <run-id> --exit-status
gh run view <run-id> --log-failed
```

## Estándares por stack

### Java: auth-service y dw-control-service (Spring Boot 4.1)

**Usa siempre la skill `spring-boot-4`.** Ahí están la arquitectura hexagonal, la seguridad (`recurso:acción`, deny-by-default), los formatos de error, los tests y la deuda conocida. Lo esencial:

- Hexagonal: los controllers usan solo `port.in`, y el dominio no conoce Spring ni HTTP.
- Records `@ConfigurationProperties` en lugar de `@Value`. Inyección por constructor.
- Permisos con `hasAuthority('recurso:acción')` (roles del cliente `dss-permissions`), nunca `ROLE_*`.
- Código nuevo según la plantilla de la skill. La deuda existente no se copia ni se corrige como efecto lateral.

### Java: olap-service y keycloak-webhook

- **No** son Boot 4 y la skill `spring-boot-4` no aplica. Sigue el estilo del propio módulo: Spring 6.2 con XML y Jersey en olap, SPI de Keycloak en webhook.
- No agregues dependencias de Boot, anotaciones de Spring MVC ni Jackson 3 a estos módulos.

### Next.js 16 / React 19 / Nx

- App Router con Server Components por defecto. `"use client"` solo en las hojas interactivas.
- Las APIs de request son asíncronas: `await cookies()`, `await headers()`, `await params`, `await searchParams`.
- En Next 16 `middleware.ts` pasa a llamarse `proxy.ts`. No crees middleware nuevo.
- Mutaciones con Server Actions + `useActionState`. **No** uses `useEffect` para traer datos.
- TypeScript `strict`, sin `any` ni `as` innecesarios. Valida entradas y salidas del BFF con el esquema del proyecto.
- Componentes visuales solo desde `libs/ui` y gráficos solo desde la lib de ECharts. Respeta `@nx/enforce-module-boundaries`.
- Los tokens de Keycloak nunca llegan al navegador: los maneja el BFF.
- Accesibilidad: elementos semánticos, `label` en inputs, foco visible.
- Tests: Vitest + Testing Library (comportamiento, no implementación) y Playwright para E2E.
- Si una guía de modern-web-guidance sugiere un elemento nativo (<dialog>, Popover API, etc.)
  y ya existe el componente en libs/ui, usa el de libs/ui. Propón el cambio en el reporte, no lo apliques.

### Python 3.14 / FastAPI / ML

- Tipado completo: `X | None`, `type Alias = ...`, sin `Any` salvo en bordes justificados. mypy/pyright estricto.
- FastAPI: dependencias con `Annotated[T, Depends(...)]`, Pydantic v2 (`model_config`, `model_validate`), un router por dominio.
- Usa `async def` solo si todo el I/O del endpoint es async. Si no, `def`.
- **El entrenamiento nunca corre dentro del request**: va en una tarea Celery. Las tareas son idempotentes, con `acks_late=True`, y reciben IDs, no DataFrames.
- pandas 3: Copy-on-Write está activo por defecto. Nada de asignación encadenada (`df[a][b] = ...`); usa `.loc`.
- Todo el preprocesamiento va dentro de `Pipeline` / `ColumnTransformer`. Para el remuestreo usa `imblearn.pipeline.Pipeline`, así solo se aplica sobre train (sin leakage).
- Splits estratificados y `random_state` fijo. Métricas para desbalance: F1 macro, PR-AUC y recall por clase. **No** accuracy sola.
- Los modelos con joblib se guardan junto con sus metadatos: versiones de sklearn/xgboost, lista de features, fecha y métricas.
- Logs con `logging`, nunca `print()`.

## Definition of Ready

<!-- Pega esta sección en CLAUDE.md, antes de "Definition of Done". -->

Un issue pasa a **Ready** (etiqueta `status:ready`) solo si:

1. Tiene un ID con prefijo de área en el título (`IAM-029: …`).
2. Los criterios de aceptación usan Dado / Cuando / Entonces y cada uno se puede verificar con un test o un comando.
3. Si toca un endpoint o una vista protegida: nombra el permiso `recurso:acción`, el alcance académico y un criterio de 401/403.
4. Tiene el fuera de alcance escrito.
5. No tiene dependencias abiertas, o están marcadas como `Bloqueado por #…` con `status:blocked`.
6. El tamaño es S o M. Un L se divide antes.

`/nuevo-issue` crea issues que cumplen esto. `/issue` se detiene si recibe uno que no lo cumple.

## Definition of Done

1. Hay tests nuevos que **fallaban antes** del cambio y pasan después.
2. Lint, formato y typecheck limpios en los archivos tocados.
3. Sin `TODO`, código comentado, `console.log`, `print()` ni secretos.
4. Se verificó uno por uno cada criterio de aceptación de la spec.
5. PR pequeño, ligado a su issue (`OBS-xxx` / `#nnn`).

## Prohibido

<!-- Agrega una línea cada vez que corrijas el mismo error dos veces. Si se puede, conviértela en regla de linter. -->

- `@Autowired` en campos (fuera de tests), `@Value`, `new RestTemplate()` en código nuevo (el del JWKS en auth es una excepción tolerada), `new Thread()` manual
- `hasRole` / `ROLE_*`, `lombok.NonNull`, `com.fasterxml.jackson.databind` (las anotaciones `com.fasterxml.jackson.annotation` **sí** son válidas)
- `any` en TypeScript, `useEffect` para fetch, `middleware.ts` nuevo, tokens en el cliente
- `fit` de preprocesadores sobre el dataset completo, `print()` para logs, entrenar dentro de un endpoint
- Credenciales, URLs de entorno o claves en el código

## Flujo de agentes

1. **Arquitecto** (Opus): escribe la spec con `docs/spec-template.md`.
2. **senior-developer** (Sonnet): implementa con TDD.
3. **project-explorer** (Haiku): verifica tests puntuales y vigila la CI, un comando por vez.
4. **code-reviewer** (contexto limpio): revisa el diff contra la spec y este archivo.
5. **Arquitecto**: contrasta con los criterios de aceptación y decide el merge.
