package uatf.dss.authservice.adapter.in.web;

import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;

/**
 * What a listing takes from the resolved {@link Pageable}: the page and the size only. The {@code Sort} Spring parses
 * is dropped because it knows nothing about the allowlist; the ordering comes from {@link SortParams}.
 */
final class PageableParams {

    private PageableParams() {
    }

    static Pageable unsorted(Pageable pageable) {
        return PageRequest.of(pageable.getPageNumber(), pageable.getPageSize());
    }
}
