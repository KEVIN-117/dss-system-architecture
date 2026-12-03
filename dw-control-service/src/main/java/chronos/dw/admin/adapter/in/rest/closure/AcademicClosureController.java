package chronos.dw.admin.adapter.in.rest.closure;

import chronos.dw.admin.adapter.in.rest.PageableParams;
import chronos.dw.admin.adapter.in.rest.SortParams;
import chronos.dw.admin.application.port.in.CloseAcademicPeriodUseCase;
import chronos.dw.admin.application.port.in.CreateAcademicClosureUseCase;
import chronos.dw.admin.application.port.in.GetAcademicClosureUseCase;
import chronos.dw.admin.application.port.in.ListAcademicClosureEventsUseCase;
import chronos.dw.admin.application.port.in.ListAcademicClosuresUseCase;
import chronos.dw.admin.application.port.in.ReopenAcademicPeriodUseCase;
import chronos.dw.admin.domain.model.AcademicClosureEventSortField;
import chronos.dw.admin.domain.model.AcademicClosureSearchCriteria;
import chronos.dw.admin.domain.model.AcademicClosureSortField;
import chronos.dw.admin.domain.model.ClosureStatus;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import java.net.URI;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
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
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/academic-closures")
@Validated
public class AcademicClosureController {

    private final ListAcademicClosuresUseCase listAcademicClosures;
    private final GetAcademicClosureUseCase getAcademicClosure;
    private final ListAcademicClosureEventsUseCase listAcademicClosureEvents;
    private final CreateAcademicClosureUseCase createAcademicClosure;
    private final CloseAcademicPeriodUseCase closeAcademicPeriod;
    private final ReopenAcademicPeriodUseCase reopenAcademicPeriod;

    public AcademicClosureController(
            ListAcademicClosuresUseCase listAcademicClosures,
            GetAcademicClosureUseCase getAcademicClosure,
            ListAcademicClosureEventsUseCase listAcademicClosureEvents,
            CreateAcademicClosureUseCase createAcademicClosure,
            CloseAcademicPeriodUseCase closeAcademicPeriod,
            ReopenAcademicPeriodUseCase reopenAcademicPeriod) {
        this.listAcademicClosures = listAcademicClosures;
        this.getAcademicClosure = getAcademicClosure;
        this.listAcademicClosureEvents = listAcademicClosureEvents;
        this.createAcademicClosure = createAcademicClosure;
        this.closeAcademicPeriod = closeAcademicPeriod;
        this.reopenAcademicPeriod = reopenAcademicPeriod;
    }

    @Operation(
            summary = "Lista los cierres académicos",
            description = "Listado paginado. Orden por defecto: periodo más reciente primero (gestion, periodo y "
                    + "closureId desc). Parámetro repetible sort=campo,asc|desc (máximo 3, sin repetir campo); "
                    + "campos permitidos: gestion, periodo, status, effectiveAt, updatedAt. Ordenar por gestion "
                    + "mantiene periodo como criterio secundario en el mismo sentido; effectiveAt nulo va al "
                    + "final en ambos sentidos y closureId desempata siempre. Un campo, dirección o formato no "
                    + "permitido responde 400 BAD_REQUEST.")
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
    @GetMapping
    public AcademicClosurePageResponse list(
            @RequestParam(required = false) @Min(2000) Integer gestion,
            @RequestParam(required = false) @Min(1) Integer periodo,
            @RequestParam(required = false) ClosureStatus status,
            @PageableDefault(size = 20) @Parameter(hidden = true) Pageable pageable,
            HttpServletRequest request) {
        var sort = SortParams.parse(request.getParameterValues(SortParams.PARAM), AcademicClosureSortField.class);
        var criteria = new AcademicClosureSearchCriteria(gestion, periodo, status, sort);
        return AcademicClosurePageResponse.from(listAcademicClosures.list(criteria, PageableParams.unsorted(pageable)));
    }

    @GetMapping("/{closureId}")
    public AcademicClosureResponse get(@PathVariable @Positive long closureId) {
        return getAcademicClosure
                .findById(closureId)
                .map(AcademicClosureResponse::from)
                .orElseThrow(() -> closureNotFound(closureId));
    }

    @Operation(
            summary = "Lista los eventos de un cierre académico",
            description = "Auditoría paginada de las transiciones del cierre. Orden por defecto: más reciente "
                    + "primero (occurredAt desc). Parámetro repetible sort=campo,asc|desc (máximo 3, sin repetir "
                    + "campo); campos permitidos: occurredAt, fromStatus, toStatus, actorSubject. fromStatus nulo "
                    + "(primer evento) va al final en ambos sentidos y eventId desempata siempre. Un campo, "
                    + "dirección o formato no permitido responde 400 BAD_REQUEST.")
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
    @GetMapping("/{closureId}/events")
    public AcademicClosureEventPageResponse events(
            @PathVariable @Positive long closureId,
            @PageableDefault(size = 20) @Parameter(hidden = true) Pageable pageable,
            HttpServletRequest request) {
        var sort = SortParams.parse(request.getParameterValues(SortParams.PARAM), AcademicClosureEventSortField.class);
        if (getAcademicClosure.findById(closureId).isEmpty()) {
            throw closureNotFound(closureId);
        }
        return AcademicClosureEventPageResponse.from(
                listAcademicClosureEvents.list(closureId, sort, PageableParams.unsorted(pageable)));
    }

    @PostMapping
    public ResponseEntity<AcademicClosureResponse> create(
            @Valid @RequestBody CreateAcademicClosureRequest request, @AuthenticationPrincipal Jwt jwt) {
        var closure =
                createAcademicClosure.create(request.gestion(), request.periodo(), jwt.getSubject(), request.reason());
        URI location = URI.create("/api/v1/academic-closures/" + closure.id());
        return ResponseEntity.created(location).body(AcademicClosureResponse.from(closure));
    }

    @PostMapping("/{closureId}/close")
    public AcademicClosureResponse close(
            @PathVariable @Positive long closureId,
            @Valid @RequestBody CloseAcademicPeriodRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        return AcademicClosureResponse.from(
                closeAcademicPeriod.close(closureId, request.effectiveAt(), jwt.getSubject(), request.reason()));
    }

    @PostMapping("/{closureId}/reopen")
    public AcademicClosureResponse reopen(
            @PathVariable @Positive long closureId,
            @Valid @RequestBody ReopenAcademicPeriodRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        return AcademicClosureResponse.from(reopenAcademicPeriod.reopen(closureId, jwt.getSubject(), request.reason()));
    }

    private static ResponseStatusException closureNotFound(long closureId) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Academic closure not found: " + closureId);
    }
}
