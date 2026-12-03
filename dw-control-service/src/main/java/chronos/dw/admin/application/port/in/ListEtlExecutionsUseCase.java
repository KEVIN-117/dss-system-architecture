package chronos.dw.admin.application.port.in;

import chronos.dw.admin.domain.model.EtlExecutionSearchCriteria;
import chronos.dw.admin.domain.model.EtlExecutionSummary;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

public interface ListEtlExecutionsUseCase {

    Page<EtlExecutionSummary> list(EtlExecutionSearchCriteria criteria, Pageable pageable);
}
