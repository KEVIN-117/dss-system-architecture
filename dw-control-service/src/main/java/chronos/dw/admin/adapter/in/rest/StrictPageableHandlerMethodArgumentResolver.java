package chronos.dw.admin.adapter.in.rest;

import org.springframework.core.MethodParameter;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;

/**
 * {@link PageableHandlerMethodArgumentResolver} that rejects what the standard one silently corrects. A non-integer
 * {@code page} or {@code size}, {@code page < 0} and {@code size} outside {@code [1, maxPageSize]} raise
 * {@link IllegalArgumentException}, which {@code ApiExceptionHandler} answers as 400 {@code BAD_REQUEST}. An absent
 * or empty value keeps the {@code @PageableDefault} of the endpoint.
 *
 * <p>Only paging is validated here. The {@code sort} of the {@link Pageable} is not trusted: endpoints read it with
 * {@link SortParams}, which checks the allowlist.
 */
public class StrictPageableHandlerMethodArgumentResolver extends PageableHandlerMethodArgumentResolver {

    private final int maxPageSize;

    public StrictPageableHandlerMethodArgumentResolver(int maxPageSize) {
        this.maxPageSize = maxPageSize;
        setMaxPageSize(maxPageSize);
    }

    @Override
    protected Pageable getPageable(MethodParameter methodParameter, String pageString, String pageSizeString) {
        String page = normalize(pageString);
        String size = normalize(pageSizeString);
        requireInRange(page, "page", 0, Integer.MAX_VALUE);
        requireInRange(size, "size", 1, maxPageSize);
        return super.getPageable(methodParameter, page, size);
    }

    private static String normalize(String raw) {
        return raw == null || raw.isBlank() ? null : raw.trim();
    }

    private static void requireInRange(String raw, String name, int min, int max) {
        if (raw == null) {
            return;
        }
        int value;
        try {
            value = Integer.parseInt(raw);
        } catch (NumberFormatException exception) {
            throw new IllegalArgumentException("El parámetro " + name + " debe ser un número entero.", exception);
        }
        if (value < min || value > max) {
            throw new IllegalArgumentException("El parámetro " + name + " debe estar entre " + min + " y " + max + ".");
        }
    }
}
