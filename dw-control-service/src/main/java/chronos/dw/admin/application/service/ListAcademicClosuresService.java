package chronos.dw.admin.application.service;

import chronos.dw.admin.application.port.in.ListAcademicClosuresUseCase;
import chronos.dw.admin.application.port.out.LoadAcademicClosuresPort;
import chronos.dw.admin.domain.model.AcademicClosureSearchCriteria;
import chronos.dw.admin.domain.model.AcademicPeriodClosure;
import java.util.Objects;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;

@Service
public class ListAcademicClosuresService implements ListAcademicClosuresUseCase {

    private final LoadAcademicClosuresPort loadAcademicClosuresPort;

    public ListAcademicClosuresService(LoadAcademicClosuresPort loadAcademicClosuresPort) {
        this.loadAcademicClosuresPort = Objects.requireNonNull(loadAcademicClosuresPort);
    }

    @Override
    public Page<AcademicPeriodClosure> list(AcademicClosureSearchCriteria criteria, Pageable pageable) {
        return loadAcademicClosuresPort.load(criteria, pageable);
    }
}
