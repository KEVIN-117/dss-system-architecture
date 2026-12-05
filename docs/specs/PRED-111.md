# Spec: PRED-111 — Mostrar el pronóstico por facultad y carrera según el rol

Issue: #691 · Rama: `feature/PRED-111` · Depende de: PRED-110 (#690, mergeado en #693) · Desbloquea: PRED-112 (#692)

## Objetivo
Que rector, decano y director lean el pronóstico de postulaciones, admitidos y matriculados como una jerarquía **facultad → carrera → detalle**, con una tabla de ranking y una comparación top-N en lugar de la "Comparativa apilada" ilegible. Los filtros se adaptan al alcance del rol, y la vista hace **una** petición de lista por cambio de serie o cadencia (hoy hace una por programa).

## Criterios de aceptación
- [ ] C1: Dado un rector con pronósticos de programas de 3 facultades, cuando abre Pronósticos, entonces ve una fila por facultad con su nombre (`faculty_name`), el último observado y la proyección agregados, y no hay gráfico apilado.
- [ ] C2: Dado el rector en el nivel de facultades, cuando abre una facultad, entonces ve solo sus carreras, la URL incluye `facultad=<id>`, y "atrás" del navegador (o el breadcrumb `Institución`) vuelve a las facultades.
- [ ] C3: Dado un decano, cuando abre Pronósticos, entonces entra al nivel de carreras de su facultad, con el agregado de la facultad como cabecera, y no ve el filtro Facultad.
- [ ] C4: Dado un director con dos carreras, cuando abre Pronósticos, entonces ve las dos en la tabla; dado un director con una sola carrera, entra directo al detalle de esa carrera.
- [ ] C5: Dado un nivel con más de 10 filas, cuando se muestra la comparación, entonces el gráfico top-N tiene 10 barras y la tabla lista todas las filas (paginada con el tamaño de página libre de `DataTable`; el total de filas es el del nivel).
- [ ] C6: Dada una facultad agregada, cuando se muestra su proyección, entonces no se muestra banda y aparece la nota con cuántas carreras entran en la suma ("Suma de las proyecciones de N de M carreras; las bandas no se suman").
- [ ] C7: Dado (a) un alcance sin pronósticos, (b) una facultad sin carreras pronosticadas, (c) una carrera sin puntos proyectados o (d) un backtest sin cortes evaluados, cuando se muestra la vista, entonces aparece el mensaje específico de cada caso (en (d) un texto en lugar de "—").
- [ ] C8: Dado cualquier cambio de serie o cadencia, cuando carga la vista, entonces se hace una sola petición a `v1/forecasts` (con `include_points=true`) y ninguna con `program_ref`, también al abrir el detalle de una carrera.
- [ ] Seguridad: dado un usuario sin `prediction:forecast:read` (o fuera de alcance), cuando el BFF responde 403 a `GET /api/prediction/v1/forecasts`, entonces la vista muestra el mensaje de alcance y no muestra datos; con 401 (sin sesión) muestra el error de carga. El filtrado lo hace prediction-service; la UI no amplía el alcance (un decano o director no ve el selector Facultad ni puede navegar a una facultad que no vino en la respuesta).

## Fuera de alcance
- Modelo de pronóstico propio por facultad o bandas agregadas.
- Accesibilidad de gráficos: alternativa en tabla, resumen textual, `aria-live` de cambios, foco al cambiar de nivel (PRED-112).
- Migrar el panel de `useEffect` a Server Components / Server Actions (deuda existente; no se copia a componentes nuevos más de lo necesario, ver Diseño).
- Cambios en prediction-service, BFF o Keycloak.
- Declarar el 503 en el decorador de `/v1/forecasts` (decidido no hacerlo en PRED-110).

## Diseño
- Apps / libs afectadas:
  - `libs/ui/academic-analytics/src/forecast/` (principal)
  - `libs/charts/src/lib/components/` (gráfico top-N nuevo; retirar `ForecastStackedChart`)
  - `apps/rector-dashboard/src/app/predictions/pronosticos/page.tsx`, `apps/decano-dashboard/src/app/pronosticos/page.tsx`, `apps/director-dashboard/src/app/pronosticos/page.tsx` (envolver en `Suspense` por `useSearchParams`)
