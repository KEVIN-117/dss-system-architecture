# Funcionamiento interno de `auth-service`

**Revisión del código: 12 de octubre de 2026**

## Alcance

Este informe resume la implementación encontrada en el código de `auth-service` y su integración directa con el Event Listener SPI de Keycloak. Se revisaron controladores, casos de uso, modelo de dominio, seguridad, adaptadores de persistencia y mensajería, migraciones, perfiles de configuración, pruebas existentes y cambios recientes. También se consultaron el publisher del módulo `keycloak-webhook` y los archivos de Apache Hop que mantienen el catálogo académico local.

No se leyeron valores de `.env`, no se modificó código de aplicación y no se ejecutaron pruebas. Las rutas, propiedades y procesos descritos son evidencia del código; no se verificó el despliegue en vivo.

## Resumen ejecutivo

`auth-service` es un servicio Java 21 con Spring Boot y arquitectura hexagonal. Sus responsabilidades actuales son:

1. Validar JWT emitidos por Keycloak como OAuth2 Resource Server y entregar un perfil local asociado al `sub` del token.
2. Sincronizar perfiles y una selección de roles desde eventos administrativos de Keycloak transportados por RabbitMQ.
3. Administrar los contextos académicos de un usuario, con autorización `SUPERADMIN`, validación por rol y referencias a facultades y programas activos.

El inicio de sesión sigue ocurriendo en Keycloak. `auth-service` no contiene un endpoint de login ni llama a Keycloak Admin API para consultar usuarios. La sincronización ya no usa `POST /auth/sync`: se realiza en segundo plano por la cola `keycloak.user.events`.

## Tecnologías y arranque

- Java 21 y Spring Boot 4.1.0; Spring MVC, Spring Security, OAuth2 Resource Server, Spring Data JPA y Spring AMQP.
- PostgreSQL como base local IAM; Flyway aplica las migraciones y Hibernate está en modo `validate`.
- MapStruct para mapear entidades y dominio, y `springdoc-openapi` para documentar la API.
- RabbitMQ para recibir eventos de usuarios. El servicio declara una cola durable y una dead-letter queue (DLQ).
- El `Dockerfile` construye con Temurin 21 y ejecuta con JRE Alpine bajo un usuario no root.

El contexto servlet por defecto es `/api/v1` y el puerto es `8080`. `SPRING_PROFILE_ACTIVE` selecciona el perfil, cuyo valor predeterminado es `dev`. Los perfiles `dev` y `prod` configuran PostgreSQL y el issuer de Keycloak; el perfil productivo toma las credenciales de variables de entorno y exige que los orígenes CORS permitidos usen HTTPS. No se inspeccionaron los valores de esas variables.

`SecurityConfig` crea un `JwtDecoder` Nimbus a partir de `KEYCLOAK_JWK_SET_URI`. La validación comprueba firma, `issuer`, audiencia y vigencia. El decodificador usa tiempos de conexión y lectura de cinco segundos para obtener claves. La configuración productiva declara `issuer-uri` pero no `jwk-set-uri`; este último se suministra directamente al bean mediante `KEYCLOAK_JWK_SET_URI`.

## Organización interna

El servicio aplica Ports and Adapters:

- **Dominio (`domain`)**: modelos `User`, `Email`, `Role`, `UserAcademicContext`, el enum `AcademicScope` (alcance derivado de permisos), el enum `RoleType` (solo los roles del sistema), validadores y excepciones. Define reglas de correo, identificadores y contextos académicos sin depender de Spring ni de JPA.
- **Aplicación (`application`)**: puertos de entrada/salida, comandos y servicios para consultar perfiles, sincronizar usuarios, asignar contextos y registrar usuarios de ejemplo.
- **Adaptadores de entrada (`adapter/in`)**: API REST y consumidor AMQP. Los controladores delegan en casos de uso; el consumidor convierte el mensaje de Keycloak en un comando.
- **Adaptadores de salida (`adapter/out`)**: persistencia con Spring Data JPA, MapStruct y JDBC. Incluye acceso a usuarios/roles/contextos, catálogo académico y bandeja de eventos procesados.
- **Configuración (`configuration`)**: composición de casos de uso, validación JWT, CORS, RabbitMQ, Flyway, OpenAPI y auditoría.

Las pruebas incluyen reglas ArchUnit para conservar la separación de dependencias, además de pruebas unitarias y de integración. No se ejecutaron durante esta revisión.

