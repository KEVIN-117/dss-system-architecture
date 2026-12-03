# DW Control Service — Keycloak Resource Server

`dw-control-service` validates Keycloak access tokens locally as an OAuth 2.0 resource server. It
does not call `auth-service` or Keycloak for each request. Signature, issuer, timestamps, and the
service audience are validated from Keycloak's JWK Set.

| Environment variable | Example | Purpose |
| --- | --- | --- |
| `KEYCLOAK_ISSUER_URI` | `http://localhost:8080/realms/uatf-dss-realm` | Must match the token `iss` claim. |
| `KEYCLOAK_JWK_SET_URI` | `http://keycloak:8080/realms/uatf-dss-realm/protocol/openid-connect/certs` | Signing keys used to validate JWT signatures. |
| `KEYCLOAK_DW_CONTROL_AUDIENCE` | `dw-control-service` | Required member of the token `aud` claim. |
| `KEYCLOAK_PERMISSIONS_CLIENT_ID` | `dss-permissions` | Catalog client whose roles are the API permissions (`dw:*`, IAM-011). |
| `DW_CONTROL_DB_URL` | `jdbc:postgresql://postgres-dw:5432/dss_dw` | PostgreSQL connection URL for the DW control schema. |
| `DW_CONTROL_DB_USERNAME` | `dw_control_runtime` | Dedicated LOGIN account; grant membership in `dw_control_service` only. Do not use `dw_owner`, `dw_control_operator`, or a migration account. |
| `DW_CONTROL_DB_PASSWORD` | Managed secret | Password for the dedicated runtime login. |
| `DW_CONTROL_PORT` | `8090` | HTTP port used by the service and image health check. |
| `DW_CONTROL_PROFILE` | `dev` or `prod` | Selects environment-specific settings; defaults to `prod`. |
| `DW_CONTROL_OPENAPI_ENABLED` | `true` in dev, `false` in prod | Controls OpenAPI JSON and Swagger UI exposure. |
| `LOG_STRUCTURED_FORMAT` | `ecs` | Structured JSON format emitted to stdout. |
| `APP_PAGINATION_MAX_PAGE_SIZE` | `500` | Largest `size` the listings accept (closures, closure events, ETL executions and launches, LM-009). A larger `size`, `size < 1`, `page < 0` or a non-numeric value answers `400 BAD_REQUEST`. Keep it equal to the BFF `maxSize` and the portal `MAX_PAGE_SIZE`. |

The issuer and JWK Set URI may use different hostnames: the issuer must match the externally minted
token, while the JWK endpoint must be reachable from the service runtime. The example values are
for local development; production values must use the deployment's trusted Keycloak issuer and
private network endpoint.

The realm import registers `dw-control-service` as a bearer-only resource client and adds an audience
mapper to the `dss-bff` access token. Since IAM-011 the API permissions are client roles of the catalog
client `dss-permissions`, managed from the admin portal (`PUT /admin/iam/users/{id}/permissions` or as
composites of a role):

| Permission (`resource_access.dss-permissions.roles`) | Grants |
| --- | --- |
| `dw:closure:read` | Read closures and their events. |
| `dw:closure:manage` | Create, close and reopen closures. |
| `dw:etl-monitor:read` | Read ETL executions. |

A permission is only valid under the catalog client: the same name under `dw-control-service`, realm
roles and roles of other clients grant nothing. The realm config does not assign these permissions to
`SUPERADMIN` or another realm role; grant them explicitly according to the institutional authorization
policy.

**Retired roles.** The old `DW_CLOSURE_READ`, `DW_CLOSURE_MANAGE` and `DW_ETL_MONITOR_READ` roles of the
`dw-control-service` client, and the `DW_CONTROL_LEGACY_ROLES_ENABLED` / `KEYCLOAK_DW_CONTROL_CLIENT_ID`
switches that accepted them, were retired in IAM-019. `infra/keycloak/migrations/iam-019-retire-legacy-roles.sh`
gives every holder the equivalent `dw:*` permission before deleting the roles.

