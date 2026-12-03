package chronos.dw.admin.application.service;

import chronos.dw.admin.application.port.in.ListAcademicClosureEventsUseCase;
import chronos.dw.admin.application.port.out.QueryAcademicClosurePort;
import chronos.dw.admin.domain.model.AcademicClosureEventSortField;
import chronos.dw.admin.domain.model.AcademicPeriodClosureEvent;
import chronos.dw.admin.domain.model.SortOrder;
import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;

@Service
public class ListAcademicClosureEventsService implements ListAcademicClosureEventsUseCase {

    private final QueryAcademicClosurePort queryAcademicClosurePort;

    public ListAcademicClosureEventsService(QueryAcademicClosurePort queryAcademicClosurePort) {
        this.queryAcademicClosurePort = queryAcademicClosurePort;
    }

    @Override
    public Page<AcademicPeriodClosureEvent> list(
            long closureId, List<SortOrder<AcademicClosureEventSortField>> sort, Pageable pageable) {
        return queryAcademicClosurePort.loadEvents(closureId, sort, pageable);
    }
}
