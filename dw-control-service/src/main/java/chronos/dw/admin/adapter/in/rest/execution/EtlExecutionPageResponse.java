package chronos.dw.admin.adapter.in.rest.execution;

import chronos.dw.admin.domain.model.EtlExecutionSummary;
import java.util.List;
import org.springframework.data.domain.Page;

public record EtlExecutionPageResponse(
        List<EtlExecutionSummaryResponse> items, int page, int size, long totalElements, long totalPages) {

    public EtlExecutionPageResponse {
        items = List.copyOf(items);
    }

    public static EtlExecutionPageResponse from(Page<EtlExecutionSummary> executionPage) {
        return new EtlExecutionPageResponse(
                executionPage.getContent().stream()
                        .map(EtlExecutionSummaryResponse::from)
                        .toList(),
                executionPage.getNumber(),
                executionPage.getSize(),
                executionPage.getTotalElements(),
                executionPage.getTotalPages());
    }
}
