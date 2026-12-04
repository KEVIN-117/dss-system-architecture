# Prediction Service

El servicio se configura mediante variables de entorno, sin secretos en este contrato.

| Variable | Default en Compose | Formato / valores | Secreto |
| --- | --- | --- | --- |
| `PREDICTION_ENV` | `production` | `development`, `test`, `production` | No |
| `PREDICTION_HOST` | `0.0.0.0` | Host no vacío; en Compose debe escuchar en todas las interfaces del contenedor | No |
| `PREDICTION_PORT` | `8000` (fijo en Compose) | Entero de 1 a 65535 | No |
| `PREDICTION_HOST_PORT` | `18007` | Puerto del host, publicado solo en `127.0.0.1` | No |
| `PREDICTION_LOG_LEVEL` | `info` | `critical`, `error`, `warning`, `info`, `debug`, `trace` | No |
| `PREDICTION_RELOAD` | `false` | Booleano: `true`/`false` (`1`/`0`, `yes`/`no`, `on`/`off` también aceptados) | No |

Para ejecución local, `.env.example` usa `PREDICTION_ENV=development`; para Compose, el fallback es `production`. `PREDICTION_RELOAD=true` no es válido en `production`. Dentro de la red `dss-net` el servicio responde en `http://prediction-service:8000`, y el BFF dockerizado lo usa así. Compose también lo publica en el host, solo en loopback, en `http://localhost:18007` (`PREDICTION_HOST_PORT`), para el BFF que corre fuera de Docker (`PREDICTION_SERVICE_URL=http://localhost:18007`). El DW y los workers no se publican.

El servicio ya incluye inferencia individual (`POST /v1/predictions`), trabajos asíncronos y scoring poblacional. La ruta heredada `POST /predict` permanece deshabilitada para scoring confiable: devuelve un error si no puede resolver un bundle aprobado y features del DW desde una fuente confiable. La inferencia requiere configuración de identidad, acceso de lectura al DW y un modelo autorizado. El entorno `production` define el modo de arranque, pero por sí solo no significa que existan las aprobaciones, credenciales o evidencias necesarias para habilitar uso institucional.

`PREDICTION_EXPORT_MAX_ROWS` (opcional, default `10000`) fija el máximo de filas de `GET /v1/prediction-publications/export` (CSV de la publicación vigente, permisos `prediction:export`, asignado por `iam-022`, y `prediction:results:read`, asignado por `iam-025`, ambos a RECTOR, DECANO y DIRECTOR; sin alcance global el archivo solo trae estudiante, programa y clase predicha); revisar el valor por entorno; por encima responde 422 sin enviar datos. Cada intento queda en `ml_workspace.prediction_export_audit` (migraciones `0070_prediction_export_audit.sql` y `0079_prediction_export_audit_started.sql`). Falla cerrado: tras autorizar se escribe una fila `STARTED` antes de leer o enviar un solo dato; si no se puede escribir, responde 503 `EXPORT_AUDIT_UNAVAILABLE` y no se envía nada (por eso `0079` debe estar aplicada antes de activar el permiso). La fila final (`SUCCESS` con el número de filas o `FAILURE`) apunta a la `STARTED` mediante `started_export_id`; si esa última escritura falla se registra el error y queda la fila `STARTED` como evidencia.

Este archivo cubre solo las variables básicas de arranque. Consulta [Prediction Service](../../prediction-service/README.md) para las integraciones y variables actuales de API/worker, y [PRED-006](../prediction/PRED-006-implementation.md) y [PRED-007](../prediction/PRED-007-implementation.md) para su alcance funcional. No copies valores secretos de ambientes a la documentación.