## Seguridad y API REST

Las rutas combinan el contexto `/api/v1` con los mappings de cada controlador:

| Ruta | Acceso | Función |
|---|---|---|
| `GET /api/v1/auth/me` | JWT válido | Devuelve el perfil local del `sub` y sus contextos académicos. |
| `GET /api/v1/admin/users`, `GET /api/v1/admin/users/{userId}` | Permiso `iam:users:read` | Directorio administrativo de usuarios. |
| `PUT /api/v1/admin/users/{userId}/academic-contexts` | Permiso `iam:users:write` | Reemplaza los contextos académicos del usuario indicado por su UUID local. |
| `GET /api/v1/admin/academic-catalog` | Permiso `iam:users:read` | Catálogo de facultades y carreras activas. |
| `GET /api/v1/internal/users/{keycloakId}/academic-contexts` | Permiso `context:read` y `azp` permitido | Alcance académico para cuentas de servicio. |

La cadena de seguridad es stateless, deshabilita CSRF y requiere bearer JWT para toda ruta que no esté declarada pública. OpenAPI/Swagger también está permitido en la cadena; su disponibilidad se controla con `AUTH_API_DOCS_ENABLED` y su valor cambia por perfil. CORS permite explícitamente `GET`, `PUT` y `OPTIONS`, los encabezados `Authorization` y `Content-Type`, y no permite credenciales de navegador.

`JwtConverter` (IAM-004) construye las autoridades así:

| Claim | Authority | Ejemplo |
|---|---|---|
| `resource_access[KEYCLOAK_PERMISSIONS_CLIENT_ID].roles` (default `dss-permissions`) | El permiso tal cual, sin prefijo | `iam:users:write` |
| `realm_access.roles` | `ROLE_<rol>` | `ROLE_SUPERADMIN` |
| `scope` | `SCOPE_<scope>` | `SCOPE_profile` |

Los endpoints autorizan con `hasAuthority('<permiso>')`. Tener el rol `ROLE_SUPERADMIN` sin el permiso ya no da acceso. El principal se obtiene del claim configurado, con fallback a `preferred_username` y luego `sub`. Para consultar el perfil, sin embargo, el controlador usa directamente el `sub` como UUID de Keycloak.

## Flujo A: consulta del perfil

1. El cliente llama a `GET /api/v1/auth/me` con un bearer token.
2. Spring Security valida el token y crea el contexto de autenticación con `JwtConverter`.
3. `UserProfileController` interpreta el `sub` como UUID y llama a `GetAuthUserProfileUseCase`.
4. `GetAuthUserProfileService` busca el usuario local por `keycloak_id`. Si no existe, lanza `UserNotFoundException`.
5. Consulta todos los registros asociados en `user_academic_contexts` y devuelve id local, username, correo, nombres, estado y contextos.

El endpoint no consulta Keycloak si el perfil local falta, no devuelve los roles y tampoco convierte los identificadores de facultad/programa a sus nombres. `isActive` se devuelve como dato, pero esta lectura no rechaza por sí misma a un usuario local inactivo; la autenticación depende de la validez del JWT.

## Flujo B: eventos de usuario y roles desde Keycloak

### Emisión

El módulo `keycloak-webhook` implementa un `EventListenerProvider` con id `uatf-webhook` que escucha Admin Events (el callback de eventos de usuario final, `onEvent(Event)`, está vacío). Desde IAM-010 publica estos eventos:

| Admin Event de Keycloak | `eventType` publicado |
|---|---|
| `USER` `CREATE`/`UPDATE` sobre `users/{id}` | `USER_CREATED` / `USER_UPDATED` |
| `USER` `DELETE` sobre `users/{id}` | `USER_DELETED` (solo el id: el usuario ya no existe) |
| `REALM_ROLE_MAPPING` / `CLIENT_ROLE_MAPPING` sobre `users/{id}/role-mappings/...` | `USER_ROLES_UPDATED` |
| `GROUP_MEMBERSHIP` sobre `users/{id}/groups/...` | `USER_ROLES_UPDATED` (los roles de un grupo son roles efectivos) |
| `REALM_ROLE` / `CLIENT_ROLE`: compuestos agregados o quitados, rol renombrado o borrado | `ROLE_CHANGED` |

Antes de IAM-010 el listener solo miraba el tipo `USER`, pero Keycloak 26 informa las asignaciones de roles como `REALM_ROLE_MAPPING` y `CLIENT_ROLE_MAPPING`, así que los cambios de roles hechos en la consola no llegaban a auth-service. El tipo `USER` con `/role-mappings` se sigue aceptando.

