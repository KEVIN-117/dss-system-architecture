# Keycloak

## Configuración del contenedor

El Compose raíz utiliza `KC_BOOTSTRAP_ADMIN_USERNAME` y `KC_BOOTSTRAP_ADMIN_PASSWORD` para el administrador inicial. La conexión JDBC se fija en el comando: PostgreSQL, `auth-service-db:5432/dss_identity`, esquema `keycloak`, con `KC_DB_USERNAME` y `KC_DB_PASSWORD`. El servicio escucha dentro del contenedor en 8080 y publica loopback host 8080; health/metrics se publica en loopback 9000.

`KEYCLOAK_BFF_CLIENT_SECRET` es secreto del cliente confidencial BFF. Se exige al interpolar Compose, se utiliza también al importar la configuración del realm y debe coincidir con el secreto provisionado en Keycloak. No es el secreto de sesión del BFF.

`KEYCLOAK_OLAP_CLIENT_SECRET` es el secreto del cliente confidencial `olap-service`. Ese cliente ya no es público ni admite login interactivo (standard flow desactivado): solo emite tokens `client_credentials` para su cuenta de servicio `service-account-olap-service`, que tiene el permiso `dss-permissions: context:read` para leer el alcance académico. El cliente agrega `uatf-auth-service` a `aud` con un audience mapper explícito. Se exige al interpolar Compose y se usa al importar el realm.

