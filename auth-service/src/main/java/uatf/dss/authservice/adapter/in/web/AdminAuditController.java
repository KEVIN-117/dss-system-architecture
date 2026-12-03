package uatf.dss.authservice.adapter.in.web;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import uatf.dss.authservice.application.port.in.AdminAuditCursor;
import uatf.dss.authservice.application.port.in.AdminAuditSortField;
import uatf.dss.authservice.application.port.in.ListAdminAuditQuery;
import uatf.dss.authservice.application.port.in.ListAdminAuditUseCase;
import uatf.dss.authservice.application.port.in.PagedResult;
import uatf.dss.authservice.application.port.in.ScrollAdminAuditUseCase;
import uatf.dss.authservice.application.service.AdminAuditRecorder;
import uatf.dss.authservice.domain.exception.validation.ExportLimitExceededException;
import uatf.dss.authservice.domain.model.audit.AdminAuditEntry;
import uatf.dss.authservice.domain.model.audit.AuditOutcome;
import uatf.dss.authservice.domain.model.audit.AuditTargetType;

import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;

@Validated
@RestController
@RequestMapping("/admin/iam/audit")
@Tag(name = "Administración")
@SecurityRequirement(name = "bearerAuth")
public class AdminAuditController {

    private static final List<String> COLUMNS = List.of("Fecha", "Actor", "Acción", "Tipo de objetivo", "Objetivo",
            "Resultado");

    private final ListAdminAuditUseCase listAudit;
    private final ScrollAdminAuditUseCase scrollAudit;
    private final AdminAuditRecorder auditRecorder;
    private final int exportMaxRows;
    private final Clock clock = Clock.systemUTC();

