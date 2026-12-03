package chronos.dw.admin.adapter.in.rest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.lang.reflect.Method;
import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.ServletWebRequest;

/** The standard resolver silently corrects bad values; this one must reject them (LM-009, C4). */
class StrictPageableHandlerMethodArgumentResolverTest {

    private final StrictPageableHandlerMethodArgumentResolver resolver =
            new StrictPageableHandlerMethodArgumentResolver(500);

    @SuppressWarnings("unused")
    void handler(@PageableDefault(size = 20) Pageable pageable) {}

    private Pageable resolve(String... nameValuePairs) throws Exception {
        var request = new MockHttpServletRequest();
        for (int i = 0; i < nameValuePairs.length; i += 2) {
            request.addParameter(nameValuePairs[i], nameValuePairs[i + 1]);
        }
        Method method = getClass().getDeclaredMethod("handler", Pageable.class);
        return resolver.resolveArgument(new MethodParameter(method, 0), null, new ServletWebRequest(request), null);
    }

    @Test
    void absentValuesFallBackToPageZeroSizeTwenty() throws Exception {
        Pageable pageable = resolve();

        assertThat(pageable.getPageNumber()).isZero();
        assertThat(pageable.getPageSize()).isEqualTo(20);
    }

    @Test
    void acceptsTheMaximumSize() throws Exception {
        Pageable pageable = resolve("page", "3", "size", "500");

        assertThat(pageable.getPageNumber()).isEqualTo(3);
        assertThat(pageable.getPageSize()).isEqualTo(500);
    }

    @Test
    void acceptsTheMinimumSizeAndFirstPage() throws Exception {
        Pageable pageable = resolve("page", "0", "size", "1");

        assertThat(pageable.getPageSize()).isEqualTo(1);
    }

    @Test
    void surroundingWhitespaceIsTrimmedAndRespected() throws Exception {
        Pageable pageable = resolve("page", " 3", "size", " 37");

        assertThat(pageable.getPageNumber()).isEqualTo(3);
        assertThat(pageable.getPageSize()).isEqualTo(37);
    }

    @Test
    void rejectsInvalidValuesInsteadOfCorrectingThem() {
        for (String[] invalid : new String[][] {
            {"page", "-1"},
            {"page", "abc"},
            {"page", "1.5"},
            {"size", "0"},
            {"size", "-5"},
            {"size", "501"},
            {"size", "abc"},
            {"size", "99999999999"}
        }) {
            assertThatThrownBy(() -> resolve(invalid))
                    .as(String.join("=", invalid))
                    .isInstanceOf(IllegalArgumentException.class);
        }
    }

    @Test
    void theMaximumFollowsTheConfiguredValue() {
        var small = new StrictPageableHandlerMethodArgumentResolver(50);

        assertThatThrownBy(() -> {
                    var request = new MockHttpServletRequest();
                    request.addParameter("size", "51");
                    Method method = getClass().getDeclaredMethod("handler", Pageable.class);
                    small.resolveArgument(new MethodParameter(method, 0), null, new ServletWebRequest(request), null);
                })
                .isInstanceOf(IllegalArgumentException.class);
    }
}
