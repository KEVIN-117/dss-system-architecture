package chronos.dw.admin.application.port.in;

import chronos.dw.admin.application.model.ClosurePage;
import chronos.dw.admin.domain.model.AcademicClosureEventSortField;
import chronos.dw.admin.domain.model.AcademicPeriodClosureEvent;
import chronos.dw.admin.domain.model.SortOrder;
import java.util.List;

public interface ListAcademicClosureEventsUseCase {

    /** @param sort validated ordering; empty keeps the default (newest event first) */
    ClosurePage<AcademicPeriodClosureEvent> list(
            long closureId, List<SortOrder<AcademicClosureEventSortField>> sort, int page, int size);
}
