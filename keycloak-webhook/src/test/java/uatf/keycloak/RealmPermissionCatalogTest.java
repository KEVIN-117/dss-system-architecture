package uatf.keycloak;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Guards the functional permission model in the realm export (IAM-002, decisions D1 and D4).
 *
 * <p>Permissions are client roles of the bearer-only catalog client {@code dss-permissions}, named
 * {@code resource:action}. Realm roles group them as composites. Since IAM-019 the legacy client roles
 * ({@code uatf-auth-service} business roles, {@code DW_*}, {@code OLAP_*}) are gone: every service reads
 * {@code dss-permissions}.
 */
class RealmPermissionCatalogTest {

    private static final String CATALOG = "dss-permissions";
    private static final Pattern PERMISSION_NAME = Pattern.compile("^[a-z][a-z0-9-]*(:[a-z][a-z0-9-]*)+$");

    // PRED-106: every academic authority reads program forecasts (aggregates only).
    private static final List<String> DIRECTOR = List.of("analytics:read", "analytics:career", "prediction:forecast:read");
    // #560 (iam-022): CSV export permissions granted to system roles.
    private static final String PREDICTION_EXPORT = "prediction:export";
    // EXP-005 (iam-024): reports and OLAP exports, granted to the same academic authorities.
    private static final String REPORTS_EXPORT = "reports:export";
    // EXP-011 (iam-025): the risk of each student, granted to the same academic authorities.
    private static final String PREDICTION_RESULTS_READ = "prediction:results:read";
    private static final List<String> DECANO = concat(DIRECTOR, "analytics:faculty", "pipelines:read");
    private static final List<String> RECTOR = concat(DECANO, "analytics:global", "connectors:read");
    private static final List<String> SUPERADMIN = List.of(
            "connectors:read", "connectors:write", "pipelines:read", "pipelines:execute", "prediction:train",
            "prediction:forecast:read",
            "iam:users:read", "iam:users:write", "iam:users:credentials", "iam:roles:read", "iam:roles:write",
            "iam:clients:read", "iam:clients:write", "iam:audit:read",
            // LM-005: Load Manager (monitor, execute, schedule).
            "dw:etl-monitor:read", "dw:etl:execute", "dw:etl-schedule:manage");

    /** IAM-020: each system role opens exactly one application; the portal permission is not inherited. */
    private static final Map<String, String> SYSTEM_ROLE_PORTALS = Map.of(
            "SUPERADMIN", "portal:admin", "RECTOR", "portal:rector",
            "DECANO", "portal:decano", "DIRECTOR", "portal:director");

    private static final Map<String, List<String>> EXPECTED_PERMISSIONS = Map.of(
            "DIRECTOR", concat(DIRECTOR, SYSTEM_ROLE_PORTALS.get("DIRECTOR"), PREDICTION_EXPORT, REPORTS_EXPORT,
                    PREDICTION_RESULTS_READ),
            "DECANO", concat(DECANO, SYSTEM_ROLE_PORTALS.get("DECANO"), PREDICTION_EXPORT, REPORTS_EXPORT,
                    PREDICTION_RESULTS_READ),
            "RECTOR", concat(RECTOR, SYSTEM_ROLE_PORTALS.get("RECTOR"), PREDICTION_EXPORT, REPORTS_EXPORT,
                    PREDICTION_RESULTS_READ),
            "SUPERADMIN", concat(SUPERADMIN, SYSTEM_ROLE_PORTALS.get("SUPERADMIN"), "iam:users:export", "iam:audit:export"));

    /** Clients whose business roles were retired in IAM-019; the clients themselves stay. */
    private static final List<String> LEGACY_ROLE_CLIENTS = List.of("uatf-auth-service", "olap-service", "dw-control-service");

    private static List<String> concat(List<String> base, String... more) {
        List<String> all = new java.util.ArrayList<>(base);
        all.addAll(List.of(more));
        return List.copyOf(all);
    }

    private static JsonNode realm() throws Exception {
        Path realmExport = Path.of("..", "infra", "keycloak", "realm", "uatf-dss-realm-realm.json");
        try (InputStream in = Files.newInputStream(realmExport)) {
            return new ObjectMapper().readTree(in);
        }
    }