**Contrato del mensaje (`schemaVersion`: 2).** Los campos solo se agregan, nunca se quitan ni cambian de significado, así que un consumidor del esquema 1 sigue funcionando. Un mensaje sin `schemaVersion` es del esquema 1.

- Todos: `schemaVersion`, `eventId` (UUID, también `messageId`), `realmId`, `eventType`, `timestamp`.
- Eventos de usuario: `user` con perfil, `isActive`, `roles` (asignaciones directas, como en el esquema 1) y `effectiveRoles` (directas, de grupos y compuestos expandidos: lo que lleva el token).
- `ROLE_CHANGED`: `role` con `id`, `name` (puede faltar si el rol se borró por id), `clientRole`, `clientId` (id público del cliente), `change` (`COMPOSITES_ADDED`, `COMPOSITES_REMOVED`, `UPDATED` = renombrado, `DELETED`) y `affectsRealmRoles`. Este último es `false` cuando solo se agregaron o quitaron roles de cliente (permisos), que no alteran la réplica de roles del realm. Editar solo la descripción de un rol no publica nada.

El mensaje es persistente, va a la cola `keycloak.user.events` por el exchange default, con confirmación del broker, entrega obligatoria y hasta tres intentos de publicación.

### Consumo y persistencia

1. `KeycloakUserEventConsumer` valida el mensaje (`eventId`; `user.keycloakId` en los eventos de usuario; `role.change` en `ROLE_CHANGED`). Un mensaje inválido falla y termina en la DLQ.
2. En la misma transacción, `KeycloakEventInboxAdapter` inserta el `eventId` en `processed_keycloak_events`; un `eventId` repetido se ignora, para todos los tipos de evento.
3. Según el tipo:
   - `USER_CREATED`, `USER_UPDATED`, `USER_ROLES_UPDATED`: `SyncUserService` crea o actualiza el usuario y reemplaza su réplica de roles con `effectiveRoles` (o `roles` si el mensaje es del esquema 1). Se guardan los roles del realm, salvo los integrados de Keycloak.
   - `USER_DELETED`: `IdentitySyncService.removeLocalUser` hace un borrado lógico (ver abajo).
   - `ROLE_CHANGED`: `IdentitySyncService.resyncAfterRoleChange` vuelve a leer de la Admin API a los usuarios afectados:
     - Compuestos de un rol del realm: los usuarios locales que tienen ese rol. Como la réplica guarda roles efectivos, esto incluye a quienes lo reciben a través de otro rol compuesto.
     - Rol borrado o renombrado: los usuarios locales que tienen un nombre de rol que Keycloak ya no tiene. Así funciona aunque el evento no traiga el nombre.
     - Rol de cliente con compuestos del realm: sus titulares directos. Las cadenas más profundas quedan para la resincronización completa.
     - Con `affectsRealmRoles: false` no se hace nada.
   - Un `eventType` desconocido se confirma y se ignora con un aviso, para que el publisher pueda agregar tipos antes que el consumidor.
4. El listener AMQP trabaja con concurrencia y prefetch uno; los fallos tienen hasta tres intentos y, agotados estos, pasan a `keycloak.user.events.dlq`.

**Roles efectivos.** Desde IAM-010 la réplica local guarda los roles efectivos del realm, como el JWT. Lo mismo hace la administración de usuarios (IAM-006) al refrescar la copia local. Así coinciden las decisiones que auth-service toma con esa réplica (precedencia de rol del contexto académico, endpoint interno de alcance) con las del token.

**Borrado lógico.** Un usuario borrado en Keycloak conserva su fila local, porque `admin_audit_log` la referencia, pero:
- queda desactivado y con `deleted_at`;
- su username y su email se reemplazan por `deleted-<keycloakId>` y `deleted-<keycloakId>@deleted.invalid`, y se borran sus nombres, para no conservar datos personales y para que una cuenta nueva pueda reutilizar ese username o email sin chocar con las restricciones únicas;
- pierde sus roles y contextos académicos;
- deja de aparecer en el directorio.

La deduplicación más la entrega persistente dan procesamiento repetible por `eventId`; no es una transacción distribuida ni una garantía *exactly-once*.

