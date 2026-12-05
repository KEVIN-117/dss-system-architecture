# Spec: PRED-112 — Hacer accesibles los gráficos y la navegación del pronóstico

Issue: #692 · Rama: `feature/PRED-112` · Depende de: PRED-111 (#691, mergeado en #695)

## Objetivo
Que rector, decano y director que usan teclado o lector de pantalla accedan a los mismos datos que muestran los gráficos del pronóstico y recorran facultades y carreras sin ratón: cada gráfico tiene una tabla equivalente y un resumen textual, los cambios de nivel y de filtro se anuncian, y el foco acompaña la navegación.

## Criterios de aceptación
- [ ] C1: Dado el detalle de una carrera, cuando se activa "Ver datos en tabla", entonces aparece una tabla con `caption` y una fila por periodo con las columnas Periodo, Tipo (Histórico/Proyección), Valor, Banda 80 % y Banda 95 % (vacías en el histórico). Lo mismo para el agregado de facultad (sin columnas de banda) y para la comparación top-N (Posición, Nombre, Proyección, Último observado).
- [ ] C2: Dado el gráfico de una carrera, cuando un lector de pantalla llega a él, entonces su nombre accesible es el título del gráfico y su descripción (`aria-describedby`) es el resumen: "Último observado: 426 (2019-1). Proyección 2019-2: 133, banda 80 %: 103 – 174." Verificado con `getByRole('img', { name, description })`. El top-N describe cuántas filas muestra y cuál es la primera.
- [ ] C3: Dado el nivel de facultades, cuando el usuario navega con Tab hasta el nombre de una facultad y pulsa Enter, entonces llega al nivel de carreras y el foco queda en el título de ese nivel. Lo mismo al abrir una carrera (foco en el título del detalle) y al volver por el breadcrumb. En la carga inicial el foco no se mueve.
- [ ] C4: Dado un cambio de serie, de cadencia o de nivel, cuando termina la carga, entonces una región `role="status"` (`aria-live="polite"`) anuncia el nivel y la cantidad de filas, p. ej. "Carreras de Facultad de Tecnología: 12 carreras." o "Facultades: 3 facultades.".
- [ ] C5: Dado el gráfico de detalle, cuando se lee su leyenda o su tooltip, entonces el histórico y la proyección se nombran con texto ("Histórico (línea continua)", "Proyección (línea discontinua)"; tooltip "Observado"/"Proyección") y los bordes de las bandas se dibujan con una línea, no solo con el relleno.
- [ ] Seguridad: dado un usuario sin `prediction:forecast:read`, cuando el BFF responde 403 a `GET /api/prediction/v1/forecasts`, entonces la vista muestra el mensaje de alcance sin gráficos, tablas de datos ni resúmenes (y el error de carga con 401). La región `status` no anuncia filas.

