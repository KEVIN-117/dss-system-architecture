package uatf.dss.authservice.adapter.in.web;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import uatf.dss.authservice.application.service.AdminAuditRecorder;
import uatf.dss.authservice.domain.exception.validation.ExportLimitExceededException;
import uatf.dss.authservice.domain.model.UserAcademicContext;
import uatf.dss.authservice.domain.model.audit.AuditTargetType;
import uatf.dss.authservice.application.port.in.AdminUserDirectoryEntry;
import uatf.dss.authservice.application.port.in.AdminUserCursor;
import uatf.dss.authservice.application.port.in.AdminUserSortField;
import uatf.dss.authservice.application.port.in.GetAdminUserByIdUseCase;
import uatf.dss.authservice.application.port.in.ListAdminUsersQuery;
import uatf.dss.authservice.application.port.in.ListAdminUsersUseCase;
import uatf.dss.authservice.application.port.in.PagedResult;
import uatf.dss.authservice.application.port.in.ScrollAdminUsersUseCase;

import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Validated
@RestController
@RequestMapping("/admin/users")
@Tag(name = "Administración")
@SecurityRequirement(name = "bearerAuth")
public class AdminUserDirectoryController {

    private final ListAdminUsersUseCase listUsers;
    private final ScrollAdminUsersUseCase scrollUsers;
    private final GetAdminUserByIdUseCase getUser;
    private final AdminAuditRecorder auditRecorder;
    private final int exportMaxRows;
    private final Clock clock = Clock.systemUTC();

