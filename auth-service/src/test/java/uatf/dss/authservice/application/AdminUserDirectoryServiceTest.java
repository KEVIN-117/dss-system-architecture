package uatf.dss.authservice.application;

import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import uatf.dss.authservice.application.port.in.AdminUserCursor;
import uatf.dss.authservice.application.port.in.AdminUserSortField;
import uatf.dss.authservice.application.port.in.SortOrder;
import uatf.dss.authservice.application.port.in.ListAdminUsersQuery;
import uatf.dss.authservice.application.port.out.AcademicContextRepository;
import uatf.dss.authservice.application.port.out.UserRepository;
import uatf.dss.authservice.application.service.AcademicScopeResolver;
import uatf.dss.authservice.application.service.AdminUserDirectoryService;
import uatf.dss.authservice.domain.exception.notfound.UserNotFoundException;
import uatf.dss.authservice.domain.model.AcademicScope;
import uatf.dss.authservice.domain.model.Email;
import uatf.dss.authservice.domain.model.User;
import uatf.dss.authservice.domain.model.UserAcademicContext;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AdminUserDirectoryServiceTest {

    private final UserRepository users = org.mockito.Mockito.mock(UserRepository.class);
    private final AcademicContextRepository contexts = org.mockito.Mockito.mock(AcademicContextRepository.class);
    private final AcademicScopeResolver scopeResolver = org.mockito.Mockito.mock(AcademicScopeResolver.class);
    private final AdminUserDirectoryService service = new AdminUserDirectoryService(users, contexts, scopeResolver);

    @Test
    void listsUsersWithRolesContextsAndPaginationMetadata() {
        UUID id = UUID.randomUUID();
        User user = user(id);
        var academicContext = new UserAcademicContext(UUID.randomUUID(), id, 4, "INF");
        var pageable = PageRequest.of(2, 10);
        when(users.searchDirectory("ana", true, "DECANO", 4, "INF",
                List.of(new SortOrder<>(AdminUserSortField.USERNAME, true)), pageable))
                .thenReturn(new PageImpl<>(List.of(user), pageable, 21));
        when(users.findRoleNamesByUserIds(List.of(id))).thenReturn(java.util.Map.of(id, List.of("DECANO", "ANALYST")));
        when(contexts.findAllByUserIds(List.of(id))).thenReturn(java.util.Map.of(id, List.of(academicContext)));
        when(scopeResolver.resolve(user.keycloakId().toString())).thenReturn(AcademicScope.FACULTY);

        var result = service.execute(new ListAdminUsersQuery("ana", true, "DECANO", 4, "INF"), pageable);

        assertEquals(2, result.getNumber());
        assertEquals(10, result.getSize());
        assertEquals(21, result.getTotalElements());
        assertEquals(3, result.getTotalPages());
        assertEquals(List.of("ANALYST", "DECANO"), result.getContent().getFirst().roles());
        assertEquals(List.of(academicContext), result.getContent().getFirst().academicContexts());
        assertEquals(AcademicScope.FACULTY, result.getContent().getFirst().academicScope());
    }

    @Test
    void scrollsUsersAfterACursorWithTheirRolesAndContexts() {
        UUID id = UUID.randomUUID();
        User user = user(id);
        var sort = List.of(new SortOrder<>(AdminUserSortField.NAME, true));
        var cursor = new AdminUserCursor(List.of("Zeta", "Zoe"), UUID.randomUUID());
        when(users.scrollDirectory("ana", null, null, null, null, sort, cursor, 100)).thenReturn(List.of(user));
        when(users.findRoleNamesByUserIds(List.of(id))).thenReturn(java.util.Map.of(id, List.of("DECANO")));
        when(contexts.findAllByUserIds(List.of(id))).thenReturn(java.util.Map.of());
        when(scopeResolver.resolve(user.keycloakId().toString())).thenReturn(AcademicScope.GLOBAL);

        var batch = service.execute(new ListAdminUsersQuery("ana", null, null, null, null, sort), cursor, 100);

        assertEquals(1, batch.size());
        assertEquals(List.of("DECANO"), batch.getFirst().roles());
        assertEquals(List.of(), batch.getFirst().academicContexts());
    }

    @Test
    void theCursorOfANameSortHoldsLastNameThenFirstNameAndIsNullSafe() {
        var entry = new uatf.dss.authservice.application.port.in.AdminUserDirectoryEntry(UUID.randomUUID(), "ana",
                "ana@uatf.edu.bo", null, "Flores", true, List.of(), AcademicScope.GLOBAL, List.of());

        var cursor = AdminUserCursor.after(entry, List.of(new SortOrder<>(AdminUserSortField.NAME, false),
                new SortOrder<>(AdminUserSortField.ACTIVE, true)));

        assertEquals(java.util.Arrays.asList("Flores", null, true), cursor.sortValues());
        assertEquals(entry.id(), cursor.id());
    }

    @Test
    void returnsUserDetailByLocalId() {
        UUID id = UUID.randomUUID();
        User user = user(id);
        when(users.findById(id)).thenReturn(Optional.of(user));
        when(scopeResolver.resolve(user.keycloakId().toString())).thenReturn(AcademicScope.GLOBAL);
        when(users.findRoleNamesByUserId(id)).thenReturn(List.of("SUPERADMIN"));
        when(contexts.findAllByUserId(id)).thenReturn(List.of());

        var result = service.execute(id);

        assertEquals(id, result.id());
        assertEquals("ana", result.username());
        assertEquals(List.of("SUPERADMIN"), result.roles());
        assertEquals(AcademicScope.GLOBAL, result.academicScope());
    }

    @Test
    void missingUserDetailThrowsNotFound() {
        UUID id = UUID.randomUUID();
        when(users.findById(id)).thenReturn(Optional.empty());
        assertThrows(UserNotFoundException.class, () -> service.execute(id));
        verify(contexts, org.mockito.Mockito.never()).findAllByUserId(id);
    }

    private static User user(UUID id) {
        return new User(id, UUID.randomUUID(), "ana", new Email("ana@uatf.edu.bo"), "Ana", "Flores", true);
    }
}