    private static JsonNode client(JsonNode realm, String clientId) {
        for (JsonNode client : realm.path("clients")) {
            if (clientId.equals(client.path("clientId").asText())) {
                return client;
            }
        }
        return null;
    }

    private static JsonNode realmRole(JsonNode realm, String name) {
        for (JsonNode role : realm.path("roles").path("realm")) {
            if (name.equals(role.path("name").asText())) {
                return role;
            }
        }
        return null;
    }

    private static Set<String> names(JsonNode array) {
        Set<String> names = new TreeSet<>();
        array.forEach(node -> names.add(node.isTextual() ? node.asText() : node.path("name").asText()));
        return names;
    }

    private static Set<String> catalogPermissions(JsonNode realm) {
        return names(realm.path("roles").path("client").path(CATALOG));
    }

    @Test
    void catalogClientIsBearerOnlyWithoutCredentialsOrFlows() throws Exception {
        JsonNode catalog = client(realm(), CATALOG);
        assertNotNull(catalog, CATALOG + " must exist in the realm export");
        assertTrue(catalog.path("bearerOnly").asBoolean(false), "must be bearer-only");
        assertFalse(catalog.path("publicClient").asBoolean(true), "must not be public");
        assertFalse(catalog.path("standardFlowEnabled").asBoolean(true), "no browser login");
        assertFalse(catalog.path("directAccessGrantsEnabled").asBoolean(true), "no password grant");
        assertFalse(catalog.path("implicitFlowEnabled").asBoolean(true), "no implicit flow");
        assertFalse(catalog.path("serviceAccountsEnabled").asBoolean(true), "no service account");
        assertNull(catalog.get("secret"), "bearer-only catalog must not carry a secret");
    }

    @Test
    void everyPermissionIsNamedResourceActionAndDescribed() throws Exception {
        JsonNode permissions = realm().path("roles").path("client").path(CATALOG);
        assertTrue(permissions.size() > 0, "catalog must define permissions");
        for (JsonNode permission : permissions) {
            String name = permission.path("name").asText();
            assertTrue(PERMISSION_NAME.matcher(name).matches(), name + " must follow resource:action");
            assertFalse(permission.path("description").asText("").isBlank(), name + " needs a description");
            assertFalse(permission.path("composite").asBoolean(false), name + " must not be composite");
        }
    }

    @Test
    void realmRolesGroupExactlyTheirPermissions() throws Exception {
        JsonNode realm = realm();
        EXPECTED_PERMISSIONS.forEach((roleName, expected) -> {
            JsonNode role = realmRole(realm, roleName);
            assertNotNull(role, roleName + " realm role must exist");
            assertEquals(new TreeSet<>(expected), names(role.path("composites").path("client").path(CATALOG)),
                    roleName + " permissions");
        });
    }

    @Test
    void legacyClientRolesAreRetired() throws Exception {
        JsonNode realm = realm();
        for (String clientId : LEGACY_ROLE_CLIENTS) {
            assertNotNull(client(realm, clientId), clientId + " client must still exist");
            assertTrue(names(realm.path("roles").path("client").path(clientId)).isEmpty(),
                    clientId + " must not define business roles anymore");
            for (JsonNode role : realm.path("roles").path("realm")) {
                assertTrue(role.path("composites").path("client").path(clientId).isMissingNode(),
                        role.path("name").asText() + " must not group " + clientId + " roles");
            }
            for (JsonNode user : realm.path("users")) {
                assertTrue(user.path("clientRoles").path(clientId).isMissingNode(),
                        user.path("username").asText() + " must not hold " + clientId + " roles");
            }
        }
    }

    @Test
    void everyReferencedPermissionExistsInTheCatalog() throws Exception {
        JsonNode realm = realm();
        Set<String> catalog = catalogPermissions(realm);
        for (JsonNode role : realm.path("roles").path("realm")) {
            for (String permission : names(role.path("composites").path("client").path(CATALOG))) {
                assertTrue(catalog.contains(permission), role.path("name").asText() + " references unknown " + permission);
            }
        }
        for (JsonNode user : realm.path("users")) {
            for (String permission : names(user.path("clientRoles").path(CATALOG))) {
                assertTrue(catalog.contains(permission), user.path("username").asText() + " holds unknown " + permission);
            }
        }
    }