- Archivos a crear o modificar:
  - `forecast-data.ts`
    - `listProgramForecasts(series, cadence, { includePoints })` agrega `include_points=true`; `ProgramForecast` gana `faculty_id?`, `faculty_name?: string | null`, `faculty_abbreviation?: string | null`.
    - Validar la respuesta del BFF con el esquema del proyecto (como el resto de la lib, sin `as` innecesarios).
    - Funciones puras nuevas (testeables sin React): `aggregateFaculty(runs)` → serie sumada por periodo; `rankingRows(runs | faculties)` → filas con último observado, proyección del próximo periodo, banda 80 % (solo carrera), variación % frente al mismo periodo del año anterior (anual: año anterior) y MAPE.
    - Regla del agregado: entre las carreras de la facultad que **tienen puntos**, se suman solo los periodos en que todas ellas tienen punto; un periodo es `FORECAST` si alguna lo proyecta; `interval` siempre `null`. Las carreras sin puntos no entran en la suma (vaciarían la facultad), y la nota lo dice: "Suma de las proyecciones de N de M carreras; las bandas no se suman" (con N = M: "Suma de las proyecciones de sus M carreras; …").
  - `forecast-panel.tsx`: se reorganiza en componentes pequeños dentro de `forecast/` (p. ej. `forecast-ranking-table.tsx`, `forecast-program-detail.tsx`, `forecast-navigation.ts`). `ForecastPanel({ scope })` mantiene su firma pública.
    - Niveles: `faculties` → `programs` → `program`. Nivel inicial: rector `faculties`; decano `programs` (o `faculties` restringido a las facultades de la respuesta si su alcance abarca más de una, sin mezclar sus agregados); director `programs`, o `program` solo si su alcance (programas de `v1/academic-options`; si no cargó, los de la respuesta) tiene una sola carrera.
    - Respuesta inválida del BFF (sin `forecasts`, entradas malformadas o sin `points` habiendo pedido `include_points`) → estado de error de carga con reintento, nunca lista vacía ni parcial. Si llegan dos runs del mismo programa, se queda el de `created_at` más reciente (desempate por `run_id`).
    - Estado en la URL: `serie`, `cadencia`, `facultad`, `programa` con `useSearchParams` + `router.push` (push para que "atrás" funcione; `replace` solo para normalizar valores inválidos). Un `facultad`/`programa` que no vino en la respuesta se ignora y vuelve al nivel anterior.
    - Breadcrumb (`Breadcrumb` de design-system) en `PageHeader.breadcrumb`: `Institución › <Facultad> › <Carrera>` para el rector; `<Facultad> › <Carrera>` para el decano; `Mis carreras › <Carrera>` para el director con varias.
    - Tabla: `DataTable` de design-system en modo cliente; la columna "Último observado" muestra el valor y su periodo (p. ej. "426 · 2019-1"); `AcademicSparkline` en la columna Tendencia (historia + proyección) y el nombre como enlace (`<a>`/`Link`) que lleva al nivel siguiente. Orden inicial: proyección descendente.
    - Comparación top-N (N = 10) arriba de la tabla.
    - Detalle de carrera: reusa los KPIs, `ForecastBandChart` y el backtest actuales, alimentados por los puntos de la lista (sin `getProgramForecast`).
    - Filtros: Serie y Cadencia siempre; Facultad (por `faculty_name`, abreviatura si no hay nombre, `Facultad <id>` como último recurso) solo rector; Programa solo director con más de una carrera.
    - "Generar pronóstico" y "Horizonte" pasan de `FilterBar` a `PageHeader.actions` (siguen visibles solo con `prediction:publish` o `prediction:train`).
    - Textos de alcance: decano "Solo ves los programas de tu facultad."; director "Solo ves tus carreras."
  - `libs/charts`: nuevo `ForecastRankingChart` (barras horizontales de la proyección del próximo periodo, con el último observado como marca, top-N configurable) sobre `BaseChart`; exportarlo en `src/index.ts`. Borrar `forecast-stacked-chart.tsx`, su spec y su export si quedan sin uso.
