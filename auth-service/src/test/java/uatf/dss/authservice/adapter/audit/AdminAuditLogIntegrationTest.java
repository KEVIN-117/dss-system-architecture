package uatf.dss.authservice.adapter.audit;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;
import uatf.dss.authservice.TestcontainersConfiguration;
import uatf.dss.authservice.application.port.in.AdminAuditCursor;
import uatf.dss.authservice.application.port.in.AdminAuditSortField;
import uatf.dss.authservice.application.port.in.SortOrder;
import uatf.dss.authservice.application.port.in.ListAdminAuditQuery;
import uatf.dss.authservice.application.port.in.SetUserAcademicContextsCommand;
import uatf.dss.authservice.application.port.in.SetUserAcademicContextsUseCase;
import uatf.dss.authservice.application.port.out.AdminAuditLogRepository;
import uatf.dss.authservice.application.port.out.IdentityRoleMappingPort;
import uatf.dss.authservice.application.port.out.UserRepository;
import uatf.dss.authservice.domain.exception.notfound.UserNotFoundException;
import uatf.dss.authservice.domain.model.User;
import uatf.dss.authservice.domain.model.audit.AdminAuditEntry;
import uatf.dss.authservice.domain.model.identity.IdentityRole;
import uatf.dss.authservice.domain.model.audit.AuditActor;
import uatf.dss.authservice.domain.model.audit.AuditOutcome;
import uatf.dss.authservice.domain.model.audit.AuditPayloadSanitizer;
import uatf.dss.authservice.domain.model.audit.AuditTargetType;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

@ActiveProfiles("test")
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@DisplayName("Admin audit log integration tests (PostgreSQL)")
class AdminAuditLogIntegrationTest {

    private static final AuditActor ANA = new AuditActor("kc-ana", "ana.admin", "203.0.113.9");
    private static final AuditActor LUIS = new AuditActor("kc-luis", "luis.sec", "198.51.100.4");

    @Autowired
    private AdminAuditLogRepository repository;
    @Autowired
    private JdbcTemplate jdbcTemplate;
    @Autowired
    private TransactionTemplate transactionTemplate;
    @Autowired
    private SetUserAcademicContextsUseCase setContexts;
    @Autowired
    private UserRepository userRepository;
    // The academic scope is read live from Keycloak; here it is stubbed.
    @MockitoBean
    private IdentityRoleMappingPort identityMappings;

    @BeforeEach
    void cleanUp() {
        jdbcTemplate.execute("TRUNCATE TABLE admin_audit_log");
        jdbcTemplate.execute("TRUNCATE TABLE user_academic_contexts, user_roles, users CASCADE");
    }

    private static AdminAuditEntry entry(AuditActor actor, String action, AuditTargetType type, String targetId,
                                         Instant at, AuditOutcome outcome, Map<String, Object> after) {
        return new AdminAuditEntry(UUID.randomUUID(), at, actor, action, type, targetId, Map.of("name", "antes"),
                after, outcome, outcome == AuditOutcome.FAILURE ? "Fallo de prueba" : null,
                outcome == AuditOutcome.PENDING ? null : at);
    }

    private static ListAdminAuditQuery all() {
        return new ListAdminAuditQuery(null, null, null, null, null, null, null, null, List.of());
    }

    private long count() {
        Long rows = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM admin_audit_log", Long.class);
        return rows == null ? 0 : rows;
    }

