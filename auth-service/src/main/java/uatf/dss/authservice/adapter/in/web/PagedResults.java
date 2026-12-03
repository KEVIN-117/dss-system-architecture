package uatf.dss.authservice.adapter.in.web;

import org.springframework.data.domain.Page;
import uatf.dss.authservice.application.port.in.PagedResult;

/** The single conversion from a Spring Data {@link Page} to the JSON shape of every listing. */
final class PagedResults {

    private PagedResults() {
    }

    static <T> PagedResult<T> from(Page<T> page) {
        return new PagedResult<>(page.getContent(), page.getNumber(), page.getSize(), page.getTotalElements(),
                page.getTotalPages());
    }
}
