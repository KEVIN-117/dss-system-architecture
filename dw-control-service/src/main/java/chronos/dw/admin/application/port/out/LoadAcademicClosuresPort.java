package chronos.dw.admin.application.port.out;

import chronos.dw.admin.domain.model.AcademicClosureSearchCriteria;
import chronos.dw.admin.domain.model.AcademicPeriodClosure;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

public interface LoadAcademicClosuresPort {

    Page<AcademicPeriodClosure> load(AcademicClosureSearchCriteria criteria, Pageable pageable);
}