**Audience.** The token must still contain `dw-control-service` in `aud`, added by `dss-bff`'s explicit
audience mapper. `dss-permissions` is deliberately not accepted as an audience: Keycloak's "audience
resolve" mapper adds it to any token that carries permissions, including tokens meant for other
services.

The request policy is deny-by-default. Closure reads require `dw:closure:read`, closure write
commands require `dw:closure:manage`, and ETL execution reads require `dw:etl-monitor:read`. Unknown
paths and methods remain denied.

## Runtime and operations

### Compose local

The root `docker-compose.yml` builds this service from `dw-control-service/Dockerfile`, waits for
PostgreSQL, the DW migrations, and Keycloak, then publishes the API on `http://localhost:8090`.
Set `DW_CONTROL_DB_PASSWORD` in the ignored root `.env`. The local-only
`dw-control-db-provision` one-shot service creates or reconciles the restricted
`dw_control_runtime` login after migrations and grants it membership in `dw_control_service`.
The API connects to PostgreSQL through the internal `postgres-dw:5432` address; `DW_CONTROL_PORT`
controls the host port. Start or rebuild the service and its dependencies with:

```powershell
docker compose up -d --build dw-control-service
docker compose ps dw-control-service
Invoke-RestMethod http://localhost:8090/actuator/health/readiness
```

To inspect startup errors, use `docker compose logs --tail=100 dw-control-service`. The API login
is separate from the database owner. The local provisioner is only for the root development
Compose; production and UATF environments must have a DBA provision the runtime login through the
approved secret-management process as described below.

Build the image from the repository root:

```sh
docker build -t dw-control-service:local -f dw-control-service/Dockerfile dw-control-service
```

It runs as a non-root user on port `8090` and checks `/actuator/health/readiness`. Actuator exposes
only `health` and `info`; health detail is never returned. Liveness and readiness probes are also
available at `/livez` and `/readyz`.

The base configuration reads PostgreSQL and Keycloak settings from environment variables. The
`dev` profile enables Swagger UI at `/swagger-ui.html` and the OpenAPI document at `/v3/api-docs`;
the default `prod` profile disables both. Logs are ECS-formatted JSON on stdout. Migration
`0023_create_dw_control_reader_role.sql` creates the read-only `NOLOGIN` group. Migration
`0024_add_academic_closure_commands.sql` creates `dw_control_api` and the `dw_control_service`
composition, which receives read access plus `EXECUTE` on the two audited closure command
functions. Migration `0025_grant_dw_execution_monitoring_read.sql` extends `dw_control_reader`
with SELECT-only access to execution summaries, steps, metrics, and error metadata. The API never
selects raw error causes, messages, JSON details, step component references, or metric dimensions.
The grants do not include direct table DML. TI/DBA must provision the environment's
`dw_control_runtime` LOGIN and grant membership in `dw_control_service`; the LOGIN must inherit
that role's privileges and must not belong to any other write-capable role. Set its password using
the environment's secret manager or local ignored `.env`, never in migration SQL or Git.
Closure query transactions are also marked read-only by the application; mutations run through the
security-definer functions only.

For a new local environment, TI/DBA creates the service login after the role migrations have been
applied, then grants it membership in the service composition. In an interactive `psql` session:

```sql
CREATE ROLE dw_control_runtime LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT dw_control_service TO dw_control_runtime;
\password dw_control_runtime
```

The `\password` command prompts for the secret instead of embedding it in a SQL file or shell
history. Do not use the cluster administrator or `dw_control_operator` credentials in the service.

### Load Manager: Hop Server (LM-003)

The service launches, monitors and stops ETL workflows on Hop Server (LM-001). The contract is
in [`docs/dw/hop-server-contract.md`](../dw/hop-server-contract.md) and the schema in
[`docs/dw/load-manager-schema.md`](../dw/load-manager-schema.md). Migrations `0062`–`0065` must be
applied: they give `dw_control_service` read access to the Load Manager tables and `EXECUTE` on
its audited command functions, never direct DML.

