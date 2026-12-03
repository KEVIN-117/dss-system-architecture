package chronos.dw.admin.application.port.in;

import chronos.dw.admin.domain.model.AcademicClosureSearchCriteria;
import chronos.dw.admin.domain.model.AcademicPeriodClosure;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

public interface ListAcademicClosuresUseCase {

    Page<AcademicPeriodClosure> list(AcademicClosureSearchCriteria criteria, Pageable pageable);
}
