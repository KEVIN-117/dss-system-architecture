package chronos.dw.admin.application.port.in;

import chronos.dw.admin.domain.model.AcademicClosureEventSortField;
import chronos.dw.admin.domain.model.AcademicPeriodClosureEvent;
import chronos.dw.admin.domain.model.SortOrder;
import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

public interface ListAcademicClosureEventsUseCase {

    /** @param sort validated ordering; empty keeps the default (newest event first) */
    Page<AcademicPeriodClosureEvent> list(
            long closureId, List<SortOrder<AcademicClosureEventSortField>> sort, Pageable pageable);
}
