package chronos.dw.admin.application.port.out;

import chronos.dw.admin.domain.model.AcademicClosureEventSortField;
import chronos.dw.admin.domain.model.AcademicPeriodClosure;
import chronos.dw.admin.domain.model.AcademicPeriodClosureEvent;
import chronos.dw.admin.domain.model.SortOrder;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

public interface QueryAcademicClosurePort {

    Optional<AcademicPeriodClosure> findById(long closureId);

    Page<AcademicPeriodClosureEvent> loadEvents(
            long closureId, List<SortOrder<AcademicClosureEventSortField>> sort, Pageable pageable);
}