## Fuera de alcance
- Auditoría WCAG del resto de los dashboards y de los demás gráficos de `libs/charts`.
- Rediseño de `ChartFrame` para todo el monorepo (solo se le agrega lo opcional que pide esta spec, sin cambiar su comportamiento por defecto).
- Timeouts y casos límite de PRED-113 (#696) y PRED-114 (#697).
- Migrar el panel de `useEffect` a Server Components (deuda existente).

## Diseño
- Libs afectadas: `libs/charts`, `libs/ui/academic-analytics` (forecast). Sin cambios en apps, BFF ni prediction-service.
- `libs/charts`:
  - `core/types.ts` (`CommonChartProps`): nuevo `ariaDescribedBy?: string`. `components/base-chart.tsx` lo pone en el `div role="img"`; sin la prop, nada cambia.
  - `forecast-band-chart.tsx`: leyenda "Histórico (línea continua)" y "Proyección (línea discontinua)" (los nombres de serie cambian en consecuencia); bordes superior e inferior de cada banda como líneas finas (no solo relleno); acepta y reenvía `ariaLabel` y `ariaDescribedBy`.
  - `forecast-ranking-chart.tsx`: acepta y reenvía `ariaLabel` y `ariaDescribedBy`.
- `libs/ui/academic-analytics/src/forecast/`:
  - Nuevo `forecast-chart-data.tsx`: "Ver datos en tabla" con `Accordion` (trigger accesible con `aria-expanded`) y `Table` + `TableCaption` + `TableHead scope="col"`/`scope="row"` de `@dss-monorepo/design-system`. Variantes: serie con bandas, serie agregada sin bandas, top-N.
  - Nuevo en `forecast-format.ts` (o `forecast-data.ts`): funciones puras `seriesSummary(points, cadence)` y `rankingSummary(rows, levelLabel)` que arman el texto de C2.
  - `forecast-program-detail.tsx` y el agregado de cabecera: resumen en un `<p id>` (visible o `sr-only`, por definir al implementar) enlazado por `ariaDescribedBy`; tabla de datos bajo el gráfico.
  - `forecast-panel.tsx`:
    - Región `role="status"` siempre montada (texto vacío mientras carga o con error) con el anuncio de C4.
    - Título del nivel (`h2` con `tabIndex={-1}`) que recibe el foco cuando cambia el nivel o la facultad/carrera por acción del usuario (no en el primer render). El efecto solo mueve el foco; no trae datos.
  - Los nombres de facultad y carrera de la tabla ya son enlaces (PRED-111); se verifica Tab/Enter.
- Patrones de referencia: `libs/ui/academic-analytics/src/academic-sparkline.tsx` (resumen accesible), `libs/ui/design-system/src/molecules/table.tsx`, `libs/ui/design-system/src/molecules/accordion.tsx`, `libs/charts/src/lib/components/base-chart.tsx`.
- Contrato: sin cambios de API. Datos / migraciones: ninguna.
- Componentes solo de `@dss-monorepo/design-system`, gráficos solo de `@dss-monorepo/charts`; sin `any`, sin `as` innecesarios, sin `console.log`.

## Tests a escribir primero
| Criterio | Tipo | Archivo::caso | Comando |
|---|---|---|---|
| C1 | componente | `forecast-panel.spec.tsx::shows the chart data as a table with a caption` | `bunx vitest run libs/ui/academic-analytics/src/forecast/forecast-panel.spec.tsx -t "chart data as a table" --config libs/ui/academic-analytics/vitest.config.mts` |
| C2 | unitario + componente | `forecast-data.spec.ts::summarizes the last observed value and the next projection` y `forecast-panel.spec.tsx::describes the detail chart with its summary` | `bunx vitest run libs/ui/academic-analytics/src/forecast/forecast-data.spec.ts -t "summarizes" --config libs/ui/academic-analytics/vitest.config.mts`; panel con `-t "describes the detail chart"` |
| C2 | componente | `base-chart.spec.tsx::links the chart to its description` | `bunx vitest run libs/charts/src/lib/components/base-chart.spec.tsx -t "links the chart to its description" --config libs/charts/vite.config.mts` |
| C3 | componente | `forecast-panel.spec.tsx::moves the focus to the level title after keyboard navigation` | panel con `-t "moves the focus"` |
| C4 | componente | `forecast-panel.spec.tsx::announces the level and the number of rows` | panel con `-t "announces the level"` |
| C5 | unitario | `forecast-band-chart.spec.tsx::names history and projection with text and outlines the bands` | `bunx vitest run libs/charts/src/lib/components/forecast-band-chart.spec.tsx -t "names history and projection" --config libs/charts/vite.config.mts` |
| Seguridad | componente | `forecast-panel.spec.tsx::reports a program outside the academic scope` (ampliar: sin tablas de datos ni anuncio de filas) | panel con `-t "outside the academic scope"` |

Datos de test: solo catálogo y conteos agregados, nunca estudiantes.

## Verificación (project-explorer)
1. Cada test de la tabla, uno por uno.
2. `bunx vitest run libs/ui/academic-analytics/src/forecast --config libs/ui/academic-analytics/vitest.config.mts` y `bunx vitest run libs/charts/src/lib/components --config libs/charts/vite.config.mts` (solo carpetas tocadas).
3. `bunx nx lint academic-analytics`, `bunx nx typecheck academic-analytics`, `bunx nx lint charts`, `bunx nx typecheck charts`, de a uno, con `--parallel=1`.
4. CI del PR: `gh pr checks <n>`.

## Riesgos / notas
- `ariaDescribedBy` en `BaseChart` es aditivo; los demás gráficos no cambian.
- Renombrar las series del gráfico de bandas puede afectar specs que buscan "Histórico"/"Proyección" literal: ajustarlos.
- Mover el foco solo tras una acción del usuario evita robar el foco al cargar la página o al normalizar la URL con `replace`.
- Si `Accordion` de design-system no expone un trigger con `aria-expanded`/`aria-controls`, se documenta y se propone el cambio en el reporte, sin reemplazarlo por un `<details>` nativo (regla de `CLAUDE.md`).
