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
import uatf.dss.authservice.application.port.in.AdminAuditCursor;
import uatf.dss.authservice.application.port.in.AdminAuditSortField;
import uatf.dss.authservice.application.port.in.ListAdminAuditQuery;
import uatf.dss.authservice.application.port.in.ListAdminAuditUseCase;
import uatf.dss.authservice.application.port.in.ScrollAdminAuditUseCase;
import uatf.dss.authservice.application.port.in.SortOrder;
import uatf.dss.authservice.domain.exception.validation.ValidationException;
import uatf.dss.authservice.domain.model.audit.AdminAuditEntry;
import uatf.dss.authservice.domain.model.audit.AuditActor;
import uatf.dss.authservice.domain.model.audit.AuditOutcome;
import uatf.dss.authservice.domain.model.audit.AuditTargetType;

import java.time.Instant;
import java.util.List;
import java.util.Map;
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
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = AdminAuditController.class)
@TestPropertySource(properties = "app.export.max-rows=3")
class AdminAuditControllerTest extends BaseWebMvcTest {

    private static final String PATH = "/admin/iam/audit";

    @MockitoBean
    private ListAdminAuditUseCase useCase;

    @MockitoBean
    private ScrollAdminAuditUseCase scrollUseCase;

    @MockitoBean
    private AdminAuditRecorder auditRecorder;

    private static SimpleGrantedAuthority auditRead() {
        return new SimpleGrantedAuthority("iam:audit:read");
    }

    @Test
    void unauthenticatedIsRejected() throws Exception {
        mockMvc.perform(get(PATH)).andExpect(status().isUnauthorized());
    }

    @Test
    void requiresAuditReadPermission() throws Exception {
        mockMvc.perform(get(PATH).with(jwt().authorities(new SimpleGrantedAuthority("ROLE_SUPERADMIN"),
                        new SimpleGrantedAuthority("iam:users:read"))))
                .andExpect(status().isForbidden());
        verify(useCase, never()).execute(any(), any(Pageable.class));
    }