    @Test
    @DisplayName("V7 creates admin_audit_log and drops the unused Envers tables")
    void migrationReplacesEnversTables() {
        Integer envers = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM information_schema.tables "
                + "WHERE table_schema = current_schema() AND table_name IN ('revinfo', 'revchanges')", Integer.class);
        Integer audit = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM information_schema.tables "
                + "WHERE table_schema = current_schema() AND table_name = 'admin_audit_log'", Integer.class);
        assertThat(envers).isZero();
        assertThat(audit).isEqualTo(1);
    }

    @Test
    @DisplayName("Stores and reads back an entry, JSON snapshots included, with secrets redacted")
    void roundTripsEntriesWithJsonSnapshots() {
        AdminAuditEntry original = entry(ANA, "CLIENT_SECRET_ROTATED", AuditTargetType.CLIENT, "iam-app",
                Instant.parse("2026-11-20T10:00:00Z"), AuditOutcome.SUCCESS,
                Map.of("descripción", "Aplicación académica", "clientSecret", "s3cr3t",
                        "redirectUris", List.of("https://app.uatf.test/cb")));

        repository.appendIndependently(original);

        AdminAuditEntry stored = repository.search(all(), PageRequest.of(0, 10)).getContent().getFirst();
        assertThat(stored.id()).isEqualTo(original.id());
        assertThat(stored.actor()).isEqualTo(ANA);
        assertThat(stored.occurredAt()).isEqualTo(original.occurredAt());
        assertThat(stored.after()).containsEntry("descripción", "Aplicación académica")
                .containsEntry("clientSecret", AuditPayloadSanitizer.REDACTED)
                .containsEntry("redirectUris", List.of("https://app.uatf.test/cb"));
        String raw = jdbcTemplate.queryForObject("SELECT after_state::text FROM admin_audit_log", String.class);
        assertThat(raw).doesNotContain("s3cr3t");
    }

    @Test
    @DisplayName("Filters by actor, action, target, outcome and date range, newest first, paginated")
    void searchesWithFiltersAndPagination() {
        Instant base = Instant.parse("2026-11-10T00:00:00Z");
        repository.appendIndependently(entry(ANA, "USER_CREATED", AuditTargetType.USER, "u-1", base, AuditOutcome.SUCCESS, null));
        repository.appendIndependently(entry(ANA, "USER_DISABLED", AuditTargetType.USER, "u-1", base.plusSeconds(3600), AuditOutcome.FAILURE, null));
        repository.appendIndependently(entry(LUIS, "ROLE_CREATED", AuditTargetType.ROLE, "COORDINADOR", base.plusSeconds(7200), AuditOutcome.SUCCESS, null));
        repository.appendIndependently(entry(LUIS, "USER_CREATED", AuditTargetType.USER, "u-2", base.plusSeconds(86400 * 30), AuditOutcome.SUCCESS, null));

        Page<AdminAuditEntry> firstPage = repository.search(all(), PageRequest.of(0, 3));
        assertThat(firstPage.getTotalElements()).isEqualTo(4);
        assertThat(firstPage.getTotalPages()).isEqualTo(2);
        assertThat(firstPage.getContent()).extracting(AdminAuditEntry::action)
                .containsExactly("USER_CREATED", "ROLE_CREATED", "USER_DISABLED");
        assertThat(repository.search(all(), PageRequest.of(1, 3)).getContent()).extracting(AdminAuditEntry::targetId).containsExactly("u-1");

        assertThat(search("ana.admin", null, null, null, null, null, null)).hasSize(2);
        assertThat(search("kc-luis", null, null, null, null, null, null)).hasSize(2);
        assertThat(search(null, "USER_CREATED", null, null, null, null, null)).hasSize(2);
        assertThat(search(null, null, AuditTargetType.USER, "u-1", null, null, null)).hasSize(2);
        assertThat(search(null, null, null, null, AuditOutcome.FAILURE, null, null))
                .extracting(AdminAuditEntry::action).containsExactly("USER_DISABLED");
        assertThat(search(null, null, null, null, null, base, base.plusSeconds(7200)))
                .as("from inclusive, to exclusive").extracting(AdminAuditEntry::action)
                .containsExactly("USER_DISABLED", "USER_CREATED");
    }

    @Test
    @DisplayName("Orders by each allowed field, keeps a stable id tie-break and pages with the right total")
    void ordersByAllowedFieldsWithAStableTieBreak() {
        Instant base = Instant.parse("2026-11-10T00:00:00Z");
        repository.appendIndependently(entry(LUIS, "USER_CREATED", AuditTargetType.USER, "u-1", base, AuditOutcome.SUCCESS, null));
        repository.appendIndependently(entry(ANA, "ROLE_CREATED", AuditTargetType.ROLE, "r-1", base.plusSeconds(60), AuditOutcome.FAILURE, null));
        repository.appendIndependently(entry(ANA, "CLIENT_CREATED", AuditTargetType.CLIENT, "c-1", base.plusSeconds(120), AuditOutcome.SUCCESS, null));

        assertThat(ordered(AdminAuditSortField.OCCURRED_AT, true)).extracting(AdminAuditEntry::targetId)
                .containsExactly("u-1", "r-1", "c-1");
        assertThat(ordered(AdminAuditSortField.OCCURRED_AT, false)).extracting(AdminAuditEntry::targetId)
                .containsExactly("c-1", "r-1", "u-1");
        assertThat(ordered(AdminAuditSortField.ACTION, true)).extracting(AdminAuditEntry::action)
                .containsExactly("CLIENT_CREATED", "ROLE_CREATED", "USER_CREATED");
        assertThat(ordered(AdminAuditSortField.ACTION, false)).extracting(AdminAuditEntry::action)
                .containsExactly("USER_CREATED", "ROLE_CREATED", "CLIENT_CREATED");
        assertThat(ordered(AdminAuditSortField.ACTOR, true)).extracting(e -> e.actor().username())
                .containsExactly("ana.admin", "ana.admin", "luis.sec");
        assertThat(ordered(AdminAuditSortField.OUTCOME, true)).extracting(AdminAuditEntry::outcome)
                .containsExactly(AuditOutcome.FAILURE, AuditOutcome.SUCCESS, AuditOutcome.SUCCESS);

        // Two entries share the actor "ana.admin": the tie falls back to id DESC.
        assertThat(ordered(AdminAuditSortField.ACTOR, true).subList(0, 2)).extracting(e -> e.id().toString())
                .isSortedAccordingTo(java.util.Comparator.reverseOrder());
        Page<AdminAuditEntry> secondPage = repository.search(new ListAdminAuditQuery(null, null, null, List.of(), null, null, null, null,
                List.of(new SortOrder<>(AdminAuditSortField.ACTION, true))), PageRequest.of(1, 2));
        assertThat(secondPage.getTotalElements()).isEqualTo(3);
        assertThat(secondPage.getTotalPages()).isEqualTo(2);
        assertThat(secondPage.getContent()).extracting(AdminAuditEntry::action).containsExactly("USER_CREATED");
    }

    @Test
    @DisplayName("q matches actor, action and target without caring about case; % and _ are literal")
    void searchesTextAcrossActorActionAndTarget() {
        Instant base = Instant.parse("2026-11-10T00:00:00Z");
        repository.appendIndependently(entry(ANA, "USER_CREATED", AuditTargetType.USER, "u-100", base, AuditOutcome.SUCCESS, null));
        repository.appendIndependently(entry(LUIS, "ROLE_CREATED", AuditTargetType.ROLE, "COORDINADOR", base.plusSeconds(60), AuditOutcome.SUCCESS, null));
        repository.appendIndependently(entry(LUIS, "CLIENT_UPDATED", AuditTargetType.CLIENT, "app_100%", base.plusSeconds(120), AuditOutcome.SUCCESS, null));

        assertThat(searchText("ANA")).extracting(AdminAuditEntry::targetId).containsExactly("u-100");
        assertThat(searchText("kc-luis")).hasSize(2);
        assertThat(searchText("role_cre")).extracting(AdminAuditEntry::targetId).containsExactly("COORDINADOR");
        assertThat(searchText("coordin")).hasSize(1);
        assertThat(searchText("100")).hasSize(2);
        assertThat(searchText("_100%")).extracting(AdminAuditEntry::targetId).containsExactly("app_100%");
        assertThat(searchText("%")).extracting(AdminAuditEntry::targetId).containsExactly("app_100%");
        assertThat(searchText("u_100")).as("_ is not a wildcard: it would match u-100").isEmpty();
        assertThat(searchText("no-existe")).isEmpty();
    }

    @Test
    @DisplayName("targetType accepts several values (IN) and combines with the other filters")
    void filtersByManyTargetTypes() {
        Instant base = Instant.parse("2026-11-10T00:00:00Z");
        repository.appendIndependently(entry(ANA, "USER_CREATED", AuditTargetType.USER, "u-1", base, AuditOutcome.SUCCESS, null));
        repository.appendIndependently(entry(ANA, "ROLE_CREATED", AuditTargetType.ROLE, "r-1", base.plusSeconds(60), AuditOutcome.SUCCESS, null));
        repository.appendIndependently(entry(ANA, "CLIENT_CREATED", AuditTargetType.CLIENT, "c-1", base.plusSeconds(120), AuditOutcome.FAILURE, null));

        List<AdminAuditEntry> found = repository.search(new ListAdminAuditQuery(null, null, null,
                List.of(AuditTargetType.USER, AuditTargetType.CLIENT, AuditTargetType.USER), null, null, null, null,
                List.of()), PageRequest.of(0, 50)).getContent();
        assertThat(found).extracting(AdminAuditEntry::targetId).containsExactly("c-1", "u-1");
        assertThat(repository.search(new ListAdminAuditQuery(null, null, null, List.of(AuditTargetType.USER, AuditTargetType.CLIENT),
                null, AuditOutcome.FAILURE, null, null, List.of()), PageRequest.of(0, 50)).getContent())
                .extracting(AdminAuditEntry::targetId).containsExactly("c-1");
    }

    private List<AdminAuditEntry> ordered(AdminAuditSortField field, boolean ascending) {
        return repository.search(new ListAdminAuditQuery(null, null, null, List.of(), null, null, null, null,
                List.of(new SortOrder<>(field, ascending))), PageRequest.of(0, 50)).getContent();
    }

    private List<AdminAuditEntry> searchText(String q) {
        return repository.search(new ListAdminAuditQuery(null, null, q, List.of(), null, null, null, null,
                List.of()), PageRequest.of(0, 50)).getContent();
    }

    private List<AdminAuditEntry> search(String actor, String action, AuditTargetType type, String targetId,
                                         AuditOutcome outcome, Instant from, Instant to) {
        return repository.search(new ListAdminAuditQuery(actor, action, null, type == null ? List.of() : List.of(type), targetId, outcome, from, to,
                List.of()), PageRequest.of(0, 50))
                .getContent();
    }

    @Test
    @DisplayName("append joins the caller's transaction; appendIndependently survives its rollback")
    void writeModesFollowTheirTransactionSemantics() {
        AdminAuditEntry joined = entry(ANA, "USER_UPDATED", AuditTargetType.USER, "u-1", Instant.now(), AuditOutcome.SUCCESS, null);
        AdminAuditEntry independent = entry(ANA, "USER_UPDATED", AuditTargetType.USER, "u-1", Instant.now(), AuditOutcome.FAILURE, null);

        assertThatThrownBy(() -> transactionTemplate.executeWithoutResult(status -> {
            repository.append(joined);
            repository.appendIndependently(independent);
            throw new IllegalStateException("rollback");
        })).hasMessage("rollback");

        assertThat(repository.search(all(), PageRequest.of(0, 10)).getContent()).extracting(AdminAuditEntry::id)
                .containsExactly(independent.id());
    }

    @Test
    @DisplayName("A PENDING entry is completed in place")
    void completesPendingEntries() {
        AdminAuditEntry pending = entry(LUIS, "ROLE_CREATED", AuditTargetType.ROLE, "COORDINADOR", Instant.now(), AuditOutcome.PENDING, null);
        repository.appendIndependently(pending);

        repository.completeIndependently(pending.completed(AuditOutcome.SUCCESS, Map.of("name", "COORDINADOR"), null,
                Instant.now()));

        AdminAuditEntry stored = repository.search(all(), PageRequest.of(0, 10)).getContent().getFirst();
        assertThat(count()).isEqualTo(1);
        assertThat(stored.outcome()).isEqualTo(AuditOutcome.SUCCESS);
        assertThat(stored.after()).containsEntry("name", "COORDINADOR");
        assertThat(stored.completedAt()).isNotNull();
    }

    @Test
    @DisplayName("End to end: a failed academic-context change still leaves a FAILURE row after the rollback")
    void failedAdministrativeOperationIsAudited() {
        UUID unknownUser = UUID.randomUUID();

        assertThatThrownBy(() -> setContexts.execute(new SetUserAcademicContextsCommand(ANA, unknownUser, List.of())))
                .isInstanceOf(UserNotFoundException.class);

        List<AdminAuditEntry> rows = repository.search(all(), PageRequest.of(0, 10)).getContent();
        assertThat(rows).hasSize(1);
        assertThat(rows.getFirst().outcome()).isEqualTo(AuditOutcome.FAILURE);
        assertThat(rows.getFirst().action()).isEqualTo("USER_ACADEMIC_CONTEXTS_REPLACED");
        assertThat(rows.getFirst().targetId()).isEqualTo(unknownUser.toString());
        assertThat(rows.getFirst().failureReason()).startsWith("UserNotFoundException");
    }

    @Test
    @DisplayName("End to end: a successful academic-context change is audited with its before and after state")
    void successfulAdministrativeOperationIsAudited() {
        User rector = userRepository.save(User.create(null, UUID.randomUUID(), "rector", "rector@uatf.edu.bo",
                "Rector", "UATF", true));
        userRepository.replaceRoleSnapshot(rector.id(), Set.of("RECTOR"));
        when(identityMappings.listUserClientRoles(rector.keycloakId().toString(), "dss-permissions", true))
                .thenReturn(List.of(new IdentityRole(UUID.randomUUID().toString(), "analytics:global", null, false,
                        false, Map.of())));

        setContexts.execute(new SetUserAcademicContextsCommand(ANA, rector.id(), List.of()));

        AdminAuditEntry row = repository.search(all(), PageRequest.of(0, 10)).getContent().getFirst();
        assertThat(row.outcome()).isEqualTo(AuditOutcome.SUCCESS);
        assertThat(row.actor()).isEqualTo(ANA);
        assertThat(row.before()).containsEntry("academicContexts", List.of());
        assertThat(row.after()).containsEntry("academicContexts", List.of());
    }

    private static final AuditActor SYSTEM_ROW = new AuditActor(null, null, null);

    @Test
    @DisplayName("Rows tied on occurred_at page in id DESC order: every row exactly once, none repeated")
    void pagesTiedRowsWithoutDuplicates() {
        Instant tie = Instant.parse("2026-11-10T00:00:00Z");
        for (int i = 0; i < 7; i++) {
            repository.appendIndependently(entry(ANA, "USER_CREATED", AuditTargetType.USER, "u-" + i, tie, AuditOutcome.SUCCESS, null));
        }

        List<AdminAuditEntry> all = new ArrayList<>();
        for (int page = 0; page < 3; page++) {
            Page<AdminAuditEntry> result = repository.search(all(), PageRequest.of(page, 3));
            assertThat(result.getTotalElements()).isEqualTo(7);
            assertThat(result.getTotalPages()).isEqualTo(3);
            all.addAll(result.getContent());
        }

        assertThat(all).hasSize(7);
        assertThat(all).extracting(e -> e.id().toString()).doesNotHaveDuplicates()
                .isSortedAccordingTo(Comparator.reverseOrder());
    }

    @Test
    @DisplayName("NULL actors go last in ASC and first in DESC, like PostgreSQL does by default")
    void ordersNullActorsLikePostgreSql() {
        Instant base = Instant.parse("2026-11-10T00:00:00Z");
        repository.appendIndependently(entry(LUIS, "USER_CREATED", AuditTargetType.USER, "luis", base, AuditOutcome.SUCCESS, null));
        repository.appendIndependently(entry(SYSTEM_ROW, "USER_CREATED", AuditTargetType.USER, "nadie", base.plusSeconds(1), AuditOutcome.SUCCESS, null));
        repository.appendIndependently(entry(ANA, "USER_CREATED", AuditTargetType.USER, "ana", base.plusSeconds(2), AuditOutcome.SUCCESS, null));

        assertThat(ordered(AdminAuditSortField.ACTOR, true)).extracting(AdminAuditEntry::targetId)
                .containsExactly("ana", "luis", "nadie");
        assertThat(ordered(AdminAuditSortField.ACTOR, false)).extracting(AdminAuditEntry::targetId)
                .containsExactly("nadie", "luis", "ana");
    }

    @Test
    @DisplayName("q treats ! literally and combines every filter at once")
    void searchesBangLiterallyAndCombinesAllFilters() {
        Instant base = Instant.parse("2026-11-10T00:00:00Z");
        repository.appendIndependently(entry(ANA, "USER_CREATED", AuditTargetType.USER, "hola!mundo", base, AuditOutcome.SUCCESS, null));
        repository.appendIndependently(entry(ANA, "USER_CREATED", AuditTargetType.USER, "holamundo", base.plusSeconds(60), AuditOutcome.SUCCESS, null));

        assertThat(searchText("a!m")).extracting(AdminAuditEntry::targetId).containsExactly("hola!mundo");
        assertThat(searchText("!")).extracting(AdminAuditEntry::targetId).containsExactly("hola!mundo");
        assertThat(repository.search(new ListAdminAuditQuery("kc-ana", "USER_CREATED", "HOLA", List.of(AuditTargetType.USER),
                "holamundo", AuditOutcome.SUCCESS, base, base.plusSeconds(3600), List.of()), PageRequest.of(0, 10)).getContent())
                .extracting(AdminAuditEntry::targetId).containsExactly("holamundo");
    }

    private void seedForScroll() {
        Instant tie = Instant.parse("2026-11-10T00:00:00Z");
        AuditActor[] actors = {ANA, LUIS, SYSTEM_ROW, ANA, SYSTEM_ROW, LUIS, ANA};
        String[] actions = {"ROLE_CREATED", "USER_CREATED", "USER_CREATED", "CLIENT_CREATED", "ROLE_CREATED", "USER_UPDATED", "USER_CREATED"};
        for (int i = 0; i < actors.length; i++) {
            // Two timestamps shared by several rows, so every key ties.
            Instant at = i % 2 == 0 ? tie : tie.plusSeconds(60);
            // ANA has SUCCESS (0, 6) and FAILURE (3) rows, so actor and outcome filters both discriminate.
            AuditOutcome outcome = i == 3 || i == 4 ? AuditOutcome.FAILURE : AuditOutcome.SUCCESS;
            repository.appendIndependently(entry(actors[i], actions[i], AuditTargetType.USER, "seed-" + i, at, outcome, null));
        }
    }

    private List<AdminAuditEntry> scrollAll(ListAdminAuditQuery filters, int batch, Runnable afterFirstBatch) {
        List<AdminAuditEntry> rows = new ArrayList<>();
        AdminAuditCursor cursor = null;
        boolean first = true;
        while (true) {
            List<AdminAuditEntry> chunk = repository.scroll(filters, cursor, batch);
            rows.addAll(chunk);
            if (chunk.size() < batch) break;
            cursor = AdminAuditCursor.after(chunk.getLast(), filters.effectiveSort());
            if (first) {
                afterFirstBatch.run();
                first = false;
            }
        }
        return rows;
    }

    private static List<ListAdminAuditQuery> sortVariants() {
        List<List<SortOrder<AdminAuditSortField>>> sorts = List.of(
                List.of(),
                List.of(new SortOrder<>(AdminAuditSortField.ACTOR, true)),
                List.of(new SortOrder<>(AdminAuditSortField.ACTOR, false)),
                List.of(new SortOrder<>(AdminAuditSortField.ACTION, true), new SortOrder<>(AdminAuditSortField.ACTOR, false)),
                List.of(new SortOrder<>(AdminAuditSortField.OUTCOME, false), new SortOrder<>(AdminAuditSortField.OCCURRED_AT, true),
                        new SortOrder<>(AdminAuditSortField.ACTOR, true)));
        return sorts.stream().map(sort -> new ListAdminAuditQuery(null, null, null, List.of(), null, null, null, null,
                sort)).toList();
    }

    @Test
    @DisplayName("scroll in batches of 2 yields exactly the listing order, for every sort, NULL actors included")
    void scrollMatchesTheListingOrder() {
        seedForScroll();
        for (ListAdminAuditQuery filters : sortVariants()) {
            List<AdminAuditEntry> listed = repository.search(new ListAdminAuditQuery(null, null, null, List.of(), null,
                    null, null, null, filters.sort()), PageRequest.of(0, 50)).getContent();

            assertThat(scrollAll(filters, 2, () -> { })).as("sort %s", filters.sort())
                    .extracting(AdminAuditEntry::id).containsExactlyElementsOf(listed.stream().map(AdminAuditEntry::id).toList());
        }
    }

    @Test
    @DisplayName("scroll respects the filters")
    void scrollAppliesFilters() {
        seedForScroll();
        ListAdminAuditQuery filters = new ListAdminAuditQuery("ana.admin", null, null, List.of(), null, AuditOutcome.SUCCESS,
                null, null, List.of());

        List<AdminAuditEntry> listed = repository.search(new ListAdminAuditQuery("ana.admin", null, null, List.of(), null,
                AuditOutcome.SUCCESS, null, null, List.of()), PageRequest.of(0, 50)).getContent();

        assertThat(listed).extracting(AdminAuditEntry::targetId).containsExactlyInAnyOrder("seed-0", "seed-6");
        assertThat(scrollAll(filters, 1, () -> { })).extracting(AdminAuditEntry::id)
                .containsExactlyElementsOf(listed.stream().map(AdminAuditEntry::id).toList());
    }

    @Test
    @DisplayName("Rows inserted between batches, newer or older than the cursor, never repeat or hide an original row")
    void scrollIsStableWhileRowsAreInserted() {
        for (ListAdminAuditQuery filters : sortVariants()) {
            cleanUp();
            seedForScroll();
            Set<UUID> original = new HashSet<>(repository.search(new ListAdminAuditQuery(null, null, null, List.of(), null,
                    null, null, null, List.of()), PageRequest.of(0, 50)).getContent().stream().map(AdminAuditEntry::id).toList());

            List<AdminAuditEntry> scanned = scrollAll(filters, 2, () -> {
                Instant newest = Instant.parse("2026-12-01T00:00:00Z");
                Instant oldest = Instant.parse("2026-01-01T00:00:00Z");
                repository.appendIndependently(entry(ANA, "USER_CREATED", AuditTargetType.USER, "new-1", newest, AuditOutcome.SUCCESS, null));
                repository.appendIndependently(entry(SYSTEM_ROW, "AAA_FIRST", AuditTargetType.USER, "new-2", newest, AuditOutcome.FAILURE, null));
                repository.appendIndependently(entry(ANA, "ZZZ_LAST", AuditTargetType.USER, "old-1", oldest, AuditOutcome.PENDING, null));
                repository.appendIndependently(entry(new AuditActor("kc-aaa", "aaa", null), "USER_CREATED", AuditTargetType.USER, "old-2", oldest, AuditOutcome.SUCCESS, null));
                repository.appendIndependently(entry(SYSTEM_ROW, "USER_CREATED", AuditTargetType.USER, "old-3", oldest, AuditOutcome.SUCCESS, null));
            });

            List<UUID> ids = scanned.stream().map(AdminAuditEntry::id).toList();
            assertThat(ids).as("sort %s: no repeated ids", filters.sort()).doesNotHaveDuplicates();
            assertThat(ids).as("sort %s: every original row", filters.sort()).containsAll(original);
        }
    }
}
