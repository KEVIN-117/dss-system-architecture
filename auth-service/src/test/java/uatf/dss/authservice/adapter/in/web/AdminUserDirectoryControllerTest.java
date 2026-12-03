package uatf.dss.authservice.adapter.in.web;

import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import uatf.dss.authservice.application.service.AdminAuditRecorder;
import uatf.dss.authservice.domain.model.UserAcademicContext;
import uatf.dss.authservice.application.port.in.AdminUserDirectoryEntry;
import uatf.dss.authservice.application.port.in.AdminUserCursor;
import uatf.dss.authservice.application.port.in.ScrollAdminUsersUseCase;
import uatf.dss.authservice.application.port.in.AdminUserSortField;
import uatf.dss.authservice.application.port.in.SortOrder;
import uatf.dss.authservice.application.port.in.GetAdminUserByIdUseCase;
import uatf.dss.authservice.application.port.in.ListAdminUsersQuery;
import uatf.dss.authservice.application.port.in.ListAdminUsersUseCase;
import uatf.dss.authservice.domain.exception.notfound.UserNotFoundException;
import uatf.dss.authservice.domain.model.AcademicScope;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentCaptor.forClass;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = AdminUserDirectoryController.class)
@TestPropertySource(properties = "app.export.max-rows=3")
class AdminUserDirectoryControllerTest extends BaseWebMvcTest {

    @MockitoBean
    private ListAdminUsersUseCase listUsers;

    @MockitoBean
    private ScrollAdminUsersUseCase scrollUsers;

    @MockitoBean
    private GetAdminUserByIdUseCase getUser;

    @MockitoBean
    private AdminAuditRecorder auditRecorder;

    @Test
    void listRequiresAuthentication() throws Exception {
        mockMvc.perform(get("/admin/users")).andExpect(status().isUnauthorized());
    }

