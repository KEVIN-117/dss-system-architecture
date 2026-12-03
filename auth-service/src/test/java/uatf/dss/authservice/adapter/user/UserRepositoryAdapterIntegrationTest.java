package uatf.dss.authservice.adapter.user;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import uatf.dss.authservice.TestcontainersConfiguration;
import uatf.dss.authservice.application.port.in.AdminUserCursor;
import uatf.dss.authservice.application.port.in.AdminUserDirectoryEntry;
import uatf.dss.authservice.application.port.in.AdminUserSortField;
import uatf.dss.authservice.application.port.in.SortOrder;
import uatf.dss.authservice.application.port.out.UserRepository;
import uatf.dss.authservice.domain.exception.notfound.UserNotFoundException;
import uatf.dss.authservice.domain.model.AcademicScope;
import uatf.dss.authservice.domain.model.User;

import java.util.Optional;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

@ActiveProfiles("test")
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@DisplayName("UserRepositoryAdapter Integration Tests")
public class UserRepositoryAdapterIntegrationTest {

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @BeforeEach
    void setUp() {
        jdbcTemplate.execute("TRUNCATE TABLE user_academic_contexts, user_roles, users CASCADE");
    }

    @Test
    @DisplayName("Should save a new user and find it by id")
    void shouldSaveAndFindUserById() {
        UUID keycloakId = UUID.randomUUID();
        User user = User.create(
                null,
                keycloakId,
                "krodriguez",
                "krodriguez@uatf.edu.bo",
                "Kevin",
                "Rodriguez",
                true
        );

        User savedUser = userRepository.save(user);

        assertNotNull(savedUser.id(), "Saved user should have an auto-generated id");
        assertEquals(keycloakId, savedUser.keycloakId());
        assertEquals("krodriguez", savedUser.username());
        assertEquals("krodriguez@uatf.edu.bo", savedUser.email().email());
        assertEquals("Kevin", savedUser.firstName());
        assertEquals("Rodriguez", savedUser.lastName());
        assertTrue(savedUser.isActive());

        Optional<User> foundOpt = userRepository.findById(savedUser.id());
        assertTrue(foundOpt.isPresent(), "User should be found by primary key ID");
        assertEquals("krodriguez", foundOpt.get().username());
    }

    @Test
    @DisplayName("Should find user by Keycloak ID")
    void shouldFindByKeycloakId() {
        UUID keycloakId = UUID.randomUUID();
        User user = User.create(
                null,
                keycloakId,
                "docente.ing",
                "docente.ing@uatf.edu.bo",
                "Docente",
                "Ingenieria",
                true
        );
        userRepository.save(user);

        Optional<User> foundOpt = userRepository.findByKeycloakId(keycloakId);
        assertTrue(foundOpt.isPresent(), "User should be found by Keycloak ID");
        assertEquals("docente.ing", foundOpt.get().username());
        assertEquals("docente.ing@uatf.edu.bo", foundOpt.get().email().email());
    }

    @Test
    @DisplayName("Should find user by email")
    void shouldFindByEmail() {
        User user = User.create(
                null,
                UUID.randomUUID(),
                "rector.uatf",
                "rector@uatf.edu.bo",
                "Rector",
                "UATF",
                true
        );
        userRepository.save(user);

        Optional<User> foundOpt = userRepository.findByEmail("rector@uatf.edu.bo");
        assertTrue(foundOpt.isPresent(), "User should be found by Email");
        assertEquals("rector.uatf", foundOpt.get().username());
    }

    @Test
    @DisplayName("Should verify existsByEmail returns correct boolean")
    void shouldCheckExistsByEmail() {
        User user = User.create(
                null,
                UUID.randomUUID(),
                "decano.fac",
                "decano.ciencias@uatf.edu.bo",
                "Decano",
                "Puras",
                true
        );
        userRepository.save(user);

        assertTrue(userRepository.existsByEmail("decano.ciencias@uatf.edu.bo"));
        assertFalse(userRepository.existsByEmail("inexistente@uatf.edu.bo"));
    }

