package chronos.dw.admin.domain.model;

import java.util.List;

/** Filters and optional ordering of the execution history; an empty {@code sort} keeps the default order. */
public record EtlExecutionSearchCriteria(
        EtlExecutionStatus status,
        EtlExecutionKind executionKind,
        Integer gestion,
        Integer periodo,
        Long closureId,
        List<SortOrder<EtlExecutionSortField>> sort) {

    public EtlExecutionSearchCriteria(
            EtlExecutionStatus status,
            EtlExecutionKind executionKind,
            Integer gestion,
            Integer periodo,
            Long closureId) {
        this(status, executionKind, gestion, periodo, closureId, List.of());
    }

    public EtlExecutionSearchCriteria {
        sort = sort == null ? List.of() : List.copyOf(sort);
        if (gestion != null && (gestion < 2000 || gestion > 32767)) {
            throw new IllegalArgumentException("Gestion must be between 2000 and 32767");
        }
        if (periodo != null && (periodo < 1 || periodo > 32767)) {
            throw new IllegalArgumentException("Periodo must be between 1 and 32767");
        }
        if (closureId != null && closureId <= 0) {
            throw new IllegalArgumentException("Closure id must be positive");
        }
    }
}
