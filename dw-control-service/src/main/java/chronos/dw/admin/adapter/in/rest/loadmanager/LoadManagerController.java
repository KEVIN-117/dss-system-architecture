package chronos.dw.admin.adapter.in.rest.loadmanager;

import chronos.dw.admin.adapter.in.rest.PageableParams;
import chronos.dw.admin.adapter.in.rest.SortParams;
import chronos.dw.admin.application.port.in.LaunchEtlProcessUseCase;
import chronos.dw.admin.application.port.in.QueryLoadManagerUseCase;
import chronos.dw.admin.application.port.in.StopEtlLaunchUseCase;
import chronos.dw.admin.domain.model.EtlLaunch;
import chronos.dw.admin.domain.model.EtlLaunchSearchCriteria;
import chronos.dw.admin.domain.model.EtlLaunchSortField;
import chronos.dw.admin.domain.model.EtlLaunchStatus;
import chronos.dw.admin.domain.model.EtlLaunchTrigger;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import java.net.URI;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Load Manager API (LM-005): Hop health, process catalog, launch history and logs, and the launch and stop commands.
 * Reads require {@code dw:etl-monitor:read}; launch and stop require {@code dw:etl:execute} (SecurityConfig).
 */
@RestController
@RequestMapping("/api/v1/etl")
@Validated
public class LoadManagerController {

    private final QueryLoadManagerUseCase queries;
    private final LaunchEtlProcessUseCase launcher;
    private final StopEtlLaunchUseCase stopper;

    public LoadManagerController(
            QueryLoadManagerUseCase queries, LaunchEtlProcessUseCase launcher, StopEtlLaunchUseCase stopper) {
        this.queries = queries;
        this.launcher = launcher;
        this.stopper = stopper;
    }

    @GetMapping("/health")
    public LoadManagerHealthResponse health() {
        return LoadManagerHealthResponse.from(queries.health());
    }

    @GetMapping("/status")
    public EtlStatusResponse status() {
        List<EtlLaunchResponse> active =
                queries.activeLaunches().stream().map(EtlLaunchResponse::from).toList();
        return new EtlStatusResponse(!active.isEmpty(), active);
    }

    @GetMapping("/processes")
    public List<EtlProcessResponse> processes() {
        return queries.processes().stream().map(EtlProcessResponse::from).toList();
    }

    @Operation(
            summary = "Lista los lanzamientos ETL",
            description = "Historial paginado. Orden por defecto: más reciente primero (requestedAt desc). "
                    + "Parámetro repetible sort=campo,asc|desc (máximo 3, sin repetir campo); campos permitidos: "
                    + "requestedAt, startedAt, finishedAt, status, processCode, trigger. Las fechas nulas van al "
                    + "final en ambos sentidos y el id del lanzamiento desempata siempre. Un campo, dirección o "
                    + "formato no permitido responde 400 BAD_REQUEST. Filtro opcional por fecha de solicitud: "
                    + "requestedFrom (inclusivo) y requestedTo (exclusivo), instantes ISO-8601 como "
                    + "2026-01-01T04:00:00Z; un valor inválido o requestedFrom >= requestedTo responde 400 "
                    + "BAD_REQUEST.")
    @Parameter(
            name = "sort",
            in = ParameterIn.QUERY,
            array = @ArraySchema(schema = @Schema(type = "string")),
            description = "Criterios de orden campo,asc|desc; repetible (máximo 3).")
    @Parameter(
            name = "page",
            in = ParameterIn.QUERY,
            schema = @Schema(type = "integer", minimum = "0", defaultValue = "0"),
            description = "Página, base 0.")
    @Parameter(
            name = "size",
            in = ParameterIn.QUERY,
            schema = @Schema(type = "integer", minimum = "1", maximum = "500", defaultValue = "20"),
            description = "Tamaño de página, de 1 a app.pagination.max-page-size (500 por defecto).")
    @GetMapping("/launches")
    public EtlLaunchPageResponse launches(
            @RequestParam(required = false) @Pattern(regexp = "^[A-Z][A-Z0-9_]{1,31}$") String processCode,
            @RequestParam(required = false) EtlLaunchStatus status,
            @RequestParam(required = false) EtlLaunchTrigger trigger,
            @RequestParam(required = false) @Positive Long scheduleId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant requestedFrom,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant requestedTo,
            @PageableDefault(size = 20) @Parameter(hidden = true) Pageable pageable,
            HttpServletRequest request) {
        if (requestedFrom != null && requestedTo != null && !requestedFrom.isBefore(requestedTo)) {
            throw new IllegalArgumentException("requestedFrom debe ser anterior a requestedTo.");
        }
        var sort = SortParams.parse(request.getParameterValues(SortParams.PARAM), EtlLaunchSortField.class);
        var criteria =
                new EtlLaunchSearchCriteria(processCode, status, trigger, scheduleId, requestedFrom, requestedTo, sort);
        return EtlLaunchPageResponse.from(queries.launches(criteria, PageableParams.unsorted(pageable)));
    }

    @GetMapping("/launches/{launchId}")
    public EtlLaunchResponse launch(@PathVariable UUID launchId) {
        return EtlLaunchResponse.from(queries.launch(launchId));
    }

    @GetMapping("/launches/{launchId}/logs")
    public EtlLaunchLogResponse logs(@PathVariable UUID launchId) {
        return EtlLaunchLogResponse.from(queries.launch(launchId));
    }

    /**
     * Registers the launch and submits it to Hop Server. Answers 201 with the launch; it may already be
     * {@code SUBMIT_FAILED} when Hop rejected it, and 503 when Hop could not be reached.
     */
    @PostMapping("/launches")
    public ResponseEntity<EtlLaunchResponse> launch(
            @Valid @RequestBody LaunchEtlRequest request, @AuthenticationPrincipal Jwt jwt) {
        EtlLaunch launch = launcher.launch(request.toCommand(jwt.getSubject()));
        return ResponseEntity.created(URI.create("/api/v1/etl/launches/" + launch.id()))
                .body(EtlLaunchResponse.from(launch));
    }

    /** Asks Hop to stop the run; the launch becomes STOPPED when the monitor observes it (202). */
    @PostMapping("/launches/{launchId}/stop")
    public ResponseEntity<EtlLaunchResponse> stop(@PathVariable UUID launchId, @AuthenticationPrincipal Jwt jwt) {
        EtlLaunch launch = stopper.stop(launchId, jwt.getSubject());
        return ResponseEntity.accepted().body(EtlLaunchResponse.from(launch));
    }
}
