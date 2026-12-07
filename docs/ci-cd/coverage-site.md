# Sitio de cobertura en GitHub Pages

Los reportes de cobertura vigentes en `main` de auth-service, dw-control-service y prediction-service se publican en una URL estable:

<https://kevin-117.github.io/dss-system-architecture/>

La portada es HTML estático sin JavaScript, con el estilo del design system de DSS (tema claro y, vía `prefers-color-scheme`, el oscuro Pizarra). Contiene:

- Encabezado con el logo (si hay), "DSS-Chronos", el título y la fecha de la última actualización.
- Una tarjeta por servicio, en el orden de `SERVICES`: % de líneas con barra, `cubiertas de total líneas`, fecha, commit enlazado y botón "Ver reporte". Si un servicio todavía no publicó, la tarjeta dice "Sin datos" y no tiene enlaces.
- Historial reciente: las 10 publicaciones más nuevas (`HISTORY_LIMIT`) con su variación en puntos contra la publicación anterior del mismo servicio (`+1.2`, `−0.4` con signo menos U+2212, `0.0`, y `—` en la primera de cada servicio).
- Pie con el enlace al repositorio.

### Logo

`publish` acepta `--logo <ruta>`; el workflow pasa `dss-monorepo/apps/landing/public/images/dsa.png`. Se copia a `assets/dsa.png` del sitio. Sin `--logo` (o con una ruta inexistente) se reutiliza el `assets/dsa.png` ya publicado, y si no hay ninguno la portada se genera sin imagen.

### Riesgo: deriva de tokens

Los colores y el radio de la portada y de las capas de los reportes están copiados a mano en `_TOKENS_CSS` (`coverage_site.py`) desde `dss-monorepo/libs/ui/design-system/src/styles/globals.css` (`:root` claro y `.dark` Pizarra). Si esos tokens cambian, la portada y los reportes no se enteran: hay que actualizar `_TOKENS_CSS` y su test (`test_portada_tokens_claro_y_oscuro_sin_script`). Las fuentes Geist no se sirven; sin ellas el navegador usa la fuente del sistema.

## Capa de tema en los reportes

`publish` llama a `theme_report` justo después de copiar el reporte a `<servicio>/`, así que el reporte original del artefacto no se toca; solo cambia la copia publicada. No se agrega JavaScript ni archivos nuevos al sitio.

- **JaCoCo** (`jacoco-resources/report.css`, auth y dw): se conserva el CSS original y se agrega al final el marcador `/* dss-theme */`, los tokens compartidos (`_TOKENS_CSS`, claro y Pizarra en `prefers-color-scheme: dark`) y `_JACOCO_CSS`: tablas con bordes `--border` y encabezado `--muted`, barras pintadas con `--destructive`/`--success` (el GIF se desplaza fuera de la caja con `object-position` y el ancho del atributo `width` lo pinta el fondo), código fuente sobre `--card` con tintes del 18 % para líneas cubiertas, parciales y no cubiertas, y colores de sintaxis con contraste AA en ambos temas.
- **coverage.py** (`style_cb_*.css`, prediction): mismo procedimiento con `_COVERAGEPY_CSS` (fondo, encabezado, enlaces, foco y tabla de índice). No se tocan los colores `.run`/`.mis`/`.par`/`.exc`, que ya tienen modo oscuro.
- **Barra de navegación**: cada `.html` publicado recibe, justo después de `<body…>`, un `<nav class="dss-nav">` con el enlace "← Portada", el texto "DSS-Chronos · Cobertura" y el nombre del servicio escapado. El enlace es relativo a la raíz del sitio (`../index.html` en `<servicio>/index.html`, `../../index.html` en una subcarpeta). Un HTML sin `<body` queda sin cambios. El `<nav>` lleva estilos inline mínimos, así que se ve aunque el reporte no tenga CSS reconocible.
- **Idempotencia**: no se agrega la capa si el CSS ya contiene `/* dss-theme */`, ni el `<nav>` si la página ya tiene `class="dss-nav"`. Los archivos se leen y escriben como bytes UTF-8 con `surrogateescape`, para no alterar bytes ajenos a UTF-8 ni los saltos de línea.
- **Limitación (JaCoCo oscuro)**: las flechas de orden inactivas (`sort.gif`) son GIF oscuros y tienen poco contraste sobre `--muted`. La columna ordenada activa (`up`/`down`) se pinta como un chip claro para que sea legible; las flechas inactivas quedan así.
- **Riesgo**: los selectores dependen del marcado de JaCoCo 0.8.16 y coverage.py 7.18. Si un upgrade los cambia, las reglas simplemente dejan de aplicar y el reporte vuelve a verse como el original. Los tokens se mantienen en un solo lugar (`_TOKENS_CSS`), que usan la portada y las capas; el color `--warning` de las líneas parciales solo existe en `_JACOCO_CSS`, porque el design system de la portada no lo incluye.