- Patrones de referencia: `libs/ui/academic-analytics/src/panel/scope-summary.tsx` (DataTable + AcademicSparkline + KPIs por alcance), `libs/ui/academic-analytics/src/predictions/student-risk-list.tsx` (estado en URL con `useSearchParams` y Suspense), `libs/charts/src/lib/components/forecast-band-chart.tsx` (gráfico de pronóstico sobre `BaseChart`).
- Contrato: consume `GET /api/prediction/v1/forecasts?series&cadence&include_points=true` (PRED-110) y `v1/academic-options` (nombres de programa). Sin cambios de API.
- Datos / migraciones: ninguna.
- Componentes visuales solo de `libs/ui` y gráficos solo de `libs/charts`; respetar `@nx/enforce-module-boundaries`. Sin `any`, sin `console.log`.

## Tests a escribir primero
| Criterio | Tipo | Archivo::caso | Comando |
|---|---|---|---|
| C1 | componente | `forecast-panel.spec.tsx::shows one row per faculty for the rector, without a stacked chart` | `bunx vitest run libs/ui/academic-analytics/src/forecast/forecast-panel.spec.tsx -t "one row per faculty" --config libs/ui/academic-analytics/vitest.config.mts` |
| C2 | componente | `forecast-panel.spec.tsx::drills into a faculty and goes back through the URL` | ídem con `-t "drills into a faculty"` |
| C3 | componente | `forecast-panel.spec.tsx::opens the dean on the careers of the faculty without the faculty filter` | ídem con `-t "opens the dean"` |
| C4 | componente | `forecast-panel.spec.tsx::lists every career of a director and opens the only one directly` | ídem con `-t "director"` |
| C5 | unitario + componente | `forecast-data.spec.ts::ranks rows and keeps the top ten for the chart` y `forecast-ranking-chart.spec.tsx::draws at most N bars` | `bunx vitest run libs/ui/academic-analytics/src/forecast/forecast-data.spec.ts --config libs/ui/academic-analytics/vitest.config.mts` y `bunx vitest run libs/charts/src/lib/components/forecast-ranking-chart.spec.tsx --config libs/charts/vite.config.mts` |
| C6 | unitario + componente | `forecast-data.spec.ts::aggregates a faculty only on periods every career has, without bands` y `forecast-panel.spec.tsx::explains that a faculty aggregate has no band` | comandos de arriba con `-t` |
| C7 | componente | `forecast-panel.spec.tsx::shows a specific empty state for each missing piece` | ídem con `-t "empty state"` |
| C8 | componente | `forecast-panel.spec.tsx::loads the forecasts with a single list request` | ídem con `-t "single list request"` |
| Seguridad | componente | `forecast-panel.spec.tsx::reports a program outside the academic scope` (ajustar el existente a la petición de lista) | ídem con `-t "outside the academic scope"` |

Los tests usan solo datos de catálogo (programas, facultades, conteos agregados), nunca de estudiantes.

## Verificación (project-explorer)
1. Cada test de la tabla, uno por uno.
2. `bunx vitest run libs/ui/academic-analytics/src/forecast --config libs/ui/academic-analytics/vitest.config.mts` y `bunx vitest run libs/charts/src/lib/components --config libs/charts/vite.config.mts` (solo carpetas tocadas).
3. `bunx nx lint academic-analytics`, `bunx nx typecheck academic-analytics`, y lo mismo para `charts`, `rector-dashboard`, `decano-dashboard`, `director-dashboard` — de a uno (nombres de proyecto según `project.json`).
4. CI del PR: `gh pr checks <n>`.

## Riesgos / notas
- Variación % con historia corta: si no existe el mismo periodo del año anterior, la celda muestra "—" (no 0 %).
- Facultad sin `faculty_name` (catálogo DW caído en PRED-110): se agrupa por `faculty_id` y se rotula con abreviatura o `Facultad <id>`; programas sin `faculty_id` se agrupan en "Sin facultad" solo para el rector.
- Tamaño: es M al límite; si al implementar crece, se separa el gráfico top-N de libs/charts en su propio PR antes del panel.
- Las app pages solo cambian para el `Suspense`; si `ForecastPanel` ya lo incluye, no se tocan.
