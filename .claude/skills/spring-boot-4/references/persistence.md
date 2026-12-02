# Persistencia (PostgreSQL 15)

Los dos servicios persisten de forma distinta. **Sigue el modelo del servicio en el que estás.**

## auth-service: JPA + Flyway (dueño de su esquema)
- Las entidades JPA y los `JpaRepository` viven en `adapter/out/persistence/*`. MapStruct mapea entidad ↔ dominio. Lombok solo se permite en estas entidades.
- Hay además `JdbcTemplate` en tres adaptadores (catálogo, inbox de eventos, auditoría). Para SQL escrito a mano en código nuevo, usa `JdbcClient`.
- **Flyway** maneja el esquema (`V1`..`V9` por ahora) con `ddl-auto: validate`.
  - Un cambio de esquema es una migración nueva `V<siguiente>__<descripcion>.sql`. **Nunca edites una migración ya aplicada.**
  - En Boot 4, Flyway se autoconfigura con `spring-boot-starter-flyway`. Hoy el pom declara `flyway-core` + `flyway-database-postgresql`. Si una migración nueva no corre al arrancar, revisa eso primero (ver `deuda-conocida.md`) y repórtalo; no cambies el pom fuera de la spec.

## dw-control-service: JDBC a mano, esquema externo
- Seis repositorios `Jdbc*Repository` con `JdbcTemplate` / `NamedParameterJdbcTemplate` en `adapter/out/persistence/*`.
- **El esquema `etl_control` no es del servicio.** No agregues Flyway, `schema.sql` ni DDL desde el servicio. Si la spec necesita un cambio de esquema, **detente y repórtalo**: se hace fuera del servicio.
- Al modificar un repositorio existente, sigue su estilo (`NamedParameterJdbcTemplate`). En repositorios nuevos puedes usar `JdbcClient`.
- No uses repositorios de Spring Data: `starter-data-jdbc` está declarado pero sin usar (deuda).
- Hikari tiene un pool de 8 y timeout de 5 s: nada de consultas largas ni de mantener conexiones abiertas durante llamadas HTTP.

## Reglas comunes
- Parámetros con nombre (`:facultad`). **Nunca** concatenes valores en el SQL.
- El filtro de alcance (facultad, carrera, contexto académico) va en el `WHERE`, no en Java después de la consulta.
- `@Transactional` en el servicio de aplicación (`readOnly = true` en lecturas), nunca en el controller ni en el adaptador.
- No llames a HTTP externo dentro de una transacción.
- Paginación (`LIMIT`/`OFFSET` o keyset) en listados que puedan crecer.
- Mapea resultados a `record`.

```java
// JdbcClient en un adaptador nuevo
List<LaunchSummary> launches = jdbcClient.sql("""
        SELECT id, pipeline, status, started_at
        FROM etl_control.launch
        WHERE status = :status
        ORDER BY started_at DESC
        LIMIT :limit
        """)
    .param("status", status.name())
    .param("limit", limit)
    .query(LaunchSummary.class)
    .list();
```
La tabla y las columnas del ejemplo son ilustrativas. Usa las reales del repositorio que estés tocando.