    @Test
    @DisplayName("Should return a stable paged directory filtered by profile, role and academic context")
    void shouldSearchAdminDirectoryWithFiltersAndPagination() {
        User matching = userRepository.save(User.create(null, UUID.randomUUID(), "directory.match", "match@uatf.edu.bo",
                "Ana", "Flores", true));
        User wrongContext = userRepository.save(User.create(null, UUID.randomUUID(), "directory.other", "other@uatf.edu.bo",
                "Ana", "Flores", true));
        userRepository.save(User.create(null, UUID.randomUUID(), "directory.inactive", "inactive@uatf.edu.bo",
                "Ana", "Flores", false));
        jdbcTemplate.update("INSERT INTO roles (id, name, description) VALUES (900, 'DIRECTORY_TEST_ROLE', 'directory test') ON CONFLICT (id) DO NOTHING");
        jdbcTemplate.update("INSERT INTO academic_faculties (faculty_id, name) VALUES (4, 'Directory Faculty 4'), (5, 'Directory Faculty 5') ON CONFLICT (faculty_id) DO NOTHING");
        jdbcTemplate.update("INSERT INTO academic_programs (career_id, faculty_id, name) VALUES ('INF', 4, 'Directory Informatics'), ('MED', 5, 'Directory Medicine') ON CONFLICT (career_id) DO NOTHING");
        jdbcTemplate.update("INSERT INTO user_roles (user_id, role_id) VALUES (?, 900), (?, 900)", matching.id(), wrongContext.id());
        jdbcTemplate.update("INSERT INTO user_academic_contexts (user_id, faculty_id, career_id) VALUES (?, 4, 'INF'), (?, 5, 'MED')",
                matching.id(), wrongContext.id());

        var page = userRepository.searchDirectory("DIRECTORY", true, "directory_test_role", 4, "INF", List.of(), PageRequest.of(0, 1));

        assertEquals(1, page.getContent().size());
        assertEquals(matching.id(), page.getContent().getFirst().id());
        assertEquals(1, page.getTotalElements());
        assertEquals(1, page.getTotalPages());
    }

    @Test
    @DisplayName("Orders the admin directory by each allowed field, defaults to username and breaks ties by id")
    void shouldOrderAdminDirectoryByAllowedFields() {
        userRepository.save(User.create(null, UUID.randomUUID(), "sort.carla", "zeta@uatf.edu.bo", "Carla", "Mamani", true));
        userRepository.save(User.create(null, UUID.randomUUID(), "sort.beto", "alfa@uatf.edu.bo", "Beto", "Zurita", false));
        userRepository.save(User.create(null, UUID.randomUUID(), "sort.abel", "medio@uatf.edu.bo", "Abel", "Mamani", true));

        assertEquals(List.of("sort.abel", "sort.beto", "sort.carla"), usernames(new uatf.dss.authservice.application.port.in.ListAdminUsersQuery(null, null, null, null, null)
                .effectiveSort()),
                "default is username ascending");
        assertEquals(List.of("sort.carla", "sort.beto", "sort.abel"),
                usernames(List.of(new SortOrder<>(AdminUserSortField.USERNAME, false))));
        assertEquals(List.of("sort.beto", "sort.abel", "sort.carla"),
                usernames(List.of(new SortOrder<>(AdminUserSortField.EMAIL, true))));
        // name = last name, then first name: Mamani Abel, Mamani Carla, Zurita Beto
        assertEquals(List.of("sort.abel", "sort.carla", "sort.beto"),
                usernames(List.of(new SortOrder<>(AdminUserSortField.NAME, true))));
        List<String> byActive = usernames(List.of(new SortOrder<>(AdminUserSortField.ACTIVE, true)));
        assertEquals("sort.beto", byActive.getFirst(), "inactive first");
        assertEquals(Set.of("sort.abel", "sort.carla"), Set.copyOf(byActive.subList(1, 3)));
        assertEquals(byActive, usernames(List.of(new SortOrder<>(AdminUserSortField.ACTIVE, true))),
                "ties fall back to id, so repeated reads agree");
        var secondPage = userRepository.searchDirectory("sort.", null, null, null, null,
                List.of(new SortOrder<>(AdminUserSortField.NAME, true)), PageRequest.of(1, 2));
        assertEquals(3, secondPage.getTotalElements());
        assertEquals(2, secondPage.getTotalPages());
        assertEquals(List.of("sort.beto"), secondPage.getContent().stream().map(User::username).toList());
    }

    private List<String> usernames(List<SortOrder<AdminUserSortField>> sort) {
        return userRepository.searchDirectory("sort.", null, null, null, null, sort, PageRequest.of(0, 50)).getContent().stream()
                .map(User::username).toList();
    }

