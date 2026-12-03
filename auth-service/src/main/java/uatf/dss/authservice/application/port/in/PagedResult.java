package uatf.dss.authservice.application.port.in;

import java.util.List;

/**
 * A page of any list. JSON shape: {@code content}, {@code page} (zero-based), {@code size}, {@code totalElements} and
 * {@code totalPages}.
 */
public record PagedResult<T>(
        List<T> content,
        int page,
        int size,
        long totalElements,
        int totalPages) {
}
