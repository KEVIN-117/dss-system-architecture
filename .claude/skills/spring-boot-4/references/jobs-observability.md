# Jobs programados y observabilidad

## Jobs `@Scheduled` (dw-control-service)
Hay tres jobs: `EtlLaunchMonitorJob`, `EtlScheduleFireJob` y `OlapCacheRefreshJob`. Un job nuevo sigue el mismo patrón:
- Va en `adapter/in/scheduling` y es un adaptador de entrada: llama a **un `port.in`** y no tiene lógica de negocio.
- **Se activa o desactiva por propiedad** (en `app.etl.*` / `app.olap.refresh.*`, como los existentes).
- **Usa lease/claim en BD** antes de trabajar, para que con varias instancias corra solo una. Copia el mecanismo de los jobs actuales; no uses `synchronized` ni locks en memoria.
- Es idempotente: si se corta a la mitad, la siguiente corrida retoma el trabajo sin duplicarlo.
- El trabajo de una corrida termina antes de que venza el lease.
- Las reglas de negocio de horario (por ejemplo, la ventana operativa de la DSA) viven en el dominio o la aplicación, no en la expresión cron.
- Deja logs estructurados de inicio, fin y resultado, sin datos personales.

## Logging
- **Objetivo:** el logging estructurado nativo de Boot 4, como en dw: `logging.structured.format.console: ecs`.
- auth-service usa hoy `logstash-logback-encoder` con `logback-spring.xml` solo para `AUDIT_LOGGER` (deuda). No agregues logstash ni appenders XML en otro lugar.
- Usa `org.slf4j.Logger` con mensajes parametrizados (`log.info("Cierre {} publicado", id)`). Nada de concatenar strings ni de usar `System.out`.
- Nunca loguees tokens, contraseñas, el header `Authorization` ni datos personales de estudiantes.

## Actuator
Patrón objetivo (el de dw):
```yaml
management:
  endpoint:
    health:
      show-details: never
      probes:
        add-additional-paths: true     # expone /livez y /readyz
  endpoints:
    web:
      exposure:
        include: health,info,metrics   # lo mínimo necesario
```
- En auth faltan las probes (deuda). No las agregues como efecto lateral.
- Los paths de health permitidos en la `SecurityFilterChain` son solo los de las probes.

## Configuración por perfil
- `application.yaml` + `application-dev.yaml` + `application-prod.yaml`.
- En prod: nunca `show-sql: true`, `debug: true` ni logs en nivel DEBUG. Hoy auth deja `show-sql: true` en prod (deuda, repórtalo si lo ves).

## Dockerfile (patrón de dw)
- Multi-stage `eclipse-temurin:21-jdk-alpine` → `21-jre-alpine`.
- Descarga de dependencias con reintentos (Maven Central responde 429).
- Usuario no-root con UID fijo (10001).
- `HEALTHCHECK` sobre `/actuator/health/readiness`.
- `-XX:MaxRAMPercentage=75.0`.