    @Test
    @DisplayName("q treats %, _ and ! as literal text (IAM-029 C5)")
    void searchTreatsLikeWildcardsAsLiteralText() {
        userRepository.save(User.create(null, UUID.randomUUID(), "lit.a_b", "under@uatf.edu.bo", "Ana", "Uno", true));
        userRepository.save(User.create(null, UUID.randomUUID(), "lit.axb", "plain@uatf.edu.bo", "Ana", "Dos", true));
        userRepository.save(User.create(null, UUID.randomUUID(), "lit.pct", "pct@uatf.edu.bo", "100%", "Tres", true));
        userRepository.save(User.create(null, UUID.randomUUID(), "lit.pcx", "pcx@uatf.edu.bo", "100x", "Cuatro", true));
        userRepository.save(User.create(null, UUID.randomUUID(), "lit.bang", "bang@uatf.edu.bo", "Hey!", "Cinco", true));

        assertEquals(List.of("lit.a_b"), search("a_b"), "'_' must not match 'x'");
        assertEquals(List.of("lit.pct"), search("100%"), "'%' must not match any suffix");
        assertEquals(List.of("lit.bang"), search("y!"));
        assertEquals(List.of("lit.pct"), search("%"));
        assertEquals(List.of("lit.a_b"), search("_"));
        assertEquals(List.of("lit.bang"), search("!"));
        assertEquals(List.of("lit.axb"), search("LIT.AXB"), "still case-insensitive");
    }

    private List<String> search(String q) {
        return userRepository.searchDirectory(q, null, null, null, null,
                List.of(new SortOrder<>(AdminUserSortField.USERNAME, true)), PageRequest.of(0, 50)).getContent()
                .stream().map(User::username).toList();
    }

    @Test
    @DisplayName("Name order keeps PostgreSQL nulls: ASC nulls last, DESC nulls first; id ASC breaks ties (IAM-029 C8)")
    void ordersByNameWithExplicitNullPrecedence() {
        saveNamed("nul.both", null, null);
        saveNamed("nul.last", "Beto", null);
        saveNamed("nul.first", null, "Zurita");
        saveNamed("nul.full", "Carla", "Mamani");
        saveNamed("nul.other", "Abel", "Mamani");

        assertEquals(List.of("nul.other", "nul.full", "nul.first", "nul.last", "nul.both"),
                nulUsernames(new SortOrder<>(AdminUserSortField.NAME, true)),
                "(last, first) ascending: nulls last in each key");
        assertEquals(List.of("nul.both", "nul.last", "nul.first", "nul.full", "nul.other"),
                nulUsernames(new SortOrder<>(AdminUserSortField.NAME, false)),
                "(last, first) descending: nulls first in each key");
    }

    private User saveNamed(String username, String firstName, String lastName) {
        return userRepository.save(User.create(null, UUID.randomUUID(), username, username + "@uatf.edu.bo", firstName,
                lastName, true));
    }

    private List<String> nulUsernames(SortOrder<AdminUserSortField> order) {
        return userRepository.searchDirectory("nul.", null, null, null, null, List.of(order), PageRequest.of(0, 50))
                .getContent().stream().map(User::username).toList();
    }

    @Test
    @DisplayName("A keyset scan in batches of 2 yields exactly the listing order, for every sort, nulls and role filter included")
    void scrollDirectoryMatchesTheListingOrder() {
        seedForScroll();
        jdbcTemplate.update("INSERT INTO roles (id, name, description) VALUES (901, 'SCROLL_TEST_ROLE', 'scroll test') ON CONFLICT (id) DO NOTHING");
        jdbcTemplate.update("INSERT INTO user_roles (user_id, role_id) SELECT id, 901 FROM users WHERE username LIKE 'scr.%'");

        for (String role : new String[] {null, "scroll_test_role"}) {
            for (List<SortOrder<AdminUserSortField>> sort : sortVariants()) {
                List<String> listed = userRepository.searchDirectory("scr.", null, role, null, null, sort, PageRequest.of(0, 50))
                        .getContent().stream().map(User::username).toList();

                assertEquals(10, listed.size());
                assertEquals(listed, scrollAll(role, sort, 2, () -> { }), "sort " + sort + " role " + role);
            }
        }
    }

