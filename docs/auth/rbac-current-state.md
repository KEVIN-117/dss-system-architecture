# Roles y permisos en el DSS: cómo funcionan

> Estado final de la épica IAM (#290), tras IAM-019 (2026-11-21). Rutas relativas a la raíz del repositorio.
> El diagnóstico previo, con los problemas que motivaron la épica, queda en el historial de git de este archivo
> y en las decisiones D1–D4 de [rbac-iam-admin-proposal.md](rbac-iam-admin-proposal.md).

## Resumen

- **Keycloak** (realm `uatf-dss-realm`) sigue siendo la fuente de verdad de usuarios, roles, permisos y clientes, pero **ya no hace falta abrir su consola**: todo se administra desde el admin-portal.
- **Permiso** = rol del cliente catálogo `dss-permissions`, nombrado `recurso:acción`. **Rol** = rol del realm que agrupa permisos; la entrada a una aplicación es el permiso `portal:*` que agrupa, no el rol. **Usuario** = recibe roles y, para excepciones, permisos sueltos.
- **auth-service** administra Keycloak con la Admin REST API (cuenta de servicio `uatf-auth-service`), guarda el contexto académico y la auditoría (`admin_audit_log`).
- **Todos los servicios** (BFF, auth-service, olap-service, dw-control-service, prediction-service) autorizan con los permisos de `resource_access.dss-permissions.roles`. Los roles de cliente antiguos y los flags de convivencia se retiraron en IAM-019.

```mermaid
flowchart LR
  Admin((Administrador)) --> AP[admin-portal]
  AP -- "/api/admin/iam/**" --> BFF[BFF Next.js<br/>cookie dss_session]
  BFF -- "Bearer del usuario<br/>iam:* comprobado" --> AS[auth-service<br/>contextos + admin_audit_log]
  AS -- "Admin REST API<br/>(client_credentials)" --> KC[Keycloak<br/>uatf-dss-realm]
  KC -- "eventos admin (SPI uatf-webhook)" --> MQ[(RabbitMQ<br/>keycloak.user.events)]
  MQ --> AS
  BFF -- "OIDC code+PKCE (dss-bff)" --> KC
  BFF --> OLAP[olap-service] & DW[dw-control-service] & PRED[prediction-service]
  OLAP -- "context:read (client_credentials)" --> AS
  PRED -- "/auth/me" --> AS
```

---

## 1. Keycloak

- Versión **26.7.4**, realm **`uatf-dss-realm`**. Export: `infra/keycloak/realm/uatf-dss-realm-realm.json`.
- `--import-realm` no sobrescribe un realm existente. Los cambios de modelo se llevan a un entorno ya importado con los scripts idempotentes de `infra/keycloak/migrations/` (`iam-002-permission-catalog.sh`, `iam-019-retire-legacy-roles.sh`, `iam-020-portal-permissions.sh`, `iam-021-export-permissions.sh`, `iam-022-export-permission-roles.sh`, `iam-023-olap-refresh-client.sh`, `iam-024-reports-export-permission.sh`, `iam-025-prediction-results-permission.sh`). La imagen `dss-keycloak` los aplica al arrancar, una vez por versión de cada script, y lo registra en atributos `dssMigration.*` del realm; ver «Migraciones automáticas» en `docs/envs/keycloak.md`.
- `keycloak-webhook/src/test/java/uatf/keycloak/RealmPermissionCatalogTest.java` verifica el modelo del export y que los scripts coincidan con él.

### 1.1 Catálogo de permisos (`dss-permissions`, bearer-only)

| Recurso | Permisos | Quién lo comprueba |
|---|---|---|
| Analítica | `analytics:read`, `analytics:global`, `analytics:faculty`, `analytics:career` | BFF (alcance OLAP/GraphQL), prediction-service |
| Datos | `pipelines:read`, `pipelines:execute`, `connectors:read`, `connectors:write` | BFF |
| Predicción | `prediction:train`, `prediction:publish`, `prediction:forecast:read` (PRED-106: leer pronósticos de postulaciones y matrícula), `prediction:results:read` (EXP-011: ver el riesgo de cada estudiante; ver §1.2) | prediction-service, BFF, portal del rector |
| Reportes (EXP-005) | `reports:export` | Portales académicos y olap-workspace: solo muestra los botones de exportación (ver §1.2) |
| OLAP | `olap:admin`, `olap:user` | olap-service, BFF (`/rest/saiku/admin/**`) |
| Data Warehouse | `dw:closure:read`, `dw:closure:manage`, `dw:etl-monitor:read`, `dw:etl:execute`, `dw:etl-schedule:manage` | dw-control-service, BFF |
| IAM | `iam:users:read`, `iam:users:write`, `iam:users:credentials`, `iam:roles:read`, `iam:roles:write`, `iam:clients:read`, `iam:clients:write`, `iam:audit:read`, `iam:users:export`, `iam:audit:export` (exportación CSV; `iam-021` los crea e `iam-022` los asigna: ver §1.2) | auth-service, BFF, admin-portal |
| Servicio | `context:read` | auth-service (endpoint interno) |
| Aplicaciones (IAM-020) | `portal:admin`, `portal:rector`, `portal:decano`, `portal:director` | Llegan al token; la landing, los dashboards y el admin-portal los exigen desde IAM-024 |

Un permiso nuevo se crea desde el admin-portal (**Permisos**) y llega al token sin desplegar nada; solo tiene efecto cuando un servicio lo exige.

### 1.2 Roles del realm

| Rol | Aplicación (`portal:*`) | Permisos (compuestos) |
|---|---|---|
| `DIRECTOR` | director | `portal:director`, `analytics:read`, `analytics:career`, `prediction:forecast:read`, `prediction:export`, `reports:export`, `prediction:results:read` |
| `DECANO` | decano | `portal:decano` + analítica de DIRECTOR + `analytics:faculty`, `pipelines:read`, `prediction:forecast:read`, `prediction:export`, `reports:export`, `prediction:results:read` |
| `RECTOR` | rector | `portal:rector` + analítica de DECANO + `analytics:global`, `connectors:read`, `prediction:forecast:read`, `prediction:export`, `reports:export`, `prediction:results:read` |
| `SUPERADMIN` | admin | `portal:admin`, `iam:*`, `connectors:*`, `pipelines:*`, `prediction:train`, `prediction:forecast:read`, `dw:etl-monitor:read`, `dw:etl:execute`, `dw:etl-schedule:manage`, `iam:users:export`, `iam:audit:export` |

- **Exportación CSV (#560, `iam-022`):** `iam:users:export` e `iam:audit:export` son de SUPERADMIN (el único rol con `iam:users:read` e `iam:audit:read`); `prediction:export` es de RECTOR, DECANO y DIRECTOR (todos tienen `prediction:forecast:read`; prediction-service sigue autorizando cada exportación contra el alcance académico del programa y audita cada intento). Los roles propios no reciben ninguno: un administrador los concede desde el admin-portal. Revisa por entorno los topes `APP_EXPORT_MAX_ROWS` (auth-service) y `PREDICTION_EXPORT_MAX_ROWS` (prediction-service), 10000 por defecto.
- **Exportación de reportes y OLAP (EXP-005, `iam-024`):** `reports:export` controla los botones «Exportar CSV», «Exportar Excel» y «CSV» de los reportes académicos y del workspace OLAP (en los portales y en `olap-workspace`), incluido el detalle de celda. `iam-024` lo crea y lo asigna a RECTOR, DECANO y DIRECTOR; ningún otro rol ni usuario lo recibe. Es un control de interfaz: los datos ya están en el navegador y el acceso a las vistas sigue siendo `analytics:read` más el alcance académico. Quien tenga `olap:admin` o `analytics:read` por otra vía (roles propios, asignación directa) deja de ver esos botones hasta que un administrador le conceda `reports:export` desde el admin-portal. Una sesión abierta lo recibe al renovar su token.
- **Riesgo por estudiante (EXP-011, `iam-025`):** ver el riesgo de un estudiante exige `prediction:results:read`, además de `analytics:read` y el alcance académico, en la lista de resultados (`GET /v1/prediction-publications`), su exportación (que sigue exigiendo `prediction:export`), el lote (`GET /v1/prediction-batches/{id}`) y la predicción individual (`POST /v1/predictions`). `iam-025` lo crea y lo asigna a RECTOR, DECANO y DIRECTOR; ningún otro rol ni usuario lo recibe. Sin alcance global (decano y director) la respuesta trae solo estudiante, carrera y nivel de riesgo (en la predicción individual, probabilidad, valor previsto e intervalo van en `null`) y ordenar por probabilidad responde 422; el rector recibe lo mismo que antes. Los pronósticos por programa (`prediction:forecast:read`) no cambian. Los roles propios que hoy leen resultados pierden el acceso hasta que un administrador les conceda el permiso desde el admin-portal. Una sesión abierta lo recibe al renovar su token (unos 5 minutos).
- SUPERADMIN no tiene permisos académicos ni `olap:admin` (D4): administrar la plataforma no da acceso a los datos. Desde LM-005 sí opera el Load Manager: lanza, detiene y programa cargas ETL. Esos permisos no dan acceso a los datos del DW.
- `olap:*`, `dw:*` y `prediction:publish` se asignan por usuario o en roles creados desde el portal.
- **Aplicación del rol (IAM-020/021):** cada rol abre una sola aplicación, la de su permiso `portal:*`; ese permiso no se hereda entre RECTOR, DECANO y DIRECTOR. auth-service lo garantiza: la aplicación es obligatoria al crear un rol, cambiarla reemplaza su `portal:*`, la matriz no la cambia (los `portal:*` se conservan aunque falten en la lista y agregar otro da 400), los roles del sistema conservan la suya y los `portal:*` no se crean ni se borran a mano. El atributo libre `portal` ya no se usa (se elimina al editar el rol). La entrada a cada app se decide por esos `portal:*` del token (IAM-024, §4); los roles solo los agrupan.
- Roles, permisos y la matriz rol × permiso se editan en el admin-portal (**Roles**, **Permisos**, **Matriz de acceso**). Los roles del sistema (los cuatro de arriba) y los permisos `iam:*`, `context:read` y `portal:*` no se pueden borrar, y SUPERADMIN siempre conserva `iam:*`.

### 1.3 Clientes

| clientId | Tipo | Notas |
|---|---|---|
| `dss-bff` | confidencial, code + PKCE | Login de los portales. Audience mappers explícitos para `uatf-auth-service`, `olap-service` y `dw-control-service` |
| `uatf-auth-service` | confidencial, solo `client_credentials` | Su cuenta de servicio tiene los nueve roles mínimos de `realm-management` (sin `realm-admin`); secreto en `KEYCLOAK_AUTH_SERVICE_CLIENT_SECRET` |
| `olap-service` | confidencial, solo `client_credentials` | Cuenta de servicio con `context:read` y audience mapper de `uatf-auth-service` |
| `dw-control-service` | bearer-only | Solo valida tokens |
| `dss-permissions` | bearer-only | Contenedor del catálogo; sin secreto, flujos ni cuenta de servicio |

Los clientes del sistema son de solo lectura en el admin-portal (**Aplicaciones**), salvo nombre, descripción y URIs de `dss-bff`. Las aplicaciones nuevas se registran allí; su secreto se muestra una sola vez. `uatf-dss-spa` se eliminó (D4).

**Roles de cliente retirados (IAM-019):** `uatf-auth-service:{SUPERADMIN,RECTOR,DECANO,DIRECTOR,CONTEXT_READER}`, `olap-service:{OLAP_ADMIN,OLAP_USER}` y `dw-control-service:{DW_CLOSURE_READ,DW_CLOSURE_MANAGE,DW_ETL_MONITOR_READ}`. Como antes llevaban el `aud` de su cliente («audience resolve»), las audiencias pasaron a mappers explícitos.

### 1.4 Cómo llegan al JWT

- `realm_access.roles`: roles del realm (solo los cuatro roles del sistema se reconocen como roles DSS; no deciden la entrada a las aplicaciones).
- `resource_access.dss-permissions.roles`: permisos (deciden a qué aplicación se entra, con `portal:*`, y qué se puede hacer).
- El contexto académico (facultad/carrera) **no** va en el token: auth-service lo devuelve en `/auth/me` (D2).
- No se usan grupos, Authorization Services ni FGAP (D3).

### 1.5 keycloak-webhook (SPI `uatf-webhook`)

Publica en `keycloak.user.events` (con DLX/DLQ y confirmación del broker) altas, cambios, bajas, cambios de grupos y de roles, con los **roles efectivos** del usuario (`schemaVersion` 2). auth-service hace borrado lógico y ofrece una resincronización completa (`POST /admin/iam/users/resync`). Ver el Flujo B de `auth-service/docs/auth-service-funcionamiento.md`.

---

## 2. auth-service

- **Validación del JWT** (`configuration/JwtConverter.java`): `resource_access.dss-permissions.roles` → autoridades sin prefijo (`iam:users:write`); `realm_access.roles` → `ROLE_<rol>`. Los roles de otros clientes se ignoran.
- **Endpoints de administración** (`/api/v1/admin/iam/**`, contrato `docs/auth/contracts/auth-service-v1.yaml`), cada uno con su `iam:*` en `@PreAuthorize`:

| Recurso | Operaciones | Permiso |
|---|---|---|
| Usuarios | crear e invitar, activar/desactivar, correos de acción, roles y permisos directos y efectivos, resync; generar contraseña temporal (se muestra una sola vez, cierra las sesiones abiertas del usuario y lo obliga a cambiarla; 409 si es uno mismo, un usuario deshabilitado o un SUPERADMIN; acción de auditoría `USER_TEMPORARY_PASSWORD_SET`) | `iam:users:read` / `iam:users:write`; contraseña temporal: `iam:users:credentials` |
| Roles y permisos | CRUD de roles (cada uno con su aplicación, `portal`, obligatoria) y permisos, matriz, reemplazo de permisos de un rol | `iam:roles:read` / `iam:roles:write` |
| Aplicaciones | listar, registrar, editar, rotar secreto | `iam:clients:read` / `iam:clients:write` |
| Auditoría | consulta paginada y filtrable | `iam:audit:read` |

- **Reglas de negocio**: no se puede borrar lo que está en uso sin `force`, ni lo del sistema; SUPERADMIN conserva `iam:*`; no se puede dejar la plataforma sin un SUPERADMIN habilitado ni desactivarse a uno mismo.
- **Contexto académico**: `user_academic_contexts`, sin límite de uno por usuario (D2: un decano interino puede tener dos facultades). La regla depende de los **permisos efectivos** del usuario (roles compuestos de `dss-permissions`, leídos de Keycloak), no del nombre del rol: `analytics:global` no lleva contextos, `analytics:faculty` lleva de 1 a 20 facultades, `analytics:career` de 1 a 20 carreras (con su facultad) y sin ninguno no lleva contexto (el primero que coincida gana; es el `AcademicScope` que también expone `GET /admin/users`). `GET /internal/users/{id}/academic-contexts` exige `context:read` **y** que `azp` esté en `AUTH_CONTEXT_READER_CLIENTS`.
- **Auditoría**: tabla `admin_audit_log` (V7) con actor, acción, objetivo, antes/después saneados (`[REDACTED]` para secretos) y resultado (`PENDING`/`SUCCESS`/`FAILURE`).

---

## 3. Otros backends

| Servicio | Qué lee | Cómo autoriza |
|---|---|---|
| olap-service (Saiku) | `dss-permissions` (`olap:admin` → `ROLE_ADMIN`, `olap:user` → `ROLE_USER`); roles del realm como `ROLE_<rol>` para Mondrian | `/rest/saiku/admin/**`, estadísticas y datasources exigen `ROLE_ADMIN`; un rol del realm llamado `ADMIN` no lo concede |
| dw-control-service | `dss-permissions` (`dw:*`) | Cada ruta exige su `dw:*`; cualquier otro rol se ignora |
| prediction-service | `dss-permissions` y el contexto de `/auth/me` | `analytics:read` + alcance para consultar, `prediction:publish` para el scoring poblacional, `prediction:train` para entrenar y gestionar datasets |
| etl-service (Go) | — | No expone API autenticada |

El filtro por facultad/carrera de OLAP se aplica en el BFF; el backstop en Saiku está descrito en `docs/olap/academic-scope-backstop-design.md`.

---

## 4. Frontend y BFF (`dss-monorepo`)

- **Sesión**: OIDC Authorization Code + PKCE con `dss-bff` (`libs/connectors/auth-connector`), tokens cifrados en la cookie HttpOnly `dss_session`.
- **Lectura del token** (`jwt-verifier.ts`): roles DSS solo desde `realm_access.roles` (los roles desconocidos se descartan); permisos solo desde `dss-permissions`.
- **Autorización en el BFF** (`apps/bff/src/app/api/_lib/auth-guard.ts`): `requirePermissions` con los permisos del token. Las rutas de administración, DW, OLAP admin, IAM y predicción exigen su permiso; la analítica exige `analytics:read` y aplica el alcance académico.
- **IAM en el BFF**: `/api/admin/iam/[...path]` reenvía a auth-service según la tabla `iam-operations.ts`, que fija método, ruta, validación del cuerpo y permiso de cada operación (IAM-015).
- **Admin-portal**: cada sección se abre con su permiso (`ADMIN_PERMISSIONS` en `AdminPortalLayout.tsx`): Usuarios (`iam:users:read`), Roles/Permisos/Matriz (`iam:roles:read`), Aplicaciones (`iam:clients:read`), Auditoría (`iam:audit:read`), Cierres (`dw:closure:*`), Ejecuciones ETL (`dw:etl-monitor:read`), OLAP (`olap:admin`) y ML (`prediction:train`). La guía de uso está en `apps/docs-portal/src/content/guia-portal-administracion.mdx`.
- **Entrada a cada app (IAM-024)**: se decide por los permisos `portal:*` del token (`portal:admin`, `portal:rector`, `portal:decano`, `portal:director`), no por el rol más alto ni por `RoleGuard`. El admin-portal exige `portal:admin` además del permiso de cada página; cada dashboard exige su propio `portal:*` con `<Can permission="portal:…">`. La jerarquía RECTOR → DECANO → DIRECTOR ya no abre dashboards: un rol entra solo a las apps cuyo `portal:*` tiene. Un usuario con `LECTOR_ADMIN` (`portal:admin` + `iam:*:read`) entra al admin-portal en solo lectura y ve "no autorizado" en cualquier dashboard.
- **Propagación de cambios de permisos**: el access token dura 5 min (`accessTokenLifespan`) y el BFF lo renueva con el refresh token, que Keycloak resuelve con los roles vigentes. La UI vuelve a leer `/api/auth/me` al volver a la pestaña o a la ventana (máximo una vez por minuto) y tras cada latido de actividad. El botón **Actualizar permisos** (menú de la cuenta, junto a "Cerrar sesión") fuerza la renovación con `POST /api/auth/refresh?force=1` (el BFF la ignora si el token se renovó hace menos de 10 s) y vuelve a leer la sesión. Un permiso nuevo llega en pocos minutos o al instante con el botón; quitar uno puede tardar hasta 5 min (el access token ya emitido sigue siendo válido). Para cortar el acceso de inmediato hay que cerrar las sesiones del usuario (p. ej. al generar una contraseña temporal).
- **Landing**: `TrafficRouter` calcula las apps con `appsForPermissions` (`@dss-monorepo/auth-models`). Con ninguna muestra "no autorizado"; con una redirige; con dos o más muestra un selector (`AppSelector`) con una tarjeta por app. Un `returnTo` solo se respeta si pertenece a una de esas apps.
- **Dashboards**: los datos los protege el BFF; la pantalla de entrada solo es presentación.

---

## 5. Qué queda fijo en el código

1. `DSSRole` (los cuatro roles de portal) y su jerarquía (`libs/shared/rbac-server/src/permissions.ts`), y el enum `RoleType` de auth-service, que solo lista los roles del sistema (no borrables) y ya no decide las reglas de contexto académico (esas salen de los permisos `analytics:*`). Un rol se crea en **Roles** con su **Aplicación** y no necesita código; una aplicación nueva sí lo necesita (`DSS_APPS`, su `portal:*` y la propia app).
2. Qué permiso exige cada endpoint: está en el código de cada servicio (y en `iam-operations.ts` para IAM), como corresponde. Lo que cambia sin desplegar es **quién** tiene cada permiso.
3. Las apps controlan el acceso a las pantallas en el navegador; los datos los protege siempre el BFF y cada servicio.