`KEYCLOAK_AUTH_SERVICE_CLIENT_SECRET` es el secreto del cliente confidencial `uatf-auth-service`. Solo admite `client_credentials` (sin standard flow, password ni implicit). Su cuenta de servicio `service-account-uatf-auth-service` tiene los roles mínimos de `realm-management` para que auth-service gestione identidad desde el admin-portal mediante la Admin REST API (épica IAM, #290):

| Rol `realm-management` | Para qué |
|---|---|
| `view-users`, `query-users`, `manage-users` | Listar, crear, actualizar y desactivar usuarios; asignar roles; enviar correos de acción requerida |
| `view-clients`, `query-clients`, `manage-clients` | Listar y registrar clientes; crear roles de cliente (permisos de `dss-permissions`); rotar secretos |
| `view-realm`, `manage-realm` | Listar y crear roles del realm y editar sus compuestos. Keycloak exige `manage-realm` para escribir roles del realm |
| `query-groups` | Resolver grupos en búsquedas de usuarios |

No se otorgan `realm-admin`, `manage-authorization`, `manage-identity-providers` ni `manage-events`. `RealmAuthServiceAdminAccessTest` (módulo `keycloak-webhook`) verifica este conjunto exacto. El secreto se exige al interpolar Compose y se usa al importar el realm.

**Realms ya importados:** `--import-realm` no sobrescribe un realm existente. Los cambios de modelo viven en los scripts idempotentes de `infra/keycloak/migrations/` (`iam-002` crea el catálogo y da `context:read` a `service-account-olap-service`; `iam-019` retira los roles antiguos; `iam-020` agrega los permisos de acceso a aplicaciones `portal:*`; `iam-021` crea los permisos de exportación CSV `iam:users:export`, `iam:audit:export` y `prediction:export`, sin asignarlos; `iam-022` los asigna a los roles del sistema: `iam:users:export` e `iam:audit:export` a SUPERADMIN y `prediction:export` a RECTOR, DECANO y DIRECTOR, y falla si `iam-021` no se aplicó; los roles propios los reciben desde el admin-portal; `iam-023` crea el cliente de cuenta de servicio `dw-control-olap-refresh` con el que dw-control-service refresca la caché de olap-service: audiencia `olap-service` y solo el permiso `olap:user`; su secreto lo genera Keycloak y se lee en la consola: Clients → dw-control-olap-refresh → Credentials; `iam-024` crea `reports:export` y lo asigna a RECTOR, DECANO y DIRECTOR; `iam-025` crea `prediction:results:read` (ver el riesgo de cada estudiante) y lo asigna a esos mismos tres roles), y la imagen los aplica sola al arrancar (ver [Migraciones automáticas](#migraciones-automáticas)). Siguen siendo manuales los pasos de IAM-001 de abajo: volver confidencial `olap-service` con service account y el secreto anterior, y desactivar su standard flow.

### Migraciones automáticas

La imagen `dss-keycloak` trae los scripts en `/opt/keycloak/migrations` y su entrypoint (`infra/keycloak/bin/dss-entrypoint.sh`) arranca `kc.sh` con los mismos argumentos. En `start` o `start-dev`, lanza en segundo plano `dss-migrate.sh`, que:

1. Espera a que Keycloak responda (`$KC_SERVER/realms/master`) e inicia sesión con `KC_BOOTSTRAP_ADMIN_*`.
2. Recorre los scripts por nombre (`sort -V`) y ejecuta los **nuevos o modificados**. Cada script aplicado queda registrado en un atributo del realm, `dssMigration.<script>` = sha256 de su contenido. Un script que ya está registrado con el mismo contenido no se repite, para no deshacer en cada reinicio lo que se editó después desde el admin-portal. Editar un script existente (como hizo LM-005 con `iam-002`) hace que se vuelva a aplicar una vez.
3. Si un script falla, se detiene, no lo registra y lo reintenta en el siguiente arranque. Keycloak sigue en marcha; el error queda en el log con el prefijo `[dss-migrate] ERROR`.

En un realm recién importado los scripts no cambian nada (el export ya tiene el estado final), pero quedan registrados.

| Variable | Valor | Efecto |
|---|---|---|
| `DSS_KEYCLOAK_MIGRATIONS` | `apply` (default) | Aplica y registra |
| | `dry-run` | Ejecuta los pendientes con `DRY_RUN=1`; no cambia ni registra nada |
| | `off` | No hace nada |
| `DSS_KEYCLOAK_MIGRATIONS_BASELINE` | ids o prefijos, p. ej. `iam-002 iam-020` | Los registra como aplicados **sin ejecutarlos**, si aún no tienen registro. Para un entorno donde ya se aplicaron a mano |
| `DSS_KEYCLOAK_MIGRATIONS_TIMEOUT` | segundos (default `300`) | Espera máxima a que Keycloak responda |

**Primer despliegue en un entorno existente:** sin registro previo, el runner ejecuta todos los scripts. Son idempotentes, pero `iam-002` vuelve a añadir los compuestos de los roles del sistema. Si desde el admin-portal se quitaron permisos a esos roles, define antes `DSS_KEYCLOAK_MIGRATIONS_BASELINE` con los scripts que ya se aplicaron a mano, o arranca una vez con `DSS_KEYCLOAK_MIGRATIONS=dry-run` para revisar qué haría.

**Script nuevo:** se añade a `infra/keycloak/migrations/` con un nombre que lo ordene después de los existentes (`iam-0NN-descripcion.sh`). Debe ser idempotente y soportar `DRY_RUN=1`, y leer `KC_SERVER`, `KC_ADMIN`, `KC_ADMIN_PASSWORD` y `KCADM` como los actuales. Se aplica en el siguiente despliegue de la imagen.

Ver el estado: `kcadm.sh get realms/uatf-dss-realm` y buscar `dssMigration.` en `attributes`; el log de cada arranque resume lo aplicado (`docker logs <keycloak> | grep dss-migrate`).

Para `uatf-auth-service` (IAM-001), con `kcadm.sh` dentro del contenedor:

```sh
kcadm.sh config credentials --server http://localhost:8080 --realm master --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD"
CID=$(kcadm.sh get clients -r uatf-dss-realm -q clientId=uatf-auth-service --fields id --format csv --noquotes)
# Fijar el secreto al valor de KEYCLOAK_AUTH_SERVICE_CLIENT_SECRET (sustituye al '**********' importado antes)
kcadm.sh update clients/$CID -r uatf-dss-realm -s "secret=$KEYCLOAK_AUTH_SERVICE_CLIENT_SECRET"
kcadm.sh add-roles -r uatf-dss-realm --uusername service-account-uatf-auth-service --cclientid realm-management   --rolename manage-clients --rolename manage-realm --rolename manage-users   --rolename query-clients --rolename query-groups --rolename query-users   --rolename view-clients --rolename view-realm --rolename view-users
```

Comprobación: un `client_credentials` con `uatf-auth-service` debe devolver un token cuyo `resource_access.realm-management.roles` contenga exactamente esos nueve roles.

## Catálogo de permisos (`dss-permissions`)

Desde IAM-002 (decisiones D1 y D4 de `docs/auth/rbac-iam-admin-proposal.md`), el realm tiene un modelo de permisos funcionales:

- **Permiso:** un rol del cliente bearer-only `dss-permissions`. Se nombra `recurso:acción` (por ejemplo `analytics:faculty`, `dw:closure:manage`, `iam:users:write`) y lleva una descripción. El cliente no tiene secreto, flujos ni cuenta de servicio, y solo sirve de contenedor.
- **Rol del realm:** agrupa permisos como compuestos. Llegan al token en `resource_access.dss-permissions.roles` (y `dss-permissions` aparece en `aud`).

| Rol | Permisos |
|---|---|
| DIRECTOR | `portal:director`, `analytics:read`, `analytics:career`, `prediction:forecast:read` |
| DECANO | `portal:decano` + los de analítica de DIRECTOR + `analytics:faculty`, `pipelines:read` |
| RECTOR | `portal:rector` + los de analítica de DECANO + `analytics:global`, `connectors:read` |
| SUPERADMIN | `portal:admin`, `connectors:read`, `connectors:write`, `pipelines:read`, `pipelines:execute`, `prediction:train`, `prediction:forecast:read`, `iam:users:read`, `iam:users:write`, `iam:users:credentials`, `iam:roles:read`, `iam:roles:write`, `iam:clients:read`, `iam:clients:write`, `iam:audit:read`, `dw:etl-monitor:read`, `dw:etl:execute`, `dw:etl-schedule:manage` (Load Manager, LM-005) |

- **Permisos que se asignan por usuario:** `olap:admin`, `olap:user`, `dw:closure:read`, `dw:closure:manage` y `prediction:publish` (IAM-013: iniciar el scoring poblacional). Ningún rol los incluye.
- **Load Manager (LM-005):** `dw:etl-monitor:read`, `dw:etl:execute`, `dw:etl-schedule:manage` vienen en SUPERADMIN. A otros usuarios se asignan por separado: lectura y monitoreo, lanzar y detener cargas, y administrar programaciones. `iam-002-permission-catalog.sh` aplica estos cambios a un realm ya importado; se vuelve a ejecutar sin efectos duplicados.
- **Contraseñas temporales (IAM-027):** `iam:users:credentials` viene en SUPERADMIN y permite generar una contraseña temporal para otro usuario desde el admin-portal. `iam-002-permission-catalog.sh` lo agrega a un realm ya importado y se lo da a SUPERADMIN; el script no tiene `DRY_RUN`, así que aplica los cambios al ejecutarse.
- **Permiso de servicio:** `context:read`, que tiene `service-account-olap-service`.
- **Permisos de acceso a aplicaciones (IAM-020):** `portal:admin`, `portal:rector`, `portal:decano` y `portal:director`. Asignar un rol a una aplicación es que el rol contenga su `portal:*`; cada rol abre **una sola** aplicación, así que el permiso de portal no se hereda (RECTOR no incluye `portal:decano`). La landing, los dashboards y el admin-portal los exigen para entrar (IAM-024): sin su `portal:*`, un usuario no abre esa aplicación.

**Aplicaciones en un realm ya importado (IAM-020):**

```sh
docker exec -i -e DRY_RUN=1 uatf-keycloak bash -s < infra/keycloak/migrations/iam-020-portal-permissions.sh   # revisar
docker exec -i uatf-keycloak bash -s < infra/keycloak/migrations/iam-020-portal-permissions.sh
```

El script es aditivo e idempotente:
1. Crea los cuatro `portal:*` y da a cada rol del sistema el suyo.
2. Traduce el atributo `portal` (`admin`, `rector`, `decano` o `director`) de los roles creados desde el admin-portal.
3. Un rol que ya abre una aplicación no recibe otra; el conflicto se informa con `AVISO`. Al final lista los roles propios que siguen sin aplicación; a esos se les asigna su app en admin-portal → Roles → Aplicación.

**Roles antiguos retirados (IAM-019):** los roles de cliente `uatf-auth-service:{SUPERADMIN,RECTOR,DECANO,DIRECTOR,CONTEXT_READER}`, `olap-service:{OLAP_ADMIN,OLAP_USER}` y `dw-control-service:{DW_CLOSURE_READ,DW_CLOSURE_MANAGE,DW_ETL_MONITOR_READ}` ya no existen. Todos los servicios leen solo `dss-permissions` y los roles del realm. Los clientes siguen existiendo. Como esos roles añadían el `aud` de su cliente («audience resolve»), las audiencias ahora son explícitas: `dss-bff` incluye `uatf-auth-service`, `olap-service` y `dw-control-service`, y `olap-service` incluye `uatf-auth-service`.

En un realm ya importado, ejecutar después de `iam-002`:

```sh
docker exec -i -e DRY_RUN=1 uatf-keycloak bash -s < infra/keycloak/migrations/iam-019-retire-legacy-roles.sh   # revisar
docker exec -i uatf-keycloak bash -s < infra/keycloak/migrations/iam-019-retire-legacy-roles.sh
```

El script es idempotente: agrega las audiencias que falten, da a cada usuario, cuenta de servicio o rol del realm que tenía un rol antiguo su equivalente (`OLAP_ADMIN` → `olap:admin`, `DW_CLOSURE_READ` → `dw:closure:read`, `CONTEXT_READER` → `context:read`, `uatf-auth-service:RECTOR` → rol del realm `RECTOR`…) y después borra los roles antiguos. Los tokens ya emitidos con esos roles dejan de dar acceso en cuanto se despliegan los servicios; los usuarios recuperan el acceso al renovar la sesión.

**Cambios de D4:**
- SUPERADMIN ya no incluye `olap-service:OLAP_ADMIN`. Desde IAM-012 la administración de Saiku se concede con el permiso `olap:admin`.
- Se eliminó el cliente público `uatf-dss-spa`, que no se usaba.
- `dss-bff` agrega `uatf-auth-service` a `aud` con un audience mapper explícito.

`RealmPermissionCatalogTest` (módulo `keycloak-webhook`) verifica este modelo, que cada rol del sistema abra exactamente una aplicación y que los scripts `iam-002` e `iam-020` declaren el mismo catálogo que el export.

**Realms ya importados:** la imagen aplica los scripts al arrancar ([Migraciones automáticas](#migraciones-automáticas)). Para ejecutarlos a mano en un contenedor que ya está en marcha (todos soportan `DRY_RUN=1`):

```sh
docker exec -i -e DRY_RUN=1 uatf-keycloak bash -s < infra/keycloak/migrations/iam-002-permission-catalog.sh   # revisar
docker exec -i uatf-keycloak bash -s < infra/keycloak/migrations/iam-002-permission-catalog.sh
```

Una ejecución manual no queda registrada: el siguiente arranque la repetirá, salvo que el script figure en `DSS_KEYCLOAK_MIGRATIONS_BASELINE`. Usa las credenciales `KC_BOOTSTRAP_ADMIN_*` del contenedor. Para otro servidor, definir `KC_SERVER`, `KC_ADMIN` y `KC_ADMIN_PASSWORD`. Eliminar `uatf-dss-spa` no se puede deshacer. Los usuarios necesitan volver a iniciar sesión para recibir tokens con los permisos.

## Provider de eventos

El provider usa `RABBITMQ_HOST`, `RABBITMQ_PORT`, `RABBITMQ_USERNAME`, `RABBITMQ_PASSWORD` y `RABBITMQ_VHOST`. Compose inyecta las credenciales desde `RABBITMQ_DEFAULT_USER/PASS`; dentro de Docker usa `rabbitmq:5672` y vhost `/`. La publicación no usa una URL HTTP al auth-service: RabbitMQ desacopla temporalmente la disponibilidad de ambos servicios.

## Por ambiente

- **Dev:** `start-dev`, realm importado, puerto host limitado a loopback. Issuer accesible para auth-service por `http://keycloak:8080/realms/<realm>`.
- **Prueba/integración:** realm y provider de prueba con broker de fixture; URLs accesibles en la red de prueba.
- **Producción:** no usar `start-dev`; configurar proxy/hostname/TLS, bootstrap y DB con secretos administrados, broker privado y credenciales restringidas. El Compose actual está orientado a desarrollo y no es una plantilla de despliegue productivo completa.

Las variables `KC_DB`, `KC_DB_URL`, `KC_DB_SCHEMA`, y pool aparecen en `.env.example`, pero el Compose actual fija motor, URL y schema mediante argumentos; no asumir que cambiarlas en `.env` cambia el comando actual.