    @Test
    void superadminHasNoBusinessOrSaikuAdminAccess() throws Exception {
        JsonNode superadmin = realmRole(realm(), "SUPERADMIN");
        JsonNode clientComposites = superadmin.path("composites").path("client");
        assertTrue(clientComposites.path("olap-service").isMissingNode(), "SUPERADMIN must not include olap-service roles");
        Set<String> permissions = names(clientComposites.path(CATALOG));
        assertFalse(permissions.contains("olap:admin"), "olap:admin is assigned explicitly, not via SUPERADMIN");
        assertTrue(permissions.stream().noneMatch(p -> p.startsWith("analytics:")), "SUPERADMIN has no analytics");
    }

    @Test
    void olapServiceAccountCanReadAcademicContext() throws Exception {
        for (JsonNode user : realm().path("users")) {
            if ("olap-service".equals(user.path("serviceAccountClientId").asText())) {
                assertTrue(names(user.path("clientRoles").path(CATALOG)).contains("context:read"));
                return;
            }
        }
        throw new AssertionError("service-account-olap-service must exist");
    }

    @Test
    void unusedPublicSpaClientIsRemoved() throws Exception {
        JsonNode realm = realm();
        assertNull(client(realm, "uatf-dss-spa"), "uatf-dss-spa must be removed (D4)");
        assertTrue(realm.path("roles").path("client").path("uatf-dss-spa").isMissingNode());
    }

    @Test
    void migrationScriptDeclaresTheSameCatalogAsTheExport() throws Exception {
        // iam-002 creates the base catalog; iam-021 (TBL-103.4) adds the CSV export permissions (iam-022 assigns them);
        // iam-024 (EXP-005) creates reports:export and assigns it; iam-025 (EXP-011) does the same with
        // prediction:results:read.
        Map<String, String> scripted = new java.util.TreeMap<>();
        Pattern entry = Pattern.compile("^\\s*\"([^|\"]+)\\|([^\"]+)\"\\s*$");
        for (String name : List.of("iam-002-permission-catalog.sh", "iam-021-export-permissions.sh")) {
            for (String line : Files.readAllLines(Path.of("..", "infra", "keycloak", "migrations", name))) {
                var matcher = entry.matcher(line);
                if (matcher.matches()) {
                    scripted.put(matcher.group(1), matcher.group(2));
                }
            }
        }
        scripted.putAll(migrationPermission("iam-024-reports-export-permission.sh"));
        scripted.putAll(migrationPermission("iam-025-prediction-results-permission.sh"));
        Map<String, String> exported = new java.util.TreeMap<>();
        realm().path("roles").path("client").path(CATALOG)
                .forEach(p -> exported.put(p.path("name").asText(), p.path("description").asText()));
        assertEquals(exported, scripted, "iam-002, iam-021, iam-024 and iam-025 migrations must match the realm export");
    }

    /**
     * Audiences used to arrive through the legacy client roles ("audience resolve"); without them every token that
     * calls a service needs an explicit access-token audience mapper.
     */
    @Test
    void tokensCarryTheirServiceAudiencesExplicitly() throws Exception {
        JsonNode realm = realm();
        for (String audience : List.of("uatf-auth-service", "olap-service", "dw-control-service")) {
            assertTrue(hasAudience(client(realm, "dss-bff"), audience), "dss-bff needs the " + audience + " audience");
        }
        assertTrue(hasAudience(client(realm, "olap-service"), "uatf-auth-service"),
                "olap-service calls the internal academic-context endpoint of auth-service");
    }

    private static boolean hasAudience(JsonNode client, String audience) {
        for (JsonNode mapper : client.path("protocolMappers")) {
            if ("oidc-audience-mapper".equals(mapper.path("protocolMapper").asText())
                    && audience.equals(mapper.path("config").path("included.client.audience").asText())
                    && "true".equals(mapper.path("config").path("access.token.claim").asText())) {
                return true;
            }
        }
        return false;
    }