    public AdminUserDirectoryController(ListAdminUsersUseCase listUsers, ScrollAdminUsersUseCase scrollUsers,
                                        GetAdminUserByIdUseCase getUser,
                                        AdminAuditRecorder auditRecorder,
                                        @Value("${app.export.max-rows:10000}") int exportMaxRows) {
        this.listUsers = listUsers;
        this.scrollUsers = scrollUsers;
        this.getUser = getUser;
        this.auditRecorder = auditRecorder;
        this.exportMaxRows = exportMaxRows;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('iam:users:read')")
    @Parameter(name = "sort", in = ParameterIn.QUERY, array = @ArraySchema(schema = @Schema(type = "string")),
            description = "Orden `campo,asc|desc`; se puede repetir (máximo 3). Campos: username, name, email, active")
    @Parameter(name = "page", in = ParameterIn.QUERY, description = "Página, desde 0",
            schema = @Schema(type = "integer", minimum = "0", defaultValue = "0"))
    @Parameter(name = "size", in = ParameterIn.QUERY,
            description = "Filas por página, de 1 al máximo configurado (app.pagination.max-page-size, 500 por defecto)",
            schema = @Schema(type = "integer", minimum = "1", maximum = "500", defaultValue = "20"))
    @Operation(summary = "Listar usuarios para administración", description = "Directorio paginado, filtrable y ordenable. Requiere el permiso iam:users:read. "
            + "Orden por defecto: username ascendente. Siempre se desempata por id.")
    public ResponseEntity<PagedResult<AdminUserDirectoryEntry>> listUsers(
            @Parameter(description = "Búsqueda parcial por username, correo, nombre o apellido")
            @RequestParam(required = false) @Size(max = 120) String q,
            @RequestParam(required = false) Boolean active,
            @RequestParam(required = false) @Size(max = 50) String role,
            @RequestParam(required = false) @Min(0) Integer facultyId,
            @RequestParam(required = false) @Pattern(regexp = "[A-Za-z0-9]{3}") String careerId,
            @Parameter(hidden = true) @PageableDefault(size = 20) Pageable pageable,
            HttpServletRequest request) {
        // Read raw: Spring would split "username,asc" into two list items.
        var sort = SortParams.parse(request.getParameterValues(SortParams.PARAM), AdminUserSortField.class);
        var result = listUsers.execute(new ListAdminUsersQuery(q, active, role, facultyId, careerId, sort),
                PageableParams.unsorted(pageable));
        return ResponseEntity.ok(PagedResults.from(result));
    }

    @GetMapping("/export")
    @PreAuthorize("hasAuthority('iam:users:export')")
    @Parameter(name = "sort", in = ParameterIn.QUERY, array = @ArraySchema(schema = @Schema(type = "string")),
            description = "Orden `campo,asc|desc`; se puede repetir (máximo 3). Campos: username, name, email, active")
    @Operation(summary = "Exportar usuarios a CSV",
            description = "Mismos filtros, búsqueda y orden que el listado, sin paginación: devuelve todas las filas "
                    + "coincidentes en un CSV (UTF-8 con BOM) por streaming. Si superan el máximo configurado "
                    + "(app.export.max-rows, 10000 por defecto) responde 422 sin enviar datos. Requiere el permiso "
                    + "iam:users:export y deja una entrada de auditoría USERS_EXPORTED. Solo incluye campos del directorio.")
    public ResponseEntity<StreamingResponseBody> exportUsers(
            @Parameter(description = "Búsqueda parcial por username, correo, nombre o apellido")
            @RequestParam(required = false) @Size(max = 120) String q,
            @RequestParam(required = false) Boolean active,
            @RequestParam(required = false) @Size(max = 50) String role,
            @RequestParam(required = false) @Min(0) Integer facultyId,
            @RequestParam(required = false) @Pattern(regexp = "[A-Za-z0-9]{3}") String careerId,
            HttpServletRequest request,
            JwtAuthenticationToken authentication) {
        var sort = SortParams.parse(request.getParameterValues(SortParams.PARAM), AdminUserSortField.class);
        var actor = AuditActors.from(authentication, request);
        String[] rawSort = request.getParameterValues(SortParams.PARAM);
        String filters = CsvExports.describe(params -> {
            params.put("q", q);
            params.put("active", active);
            params.put("role", role);
            params.put("facultyId", facultyId);
            params.put("careerId", careerId);
            params.put("sort", rawSort == null ? null : String.join("|", rawSort));
        });
        var operation = new AdminAuditRecorder.Operation(actor, "USERS_EXPORTED", AuditTargetType.USER, null,
                () -> Map.of("filters", filters));

        var query = new ListAdminUsersQuery(q, active, role, facultyId, careerId, sort);
        long total = listUsers.execute(query, PageRequest.of(0, 1)).getTotalElements();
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
            csv.writeRow(USER_COLUMNS);
            long written = 0;
            AdminUserCursor cursor = null;
            // A user edited between two batches can move past the cursor; the id set keeps it from being written twice.
            Set<UUID> exported = new HashSet<>();
            while (true) {
                var batch = scrollUsers.execute(query, cursor, CsvExports.BATCH_SIZE);
                for (AdminUserDirectoryEntry user : batch) {
                    if (!exported.add(user.id())) continue;
                    csv.writeRow(userRow(user));
                    written++;
                }
                if (batch.size() < CsvExports.BATCH_SIZE) break;
                cursor = AdminUserCursor.after(batch.getLast(), query.effectiveSort());
            }
            csv.flush();
            return written;
        });
        return CsvExports.response("usuarios", clock, body);
    }

    private static final List<String> USER_COLUMNS = List.of("Usuario", "Nombre", "Apellido", "Correo electrónico",
            "Roles", "Alcance académico", "Contexto académico", "Estado");

    private static List<String> userRow(AdminUserDirectoryEntry user) {
        return List.of(
                user.username(),
                user.firstName() == null ? "" : user.firstName(),
                user.lastName() == null ? "" : user.lastName(),
                user.email() == null ? "" : user.email(),
                String.join("; ", user.roles()),
                String.valueOf(user.academicScope()),
                user.academicContexts().stream().map(AdminUserDirectoryController::contextLabel)
                        .collect(java.util.stream.Collectors.joining("; ")),
                user.isActive() ? "Activo" : "Inactivo");
    }

    private static String contextLabel(UserAcademicContext context) {
        if (context.facultyId() == null) return "Sin facultad";
        return context.careerId() == null
                ? "Facultad " + context.facultyId()
                : "Facultad " + context.facultyId() + " · Carrera " + context.careerId();
    }

    @GetMapping("/{userId}")
    @PreAuthorize("hasAuthority('iam:users:read')")
    @Operation(summary = "Obtener el detalle administrativo de un usuario", description = "Identifica el usuario por su UUID local. No expone credenciales ni identificadores del proveedor de identidad.")
    public ResponseEntity<AdminUserDirectoryEntry> getUser(@PathVariable UUID userId) {
        return ResponseEntity.ok(getUser.execute(userId));
    }
}