    @Test
    @DisplayName("Users created before and after the cursor, or whose sort value changes, never repeat or hide an original one (IAM-029 C7)")
    void scrollDirectoryIsStableWhileUsersChange() {
        for (List<SortOrder<AdminUserSortField>> sort : sortVariants()) {
            jdbcTemplate.execute("TRUNCATE TABLE user_academic_contexts, user_roles, users CASCADE");
            seedForScroll();
            Set<java.util.UUID> original = Set.copyOf(userRepository.searchDirectory("scr.", null, null, null, null, sort,
                    PageRequest.of(0, 50)).getContent().stream().map(User::id).toList());
            java.util.UUID renamed = jdbcTemplate.queryForObject("SELECT id FROM users WHERE username = 'scr.a'", java.util.UUID.class);

            List<java.util.UUID> scanned = scrollAllUsers(null, sort, 2, () -> {
                saveNamed("scr.new-before", null, "Aaaa");
                saveNamed("scr.new-after", "Zzzz", "Zzzz");
                saveNamed("scr.new-null", null, null);
                // An already exported user changes the value it is ordered by: it must not come back.
                jdbcTemplate.update("UPDATE users SET username = 'scr.zz-renamed', last_name = 'Zzzz', is_active = NOT is_active "
                        + "WHERE username = 'scr.a'");
            });

            // The renamed row moved its own sort key, so it may legitimately be seen twice; no other id may repeat.
            List<java.util.UUID> others = scanned.stream().filter(id -> !id.equals(renamed)).toList();
            assertEquals(others.size(), Set.copyOf(others).size(), "no repeated ids for " + sort + ": " + scanned);
            for (java.util.UUID id : original) {
                if (!id.equals(renamed)) {
                    assertTrue(scanned.contains(id), id + " is missing for " + sort + ": " + scanned);
                }
            }
        }
    }

    private void seedForScroll() {
        // Repeated names and nulls in both keys, so every key ties somewhere and the id decides.
        saveNamed("scr.a", "Ana", "Mamani");
        saveNamed("scr.b", "Ana", "Mamani");
        saveNamed("scr.c", null, "Mamani");
        saveNamed("scr.d", "Ana", null);
        saveNamed("scr.e", null, null);
        saveNamed("scr.f", null, null);
        saveNamed("scr.g", "Beto", "Zurita");
        saveNamed("scr.h", "Abel", "Quispe");
        saveNamed("scr.i", "Abel", null);
        User inactive = saveNamed("scr.j", "Carla", "Quispe");
        userRepository.save(new User(inactive.id(), inactive.keycloakId(), inactive.username(), inactive.email(),
                inactive.firstName(), inactive.lastName(), false));
    }

    private static List<List<SortOrder<AdminUserSortField>>> sortVariants() {
        return List.of(
                List.of(new SortOrder<>(AdminUserSortField.USERNAME, true)),
                List.of(new SortOrder<>(AdminUserSortField.USERNAME, false)),
                List.of(new SortOrder<>(AdminUserSortField.NAME, true)),
                List.of(new SortOrder<>(AdminUserSortField.NAME, false)),
                List.of(new SortOrder<>(AdminUserSortField.ACTIVE, true)),
                List.of(new SortOrder<>(AdminUserSortField.ACTIVE, false)),
                List.of(new SortOrder<>(AdminUserSortField.EMAIL, false)),
                List.of(new SortOrder<>(AdminUserSortField.ACTIVE, false), new SortOrder<>(AdminUserSortField.NAME, true)));
    }

    private List<String> scrollAll(String role, List<SortOrder<AdminUserSortField>> sort, int batch, Runnable afterFirstBatch) {
        return scrollAllUsers(role, sort, batch, afterFirstBatch).stream()
                .map(id -> jdbcTemplate.queryForObject("SELECT username FROM users WHERE id = ?", String.class, id)).toList();
    }

