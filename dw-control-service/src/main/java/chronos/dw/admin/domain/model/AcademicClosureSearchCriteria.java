package chronos.dw.admin.domain.model;

import java.util.List;

/** Optional filters and ordering accepted when listing academic period closures (empty sort = default order). */
public record AcademicClosureSearchCriteria(
        Integer gestion, Integer periodo, ClosureStatus status, List<SortOrder<AcademicClosureSortField>> sort) {

    public AcademicClosureSearchCriteria(Integer gestion, Integer periodo, ClosureStatus status) {
        this(gestion, periodo, status, List.of());
    }

    public AcademicClosureSearchCriteria {
        sort = sort == null ? List.of() : List.copyOf(sort);
        if (gestion != null && gestion < 2000) {
            throw new IllegalArgumentException("Gestion must be 2000 or later");
        }
        if (periodo != null && periodo <= 0) {
            throw new IllegalArgumentException("Periodo must be positive");
        }
    }
}