    @Test
    void everyApplicationHasAnAccessPermissionAndEachSystemRoleOpensExactlyOne() throws Exception {
        JsonNode realm = realm();
        Set<String> portals = new TreeSet<>();
        for (String permission : catalogPermissions(realm)) {
            if (permission.startsWith("portal:")) {
                portals.add(permission);
            }
        }
        assertEquals(new TreeSet<>(SYSTEM_ROLE_PORTALS.values()), portals, "one portal:* permission per application");
        for (JsonNode role : realm.path("roles").path("realm")) {
            Set<String> opened = new TreeSet<>();
            for (String permission : names(role.path("composites").path("client").path(CATALOG))) {
                if (permission.startsWith("portal:")) {
                    opened.add(permission);
                }
            }
            String expected = SYSTEM_ROLE_PORTALS.get(role.path("name").asText());
            if (expected != null) {
                assertEquals(Set.of(expected), opened, role.path("name").asText() + " opens exactly its application");
            } else {
                assertTrue(opened.size() <= 1, role.path("name").asText() + " opens at most one application");
            }
        }
    }

    @Test
    void portalMigrationDeclaresTheSameApplicationsAsTheExport() throws Exception {
        Path script = Path.of("..", "infra", "keycloak", "migrations", "iam-020-portal-permissions.sh");
        Pattern entry = Pattern.compile("^\\s*\"(portal:[a-z-]+)\\|([^|\"]+)\\|([A-Z_]+)\"\\s*$");
        Map<String, String> descriptions = new java.util.TreeMap<>();
        Map<String, String> owners = new java.util.TreeMap<>();
        for (String line : Files.readAllLines(script)) {
            var matcher = entry.matcher(line);
            if (matcher.matches()) {
                descriptions.put(matcher.group(1), matcher.group(2));
                owners.put(matcher.group(3), matcher.group(1));
            }
        }
        Map<String, String> exported = new java.util.TreeMap<>();
        realm().path("roles").path("client").path(CATALOG).forEach(p -> {
            if (p.path("name").asText().startsWith("portal:")) {
                exported.put(p.path("name").asText(), p.path("description").asText());
            }
        });
        assertEquals(exported, descriptions, "iam-020-portal-permissions.sh must match the realm export");
        assertEquals(new java.util.TreeMap<>(SYSTEM_ROLE_PORTALS), owners, "system role of each application");
    }

    @Test
    void retirementScriptMapsEveryLegacyRoleToAnExistingTarget() throws Exception {
        Path script = Path.of("..", "infra", "keycloak", "migrations", "iam-019-retire-legacy-roles.sh");
        JsonNode realm = realm();
        Set<String> catalog = catalogPermissions(realm);
        Pattern entry = Pattern.compile("^\\s*\"([a-z-]+)\\|([A-Z_]+)\\|([^\"]+)\"\\s*$");
        int mapped = 0;
        for (String line : Files.readAllLines(script)) {
            var matcher = entry.matcher(line);
            if (!matcher.matches()) {
                continue;
            }
            mapped++;
            assertTrue(LEGACY_ROLE_CLIENTS.contains(matcher.group(1)), matcher.group(1) + " is not a legacy role client");
            String target = matcher.group(3);
            if (target.startsWith("realm:")) {
                assertNotNull(realmRole(realm, target.substring("realm:".length())), target + " must exist");
            } else {
                assertTrue(catalog.contains(target), target + " must be a catalog permission");
            }
        }
        assertEquals(10, mapped, "every retired role (5 uatf-auth-service, 2 OLAP_*, 3 DW_*) needs a target");
    }

    /** Export permission each system role holds (#560); every other role and user holds none. */
    private static final Map<String, Set<String>> EXPORT_GRANTS = Map.of(
            "SUPERADMIN", Set.of("iam:users:export", "iam:audit:export"),
            "RECTOR", Set.of("prediction:export", "reports:export"),
            "DECANO", Set.of("prediction:export", "reports:export"),
            "DIRECTOR", Set.of("prediction:export", "reports:export"));

