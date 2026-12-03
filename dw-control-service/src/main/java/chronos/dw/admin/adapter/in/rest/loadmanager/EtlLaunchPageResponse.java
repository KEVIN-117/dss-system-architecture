package chronos.dw.admin.adapter.in.rest.loadmanager;

import chronos.dw.admin.domain.model.EtlLaunch;
import java.util.List;
import org.springframework.data.domain.Page;

/** A page of the launch history, newest first. */
public record EtlLaunchPageResponse(
        List<EtlLaunchResponse> items, int page, int size, long totalElements, long totalPages) {

    public EtlLaunchPageResponse {
        items = List.copyOf(items);
    }

    static EtlLaunchPageResponse from(Page<EtlLaunch> page) {
        return new EtlLaunchPageResponse(
                page.getContent().stream().map(EtlLaunchResponse::from).toList(),
                page.getNumber(),
                page.getSize(),
                page.getTotalElements(),
                page.getTotalPages());
    }
}
