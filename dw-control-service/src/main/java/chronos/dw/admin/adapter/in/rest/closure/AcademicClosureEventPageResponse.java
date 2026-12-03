package chronos.dw.admin.adapter.in.rest.closure;

import chronos.dw.admin.domain.model.AcademicPeriodClosureEvent;
import java.util.List;
import org.springframework.data.domain.Page;

/** REST representation of a page of closure audit events. */
public record AcademicClosureEventPageResponse(
        List<AcademicClosureEventResponse> items, int page, int size, long totalElements, long totalPages) {

    public AcademicClosureEventPageResponse {
        items = List.copyOf(items);
    }

    public static AcademicClosureEventPageResponse from(Page<AcademicPeriodClosureEvent> eventPage) {
        return new AcademicClosureEventPageResponse(
                eventPage.getContent().stream()
                        .map(AcademicClosureEventResponse::from)
                        .toList(),
                eventPage.getNumber(),
                eventPage.getSize(),
                eventPage.getTotalElements(),
                eventPage.getTotalPages());
    }
}