    private List<java.util.UUID> scrollAllUsers(String role, List<SortOrder<AdminUserSortField>> sort, int batch,
                                                Runnable afterFirstBatch) {
        List<java.util.UUID> usernames = new java.util.ArrayList<>();
        AdminUserCursor cursor = null;
        boolean first = true;
        List<SortOrder<AdminUserSortField>> effective = sort.isEmpty()
                ? List.of(new SortOrder<>(AdminUserSortField.USERNAME, true)) : sort;
        while (true) {
            List<User> chunk = userRepository.scrollDirectory("scr.", null, role, null, null, sort, cursor, batch);
            chunk.forEach(user -> usernames.add(user.id()));
            if (chunk.size() < batch) break;
            User last = chunk.getLast();
            cursor = AdminUserCursor.after(new AdminUserDirectoryEntry(last.id(), last.username(), last.email().email(),
                    last.firstName(), last.lastName(), last.isActive(), List.of(), AcademicScope.GLOBAL, List.of()), effective);
            if (first) {
                afterFirstBatch.run();
                first = false;
            }
        }
        return usernames;
    }

    @Test
    @DisplayName("Should update existing user when saved with same ID")
    void shouldUpdateExistingUser() {
        User initial = User.create(
                null,
                UUID.randomUUID(),
                "director.sistemas",
                "dir.sistemas@uatf.edu.bo",
                "Director",
                "Sistemas",
                true
        );
        User savedInitial = userRepository.save(initial);

        User updated = User.create(
                savedInitial.id(),
                savedInitial.keycloakId(),
                "director.sistemas.updated",
                "dir.sistemas.upd@uatf.edu.bo",
                "Director Updated",
                "Sistemas Updated",
                false
        );
        User savedUpdated = userRepository.save(updated);

        assertEquals(savedInitial.id(), savedUpdated.id());
        assertEquals("director.sistemas.updated", savedUpdated.username());
        assertEquals("dir.sistemas.upd@uatf.edu.bo", savedUpdated.email().email());
        assertEquals("Director Updated", savedUpdated.firstName());
        assertFalse(savedUpdated.isActive());
    }

    @Test
    @DisplayName("Should soft delete user by setting isActive to false")
    void shouldSoftDeleteUser() {
        User user = User.create(
                null,
                UUID.randomUUID(),
                "usuario.baja",
                "usuario.baja@uatf.edu.bo",
                "Usuario",
                "Baja",
                true
        );
        User savedUser = userRepository.save(user);
        assertTrue(savedUser.isActive());

        userRepository.delete(savedUser.id());

        Optional<User> foundOpt = userRepository.findById(savedUser.id());
        assertTrue(foundOpt.isPresent(), "Soft-deleted user should still exist in database");
        assertFalse(foundOpt.get().isActive(), "User isActive flag should be false after soft delete");
    }

    @Test
    @DisplayName("Should throw UserNotFoundException when attempting to delete non-existent user")
    void shouldThrowNotFoundExceptionWhenDeletingNonExistentUser() {
        UUID nonExistentId = UUID.randomUUID();
        assertThrows(UserNotFoundException.class, () -> userRepository.delete(nonExistentId));
    }
    @Test
    @DisplayName("Should register a realm role seen for the first time instead of failing the sync (IAM-004)")
    void shouldRegisterUnknownRolesWhenReplacingSnapshot() {
        String newRole = "COORDINADOR_" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        User saved = userRepository.save(User.create(null, UUID.randomUUID(), "coordinador", "coordinador@uatf.edu.bo",
                "Coordinación", "Académica", true));
        try {
            userRepository.replaceRoleSnapshot(saved.id(), Set.of("DIRECTOR", newRole));

            assertEquals(Set.of("DIRECTOR", newRole), Set.copyOf(userRepository.findRoleNamesByUserId(saved.id())));
            Integer newRoleId = jdbcTemplate.queryForObject("SELECT id FROM roles WHERE name = ?", Integer.class, newRole);
            assertTrue(newRoleId > 4, "new roles take ids after the V4 seed");
            assertNull(jdbcTemplate.queryForObject("SELECT description FROM roles WHERE name = ?", String.class, newRole));

            // A second sync with the same role reuses the row.
            userRepository.replaceRoleSnapshot(saved.id(), Set.of(newRole));
            assertEquals(List.of(newRole), userRepository.findRoleNamesByUserId(saved.id()));
            assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM roles WHERE name = ?", Integer.class, newRole));
        } finally {
            jdbcTemplate.update("DELETE FROM user_roles WHERE role_id IN (SELECT id FROM roles WHERE name = ?)", newRole);
            jdbcTemplate.update("DELETE FROM roles WHERE name = ?", newRole);
        }
    }
}
