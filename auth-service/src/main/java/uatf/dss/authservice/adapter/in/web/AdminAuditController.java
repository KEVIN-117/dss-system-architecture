package uatf.dss.authservice.adapter.in.web;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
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
import uatf.dss.authservice.application.service.AdminAuditRecorder;
import uatf.dss.authservice.domain.exception.validation.ExportLimitExceededException;
import uatf.dss.authservice.domain.model.audit.AdminAuditEntry;
import uatf.dss.authservice.application.port.in.AdminAuditPage;
import uatf.dss.authservice.application.port.in.AdminAuditSortField;
import uatf.dss.authservice.application.port.in.ListAdminAuditQuery;
import uatf.dss.authservice.application.port.in.ListAdminAuditUseCase;
import uatf.dss.authservice.domain.model.audit.AuditOutcome;
import uatf.dss.authservice.domain.model.audit.AuditTargetType;

import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.UncheckedIOException;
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
    private final AdminAuditRecorder auditRecorder;
    private final int exportMaxRows;
    private final Clock clock = Clock.systemUTC();

    public AdminAuditController(ListAdminAuditUseCase listAudit, AdminAuditRecorder auditRecorder,
                                @Value("${app.export.max-rows:10000}") int exportMaxRows) {
        this.listAudit = listAudit;
        this.auditRecorder = auditRecorder;
        this.exportMaxRows = exportMaxRows;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('iam:audit:read')")
    @Parameter(name = "sort", in = ParameterIn.QUERY, array = @ArraySchema(schema = @Schema(type = "string")),
            description = "Orden `campo,asc|desc`; se puede repetir (máximo 3). Campos: occurredAt, actor, action, outcome")
    @Operation(summary = "Consultar la auditoría de operaciones administrativas",
            description = "Paginada y ordenable; por defecto de la más reciente a la más antigua (occurredAt desc). "
                    + "Siempre se desempata por id descendente. Requiere el permiso iam:audit:read.")
    public ResponseEntity<AdminAuditPage> list(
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
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            HttpServletRequest request) {
        var sort = SortParams.parse(request.getParameterValues(SortParams.PARAM), AdminAuditSortField.class);
        AdminAuditPage result = listAudit.execute(new ListAdminAuditQuery(
                actor, action, q, targetType, targetId, outcome, from, to, sort, page, size));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result);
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

        long total = listAudit.execute(new ListAdminAuditQuery(
                actor, action, q, targetType, targetId, outcome, from, to, sort, 0, 1)).totalElements();
        if (total > exportMaxRows) {
            // Recorded as a FAILURE and rethrown as 422 before any byte is streamed.
            auditRecorder.<Long>recordLocal(operation, () -> {
                throw new ExportLimitExceededException(exportMaxRows);
            }, rows -> Map.of());
        }

        StreamingResponseBody body = out -> auditRecorder.recordLocal(operation, () -> {
            try {
                var csv = new CsvWriter(new OutputStreamWriter(out, StandardCharsets.UTF_8)).writeBom();
                csv.writeRow(COLUMNS);
                long written = 0;
                for (int page = 0; ; page++) {
                    var batch = listAudit.execute(new ListAdminAuditQuery(
                            actor, action, q, targetType, targetId, outcome, from, to, sort, page, CsvExports.BATCH_SIZE));
                    for (AdminAuditEntry entry : batch.content()) {
                        csv.writeRow(row(entry));
                        written++;
                    }
                    if (batch.content().size() < CsvExports.BATCH_SIZE) break;
                }
                csv.flush();
                return written;
            } catch (IOException failure) {
                throw new UncheckedIOException(failure);
            }
        }, rows -> Map.of("rows", rows));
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
