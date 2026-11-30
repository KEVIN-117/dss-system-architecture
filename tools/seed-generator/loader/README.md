# seed-loader

Imagen **one-shot** que publica un dataset OLTP sintético ya validado en un Postgres de prueba existente (p. ej. el OLTP test de la VPS). No contiene el generador ni `seed_oltp.sql` (1,35 GB de INSERT): trae el `manifest.json` y los CSV de `oltp/` comprimidos (`.csv.gz`) y los carga con `\copy`.

```
loader/
  Dockerfile            postgres:15-alpine, USER postgres, ENTRYPOINT load.sh
  load.sh               guardas + DRY_RUN + carga en una sola transacción
  build.sh              arma el payload desde out/dataset/<id>/ y construye la imagen (sin push)
  load-order.txt        orden de carga (= TABLES de docker/pipeline.sh)
  compose.dokploy.yml   ejemplo para Dokploy/Swarm
```

## Construir (local, sin push)

```bash
cd tools/seed-generator
bun run loader:build                                   # si hay un único dataset en out/dataset/
bash loader/build.sh uatf-seed-decline-growth-s20260101-medium
```

`build.sh` verifica el sha256 de **cada CSV contra el manifest** (falla si no coincide) y que las tablas del manifest coincidan con `load-order.txt`; luego comprime y construye `kevin117rodriguez/dss-oltp-seed-loader:<dataset_id>-<sha8 del manifest>` y `:latest` (solo local). El sufijo del sha hace que regenerar el mismo `dataset_id` produzca otro tag: nunca se pisa un tag publicado ni la VPS reutiliza una imagen vieja en caché. El `Dockerfile` vuelve a verificar el payload (`zcat | sha256sum` por archivo y el sha del manifest). **No hace push**: publicar es una decisión explícita (`docker push kevin117rodriguez/dss-oltp-seed-loader:<dataset_id>-<sha8>`). En la VPS solo se hace pull.

## Qué hace `load.sh`

1. Guardas (antes de conectar a nada que modifique):
   - `PGDATABASE` debe estar en `SEED_LOADER_ALLOWED_DBS` (default `jachasun_test,jachasun`).
   - Para cargar, `SEED_LOADER_CONFIRM` debe ser **exactamente** el `dataset_id` de la imagen. (`DRY_RUN=1` no lo exige porque no modifica.)
2. Conexión con las variables estándar `PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE`; la contraseña nunca se imprime.
3. Si `seed_control.dataset_load` ya tiene como último registro el mismo `manifest_sha256` y `FORCE_RELOAD<>1`: sale con **exit 0 sin tocar nada**.
4. Una sola transacción (`psql -v ON_ERROR_STOP=1`): crea `seed_control.dataset_load(dataset_id, manifest_sha256, loaded_at, loaded_by, row_counts jsonb)` si no existe, `TRUNCATE ... CASCADE` de las tablas del manifest (igual que `--clean`), `\copy ... FROM PROGRAM 'zcat ...'` en orden de dependencias, reinicio de secuencias (`setval` al máximo), comprobación de conteos contra el manifest (si no cuadran, se revierte todo), registro de carga y `COMMIT`.
   - Si el usuario es superusuario se usa `SET LOCAL session_replication_role = replica` solo dentro de la transacción (sin FKs ni triggers durante el COPY).
5. Después: `ANALYZE` y un segundo chequeo de conteos contra el manifest (exit ≠ 0 si algo no cuadra).

`TRUNCATE ... CASCADE` también vacía tablas **fuera** del manifest que referencian a las del manifest (en el DDL de Jachasun hay muchas). `DRY_RUN=1` las lista con sus conteos antes de cargar.

## Variables

| Variable | Descripción |
|---|---|
| `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` | conexión (obligatorias salvo `PGPORT` y, si hay confianza, `PGPASSWORD`) |
| `SEED_LOADER_CONFIRM` | debe ser igual al `dataset_id` (obligatoria para cargar) |
| `SEED_LOADER_ALLOWED_DBS` | lista de bases permitidas, separadas por coma (default `jachasun_test,jachasun`) |
| `DRY_RUN=1` | solo informa: dataset y sha, registro actual de `seed_control`, tablas que se truncarían (conteos) y tablas fuera del manifest alcanzadas por CASCADE con filas |
| `FORCE_RELOAD=1` | recarga aunque el manifest ya esté cargado |

## Correrlo una vez en Dokploy

1. Cree un servicio de tipo aplicación/compose con `compose.dokploy.yml` (imagen con **tag fijo**, red externa `dokploy-network`).
2. Defina `OLTP_HOST`, `OLTP_PASSWORD` y `DATASET_ID` en las variables de entorno de Dokploy (nunca en el archivo). `OLTP_HOST` es el nombre del servicio Swarm del OLTP test (placeholder: confirme el nombre real).
3. Primero con `DRY_RUN=1`; revise qué se truncaría; luego `DRY_RUN=0` y despliegue una vez.
4. Al terminar, el contenedor queda en estado completado. **No debe tener reinicio automático**: el job borra y recarga el OLTP; con `restart: always` (o la política por defecto de Swarm) se re-ejecutaría en bucle cada vez que termine. Por eso el ejemplo usa `restart: "no"` y `deploy.restart_policy.condition: none`. Una segunda ejecución con el mismo dataset no hace nada (skip), pero el servicio no debe quedar desplegado.
5. Verifique: `select dataset_id, loaded_at, row_counts from seed_control.dataset_load order by loaded_at desc limit 1;`.

Memoria: el COPY se hace por streaming (`zcat | psql`), el contenedor necesita muy poca RAM; el límite de 512M del ejemplo sobra. El trabajo pesado ocurre en el Postgres destino (tiempo de carga y WAL de una sola transacción).
