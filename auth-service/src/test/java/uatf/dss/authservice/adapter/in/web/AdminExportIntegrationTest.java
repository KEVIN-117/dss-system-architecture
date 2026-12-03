package uatf.dss.authservice.adapter.in.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import uatf.dss.authservice.TestcontainersConfiguration;
import uatf.dss.authservice.application.port.in.AdminUserCursor;
import uatf.dss.authservice.application.port.in.AdminUserDirectoryEntry;
import uatf.dss.authservice.application.port.in.AdminUserSortField;
import uatf.dss.authservice.application.port.in.ListAdminAuditQuery;
import uatf.dss.authservice.application.port.in.ListAdminUsersQuery;
import uatf.dss.authservice.application.port.in.ScrollAdminUsersUseCase;
import uatf.dss.authservice.application.port.in.SortOrder;
import uatf.dss.authservice.application.port.out.AdminAuditLogRepository;
import uatf.dss.authservice.application.port.out.IdentityRoleMappingPort;
import uatf.dss.authservice.application.port.out.UserRepository;
import uatf.dss.authservice.domain.model.User;
import uatf.dss.authservice.domain.model.audit.AdminAuditEntry;
import uatf.dss.authservice.domain.model.audit.AuditActor;
import uatf.dss.authservice.domain.model.audit.AuditOutcome;
import uatf.dss.authservice.domain.model.audit.AuditTargetType;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** CSV exports of users and audit (TBL-103.4) over HTTP against PostgreSQL: rows match the list, BOM, audit trail. */
@ActiveProfiles("test")
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = "app.export.max-rows=5")
@DisplayName("CSV exports of users and audit (PostgreSQL)")
class AdminExportIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private UserRepository userRepository;
    @Autowired private AdminAuditLogRepository auditRepository;
    // The academic scope is read live from Keycloak; here it is stubbed (empty permissions).
    @Autowired private ScrollAdminUsersUseCase scrollUsers;
    @MockitoBean private IdentityRoleMappingPort identityMappings;

    @BeforeEach
    void cleanUp() {
        jdbcTemplate.execute("TRUNCATE TABLE admin_audit_log");
        jdbcTemplate.execute("TRUNCATE TABLE user_academic_contexts, user_roles, users CASCADE");
    }

    private static RequestPostProcessor withPermission(String permission) {
        return jwt().jwt(token -> token.subject("kc-ana").claim("preferred_username", "ana.admin"))
                .authorities(new SimpleGrantedAuthority(permission));
    }

    private String export(String path, String permission, String... params) throws Exception {
        var builder = get(path).with(withPermission(permission));
        for (int i = 0; i < params.length; i += 2) builder.param(params[i], params[i + 1]);
        var started = mockMvc.perform(builder).andExpect(request().asyncStarted()).andReturn();
        var result = mockMvc.perform(asyncDispatch(started)).andExpect(status().isOk()).andReturn();
        return new String(result.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
    }

    private long auditRows(String action, AuditOutcome outcome) {
        Long rows = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM admin_audit_log WHERE action = ? AND outcome = ?", Long.class, action, outcome.name());
        return rows == null ? 0 : rows;
    }

    @Test
    @DisplayName("Users export returns the same rows as the filtered list, with BOM, and leaves an audit row")
    void exportsFilteredUsers() throws Exception {
        userRepository.save(User.create(null, UUID.randomUUID(), "exp.carla", "carla@uatf.edu.bo", "Carla", "Mamani", true));
        userRepository.save(User.create(null, UUID.randomUUID(), "exp.beto", "beto@uatf.edu.bo", "Beto", "Zurita", false));
        userRepository.save(User.create(null, UUID.randomUUID(), "otro.abel", "abel@uatf.edu.bo", "Abel", "Quispe", true));

        String csv = export("/admin/users/export", "iam:users:export", "q", "exp.", "sort", "username,desc");

        assertThat(csv).startsWith("﻿Usuario,Nombre,Apellido,Correo electrónico,Roles,Alcance académico,Contexto académico,Estado\r\n");
        List<String> lines = csv.substring(1).lines().toList();
        assertThat(lines).hasSize(3);
        assertThat(lines.get(1)).startsWith("exp.carla,Carla,Mamani,carla@uatf.edu.bo,");
        assertThat(lines.get(1)).endsWith(",Activo");
        assertThat(lines.get(2)).startsWith("exp.beto,").endsWith(",Inactivo");
        assertThat(csv).doesNotContain("otro.abel");
        assertThat(auditRows("USERS_EXPORTED", AuditOutcome.SUCCESS)).isEqualTo(1);
    }

    @Test
    @DisplayName("Users export lists the same rows in the same order as the list, also by name with null names")
    void usersExportMatchesTheListOrderWithNullNames() throws Exception {
        userRepository.save(User.create(null, UUID.randomUUID(), "ord.both", "both@uatf.edu.bo", null, null, true));
        userRepository.save(User.create(null, UUID.randomUUID(), "ord.nolast", "nolast@uatf.edu.bo", "Beto", null, true));
        userRepository.save(User.create(null, UUID.randomUUID(), "ord.nofirst", "nofirst@uatf.edu.bo", null, "Zurita", true));
        userRepository.save(User.create(null, UUID.randomUUID(), "ord.full", "full@uatf.edu.bo", "Carla", "Mamani", true));

        record Case(String param, SortOrder<AdminUserSortField> order) { }
        for (Case sort : List.of(new Case("name,asc", new SortOrder<>(AdminUserSortField.NAME, true)),
                new Case("name,desc", new SortOrder<>(AdminUserSortField.NAME, false)),
                new Case("active,desc", new SortOrder<>(AdminUserSortField.ACTIVE, false)))) {
            List<String> listed = userRepository.searchDirectory("ord.", null, null, null, null, List.of(sort.order()),
                            PageRequest.of(0, 50))
                    .getContent().stream().map(User::username).toList();

            String csv = export("/admin/users/export", "iam:users:export", "q", "ord.", "sort", sort.param());

            List<String> lines = csv.substring(1).lines().toList();
            assertThat(lines.subList(1, lines.size())).extracting(line -> line.split(",")[0])
                    .as("sort %s", sort.param()).containsExactlyElementsOf(listed);
        }
    }

    @Test
    @DisplayName("A users keyset scan survives creations before and after the cursor and loses no unmodified user")
    void usersScanIsStableWhileUsersChange() {
        userRepository.save(User.create(null, UUID.randomUUID(), "scan.a", "a@uatf.edu.bo", null, null, true));
        userRepository.save(User.create(null, UUID.randomUUID(), "scan.b", "b@uatf.edu.bo", "Beto", null, true));
        userRepository.save(User.create(null, UUID.randomUUID(), "scan.c", "c@uatf.edu.bo", null, "Zurita", true));
        userRepository.save(User.create(null, UUID.randomUUID(), "scan.d", "d@uatf.edu.bo", "Carla", "Mamani", true));
        userRepository.save(User.create(null, UUID.randomUUID(), "scan.e", "e@uatf.edu.bo", null, null, true));
        userRepository.save(User.create(null, UUID.randomUUID(), "scan.f", "f@uatf.edu.bo", "Abel", "Mamani", true));
        var sort = List.of(new SortOrder<>(AdminUserSortField.NAME, true));
        var query = new ListAdminUsersQuery("scan.", null, null, null, null, sort);
        List<String> original = scrollUsers.execute(query, null, 100).stream().map(AdminUserDirectoryEntry::username).toList();

        List<String> scanned = new java.util.ArrayList<>();
        AdminUserCursor cursor = null;
        boolean first = true;
        while (true) {
            var batch = scrollUsers.execute(query, cursor, 2);
            batch.forEach(entry -> scanned.add(entry.username()));
            if (batch.size() < 2) break;
            cursor = AdminUserCursor.after(batch.getLast(), query.effectiveSort());
            if (first) {
                first = false;
                userRepository.save(User.create(null, UUID.randomUUID(), "scan.new-before", "nb@uatf.edu.bo", "A", "Aaaa", true));
                userRepository.save(User.create(null, UUID.randomUUID(), "scan.new-after", "na@uatf.edu.bo", "Z", "Zzzz", true));
                userRepository.save(User.create(null, UUID.randomUUID(), "scan.new-null", "nn@uatf.edu.bo", null, null, true));
                // The first user already exported changes the value it is ordered by: it must not come back.
                jdbcTemplate.update("UPDATE users SET last_name = 'Zzzz' WHERE username = ?", original.getFirst());
            }
        }

        // The only id that may come twice is the one whose sort value changed (the export controller drops it).
        List<String> repeated = scanned.stream().filter(name -> java.util.Collections.frequency(scanned, name) > 1)
                .distinct().toList();
        assertThat(repeated).isSubsetOf(original.getFirst());
        assertThat(scanned).containsAll(original);
    }

    @Test
    @DisplayName("Users export over the cap answers 422 and records a FAILURE")
    void usersExportOverTheCapIsRejected() throws Exception {
        for (int i = 0; i < 6; i++) {
            userRepository.save(User.create(null, UUID.randomUUID(), "cap.user" + i, "cap" + i + "@uatf.edu.bo", "Cap", "User", true));
        }

        mockMvc.perform(get("/admin/users/export").with(withPermission("iam:users:export")).param("q", "cap."))
                .andExpect(status().isUnprocessableEntity());

        assertThat(auditRows("USERS_EXPORTED", AuditOutcome.FAILURE)).isEqualTo(1);
    }

    @Test
    @DisplayName("Audit export returns the same rows as the filtered list, with BOM, and audits itself")
    void exportsFilteredAudit() throws Exception {
        Instant base = Instant.parse("2026-11-10T00:00:00Z");
        auditRepository.appendIndependently(entry("USER_CREATED", AuditTargetType.USER, "u-1", base));
        auditRepository.appendIndependently(entry("ROLE_CREATED", AuditTargetType.ROLE, "COORDINADOR", base.plusSeconds(60)));
        auditRepository.appendIndependently(entry("USER_UPDATED", AuditTargetType.USER, "u-2", base.plusSeconds(120)));

        Page<AdminAuditEntry> listed = auditRepository.search(new ListAdminAuditQuery(null, null, null,
                List.of(AuditTargetType.USER), null, null, null, null, List.of()), PageRequest.of(0, 50));
        String csv = export("/admin/iam/audit/export", "iam:audit:export", "targetType", "USER");

        assertThat(csv).startsWith("﻿Fecha,Actor,Acción,Tipo de objetivo,Objetivo,Resultado\r\n");
        List<String> lines = csv.substring(1).lines().toList();
        // The PENDING row of this export is committed before any data is read (fail-closed audit), so the export
        // lists itself first (newest, target type USER) followed by the rows of the filtered list.
        assertThat(lines).hasSize(2 + listed.getContent().size());
        assertThat(lines.get(1)).contains(",AUDIT_EXPORTED,").endsWith(",PENDING");
        assertThat(lines.subList(2, lines.size())).extracting(line -> line.split(",")[2])
                .containsExactlyElementsOf(listed.getContent().stream().map(AdminAuditEntry::action).toList());
        assertThat(auditRows("AUDIT_EXPORTED", AuditOutcome.SUCCESS)).isEqualTo(1);
    }

    @Test
    @DisplayName("Audit export with an explicit sort and several target types returns the listed rows")
    void auditExportWithSortAndTargetTypesMatchesTheList() throws Exception {
        Instant base = Instant.parse("2026-11-10T00:00:00Z");
        for (int i = 0; i < 4; i++) {
            auditRepository.appendIndependently(entry("USER_CREATED", AuditTargetType.USER, "u-" + i, base.plusSeconds(i)));
        }

        Page<AdminAuditEntry> listed = auditRepository.search(new ListAdminAuditQuery(null, null, null,
                List.of(AuditTargetType.ROLE, AuditTargetType.USER), null, null, null, null,
                List.of(new uatf.dss.authservice.application.port.in.SortOrder<>(
                        uatf.dss.authservice.application.port.in.AdminAuditSortField.ACTION, true))),
                PageRequest.of(0, 50));
        String csv = export("/admin/iam/audit/export", "iam:audit:export", "targetType", "USER", "targetType", "ROLE",
                "sort", "action,asc");

        // Header + this export's own PENDING row + the four rows, ordered by action then id DESC.
        List<String> lines = csv.substring(1).lines().toList();
        List<String[]> rows = lines.subList(1, lines.size()).stream()
                .filter(line -> !(line.contains(",AUDIT_EXPORTED,") && line.endsWith(",PENDING")))
                .map(line -> line.split(","))
                .toList();
        assertThat(lines).hasSize(2 + listed.getContent().size());
        assertThat(rows).hasSize(listed.getContent().size());
        for (int i = 0; i < rows.size(); i++) {
            AdminAuditEntry expected = listed.getContent().get(i);
            String[] row = rows.get(i);
            assertThat(row[0]).isEqualTo(expected.occurredAt().toString());
            assertThat(row[1]).isEqualTo(expected.actor().username());
            assertThat(row[2]).isEqualTo(expected.action());
            assertThat(row[3]).isEqualTo(expected.targetType().name());
            assertThat(row[4]).isEqualTo(expected.targetId());
            assertThat(row[5]).isEqualTo(expected.outcome().name());
        }
    }

    @Test
    @DisplayName("Audit export over the cap answers 422 and records a FAILURE")
    void auditExportOverTheCapIsRejected() throws Exception {
        Instant base = Instant.parse("2026-11-10T00:00:00Z");
        for (int i = 0; i < 6; i++) {
            auditRepository.appendIndependently(entry("USER_CREATED", AuditTargetType.USER, "u-" + i, base.plusSeconds(i)));
        }

        mockMvc.perform(get("/admin/iam/audit/export").with(withPermission("iam:audit:export")))
                .andExpect(status().isUnprocessableEntity());

        assertThat(auditRows("AUDIT_EXPORTED", AuditOutcome.FAILURE)).isEqualTo(1);
    }

    private static AdminAuditEntry entry(String action, AuditTargetType type, String targetId, Instant at) {
        return new AdminAuditEntry(UUID.randomUUID(), at, new AuditActor("kc-luis", "luis.sec", "198.51.100.4"), action,
                type, targetId, null, Map.of(), AuditOutcome.SUCCESS, null, at);
    }
}
