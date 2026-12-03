package chronos.dw.admin.adapter.in.rest.closure;

import chronos.dw.admin.domain.model.AcademicPeriodClosure;
import java.util.List;
import org.springframework.data.domain.Page;

/** REST representation of a page of academic period closures. */
public record AcademicClosurePageResponse(
        List<AcademicClosureResponse> items, int page, int size, long totalElements, long totalPages) {

    public AcademicClosurePageResponse {
        items = List.copyOf(items);
    }

    public static AcademicClosurePageResponse from(Page<AcademicPeriodClosure> closurePage) {
        return new AcademicClosurePageResponse(
                closurePage.getContent().stream()
                        .map(AcademicClosureResponse::from)
                        .toList(),
                closurePage.getNumber(),
                closurePage.getSize(),
                closurePage.getTotalElements(),
                closurePage.getTotalPages());
    }
}
