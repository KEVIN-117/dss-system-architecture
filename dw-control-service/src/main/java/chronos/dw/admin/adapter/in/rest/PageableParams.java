package chronos.dw.admin.adapter.in.rest;

import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;

/**
 * What a listing takes from the resolved {@link Pageable}: the page and the size only. The {@code Sort} Spring parses
 * is dropped because it knows nothing about the allowlist; the ordering comes from {@link SortParams}.
 */
public final class PageableParams {

    private PageableParams() {}

    public static Pageable unsorted(Pageable pageable) {
        return PageRequest.of(pageable.getPageNumber(), pageable.getPageSize());
    }
}
