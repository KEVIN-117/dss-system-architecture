package chronos.dw.admin.application.port.out;

import chronos.dw.admin.domain.model.EtlLaunch;
import chronos.dw.admin.domain.model.EtlLaunchSearchCriteria;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

public interface QueryEtlLaunchesPort {

    /** Launches matching the criteria, newest first. */
    Page<EtlLaunch> find(EtlLaunchSearchCriteria criteria, Pageable pageable);
}
