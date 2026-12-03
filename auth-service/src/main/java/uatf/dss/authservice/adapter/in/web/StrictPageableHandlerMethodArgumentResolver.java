package uatf.dss.authservice.adapter.in.web;

import org.springframework.core.MethodParameter;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;
import uatf.dss.authservice.domain.exception.validation.ValidationException;

/**
 * {@link PageableHandlerMethodArgumentResolver} that rejects what the standard one silently corrects. A non-integer
 * {@code page} or {@code size}, {@code page < 0}, {@code size} outside {@code [1, maxPageSize]} and an offset that
 * does not fit in an {@code int} raise {@link ValidationException} (400 ProblemDetail). A blank or absent value keeps
 * the {@code @PageableDefault} of the endpoint.
 *
 * <p>Only paging is validated here. The {@code sort} of the {@link Pageable} is not trusted: endpoints read it with
 * {@link SortParams}, which checks the allowlist, and drop it with {@link PageableParams#unsorted(Pageable)}.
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
        requireInRange(page, 0, Integer.MAX_VALUE,
                "La página debe ser un número mayor o igual que 0.");
        requireInRange(size, 1, maxPageSize,
                "El tamaño de página debe estar entre 1 y " + maxPageSize + ".");
        Pageable pageable = super.getPageable(methodParameter, page, size);
        if (pageable.isPaged() && pageable.getOffset() > Integer.MAX_VALUE) {
            throw new ValidationException("La página solicitada está fuera de rango.");
        }
        return pageable;
    }

    private static String normalize(String raw) {
        return raw == null || raw.isBlank() ? null : raw.trim();
    }

    private static void requireInRange(String raw, int min, int max, String message) {
        if (raw == null) {
            return;
        }
        int value;
        try {
            value = Integer.parseInt(raw);
        } catch (NumberFormatException exception) {
            throw new ValidationException(message);
        }
        if (value < min || value > max) {
            throw new ValidationException(message);
        }
    }
}
