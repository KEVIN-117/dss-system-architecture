package uatf.dss.authservice.adapter.in.web;

import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.ServletWebRequest;
import uatf.dss.authservice.domain.exception.validation.ValidationException;

import java.lang.reflect.Method;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The standard resolver silently corrects bad values; this one must reject them with the messages of IAM-029 C4. */
class StrictPageableHandlerMethodArgumentResolverTest {

    private static final String SIZE_MESSAGE = "El tamaño de página debe estar entre 1 y 500.";
    private static final String PAGE_MESSAGE = "La página debe ser un número mayor o igual que 0.";
    private static final String RANGE_MESSAGE = "La página solicitada está fuera de rango.";

    private final StrictPageableHandlerMethodArgumentResolver resolver =
            new StrictPageableHandlerMethodArgumentResolver(500);

    @SuppressWarnings("unused")
    void handler(@PageableDefault(size = 20) Pageable pageable) {
    }

    private Pageable resolve(String... nameValuePairs) throws Exception {
        var request = new MockHttpServletRequest();
        for (int i = 0; i < nameValuePairs.length; i += 2) {
            request.addParameter(nameValuePairs[i], nameValuePairs[i + 1]);
        }
        Method method = getClass().getDeclaredMethod("handler", Pageable.class);
        return resolver.resolveArgument(new MethodParameter(method, 0), null, new ServletWebRequest(request), null);
    }

    @Test
    void absentValuesFallBackToTheEndpointDefault() throws Exception {
        Pageable pageable = resolve();

        assertThat(pageable.getPageNumber()).isZero();
        assertThat(pageable.getPageSize()).isEqualTo(20);
    }

    @Test
    void blankValuesCountAsAbsent() throws Exception {
        Pageable pageable = resolve("page", "  ", "size", "");

        assertThat(pageable.getPageNumber()).isZero();
        assertThat(pageable.getPageSize()).isEqualTo(20);
    }

    @Test
    void acceptsTheLimitsAndTrimsWhitespace() throws Exception {
        assertThat(resolve("size", "500").getPageSize()).isEqualTo(500);
        assertThat(resolve("page", "0", "size", "1").getPageSize()).isEqualTo(1);
        Pageable trimmed = resolve("page", " 3", "size", " 37");
        assertThat(trimmed.getPageNumber()).isEqualTo(3);
        assertThat(trimmed.getPageSize()).isEqualTo(37);
    }

    @Test
    void rejectsAnInvalidSizeWithoutCorrectingIt() {
        for (String size : new String[] {"0", "-5", "501", "abc", "1.5", "99999999999"}) {
            assertThatThrownBy(() -> resolve("size", size))
                    .as("size=" + size)
                    .isInstanceOf(ValidationException.class)
                    .hasMessage(SIZE_MESSAGE);
        }
    }

    @Test
    void rejectsAnInvalidPageWithoutCorrectingIt() {
        for (String page : new String[] {"-1", "abc", "1.5", "99999999999"}) {
            assertThatThrownBy(() -> resolve("page", page))
                    .as("page=" + page)
                    .isInstanceOf(ValidationException.class)
                    .hasMessage(PAGE_MESSAGE);
        }
    }

    @Test
    void rejectsAnOffsetThatOverflowsInt() {
        assertThatThrownBy(() -> resolve("page", String.valueOf(Integer.MAX_VALUE), "size", "500"))
                .isInstanceOf(ValidationException.class)
                .hasMessage(RANGE_MESSAGE);
        assertThatThrownBy(() -> resolve("page", String.valueOf(Integer.MAX_VALUE)))
                .as("overflow with the default size")
                .isInstanceOf(ValidationException.class)
                .hasMessage(RANGE_MESSAGE);
    }

    @Test
    void theLargestOffsetThatFitsInIntIsAccepted() throws Exception {
        Pageable pageable = resolve("page", String.valueOf(Integer.MAX_VALUE / 500), "size", "500");

        assertThat(pageable.getOffset()).isLessThanOrEqualTo(Integer.MAX_VALUE);
    }

    @Test
    void theMaximumAndItsMessageFollowTheConfiguredValue() {
        var small = new StrictPageableHandlerMethodArgumentResolver(50);

        assertThatThrownBy(() -> {
            var request = new MockHttpServletRequest();
            request.addParameter("size", "51");
            Method method = getClass().getDeclaredMethod("handler", Pageable.class);
            small.resolveArgument(new MethodParameter(method, 0), null, new ServletWebRequest(request), null);
        }).isInstanceOf(ValidationException.class).hasMessage("El tamaño de página debe estar entre 1 y 50.");
    }

    @Test
    void unsortedKeepsOnlyPageAndSize() throws Exception {
        Pageable pageable = resolve("page", "2", "size", "10", "sort", "username,desc");

        Pageable unsorted = PageableParams.unsorted(pageable);

        assertThat(unsorted.getPageNumber()).isEqualTo(2);
        assertThat(unsorted.getPageSize()).isEqualTo(10);
        assertThat(unsorted.getSort().isUnsorted()).isTrue();
    }
}