    @Test
    void listRequiresUsersReadPermission() throws Exception {
        mockMvc.perform(get("/admin/users").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_DIRECTOR"))))
                .andExpect(status().isForbidden());
    }

    @Test
    void legacySuperadminRoleWithoutPermissionIsForbidden() throws Exception {
        mockMvc.perform(get("/admin/users").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_SUPERADMIN"))))
                .andExpect(status().isForbidden());
    }

    @Test
    void listReturnsPagedSafeDirectoryAndPassesFilters() throws Exception {
        UUID id = UUID.randomUUID();
        AdminUserDirectoryEntry entry = new AdminUserDirectoryEntry(id, "selene", "selene@uatf.edu.bo", "Selene", "Rojas", true,
                List.of("SUPERADMIN"), AcademicScope.GLOBAL, List.of());
        when(listUsers.execute(any(ListAdminUsersQuery.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(entry), PageRequest.of(1, 10), 21));

        mockMvc.perform(get("/admin/users")
                        .param("q", "selene")
                        .param("active", "true")
                        .param("role", "SUPERADMIN")
                        .param("facultyId", "4")
                        .param("careerId", "INF")
                        .param("page", "1")
                        .param("size", "10")
                        .with(superadmin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].id").value(id.toString()))
                .andExpect(jsonPath("$.content[0].username").value("selene"))
                .andExpect(jsonPath("$.content[0].roles[0]").value("SUPERADMIN"))
                .andExpect(jsonPath("$.content[0].academicScope").value("GLOBAL"))
                .andExpect(jsonPath("$.page").value(1))
                .andExpect(jsonPath("$.size").value(10))
                .andExpect(jsonPath("$.totalElements").value(21))
                .andExpect(jsonPath("$.totalPages").value(3))
                .andExpect(jsonPath("$.pageable").doesNotExist())
                .andExpect(jsonPath("$.number").doesNotExist())
                .andExpect(jsonPath("$.content[0].keycloakId").doesNotExist())
                .andExpect(jsonPath("$.content[0].password").doesNotExist());

        verify(listUsers).execute(new ListAdminUsersQuery("selene", true, "SUPERADMIN", 4, "INF"), PageRequest.of(1, 10));
    }

    @Test
    void listForwardsEveryAllowedOrderRepeatedAndInTheCommaForm() throws Exception {
        when(listUsers.execute(any(ListAdminUsersQuery.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 20), 0));

        mockMvc.perform(get("/admin/users").param("sort", "name,desc").param("sort", "email,asc").with(superadmin()))
                .andExpect(status().isOk());
        mockMvc.perform(get("/admin/users").param("sort", "username").with(superadmin())).andExpect(status().isOk());
        mockMvc.perform(get("/admin/users").param("sort", "active,desc").with(superadmin())).andExpect(status().isOk());

        verify(listUsers).execute(new ListAdminUsersQuery(null, null, null, null, null,
                List.of(new SortOrder<>(AdminUserSortField.NAME, false), new SortOrder<>(AdminUserSortField.EMAIL, true))),
                PageRequest.of(0, 20));
        verify(listUsers).execute(new ListAdminUsersQuery(null, null, null, null, null,
                List.of(new SortOrder<>(AdminUserSortField.USERNAME, true))), PageRequest.of(0, 20));
        verify(listUsers).execute(new ListAdminUsersQuery(null, null, null, null, null,
                List.of(new SortOrder<>(AdminUserSortField.ACTIVE, false))), PageRequest.of(0, 20));
    }

    @Test
    void listRejectsUnknownSortFieldsAndBadDirectionsWith400() throws Exception {
        mockMvc.perform(get("/admin/users").param("sort", "password,asc").with(superadmin()))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/admin/users").param("sort", "username,sideways").with(superadmin()))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/admin/users").param("sort", "username,asc").param("sort", "username,desc").with(superadmin()))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/admin/users").param("sort", "username; DROP TABLE users").with(superadmin()))
                .andExpect(status().isBadRequest());
        verify(listUsers, never()).execute(any(ListAdminUsersQuery.class), any(Pageable.class));
    }

    @Test
    void listAcceptsAnySizeUpToTheMaximumAndDefaultsToTwenty() throws Exception {
        when(listUsers.execute(any(ListAdminUsersQuery.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 500), 0));

        mockMvc.perform(get("/admin/users").param("size", "500").with(superadmin())).andExpect(status().isOk());
        mockMvc.perform(get("/admin/users").param("size", "37").with(superadmin())).andExpect(status().isOk());
        mockMvc.perform(get("/admin/users").with(superadmin())).andExpect(status().isOk());

        var query = new ListAdminUsersQuery(null, null, null, null, null);
        verify(listUsers).execute(query, PageRequest.of(0, 500));
        verify(listUsers).execute(query, PageRequest.of(0, 37));
        verify(listUsers).execute(query, PageRequest.of(0, 20));
    }

    @Test
    void listRejectsInvalidPaginationWithAClearProblemDetailAndNeverCorrectsIt() throws Exception {
        for (String size : new String[] {"501", "0", "-1", "abc"}) {
            mockMvc.perform(get("/admin/users").param("size", size).with(superadmin()))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.detail").value("El tamaño de página debe estar entre 1 y 500."));
        }
        for (String page : new String[] {"-1", "abc"}) {
            mockMvc.perform(get("/admin/users").param("page", page).with(superadmin()))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.detail").value("La página debe ser un número mayor o igual que 0."));
        }
        mockMvc.perform(get("/admin/users").param("page", "2147483647").param("size", "500").with(superadmin()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("La página solicitada está fuera de rango."));
        verify(listUsers, never()).execute(any(ListAdminUsersQuery.class), any(Pageable.class));
    }

    @Test
    void listRejectsInvalidFilters() throws Exception {
        mockMvc.perform(get("/admin/users").param("careerId", "TOOLONG").with(superadmin()))
                .andExpect(status().isBadRequest());
    }

    @Test
    void listRejectsMoreThanThreeSorts() throws Exception {
        mockMvc.perform(get("/admin/users").param("sort", "username").param("sort", "name")
                        .param("sort", "email").param("sort", "active").with(superadmin()))
                .andExpect(status().isBadRequest());
    }

    private static org.springframework.test.web.servlet.request.RequestPostProcessor exporter() {
        return jwt().jwt(token -> token.subject("kc-ana").claim("preferred_username", "ana.admin"))
                .authorities(new SimpleGrantedAuthority("iam:users:export"));
    }

    @Test
    void exportRequiresTheExportPermissionEvenWithReadPermission() throws Exception {
        mockMvc.perform(get("/admin/users/export").with(superadmin())).andExpect(status().isForbidden());
        mockMvc.perform(get("/admin/users/export")).andExpect(status().isUnauthorized());
        verify(listUsers, never()).execute(any(ListAdminUsersQuery.class), any(Pageable.class));
    }

    @Test
    void exportStreamsTheFilteredRowsAsCsvWithBomAndHeaders() throws Exception {
        var audit = mock(AdminAuditRecorder.PendingAudit.class);
        when(auditRecorder.begin(any())).thenReturn(audit);
        var entry = new AdminUserDirectoryEntry(UUID.randomUUID(), "selene", "selene@uatf.edu.bo", "Selene", "=Rojas", true,
                List.of("DIRECTOR", "SUPERADMIN"), AcademicScope.CAREER,
                List.of(new UserAcademicContext(UUID.randomUUID(), UUID.randomUUID(), 4, "INF")));
        when(listUsers.execute(any(ListAdminUsersQuery.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(entry), PageRequest.of(0, 1), 1));
        when(scrollUsers.execute(any(ListAdminUsersQuery.class), any(), anyInt())).thenReturn(List.of(entry));
        var sort = List.of(new SortOrder<>(AdminUserSortField.NAME, false));

        var started = mockMvc.perform(get("/admin/users/export").param("q", "sel").param("active", "true")
                        .param("role", "DIRECTOR").param("facultyId", "4").param("careerId", "INF")
                        .param("sort", "name,desc").param("page", "5").param("size", "7").with(exporter()))
                .andExpect(request().asyncStarted())
                .andReturn();
        mockMvc.perform(asyncDispatch(started))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "text/csv;charset=UTF-8"))
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("Content-Disposition",
                        org.hamcrest.Matchers.matchesPattern("attachment; filename=\"usuarios-\\d{8}-\\d{4}\\.csv\"")))
                .andExpect(content().string("\uFEFFUsuario,Nombre,Apellido,Correo electrónico,Roles,Alcance académico,"
                        + "Contexto académico,Estado\r\n"
                        + "selene,Selene,'=Rojas,selene@uatf.edu.bo,DIRECTOR; SUPERADMIN,CAREER,Facultad 4 · Carrera INF,Activo\r\n"));

        // Same filters and order as the list, no page/size from the caller: a count probe, then a keyset batch.
        var query = new ListAdminUsersQuery("sel", true, "DIRECTOR", 4, "INF", sort);
        verify(listUsers).execute(query, PageRequest.of(0, 1));
        verify(scrollUsers).execute(query, null, 100);
        var operation = forClass(AdminAuditRecorder.Operation.class);
        verify(auditRecorder).begin(operation.capture());
        verify(auditRecorder, never()).recordLocal(any(), any(), any());
        // The PENDING row is committed before streaming; the stream completes it with the row count.
        verify(audit).succeeded(java.util.Map.of("rows", 1L));
        verify(audit, never()).failed(any());
        assertThat(operation.getValue().action()).isEqualTo("USERS_EXPORTED");
        assertThat(operation.getValue().actor().username()).isEqualTo("ana.admin");
        assertThat(operation.getValue().before().get().get("filters").toString())
                .contains("q=sel", "active=true", "role=DIRECTOR", "facultyId=4", "careerId=INF", "sort=name,desc");
    }

    @Test
    void exportOverTheCapIs422BeforeStreamingAndIsAudited() throws Exception {
        when(auditRecorder.recordLocal(any(), any(), any())).thenAnswer(invocation ->
                ((java.util.function.Supplier<?>) invocation.getArgument(1)).get());
        when(listUsers.execute(any(ListAdminUsersQuery.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 1), 4));

        mockMvc.perform(get("/admin/users/export").with(exporter()))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.detail").value("La exportación supera el máximo de 3 filas; aplica más filtros."));

        verify(listUsers).execute(any(ListAdminUsersQuery.class), any(Pageable.class));
        verify(scrollUsers, never()).execute(any(), any(), anyInt());
        verify(auditRecorder).recordLocal(any(), any(), any());
        verify(auditRecorder, never()).begin(any());
    }

    @Test
    void exportIsRefusedWith503AndSendsNothingWhenTheAuditRowCannotBeWritten() throws Exception {
        when(auditRecorder.begin(any())).thenThrow(new IllegalStateException("db down"));
        when(listUsers.execute(any(ListAdminUsersQuery.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 1), 1));

        mockMvc.perform(get("/admin/users/export").with(exporter()))
                .andExpect(status().isServiceUnavailable())
                .andExpect(request().asyncNotStarted())
                .andExpect(jsonPath("$.detail").value("No se pudo registrar la auditoría de la exportación; inténtalo más tarde."));

        // Only the count probe ran: no batch was read and no CsvWriter body was ever built.
        verify(listUsers).execute(any(ListAdminUsersQuery.class), any(Pageable.class));
        verify(scrollUsers, never()).execute(any(), any(), anyInt());
    }

    @Test
    void exportRejectsInvalidSort() throws Exception {
        mockMvc.perform(get("/admin/users/export").param("sort", "password,asc").with(exporter()))
                .andExpect(status().isBadRequest());
        verify(listUsers, never()).execute(any(ListAdminUsersQuery.class), any(Pageable.class));
    }

    @Test
    void exportContinuesFromTheLastRowOfEachFullBatchUntilAShortBatch() throws Exception {
        var audit = mock(AdminAuditRecorder.PendingAudit.class);
        when(auditRecorder.begin(any())).thenReturn(audit);
        when(listUsers.execute(any(ListAdminUsersQuery.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 1), 1));
        List<AdminUserDirectoryEntry> full = new java.util.ArrayList<>();
        for (int i = 0; i < 100; i++) {
            full.add(new AdminUserDirectoryEntry(UUID.randomUUID(), "user-%03d".formatted(i), "u%d@uatf.edu.bo".formatted(i),
                    "Ana", "Flores", true, List.of(), AcademicScope.GLOBAL, List.of()));
        }
        var firstCursor = AdminUserCursor.after(full.getLast(), List.of(new SortOrder<>(AdminUserSortField.USERNAME, true)));
        when(scrollUsers.execute(any(), org.mockito.ArgumentMatchers.isNull(), anyInt())).thenReturn(full);
        when(scrollUsers.execute(any(), org.mockito.ArgumentMatchers.eq(firstCursor), anyInt())).thenReturn(List.of());

        var started = mockMvc.perform(get("/admin/users/export").with(exporter())).andExpect(request().asyncStarted()).andReturn();
        mockMvc.perform(asyncDispatch(started)).andExpect(status().isOk());

        verify(scrollUsers, org.mockito.Mockito.times(2)).execute(any(), any(), anyInt());
        verify(scrollUsers).execute(any(), org.mockito.ArgumentMatchers.eq(firstCursor), org.mockito.ArgumentMatchers.eq(100));
        verify(audit).succeeded(java.util.Map.of("rows", 100L));
    }

    @Test
    void exportNeverWritesTheSameUserTwiceWhenAnEditMovedItPastTheCursor() throws Exception {
        var audit = mock(AdminAuditRecorder.PendingAudit.class);
        when(auditRecorder.begin(any())).thenReturn(audit);
        when(listUsers.execute(any(ListAdminUsersQuery.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 1), 1));
        List<AdminUserDirectoryEntry> full = new java.util.ArrayList<>();
        for (int i = 0; i < 100; i++) {
            full.add(new AdminUserDirectoryEntry(UUID.randomUUID(), "user-%03d".formatted(i), "u%d@uatf.edu.bo".formatted(i),
                    "Ana", "Flores", true, List.of(), AcademicScope.GLOBAL, List.of()));
        }
        // The first user was renamed after being exported, so the next batch returns it again, followed by a new one.
        var second = List.of(full.getFirst(), new AdminUserDirectoryEntry(UUID.randomUUID(), "zz-new", "zz@uatf.edu.bo",
                "Zoe", "Zeta", true, List.of(), AcademicScope.GLOBAL, List.of()));
        var firstCursor = AdminUserCursor.after(full.getLast(), List.of(new SortOrder<>(AdminUserSortField.USERNAME, true)));
        when(scrollUsers.execute(any(), org.mockito.ArgumentMatchers.isNull(), anyInt())).thenReturn(full);
        when(scrollUsers.execute(any(), org.mockito.ArgumentMatchers.eq(firstCursor), anyInt())).thenReturn(second);

        var started = mockMvc.perform(get("/admin/users/export").with(exporter())).andExpect(request().asyncStarted()).andReturn();
        var csv = mockMvc.perform(asyncDispatch(started)).andExpect(status().isOk()).andReturn()
                .getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);

        assertThat(csv.lines().filter(line -> line.contains("user-000,")).count()).isEqualTo(1);
        assertThat(csv).contains("zz-new,");
        verify(audit).succeeded(java.util.Map.of("rows", 101L));
    }