    @Test
    void returnsTheFilteredPageNewestFirstWithoutCaching() throws Exception {
        AdminAuditEntry entry = new AdminAuditEntry(UUID.fromString("0f6c1a2e-0000-4000-8000-000000000001"),
                Instant.parse("2026-11-20T10:00:00Z"), new AuditActor("kc-1", "ana.admin", "203.0.113.9"),
                "USER_ACADEMIC_CONTEXTS_REPLACED", AuditTargetType.USER, "u-1", null,
                Map.of("academicContexts", List.of()), AuditOutcome.SUCCESS, null, Instant.parse("2026-11-20T10:00:00Z"));
        ListAdminAuditQuery expected = new ListAdminAuditQuery("ana.admin", "USER_ACADEMIC_CONTEXTS_REPLACED",
                null, List.of(AuditTargetType.USER), "u-1", AuditOutcome.SUCCESS, Instant.parse("2026-11-01T00:00:00Z"),
                Instant.parse("2026-12-01T00:00:00Z"), List.of());
        when(useCase.execute(expected, PageRequest.of(1, 10))).thenReturn(new PageImpl<>(List.of(entry), PageRequest.of(1, 10), 11));

        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead()))
                        .param("actor", "ana.admin")
                        .param("action", "USER_ACADEMIC_CONTEXTS_REPLACED")
                        .param("targetType", "USER")
                        .param("targetId", "u-1")
                        .param("outcome", "SUCCESS")
                        .param("from", "2026-11-01T00:00:00Z")
                        .param("to", "2026-12-01T00:00:00Z")
                        .param("page", "1")
                        .param("size", "10"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.totalElements").value(11))
                .andExpect(jsonPath("$.content[0].action").value("USER_ACADEMIC_CONTEXTS_REPLACED"))
                .andExpect(jsonPath("$.content[0].actor.username").value("ana.admin"))
                .andExpect(jsonPath("$.content[0].actor.ipAddress").value("203.0.113.9"))
                .andExpect(jsonPath("$.content[0].outcome").value("SUCCESS"));
        verify(useCase).execute(expected, PageRequest.of(1, 10));
    }

    @Test
    void appliesDefaultPagination() throws Exception {
        when(useCase.execute(any(), any(Pageable.class))).thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 20), 0));

        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead()))).andExpect(status().isOk());

        verify(useCase).execute(new ListAdminAuditQuery(null, null, null, null, null, null, null, null, List.of()),
                PageRequest.of(0, 20));
    }

    @Test
    void rejectsInvalidParameters() throws Exception {
        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("targetType", "PLANET"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("from", "ayer"))
                .andExpect(status().isBadRequest());
        verify(useCase, never()).execute(any(), any(Pageable.class));
    }

    @Test
    void acceptsAnySizeUpToTheConfiguredMaximum() throws Exception {
        when(useCase.execute(any(), any(Pageable.class))).thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 500), 0));

        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("size", "500")).andExpect(status().isOk());
        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("size", "37")).andExpect(status().isOk());
        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("size", "1")).andExpect(status().isOk());

        var query = new ListAdminAuditQuery(null, null, null, null, null, null, null, null, List.of());
        verify(useCase).execute(query, PageRequest.of(0, 500));
        verify(useCase).execute(query, PageRequest.of(0, 37));
    }

    @Test
    void rejectsInvalidPaginationWithAClearSpanishProblemDetailAndNeverCorrectsIt() throws Exception {
        for (String size : new String[] {"501", "0", "-5", "abc"}) {
            mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("size", size))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.detail").value("El tamaño de página debe estar entre 1 y 500."));
        }
        for (String page : new String[] {"-1", "abc"}) {
            mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("page", page))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.detail").value("La página debe ser un número mayor o igual que 0."));
        }
        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("page", "4294968").param("size", "500"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("La página solicitada está fuera de rango."));
        verify(useCase, never()).execute(any(), any(Pageable.class));
    }

    @Test
    void rejectsMoreThanThreeSortsAndSortFieldsOutsideTheAllowlist() throws Exception {
        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead()))
                        .param("sort", "occurredAt,asc").param("sort", "actor,asc")
                        .param("sort", "action,asc").param("sort", "outcome,asc"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("sort", "afterState,desc"))
                .andExpect(status().isBadRequest());
        verify(useCase, never()).execute(any(), any(Pageable.class));
    }

    @Test
    void serializesTheAdminAuditPageShapeWithAZeroBasedPage() throws Exception {
        when(useCase.execute(any(), any(Pageable.class))).thenReturn(new PageImpl<>(List.of(), PageRequest.of(2, 20), 45));

        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("page", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isArray())
                .andExpect(jsonPath("$.page").value(2))
                .andExpect(jsonPath("$.size").value(20))
                .andExpect(jsonPath("$.totalElements").value(45))
                .andExpect(jsonPath("$.totalPages").value(3))
                .andExpect(jsonPath("$.pageable").doesNotExist())
                .andExpect(jsonPath("$.number").doesNotExist());
    }

    @Test
    void forwardsSearchMultipleTargetTypesAndEveryAllowedOrder() throws Exception {
        when(useCase.execute(any(), any(Pageable.class))).thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 20), 0));

        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead()))
                        .param("q", "ana_%")
                        .param("targetType", "USER").param("targetType", "CLIENT")
                        .param("sort", "actor,asc").param("sort", "outcome,desc"))
                .andExpect(status().isOk());
        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead()))
                        .param("sort", "occurredAt,asc").param("sort", "action,desc"))
                .andExpect(status().isOk());

        verify(useCase).execute(new ListAdminAuditQuery(null, null, "ana_%", List.of(AuditTargetType.USER, AuditTargetType.CLIENT),
                null, null, null, null,
                List.of(new SortOrder<>(AdminAuditSortField.ACTOR, true), new SortOrder<>(AdminAuditSortField.OUTCOME, false))),
                PageRequest.of(0, 20));
        verify(useCase).execute(new ListAdminAuditQuery(null, null, null, List.of(), null, null, null, null,
                List.of(new SortOrder<>(AdminAuditSortField.OCCURRED_AT, true), new SortOrder<>(AdminAuditSortField.ACTION, false))),
                PageRequest.of(0, 20));
    }

    @Test
    void rejectsUnknownSortFieldsBadDirectionsAndOversizedSearch() throws Exception {
        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("sort", "beforeState,asc"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("sort", "actor,up"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("q", "a".repeat(121)))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead())).param("targetType", "USER").param("targetType", "PLANET"))
                .andExpect(status().isBadRequest());
        verify(useCase, never()).execute(any(), any(Pageable.class));
    }

    @Test
    void invalidDateRangeIsABadRequest() throws Exception {
        when(useCase.execute(any(), any(Pageable.class))).thenThrow(new ValidationException("El inicio del rango de fechas debe ser anterior al final."));

        mockMvc.perform(get(PATH).with(jwt().authorities(auditRead()))
                        .param("from", "2026-12-01T00:00:00Z").param("to", "2026-11-01T00:00:00Z"))
                .andExpect(status().isBadRequest());
    }

    private static org.springframework.test.web.servlet.request.RequestPostProcessor exporter() {
        return jwt().jwt(token -> token.subject("kc-ana").claim("preferred_username", "ana.admin"))
                .authorities(new SimpleGrantedAuthority("iam:audit:export"));
    }

    @Test
    void exportRequiresTheExportPermissionEvenWithReadPermission() throws Exception {
        mockMvc.perform(get(PATH + "/export").with(jwt().authorities(auditRead()))).andExpect(status().isForbidden());
        mockMvc.perform(get(PATH + "/export")).andExpect(status().isUnauthorized());
        verify(useCase, never()).execute(any(), any(Pageable.class));
    }

    @Test
    void exportStreamsTheFilteredRowsAsCsvWithBomAndHeaders() throws Exception {
        var audit = mock(AdminAuditRecorder.PendingAudit.class);
        when(auditRecorder.begin(any())).thenReturn(audit);
        AdminAuditEntry entry = new AdminAuditEntry(UUID.fromString("0f6c1a2e-0000-4000-8000-000000000001"),
                Instant.parse("2026-11-20T10:00:00Z"), new AuditActor("kc-1", "ana.admin", "203.0.113.9"),
                "USER_CREATED", AuditTargetType.USER, "u-1", null, Map.of("password", "x"), AuditOutcome.SUCCESS, null,
                Instant.parse("2026-11-20T10:00:00Z"));
        when(useCase.execute(any(), any(Pageable.class))).thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 1), 1));
        when(scrollUseCase.execute(any(), any(), anyInt())).thenReturn(List.of(entry));
        var sort = List.of(new SortOrder<>(AdminAuditSortField.ACTOR, true));

        var started = mockMvc.perform(get(PATH + "/export").with(exporter())
                        .param("actor", "ana.admin").param("q", "ana").param("targetType", "USER")
                        .param("outcome", "SUCCESS").param("from", "2026-11-01T00:00:00Z")
                        .param("sort", "actor,asc").param("page", "9").param("size", "50"))
                .andExpect(request().asyncStarted())
                .andReturn();
        mockMvc.perform(asyncDispatch(started))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "text/csv;charset=UTF-8"))
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("Content-Disposition",
                        org.hamcrest.Matchers.matchesPattern("attachment; filename=\"auditoria-\\d{8}-\\d{4}\\.csv\"")))
                .andExpect(content().string("\uFEFFFecha,Actor,Acción,Tipo de objetivo,Objetivo,Resultado\r\n"
                        + "2026-11-20T10:00:00Z,ana.admin,USER_CREATED,USER,u-1,SUCCESS\r\n"));

        Instant from = Instant.parse("2026-11-01T00:00:00Z");
        var filters = new ListAdminAuditQuery("ana.admin", null, "ana", List.of(AuditTargetType.USER), null,
                AuditOutcome.SUCCESS, from, null, sort);
        verify(useCase).execute(filters, PageRequest.of(0, 1));
        // The export scans by keyset (no page/offset): first batch from the start, same filters and order.
        verify(scrollUseCase).execute(filters, null, 100);
        var operation = forClass(AdminAuditRecorder.Operation.class);
        verify(auditRecorder).begin(operation.capture());
        verify(auditRecorder, never()).recordLocal(any(), any(), any());
        // The PENDING row is committed before streaming; the stream completes it with the row count.
        verify(audit).succeeded(java.util.Map.of("rows", 1L));
        verify(audit, never()).failed(any());
        assertThat(operation.getValue().action()).isEqualTo("AUDIT_EXPORTED");
        assertThat(operation.getValue().before().get().get("filters").toString())
                .contains("actor=ana.admin", "q=ana", "targetType=[USER]", "outcome=SUCCESS", "sort=actor,asc");
    }

    @Test
    void exportContinuesFromTheLastRowOfEachFullBatchUntilAShortBatch() throws Exception {
        var audit = mock(AdminAuditRecorder.PendingAudit.class);
        when(auditRecorder.begin(any())).thenReturn(audit);
        when(useCase.execute(any(), any(Pageable.class))).thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 1), 1));
        Instant base = Instant.parse("2026-11-20T10:00:00Z");
        List<AdminAuditEntry> full = new java.util.ArrayList<>();
        for (int i = 0; i < 100; i++) {
            full.add(new AdminAuditEntry(UUID.randomUUID(), base.minusSeconds(i), new AuditActor("kc-1", "ana.admin", null),
                    "USER_CREATED", AuditTargetType.USER, "u-" + i, null, null, AuditOutcome.SUCCESS, null, base));
        }
        var firstCursor = AdminAuditCursor.after(full.getLast(), List.of(new SortOrder<>(AdminAuditSortField.OCCURRED_AT, false)));
        when(scrollUseCase.execute(any(), org.mockito.ArgumentMatchers.isNull(), anyInt())).thenReturn(full);
        when(scrollUseCase.execute(any(), org.mockito.ArgumentMatchers.eq(firstCursor), anyInt())).thenReturn(List.of());

        var started = mockMvc.perform(get(PATH + "/export").with(exporter())).andExpect(request().asyncStarted()).andReturn();
        mockMvc.perform(asyncDispatch(started)).andExpect(status().isOk());

        verify(scrollUseCase, org.mockito.Mockito.times(2)).execute(any(), any(), anyInt());
        verify(scrollUseCase).execute(any(), org.mockito.ArgumentMatchers.eq(firstCursor), org.mockito.ArgumentMatchers.eq(100));
        verify(audit).succeeded(java.util.Map.of("rows", 100L));
    }

    @Test
    void exportOverTheCapIs422BeforeStreamingAndIsAudited() throws Exception {
        when(auditRecorder.recordLocal(any(), any(), any())).thenAnswer(invocation ->
                ((java.util.function.Supplier<?>) invocation.getArgument(1)).get());
        when(useCase.execute(any(), any(Pageable.class))).thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 1), 4));

        mockMvc.perform(get(PATH + "/export").with(exporter()))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.detail").value("La exportación supera el máximo de 3 filas; aplica más filtros."));

        verify(useCase).execute(any(), any(Pageable.class));
        verify(auditRecorder).recordLocal(any(), any(), any());
        verify(auditRecorder, never()).begin(any());
    }

    @Test
    void exportIsRefusedWith503AndSendsNothingWhenTheAuditRowCannotBeWritten() throws Exception {
        when(auditRecorder.begin(any())).thenThrow(new IllegalStateException("db down"));
        when(useCase.execute(any(), any(Pageable.class))).thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 1), 1));

        mockMvc.perform(get("/admin/iam/audit/export").with(exporter()))
                .andExpect(status().isServiceUnavailable())
                .andExpect(request().asyncNotStarted())
                .andExpect(jsonPath("$.detail").value("No se pudo registrar la auditoría de la exportación; inténtalo más tarde."));

        // Only the count probe ran: no batch was read and no CsvWriter body was ever built.
        verify(useCase).execute(any(), any(Pageable.class));
    }

    @Test
    void exportRejectsInvalidSortAndDateRange() throws Exception {
        mockMvc.perform(get(PATH + "/export").with(exporter()).param("sort", "beforeState,asc"))
                .andExpect(status().isBadRequest());
        when(useCase.execute(any(), any(Pageable.class))).thenThrow(new ValidationException("El inicio del rango de fechas debe ser anterior al final."));
        mockMvc.perform(get(PATH + "/export").with(exporter())
                        .param("from", "2026-12-01T00:00:00Z").param("to", "2026-11-01T00:00:00Z"))
                .andExpect(status().isBadRequest());
        verify(auditRecorder, never()).recordLocal(any(), any(), any());
    }
}