| Variable | Default | Purpose |
|---|---|---|
| `DW_CONTROL_HOP_SERVER_URL` | `http://hop-server:8080` | Hop Server API on the private network. Never a public URL. |
| `HOP_SERVER_USER` / `HOP_SERVER_PASS` | empty | Basic Auth credentials; the same values as the `hop-server` container. Without them every launch fails with `503`. |
| `DW_CONTROL_HOP_CONNECT_TIMEOUT` / `DW_CONTROL_HOP_READ_TIMEOUT` | `5s` / `30s` | HTTP timeouts. Hop calls are short: executions run asynchronously. |
| `DW_CONTROL_ETL_SCHEDULER_ENABLED` | `true` | Fires due schedules every `DW_CONTROL_ETL_SCHEDULER_INTERVAL_MS` (`30000`). Several instances are safe: each fire is claimed with a lease in `etl_control`. Keep it on in at least one instance. |
| `DW_CONTROL_DSA_OPERATING_DAYS` / `_START` / `_END` / `_ZONE` | `MONDAY`–`FRIDAY`, `08:00`, `18:00`, `America/La_Paz` | DSA operating hours (LM-004). A schedule is rejected when any of its next 20 runs falls inside them or when runs are less than 1 h apart. A fire that comes due inside them is recorded as skipped. |
| `DW_CONTROL_ETL_MONITORING_ENABLED` | `true` | Runs the monitor that syncs active launches with Hop every `DW_CONTROL_ETL_MONITORING_INTERVAL_MS` (`5000`). Keep it on in at least one instance. Several instances are safe. |

The root `docker-compose.yml` passes `HOP_SERVER_USER` and `HOP_SERVER_PASS` from the ignored root `.env` to
both `hop-server` and this service.

### OLAP cache refresh (LM-008)

olap-service keeps a Mondrian cache that never expires, so new DW publications stay invisible until its
connection is reloaded. When enabled, `OlapCacheRefreshJob` checks every `DW_CONTROL_OLAP_REFRESH_INTERVAL_MS`
for a publication newer than the last refreshed one (`max(ended_at)` of the `EXITOSA` executions, which also covers
manual launches, schedules, `PUBLISH_STAGED` and `hop-run` outside this service) and calls olap-service once per
round, however many loads were published. The refreshed watermark advances only on success, so failures (olap-service
down, Keycloak down) retry on the next round and never affect the ETL. Several instances are safe: each refresh is
claimed with a lease in `etl_control` (migration `0080`). Progress and the last error are in
`etl_control.olap_cache_refresh_state` and in `GET /api/v1/etl/health` (`olapCacheRefresh`).

| Variable | Default | Purpose |
|---|---|---|
| `DW_CONTROL_OLAP_REFRESH_ENABLED` | `false` | Turns the job on. When off, none of the variables below is required. |
| `DW_CONTROL_OLAP_REFRESH_BASE_URL` | none (required) | olap-service root, for example `http://olap-service:8080`. It must be reachable on the private network: run both on the same Docker network (`dss-net` locally, `dokploy-network` in UATF). |
| `DW_CONTROL_OLAP_REFRESH_TOKEN_URI` | none (required) | Keycloak token endpoint **on the same host as olap-service's `KEYCLOAK_ISSUER_URI`**, i.e. `<issuer>/protocol/openid-connect/token` (see the issuer note below). |
| `DW_CONTROL_OLAP_REFRESH_CLIENT_ID` | `dw-control-olap-refresh` | Confidential client with a service account that only holds `olap:user` (audience `olap-service`). |
| `DW_CONTROL_OLAP_REFRESH_CLIENT_SECRET` | none (required) | Secret of that client. Environment only; never logged. |
| `DW_CONTROL_OLAP_REFRESH_CONNECTION` | `uatf-dw` | Saiku connection to refresh. |
| `DW_CONTROL_OLAP_REFRESH_USERNAME` | `service-account-dw-control-olap-refresh` | `{username}` path segment of the endpoint. olap-service does not compare it with the token principal; it only shows in access logs. |
| `DW_CONTROL_OLAP_REFRESH_INTERVAL_MS` | `60000` | Delay between checks (minimum `1000`). A new publication is visible in OLAP within about one interval plus the reload time; `60000` is recommended. |
| `DW_CONTROL_OLAP_REFRESH_LEASE_SECONDS` | `120` | Lease of a claimed refresh (`30`-`3600`); keep it above the read timeout. |
| `DW_CONTROL_OLAP_REFRESH_CONNECT_TIMEOUT` / `_READ_TIMEOUT` | `5s` / `60s` | HTTP timeouts. The read timeout is generous because reloading a Mondrian connection is slow. |

