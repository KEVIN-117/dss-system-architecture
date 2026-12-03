package chronos.dw.admin.application.port.out;

import chronos.dw.admin.domain.model.EtlExecutionError;
import chronos.dw.admin.domain.model.EtlExecutionMetric;
import chronos.dw.admin.domain.model.EtlExecutionSearchCriteria;
import chronos.dw.admin.domain.model.EtlExecutionStep;
import chronos.dw.admin.domain.model.EtlExecutionSummary;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

public interface QueryEtlExecutionsPort {

    Page<EtlExecutionSummary> find(EtlExecutionSearchCriteria criteria, Pageable pageable);

    Optional<EtlExecutionSummary> findSummary(UUID runId);

    List<EtlExecutionStep> findSteps(UUID runId);

    List<EtlExecutionMetric> findMetrics(UUID runId);

    List<EtlExecutionError> findSanitizedErrorMetadata(UUID runId);
}