## Flujo

1. Un push a `main` ejecuta la CI de un servicio (`container-release.yml` para auth y dw, `prediction-service-ci-cd.yml` para prediction). La CI sube el artefacto `<servicio>-coverage`.
2. Un job `publish-*` llama al workflow reutilizable `.github/workflows/coverage-pages.yml`. Solo corre en `main` (push o `workflow_dispatch`) y si la CI terminó en éxito. Los PR no publican.
3. El job `publish` baja el artefacto y ejecuta `.github/scripts/coverage_site.py publish`. Eso reemplaza `<servicio>/` en la rama huérfana `coverage-site`, agrega una entrada a `history.json` y regenera `index.html`. Hace commit y push con hasta 5 intentos: si el push se rechaza, reaplica la publicación sobre el estado nuevo de la rama, así dos servicios que publican a la vez no se pisan. La primera ejecución crea la rama.
4. El job `deploy` hace checkout de `coverage-site` y la despliega con `actions/deploy-pages` en el entorno `github-pages`. Los despliegues se serializan con el grupo `coverage-pages-deploy`.

Si un servicio no cambia en un push a `main`, no se vuelve a publicar: su reporte sigue vigente en `coverage-site`.

## Qué contiene y qué no

- Contiene: la carpeta `<servicio>/` con los archivos del artefacto de cobertura, `history.json` (datos para tendencias), `index.html` y `assets/dsa.png` (logo).
- No contiene: logs, variables de entorno, reportes E2E ni de carga.
- `jacoco-sessions.html` incluye el hostname efímero del runner; se publica tal cual.

| Servicio | Artefacto | HTML de entrada |
|---|---|---|
| auth-service | `auth-service-coverage` | `index.html` |
| dw-control-service | `dw-control-service-coverage` | `html/index.html` |
| prediction-service | `prediction-service-coverage` | `htmlcov/index.html` |

## Agregar un servicio

1. Agrégalo a `SERVICES` en `.github/scripts/coverage_site.py` (define el orden de la portada) y ajusta `coverage_site_test.py` si hace falta.
2. Agrega un job caller en el workflow de su CI, con `needs` sobre el job que sube el artefacto, el mismo `if` de los demás (`main` y `push` o `workflow_dispatch`) y los permisos `contents: write`, `pages: write`, `id-token: write`:

   ```yaml
   publish-x-coverage:
     needs: verify-x
     if: needs.verify-x.result == 'success' && github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')
     uses: ./.github/workflows/coverage-pages.yml
     with:
       service: x-service
       artifact-name: x-service-coverage
     permissions:
       contents: write
       pages: write
       id-token: write
   ```

3. Asegúrate de que el artefacto tenga un XML de JaCoCo (raíz `<report>`) o de Cobertura (`coverage.xml`) y un HTML de entrada en `index.html`, `html/index.html` o `htmlcov/index.html`. Si es otro formato, extiende `line_coverage` y `entry_html`.
4. Agrega los paths del workflow y del script a los filtros de la CI del servicio.

Vitest (QA-003, `dss-monorepo-coverage`) no está publicado todavía. Para sumarlo hay que agregarlo a `SERVICES`, tener un reporte con XML de Cobertura o JaCoCo (por ejemplo el reporter `cobertura`) y un `index.html`, y añadir su job caller con `needs` sobre el job de `ci.yml` que sube el artefacto.

## Publicaciones simultáneas y `cancelled`

Si varias publicaciones ocurren en el mismo push, GitHub deja un solo deploy pendiente en el grupo de concurrencia `coverage-pages-deploy` y cancela el pendiente anterior. Ese job `deploy` (y su caller) puede quedar `cancelled`: es esperado y no requiere re-run, porque el deploy que sobrevive hace checkout después y publica todo.

## Si falla un despliegue

- Reintenta el job `deploy` (o el run completo) desde la pestaña Actions. `publish` es idempotente (re-ejecutar el mismo commit reemplaza la entrada de `history.json` del par servicio+commit, no la duplica), y `deploy` toma siempre el estado más reciente de `coverage-site`.
- Si no hay un run que reintentar, lanza `workflow_dispatch` de `container-release.yml` en `main`.
- Si el push a `coverage-site` falla por permisos, revisa Settings > Actions > General (permisos de `GITHUB_TOKEN`).
