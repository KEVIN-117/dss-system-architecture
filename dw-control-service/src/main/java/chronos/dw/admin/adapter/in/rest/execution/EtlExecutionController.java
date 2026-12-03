package chronos.dw.admin.adapter.in.rest.execution;

import chronos.dw.admin.adapter.in.rest.PageableParams;
import chronos.dw.admin.adapter.in.rest.SortParams;
import chronos.dw.admin.application.port.in.GetEtlExecutionUseCase;
import chronos.dw.admin.application.port.in.ListEtlExecutionsUseCase;
import chronos.dw.admin.domain.model.EtlExecutionKind;
import chronos.dw.admin.domain.model.EtlExecutionSearchCriteria;
import chronos.dw.admin.domain.model.EtlExecutionSortField;
import chronos.dw.admin.domain.model.EtlExecutionStatus;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/etl/executions")
@Validated
public class EtlExecutionController {

    private final ListEtlExecutionsUseCase listExecutions;
    private final GetEtlExecutionUseCase getExecution;

    public EtlExecutionController(ListEtlExecutionsUseCase listExecutions, GetEtlExecutionUseCase getExecution) {
        this.listExecutions = listExecutions;
        this.getExecution = getExecution;
    }

    @Operation(
            summary = "Lista las ejecuciones ETL",
            description = "Historial paginado. Orden por defecto: más reciente primero (requestedAt desc). "
                    + "Parámetro repetible sort=campo,asc|desc (máximo 3, sin repetir campo); campos permitidos: "
                    + "requestedAt, startedAt, endedAt, status, executionKind, gestion, periodo. Las fechas nulas "
                    + "van al final en ambos sentidos y runId desempata siempre. Un campo, dirección o formato "
                    + "no permitido responde 400 BAD_REQUEST.")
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
    public EtlExecutionPageResponse list(
            @RequestParam(required = false) EtlExecutionStatus status,
            @RequestParam(required = false) EtlExecutionKind executionKind,
            @RequestParam(required = false) @Min(2000) @Max(32767) Integer gestion,
            @RequestParam(required = false) @Min(1) @Max(32767) Integer periodo,
            @RequestParam(required = false) @Positive Long closureId,
            @PageableDefault(size = 20) @Parameter(hidden = true) Pageable pageable,
            HttpServletRequest request) {
        var sort = SortParams.parse(request.getParameterValues(SortParams.PARAM), EtlExecutionSortField.class);
        var criteria = new EtlExecutionSearchCriteria(status, executionKind, gestion, periodo, closureId, sort);
        return EtlExecutionPageResponse.from(listExecutions.list(criteria, PageableParams.unsorted(pageable)));
    }

    @GetMapping("/{runId}")
    public EtlExecutionDetailResponse get(@PathVariable UUID runId) {
        return EtlExecutionDetailResponse.from(getExecution.get(runId));
    }
}