    public AdminAuditController(ListAdminAuditUseCase listAudit, ScrollAdminAuditUseCase scrollAudit,
                                AdminAuditRecorder auditRecorder,
                                @Value("${app.export.max-rows:10000}") int exportMaxRows) {
        this.listAudit = listAudit;
        this.scrollAudit = scrollAudit;
        this.auditRecorder = auditRecorder;
        this.exportMaxRows = exportMaxRows;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('iam:audit:read')")
    @Parameter(name = "sort", in = ParameterIn.QUERY, array = @ArraySchema(schema = @Schema(type = "string")),
            description = "Orden `campo,asc|desc`; se puede repetir (máximo 3). Campos: occurredAt, actor, action, outcome")
    @Parameter(name = "page", in = ParameterIn.QUERY, description = "Página, desde 0",
            schema = @Schema(type = "integer", minimum = "0", defaultValue = "0"))
    @Parameter(name = "size", in = ParameterIn.QUERY,
            description = "Filas por página, de 1 al máximo configurado (app.pagination.max-page-size, 500 por defecto)",
            schema = @Schema(type = "integer", minimum = "1", maximum = "500", defaultValue = "20"))
    @Operation(summary = "Consultar la auditoría de operaciones administrativas",
            description = "Paginada y ordenable; por defecto de la más reciente a la más antigua (occurredAt desc). "
                    + "Siempre se desempata por id descendente. Requiere el permiso iam:audit:read.")
    public ResponseEntity<PagedResult<AdminAuditEntry>> list(
            @Parameter(description = "Keycloak id o username exacto de quien hizo la operación")
            @RequestParam(required = false) @Size(max = 255) String actor,
            @Parameter(description = "Acción exacta, por ejemplo USER_ACADEMIC_CONTEXTS_REPLACED")
            @RequestParam(required = false) @Size(max = 100) String action,
            @Parameter(description = "Búsqueda parcial, sin distinguir mayúsculas, por actor (username o Keycloak id), acción o id del objetivo")
            @RequestParam(required = false) @Size(max = 120) String q,
            @Parameter(description = "Tipo de objetivo; se puede repetir para admitir varios")
            @RequestParam(required = false) @Size(max = 4) List<AuditTargetType> targetType,
            @RequestParam(required = false) @Size(max = 255) String targetId,
            @RequestParam(required = false) AuditOutcome outcome,
            @Parameter(description = "Desde (incluido), ISO-8601, por ejemplo 2026-11-01T00:00:00Z")
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @Parameter(description = "Hasta (excluido), ISO-8601")
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to,
            @Parameter(hidden = true) @PageableDefault(size = 20) Pageable pageable,
            HttpServletRequest request) {
        var sort = SortParams.parse(request.getParameterValues(SortParams.PARAM), AdminAuditSortField.class);
        var result = listAudit.execute(new ListAdminAuditQuery(
                actor, action, q, targetType, targetId, outcome, from, to, sort), PageableParams.unsorted(pageable));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(PagedResults.from(result));
    }

    @GetMapping("/export")
    @PreAuthorize("hasAuthority('iam:audit:export')")
    @Parameter(name = "sort", in = ParameterIn.QUERY, array = @ArraySchema(schema = @Schema(type = "string")),
            description = "Orden `campo,asc|desc`; se puede repetir (máximo 3). Campos: occurredAt, actor, action, outcome")
    @Operation(summary = "Exportar la auditoría a CSV",
            description = "Mismos filtros, búsqueda y orden que el listado, sin paginación: devuelve todas las filas "
                    + "coincidentes en un CSV (UTF-8 con BOM) por streaming. Si superan el máximo configurado "
                    + "(app.export.max-rows, 10000 por defecto) responde 422 sin enviar datos. Requiere el permiso "
                    + "iam:audit:export y deja una entrada de auditoría AUDIT_EXPORTED. No incluye los estados antes/después.")
    public ResponseEntity<StreamingResponseBody> export(
            @Parameter(description = "Keycloak id o username exacto de quien hizo la operación")
            @RequestParam(required = false) @Size(max = 255) String actor,
            @Parameter(description = "Acción exacta, por ejemplo USER_ACADEMIC_CONTEXTS_REPLACED")
            @RequestParam(required = false) @Size(max = 100) String action,
            @Parameter(description = "Búsqueda parcial, sin distinguir mayúsculas, por actor (username o Keycloak id), acción o id del objetivo")
            @RequestParam(required = false) @Size(max = 120) String q,
            @Parameter(description = "Tipo de objetivo; se puede repetir para admitir varios")
            @RequestParam(required = false) @Size(max = 4) List<AuditTargetType> targetType,
            @RequestParam(required = false) @Size(max = 255) String targetId,
            @RequestParam(required = false) AuditOutcome outcome,
            @Parameter(description = "Desde (incluido), ISO-8601, por ejemplo 2026-11-01T00:00:00Z")
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @Parameter(description = "Hasta (excluido), ISO-8601")
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to,
            HttpServletRequest request,
            JwtAuthenticationToken authentication) {
        String[] rawSort = request.getParameterValues(SortParams.PARAM);
        var sort = SortParams.parse(rawSort, AdminAuditSortField.class);
        var auditActor = AuditActors.from(authentication, request);
        String filters = CsvExports.describe(params -> {
            params.put("actor", actor);
            params.put("action", action);
            params.put("q", q);
            params.put("targetType", targetType == null || targetType.isEmpty() ? null : targetType);
            params.put("targetId", targetId);
            params.put("outcome", outcome);
            params.put("from", from);
            params.put("to", to);
            params.put("sort", rawSort == null ? null : String.join("|", rawSort));
        });
        var operation = new AdminAuditRecorder.Operation(auditActor, "AUDIT_EXPORTED", AuditTargetType.USER, null,
                () -> Map.of("filters", filters));

        var probe = new ListAdminAuditQuery(actor, action, q, targetType, targetId, outcome, from, to, sort);
        long total = listAudit.execute(probe, PageRequest.of(0, 1)).getTotalElements();
        if (total > exportMaxRows) {
            // Recorded as a FAILURE and rethrown as 422 before any byte is streamed.
            auditRecorder.<Long>recordLocal(operation, () -> {
                throw new ExportLimitExceededException(exportMaxRows);
            }, rows -> Map.of());
        }

        // Fail closed: the PENDING audit row is committed before the first byte; a failure here is a 503.
        var audit = CsvExports.beginAudit(auditRecorder, operation);
        StreamingResponseBody body = CsvExports.audited(audit, out -> {
            var csv = new CsvWriter(new OutputStreamWriter(out, StandardCharsets.UTF_8)).writeBom();
            csv.writeRow(COLUMNS);
            long written = 0;
            AdminAuditCursor cursor = null;
            while (true) {
                var batch = scrollAudit.execute(probe, cursor, CsvExports.BATCH_SIZE);
                for (AdminAuditEntry entry : batch) {
                    csv.writeRow(row(entry));
                    written++;
                }
                if (batch.size() < CsvExports.BATCH_SIZE) break;
                cursor = AdminAuditCursor.after(batch.getLast(), probe.effectiveSort());
            }
            csv.flush();
            return written;
        });
        return CsvExports.response("auditoria", clock, body);
    }

    private static List<String> row(AdminAuditEntry entry) {
        String who = entry.actor().username() != null ? entry.actor().username()
                : entry.actor().keycloakId() != null ? entry.actor().keycloakId() : "Sistema";
        return List.of(
                entry.occurredAt().toString(),
                who,
                entry.action(),
                entry.targetType().name(),
                entry.targetId() == null ? "" : entry.targetId(),
                entry.outcome().name());
    }
}