    /** TBL-103.4 / #560: exporting is a permission of its own, granted only to the agreed system roles. */
    @Test
    void exportPermissionsExistAndOnlyTheAgreedSystemRolesGroupThem() throws Exception {
        JsonNode realm = realm();
        Set<String> exports = Set.of("iam:users:export", "iam:audit:export", "prediction:export", "reports:export");
        assertTrue(catalogPermissions(realm).containsAll(exports), "export permissions must be in the catalog");
        for (JsonNode role : realm.path("roles").path("realm")) {
            String roleName = role.path("name").asText();
            Set<String> held = new TreeSet<>(names(role.path("composites").path("client").path(CATALOG)));
            held.retainAll(exports);
            assertEquals(new TreeSet<>(EXPORT_GRANTS.getOrDefault(roleName, Set.of())), held, roleName + " export permissions");
        }
        for (JsonNode user : realm.path("users")) {
            Set<String> held = names(user.path("clientRoles").path(CATALOG));
            assertTrue(held.stream().noneMatch(exports::contains), user.path("username").asText() + " must not hold export permissions");
        }
    }

    /** The permission a migration creates, read from its PERMISSION and DESCRIPTION variables. */
    private static Map<String, String> migrationPermission(String scriptName) throws Exception {
        Path script = Path.of("..", "infra", "keycloak", "migrations", scriptName);
        Pattern permission = Pattern.compile("^PERMISSION=\"([^\"]+)\"$");
        Pattern description = Pattern.compile("^DESCRIPTION=\"([^\"]+)\"$");
        String name = null;
        String text = null;
        for (String line : Files.readAllLines(script)) {
            var p = permission.matcher(line);
            var d = description.matcher(line);
            if (p.matches()) {
                name = p.group(1);
            } else if (d.matches()) {
                text = d.group(1);
            }
        }
        assertNotNull(name, scriptName + " must declare PERMISSION");
        assertNotNull(text, scriptName + " must declare DESCRIPTION");
        return Map.of(name, text);
    }

    @Test
    void exportAssignmentMigrationsMatchTheExport() throws Exception {
        Pattern entry = Pattern.compile("^\\s*\"([A-Z_]+)\\|([a-z:-]+:export)\"\\s*$");
        Map<String, Set<String>> scripted = new java.util.TreeMap<>();
        for (String name : List.of("iam-022-export-permission-roles.sh", "iam-024-reports-export-permission.sh")) {
            for (String line : Files.readAllLines(Path.of("..", "infra", "keycloak", "migrations", name))) {
                var matcher = entry.matcher(line);
                if (matcher.matches()) {
                    scripted.computeIfAbsent(matcher.group(1), k -> new TreeSet<>()).add(matcher.group(2));
                }
            }
        }
        assertEquals(new java.util.TreeMap<>(EXPORT_GRANTS), scripted, "iam-022 and iam-024 must match the realm export");
    }

    /** EXP-011: the risk of each student is held by the three academic authorities and by nobody else. */
    @Test
    void predictionResultsPermissionIsGroupedByTheAcademicRolesOnlyAndIam025MatchesTheExport() throws Exception {
        JsonNode realm = realm();
        assertTrue(catalogPermissions(realm).contains(PREDICTION_RESULTS_READ), "the permission must be in the catalog");
        Set<String> holders = new TreeSet<>();
        for (JsonNode role : realm.path("roles").path("realm")) {
            if (names(role.path("composites").path("client").path(CATALOG)).contains(PREDICTION_RESULTS_READ)) {
                holders.add(role.path("name").asText());
            }
        }
        assertEquals(Set.of("RECTOR", "DECANO", "DIRECTOR"), holders);
        for (JsonNode user : realm.path("users")) {
            assertFalse(names(user.path("clientRoles").path(CATALOG)).contains(PREDICTION_RESULTS_READ),
                    user.path("username").asText() + " must get it through a role");
        }
        Pattern entry = Pattern.compile("^\\s*\"([A-Z_]+)\\|" + Pattern.quote(PREDICTION_RESULTS_READ) + "\"\\s*$");
        Set<String> scripted = new TreeSet<>();
        for (String line : Files.readAllLines(Path.of("..", "infra", "keycloak", "migrations",
                "iam-025-prediction-results-permission.sh"))) {
            var matcher = entry.matcher(line);
            if (matcher.matches()) {
                scripted.add(matcher.group(1));
            }
        }
        assertEquals(holders, scripted, "iam-025 must grant it to the same roles as the realm export");
    }
}
