package chronos.dw.admin.adapter.in.rest;

import java.util.regex.Pattern;
import org.springframework.core.MethodParameter;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;

/**
 * {@link PageableHandlerMethodArgumentResolver} that rejects what the standard one silently corrects. A non-integer
 * {@code page} or {@code size}, {@code page < 0} and {@code size} outside {@code [1, maxPageSize]} raise
 * {@link InvalidPageRequestException}, which {@code ApiExceptionHandler} answers as 400 {@code BAD_REQUEST} with the
 * valid range in the detail. An absent
 * or empty value keeps the {@code @PageableDefault} of the endpoint.
 *
 * <p>Only paging is validated here. The {@code sort} of the {@link Pageable} is not trusted: endpoints read it with
 * {@link SortParams}, which checks the allowlist.
 */
public class StrictPageableHandlerMethodArgumentResolver extends PageableHandlerMethodArgumentResolver {

    private static final Pattern INTEGER_TEXT = Pattern.compile("[+-]?\\d+");

    private final int maxPageSize;

    public StrictPageableHandlerMethodArgumentResolver(int maxPageSize) {
        this.maxPageSize = maxPageSize;
        setMaxPageSize(maxPageSize);
    }

    @Override
    protected Pageable getPageable(MethodParameter methodParameter, String pageString, String pageSizeString) {
        String page = normalize(pageString);
        String size = normalize(pageSizeString);
        requirePage(page);
        requireSize(size);
        return super.getPageable(methodParameter, page, size);
    }

    private static String normalize(String raw) {
        return raw == null || raw.isBlank() ? null : raw.trim();
    }

    private void requirePage(String raw) {
        if (raw == null) {
            return;
        }
        Integer value = parse(raw, "page");
        if (value == null) {
            throw new InvalidPageRequestException("El parámetro page está fuera de rango.");
        }
        if (value < 0) {
            throw new InvalidPageRequestException("El parámetro page debe ser mayor o igual que 0.");
        }
    }

    private void requireSize(String raw) {
        if (raw == null) {
            return;
        }
        Integer value = parse(raw, "size");
        if (value == null || value < 1 || value > maxPageSize) {
            throw new InvalidPageRequestException("El parámetro size debe estar entre 1 y " + maxPageSize + ".");
        }
    }

    /** The integer, or {@code null} when the text is an integer too big for an {@code int}. */
    private static Integer parse(String raw, String name) {
        try {
            return Integer.parseInt(raw);
        } catch (NumberFormatException exception) {
            if (INTEGER_TEXT.matcher(raw).matches()) {
                return null;
            }
            throw new InvalidPageRequestException("El parámetro " + name + " debe ser un número entero.", exception);
        }
    }
}