The call is `GET {base-url}/rest/saiku/{username}/discover/{connection}/refresh` with
`Authorization: Bearer <token>`. The token comes from the OAuth2 client-credentials grant and is cached until 30 s
before it expires. That endpoint swallows its own errors and answers `200 []` when the connection does not exist or
the reload failed, so the job treats any non-2xx **and** an empty JSON array as a failure (recorded with the HTTP
status and a sanitized error; the watermark stays put and the next round retries).

**Issuer.** Keycloak has no fixed hostname (`KC_HOSTNAME` is unset), so it puts in `iss` the host the token was
requested from. olap-service only accepts tokens whose `iss` equals its `KEYCLOAK_ISSUER_URI` (in UATF, the public
`http://<public-host>:8080/realms/uatf-dss-realm`). Requesting the token on `http://keycloak:8080/...` therefore
yields `iss=http://keycloak:8080/...` and every refresh fails with `401`. Point the token URI at the issuer host
(UATF: `http://<public-host>:8080/realms/uatf-dss-realm/protocol/openid-connect/token`, which the containers already
reach, as the BFF does). Setting `KC_HOSTNAME` on Keycloak would remove this coupling for every service.

To get the client secret, create the client with the Keycloak migration of LM-008 (`infra/keycloak/migrations`), then
open the Keycloak admin console, `Clients` > `dw-control-olap-refresh` > `Credentials` and copy the secret into the
ignored root `.env` as `DW_CONTROL_OLAP_REFRESH_CLIENT_SECRET` (or the UATF env file). With the job enabled and the
secret empty the service fails fast at startup with a message naming the missing property.

## UATF / Dokploy Compose

Use [`dw-control-service/compose.uatf.yml`](../../dw-control-service/compose.uatf.yml) for a
container deployment. It pins the currently configured release image, runs the `prod` profile,
disables OpenAPI/Swagger, and joins the external `dokploy-network`. Attach the DW PostgreSQL and
Keycloak services to that same network, or set their reachable private DNS names in the environment
file. Configure Dokploy's proxy to route to the Compose service on port `8090`; the API port is not
published directly on the host.

Copy [`dw-control-service/dw-control-service.uatf.env.example`](../../dw-control-service/dw-control-service.uatf.env.example)
to `dw-control-service.uatf.env` on the deployment host, replace the examples with UATF values, and
store the password through the approved secret-management process. Do not commit the populated
file. `KEYCLOAK_ISSUER_URI` must exactly match the `iss` claim in access tokens; the JWK Set URL
must be reachable from the container. Set `DW_CONTROL_DB_URL` to the DW host and database, and use
only the provisioned `dw_control_runtime` login.

Before starting the API, apply the DW schema release migrations that create/update the control
roles and functions (including migrations `0023`–`0025`), then have the DBA provision
`dw_control_runtime` and grant it membership in `dw_control_service`. This Compose intentionally
does not run database migrations or create credentials. Deploy with:

```bash
docker compose -f compose.uatf.yml pull
docker compose -f compose.uatf.yml up -d
docker compose -f compose.uatf.yml ps
docker compose -f compose.uatf.yml logs --tail=100 dw-control-service
```

The image tag is pinned in the Compose file. Before changing it, verify that the exact release tag
is published in Docker Hub and that its corresponding schema migrations have already been applied.