    @Test
    void detailReturnsSafeUserForSuperadmin() throws Exception {
        UUID id = UUID.randomUUID();
        when(getUser.execute(id)).thenReturn(new AdminUserDirectoryEntry(id, "selene", "selene@uatf.edu.bo", "Selene", "Rojas", true,
                List.of("SUPERADMIN"), AcademicScope.GLOBAL, List.of()));

        mockMvc.perform(get("/admin/users/{id}", id).with(superadmin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id.toString()))
                .andExpect(jsonPath("$.email").value("selene@uatf.edu.bo"))
                .andExpect(jsonPath("$.keycloakId").doesNotExist());
    }

    @Test
    void detailRequiresSuperadmin() throws Exception {
        mockMvc.perform(get("/admin/users/{id}", UUID.randomUUID())
                        .with(jwt().authorities(new SimpleGrantedAuthority("ROLE_DIRECTOR"))))
                .andExpect(status().isForbidden());
    }

    @Test
    void detailReturns404WhenUserDoesNotExist() throws Exception {
        UUID id = UUID.randomUUID();
        when(getUser.execute(id)).thenThrow(new UserNotFoundException());
        mockMvc.perform(get("/admin/users/{id}", id).with(superadmin()))
                .andExpect(status().isNotFound());
    }

    @Test
    void detailRejectsMalformedLocalUuid() throws Exception {
        mockMvc.perform(get("/admin/users/not-a-uuid").with(superadmin()))
                .andExpect(status().isBadRequest());
    }

    private static org.springframework.test.web.servlet.request.RequestPostProcessor superadmin() {
        return jwt().authorities(new SimpleGrantedAuthority("iam:users:read"));
    }
}