El diagrama de extremo a extremo, con reintentos y límites de recuperación, está centralizado en [Diagramas de secuencia — auth-service](../../docs/sequence-diagrams/auth-service.md#flujo-implementado--eventos-keycloak-rabbitmq-y-persistencia-iam).

### Resincronización completa

`POST /api/v1/admin/iam/users/resync` (`iam:users:write`, auditado como `USERS_RESYNCED`) recorre todos los usuarios de Keycloak en páginas de 100, actualiza cada copia local con sus roles efectivos y borra lógicamente a los usuarios locales que ya no existen en Keycloak. Devuelve `{scanned, synced, skipped, removed}`. Un usuario de Keycloak que no cumple las reglas locales (por ejemplo, sin email, que el modelo local exige) se omite y se registra en el log, sin abortar la operación ni borrarse; lo mismo ocurre al resincronizar por un cambio de rol.

Si la cantidad leída no coincide con `GET /users/count`, la operación falla sin borrar nada, porque alguien creó o borró usuarios mientras se recorría la lista. Es síncrona y hace dos llamadas a Keycloak por usuario.

### Límite de fiabilidad

El listener de Keycloak captura las excepciones del publisher y solo las escribe en el log. Si no logra publicar después de los reintentos, la operación de Keycloak no se revierte y el evento se pierde. Ese caso, y los mensajes que terminan en la DLQ, se recuperan con la resincronización completa.

## Flujo C: asignación del contexto académico

`AcademicContextAssignmentController` expone `PUT /api/v1/admin/users/{userId}/academic-contexts`. `userId` es el UUID local; el actor se identifica a partir del `sub` del JWT. `@PreAuthorize` exige el permiso `iam:users:write` directamente desde las autoridades del token.

El body contiene el conjunto completo a guardar:

```json
{
  "contexts": [
    { "facultyId": 12, "careerId": "025" }
  ]
}
```

El caso de uso ejecuta, en este orden, las verificaciones relevantes:

1. Confirma que el usuario objetivo exista.
2. Lee de Keycloak, en vivo, los permisos efectivos del usuario (roles compuestos del cliente `dss-permissions`) y deriva su `AcademicScope`: `analytics:global` es `GLOBAL`, `analytics:faculty` es `FACULTY`, `analytics:career` es `CAREER` y, si no tiene ninguno, `NONE` (gana el primero). Así un rol personalizado también sirve.
3. Exige cero contextos para `GLOBAL`/`NONE` y entre uno y 20 para `FACULTY`/`CAREER` (IAM-009: por ejemplo, un decano interino de dos facultades o un director de dos carreras).
4. Valida la forma de cada contexto (`GLOBAL`/`NONE` sin facultad/programa; `FACULTY` con facultad y sin programa; `CAREER` con facultad y programa) y rechaza los repetidos (`400`). Las reglas viven en `AcademicContextValidator.validateAll`.
5. Comprueba que facultad y programa existan y estén activos en los catálogos locales; el programa debe pertenecer a la facultad indicada.
6. Reemplaza el conjunto previo dentro de una transacción y registra `USER_ACADEMIC_CONTEXTS_REPLACED` en `admin_audit_log` (misma transacción) con actor, IP, objetivo y los contextos antes y después. Si la operación falla, el registro `FAILURE` se escribe en una transacción independiente y sobrevive al rollback.

Un `contexts: []` elimina los contextos previos y solo es válido para rector o superadmin. Si falta el snapshot local de roles reconocido, la operación falla con conflicto (`409`); la autenticación del actor no se basa en esa réplica, sino en el JWT.

El diagrama de validación y reemplazo transaccional está centralizado en [Diagramas de secuencia — auth-service](../../docs/sequence-diagrams/auth-service.md#flujo-implementado--asignacion-de-contexto-academico).

### Catálogo académico

`V3__create_academic_catalog.sql` crea `academic_faculties` y `academic_programs`, con estado activo y fecha de sincronización. La API consulta esas tablas mediante JDBC. El código de `auth-service` no extrae el catálogo de Jachasun: los artefactos revisados de Apache Hop definen un workflow separado que sincroniza primero facultades y luego programas mediante upserts. El script de provisión limita al usuario de Hop a `SELECT`/`INSERT`/`UPDATE` sobre esas tablas, sin `DELETE` ni DDL. Este flujo externo no fue ejecutado en esta revisión.

La secuencia de sincronización del catálogo está centralizada en [Diagramas de secuencia — auth-service](../../docs/sequence-diagrams/auth-service.md#flujo-integrado--sincronizacion-del-catalogo-por-apache-hop). El [README de Apache Hop](../../etl-layer/apache-hop/README.md) describe la configuración y operación del workflow.

## Flujo D: administración de usuarios en Keycloak (IAM-006)

`IamUserController` expone `/api/v1/admin/iam/users`. `{userId}` es siempre el UUID local que muestra `/admin/users`; el servicio lo traduce al id de Keycloak y nunca lo devuelve.

| Ruta | Permiso | Acción de auditoría | Función |
|---|---|---|---|
| `POST /admin/iam/users` | `iam:users:write` | `USER_CREATED` (+ `USER_ACTIONS_EMAIL_SENT`) | Crea el usuario sin contraseña y, salvo `sendInvitation: false`, envía el correo UPDATE_PASSWORD + VERIFY_EMAIL. Responde `201` con `Location: /admin/users/{id}`. |
| `PATCH /admin/iam/users/{userId}` | `iam:users:write` | `USER_UPDATED` | Cambia correo, nombre, apellido o `enabled`; los campos omitidos no cambian. |
| `POST /admin/iam/users/{userId}/actions-email` | `iam:users:write` | `USER_ACTIONS_EMAIL_SENT` | Reenvía la invitación o pide restablecer la contraseña. Responde `202`. |
| `POST /admin/iam/users/{userId}/temporary-password` | `iam:users:credentials` | `USER_TEMPORARY_PASSWORD_SET` | Genera una contraseña aleatoria (20 caracteres, sin caracteres ambiguos, acorde a la política del realm), la establece como temporal en Keycloak y cierra las sesiones del usuario. Responde `200` con `{password, temporary: true}` y `Cache-Control: no-store`; la contraseña no se guarda en la auditoría ni en los logs. `409` si es la propia cuenta, un usuario desactivado o un SUPERADMIN; `502` si la política del realm la rechaza. Si el cierre de sesiones falla, devuelve igualmente la contraseña y la auditoría registra `sessionsClosed: false`. |
| `GET`/`PUT /admin/iam/users/{userId}/roles` | `iam:users:read` / `iam:users:write` | `USER_ROLES_REPLACED` | Roles del realm directos y efectivos; el `PUT` reemplaza los directos. |
| `GET`/`PUT /admin/iam/users/{userId}/permissions` | `iam:users:read` / `iam:users:write` | `USER_PERMISSIONS_REPLACED` | Permisos de `dss-permissions` directos y heredados; el `PUT` reemplaza los directos. |

Reglas de `IamUserAdministrationService`:

- **Auditoría:** cada escritura pasa por `AdminAuditRecorder.recordRemote`. Las reglas institucionales se evalúan dentro de la operación auditada, así un rechazo también queda como `FAILURE`.
- **Reglas institucionales (409 `IamRuleViolationException`):** nadie puede desactivar su propia cuenta, y el último SUPERADMIN habilitado no puede perder el rol ni ser desactivado.
- **Roles integrados:** `offline_access`, `uma_authorization` y `default-roles-*` (`KeycloakBuiltInRoles`) no se muestran, no se pueden pedir (400) y el `PUT` nunca los quita.
- **Cambios mínimos:** el `PUT` de roles y de permisos solo asigna o quita la diferencia con lo actual. Un nombre inexistente en Keycloak devuelve 404.
- **Copia local inmediata:** después de crear, actualizar o cambiar roles se ejecuta `SyncUserUseCase` con los datos y roles directos leídos de Keycloak. El evento que llega después por RabbitMQ es idempotente.
- **Invitación al crear:** si el correo falla (por ejemplo, el realm no tiene SMTP), el usuario se conserva, la respuesta trae `invitationSent: false` y el fallo queda auditado. La vigencia del enlace es `IAM_INVITATION_LIFESPAN` (72 h por defecto).

## Flujo E: roles y permisos (IAM-007)

`IamRoleController` (`/api/v1/admin/iam/roles`) e `IamPermissionController` (`/api/v1/admin/iam/permissions`) administran los roles del realm, el catálogo de permisos (roles de cliente de `dss-permissions`, `recurso:acción`) y qué permisos agrupa cada rol. Las lecturas exigen `iam:roles:read` y las escrituras `iam:roles:write`.

| Ruta | Acción de auditoría | Función |
|---|---|---|
| `GET`/`POST /admin/iam/roles`, `GET`/`PATCH`/`DELETE /admin/iam/roles/{name}` | `ROLE_CREATED`, `ROLE_UPDATED`, `ROLE_DELETED` | Roles del realm con descripción y atributo `portal` |
| `GET`/`PUT /admin/iam/roles/{name}/permissions` | `ROLE_PERMISSIONS_REPLACED` | Permisos que agrupa el rol (compuestos) |
| `GET`/`POST /admin/iam/permissions`, `PATCH`/`DELETE /admin/iam/permissions/{name}` | `PERMISSION_CREATED`, `PERMISSION_UPDATED`, `PERMISSION_DELETED` | Catálogo de permisos |
| `GET /admin/iam/permissions/matrix` | — | Matriz rol × permiso |

Reglas de `IamRoleAdministrationService` (los rechazos responden 409 y quedan auditados):

- **Nombres:** los de rol siguen `^[A-Z][A-Z0-9_]{1,49}$` y los de permiso `recurso:acción` en minúsculas (hasta 100 caracteres). Los nombres no se pueden cambiar. Un duplicado devuelve 409 y un formato inválido 400.
- **Roles del sistema:** SUPERADMIN, RECTOR, DECANO, DIRECTOR y los integrados de Keycloak se editan, pero no se eliminan, ni siquiera con `force`.
- **Permisos del sistema:** `iam:*` y `context:read` no se eliminan.
- **SUPERADMIN** conserva siempre todos los permisos `iam:*`, para que la administración no se bloquee a sí misma.
- **Borrado de algo en uso:** un rol con usuarios, o un permiso que agrupa algún rol o tiene algún usuario, solo se elimina con `?force=true`. El 409 indica los roles que lo usan.
- **`PATCH` de rol:** conserva los demás atributos del rol y un `portal` vacío lo elimina.
- **Propagación:** los cambios llegan a los usuarios en su próximo token. El test `newPermissionReachesTheNextToken` lo comprueba con un token real de `dss-bff`.

## Flujo F: aplicaciones (clientes OAuth) (IAM-008)

`IamClientController` (`/api/v1/admin/iam/clients`) lista, registra y edita las aplicaciones del realm y rota sus secretos. Las lecturas exigen `iam:clients:read` y las escrituras `iam:clients:write`. Las acciones de auditoría son `CLIENT_CREATED`, `CLIENT_UPDATED` y `CLIENT_SECRET_ROTATED`.

Reglas de `IamClientAdministrationService` (los rechazos quedan auditados):

- **Tipos:** `PUBLIC` no tiene secreto y usa código de autorización con PKCE S256; necesita al menos una redirect URI y no admite cuenta de servicio. `CONFIDENTIAL` recibe su primer secreto en la respuesta de alta. A ningún cliente nuevo se le habilitan los flujos implícito ni de contraseña. El tipo y el `clientId` no cambian después.
- **URIs (`ClientUriPolicy`):** las redirect y post-logout URIs deben ser URLs `http(s)` absolutas. Solo se admite el comodín `/*` al final de la ruta; se rechazan `*`, hosts con comodín, usuario y contraseña en la URI y fragmentos. Los web origins son `esquema://host[:puerto]` o `+`. Con `IAM_CLIENTS_REQUIRE_HTTPS=true` (siempre en el perfil `prod`) solo se acepta `https`, salvo en loopback.
- **Clientes del sistema** (`dss-bff`, `uatf-auth-service`, `olap-service`, `dw-control-service`, `dss-permissions` y los integrados de Keycloak) son de solo lectura. De `dss-bff` se pueden editar nombre, descripción y URIs, para desplegar en dominios nuevos, pero no se puede desactivar. Sus secretos no se rotan desde la API: los servicios los leen de su configuración y se rotan con el procedimiento de despliegue.
- **Secretos:** se devuelven una sola vez, con `Cache-Control: no-store`. La auditoría solo registra `issuedOnce`/`rotated`; además, el sanitizador de IAM-005 enmascara cualquier clave que contenga `secret`. Los `toString()` de las respuestas lo enmascaran. El token `client_credentials` de la cuenta de servicio se envía como cuerpo en streaming (`ClientCredentialsForm`), así el log `DEBUG` de `RestClient` no imprime su secreto. Los tests comprueban que ni el secreto emitido ni el rotado aparecen en `admin_audit_log` ni en la salida de logs.

## Persistencia local

Las migraciones observadas definen:

- `users`: UUID local, `keycloak_id` único, username/email únicos, perfil, estado y marcas de tiempo. Desde V9, `deleted_at` marca el borrado lógico de un usuario eliminado en Keycloak.
- `roles` y `user_roles`: roles del realm vistos en la sincronización y su relación con usuarios. Desde V6 la tabla se llena sola: un rol nuevo de Keycloak se registra la primera vez que llega en un evento.
- `user_academic_contexts`: asignaciones de facultad/programa, con reglas y referencias a catálogos. Un usuario puede tener varias; desde V8 la restricción `uq_user_academic_contexts_scope` (`UNIQUE NULLS NOT DISTINCT (user_id, faculty_id, career_id)`) impide repetir una.
- `academic_faculties` y `academic_programs`: catálogo académico local, consumido por la API de asignación.
- `processed_keycloak_events`: inbox de idempotencia, con `event_id` como clave primaria y timestamp de procesamiento.
- `example_users`: tabla de la antigua funcionalidad demostrativa. El código que la usaba se eliminó en IAM-004; la tabla se conserva para no borrar datos.
- `admin_audit_log`: auditoría persistente de operaciones administrativas (V7), con estado antes/después en `jsonb`.

V2 transforma `career_id` a `CHAR(3)` con ceros a la izquierda. V4 siembra los cuatro roles de aplicación. V5 crea la tabla inbox de eventos. V6 da a `roles.id` una secuencia, amplía `name` a 255 caracteres y hace opcional `description`, para que la sincronización registre roles nuevos. V7 crea `admin_audit_log` y elimina `revinfo`/`revchanges`, que V1 había creado para Hibernate Envers sin que Envers llegara a usarse. V8 borra contextos duplicados (si los hubiera, conserva el más antiguo) y agrega la restricción única por usuario, facultad y carrera. V9 agrega `users.deleted_at`.

## Rutas auxiliares y límites funcionales

- Los roles locales sirven como snapshot consultado para reglas del contexto académico. La seguridad HTTP usa los roles presentes en el JWT.
- Desde IAM-006, `auth-service` crea usuarios y concede o revoca roles y permisos en Keycloak (Flujo D). Desde IAM-007 también define roles, permisos y qué permisos agrupa cada rol (Flujo E). Desde IAM-008 también registra y edita aplicaciones (clientes) y rota sus secretos (Flujo F).
- El servicio no implementa autorización por facultad/programa sobre endpoints de analítica, no configura RLS y no propaga aquí un contexto de sesión al Data Warehouse.
- `GET /auth/me` expone los contextos para que un cliente autorizado los consuma; la aplicación de ese alcance fuera de este servicio corresponde a otra capa.

## Errores, auditoría y operación

- `GlobalExceptionHandler` transforma `UserNotFoundException` en `404 USER_NOT_SYNCED` y las excepciones de dominio en el código HTTP definido por cada excepción. Spring Security responde `401/403` para autenticación/autorización.
- `AUDIT_LOGGER` produce eventos estructurados. La sincronización registra `USER_SYNCED`; cada operación administrativa registra una línea con `event_type` igual a su acción, `audit_id`, `outcome`, actor, IP y objetivo.
- **Auditoría persistente (IAM-005).** `AdminAuditRecorder` envuelve cada operación administrativa de escritura y deja una fila en `admin_audit_log`, que se consulta con `GET /api/v1/admin/iam/audit` (permiso `iam:audit:read`):
  - *Operación local* (`recordLocal`): si sale bien, la fila se escribe en la misma transacción que el cambio; si falla, se escribe en una transacción independiente (`REQUIRES_NEW`).
  - *Operación en Keycloak* (`recordRemote`, para IAM-006 a IAM-008): primero confirma una fila `PENDING`, después llama a Keycloak y la completa como `SUCCESS` o `FAILURE`. Si no puede escribir la fila `PENDING`, no llama a Keycloak. Una fila que queda en `PENDING` significa resultado desconocido.
  - `AuditPayloadSanitizer` reemplaza por `[REDACTED]` cualquier clave del antes/después que contenga `password`, `secret`, `token`, `credential`, `apikey` o `privatekey`, en cualquier nivel.
  - La IP se resuelve con `ClientIpResolver`, con las mismas reglas de proxy que el log de autenticación.
  - *Exportaciones CSV (TBL-103.4).* `GET /admin/users/export` (`iam:users:export`) y `GET /admin/iam/audit/export` (`iam:audit:export`) reutilizan el caso de uso del listado, página a página (100 filas) y con el mismo orden, y escriben con `CsvWriter` (BOM, CRLF, comillas RFC 4180, apóstrofo inicial en celdas que parecen fórmulas) por `StreamingResponseBody`. Antes de enviar nada cuentan las filas con el listado: si superan `app.export.max-rows` (10000) responde `422`. Cada intento deja una fila `USERS_EXPORTED` / `AUDIT_EXPORTED` con `recordLocal` (objetivo `USER`, sin id, por no existir un tipo mejor): los filtros van en `before.filters`, las filas escritas en `after.rows` y, si falla o excede el tope, `FAILURE` con el motivo.
- `AuditLoggingListener` observa eventos de autenticación asociados con `/auth/me`, roles e IP. La ruta servlet normalmente incluye el context path `/api/v1`, mientras que el listener compara el path completo con `/auth/me`; esa comparación parece no coincidir con el URI real y debe confirmarse en ejecución.
- Cuando la conexión llega desde una dirección privada o loopback, la auditoría puede tomar IP de `X-Real-IP`, `Forwarded` o `X-Forwarded-For`. Estas cabeceras solo son fiables si el servicio está detrás de proxies confiables que las limpian y establecen.
- Actuator expone `health`, `info` y `metrics`; el detalle de salud se limita a usuarios autorizados.

## Cambios frente a la revisión anterior

1. Se eliminaron `UserSyncController`, `UserSyncRequest` y `WebhookSecretFilter`; ya no existe el endpoint HTTP `POST /auth/sync` ni el secreto `X-Webhook-Secret` para sincronizar Keycloak.
2. Se incorporaron el consumidor RabbitMQ, publisher de Keycloak, cola durable, DLQ, confirmaciones de publicación, reintentos e inbox de eventos deduplicados.
3. Los eventos sincronizan snapshots de rol además del perfil; se agregaron roles iniciales mediante Flyway V4.
4. Se implementó `PUT /admin/users/{userId}/academic-contexts`, la validación de su contexto según rol, y comprobaciones contra facultades/programas activos.
5. Apache Hop ahora cuenta con artefactos de sincronización del catálogo local usados por la API de contextos; `auth-service` solo consulta ese catálogo.

## Evidencia revisada

El diagrama C4 de componentes actualizado está en [auth-service-componentes.mmd](auth-service-componentes.mmd). Muestra el flujo de consulta y administración, además de la sincronización asíncrona desde Keycloak.

| Área | Archivos principales |
|---|---|
| Build y ejecución | `auth-service/pom.xml`, `auth-service/Dockerfile`, `auth-service/src/main/java/uatf/dss/authservice/AuthServiceApplication.java` |
| API, seguridad y configuración | `adapter/in/web/*Controller.java`, `SecurityConfig.java`, `JwtConverter.java`, `application*.yaml`, `OpenApiConfig.java` |
| Eventos | `adapter/in/messaging/KeycloakUserEventConsumer.java`, `RabbitMessagingConfiguration.java`, módulo `keycloak-webhook/src/main/java/uatf/keycloak/*` |
| Casos de uso | `GetAuthUserProfileService.java`, `SyncUserService.java`, `SetUserAcademicContextsService.java` |
| Dominio | `User.java`, `UserAcademicContext.java`, `AcademicScope.java`, `RoleType.java`, `AcademicContextValidator.java`, excepciones de dominio |
| Persistencia | `adapter/out/persistence/*`, `V1__init_schema.sql`–`V5__create_keycloak_event_inbox.sql` |
| Catálogo académico | `V3__create_academic_catalog.sql`, `auth-service/ops/database/provision-hop-academic-catalog.sql`, workflow y pipelines `etl-layer/apache-hop/projects/dss-uatf-etl` |
| Auditoría y contratos | `configuration/audit/*`, `logback-spring.xml`, `docs/keycloak/keycloak_specification.md` |

## Aspectos no verificados

- No se ejecutó la suite de pruebas ni el flujo integrado con RabbitMQ, Keycloak, PostgreSQL y Apache Hop.
- No se inspeccionaron secretos ni contenido de archivos `.env`.
- No se comprobó en un entorno activo el destino de mensajes rechazados, el reproceso de DLQ, la disponibilidad del catálogo ni la ruta exacta que observa el auditor HTTP.
- El código no demuestra alta disponibilidad de RabbitMQ ni un mecanismo para reparar automáticamente eventos de Keycloak que el publisher no alcance a publicar.
