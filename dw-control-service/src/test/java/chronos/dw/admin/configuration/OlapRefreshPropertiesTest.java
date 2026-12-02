package chronos.dw.admin.configuration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import org.junit.jupiter.api.Test;

class OlapRefreshPropertiesTest {

    @Test
    void isDisabledByDefaultAndNeedsNoUrlOrSecret() {
        OlapRefreshProperties properties = OlapRefreshProperties.disabled();

        assertThat(properties.enabled()).isFalse();
        assertThat(properties.connection()).isEqualTo("uatf-dw");
        assertThat(properties.username()).isEqualTo("service-account-dw-control-olap-refresh");
        assertThat(properties.intervalMs()).isEqualTo(60_000L);
        assertThat(properties.leaseSeconds()).isEqualTo(120);
        assertThat(properties.readTimeout()).isEqualTo(Duration.ofSeconds(60));
    }

    @Test
    void enabledWithoutBaseUrlFailsFast() {
        assertThatThrownBy(() -> enabled(null, "http://kc/token", "client", "secret"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("app.olap.refresh.base-url")
                .hasMessageContaining("DW_CONTROL_OLAP_REFRESH_BASE_URL");
    }

    @Test
    void enabledWithoutTokenConfigFailsFast() {
        assertThatThrownBy(() -> enabled("http://olap:8080", "", "client", "secret"))
                .hasMessageContaining("app.olap.refresh.token-uri");
        assertThatThrownBy(() -> enabled("http://olap:8080", "http://kc/token", null, "secret"))
                .hasMessageContaining("app.olap.refresh.client-id");
        assertThatThrownBy(() -> enabled("http://olap:8080", "http://kc/token", "client", " "))
                .hasMessageContaining("app.olap.refresh.client-secret");
    }

    @Test
    void enabledRejectsNonHttpUrls() {
        assertThatThrownBy(() -> enabled("olap-service:8080", "http://kc/token", "client", "secret"))
                .hasMessageContaining("absolute http(s) URL");
    }

    @Test
    void enabledAcceptsCompleteConfigurationAndMasksTheSecret() {
        OlapRefreshProperties properties = enabled("http://olap:8080", "http://kc/token", "client", "secret-123");

        assertThat(properties.enabled()).isTrue();
        assertThat(properties.toString()).doesNotContain("secret-123");
    }

    @Test
    void rejectsOutOfRangeTimingWhenEnabled() {
        assertThatThrownBy(() -> new OlapRefreshProperties(
                        true, "http://o:8080", null, null, 10L, null, null, null, "http://kc/t", "c", "s"))
                .hasMessageContaining("interval-ms");
        assertThatThrownBy(() -> new OlapRefreshProperties(
                        true, "http://o:8080", null, null, null, 5, null, null, "http://kc/t", "c", "s"))
                .hasMessageContaining("lease-seconds");
    }

    private static OlapRefreshProperties enabled(String baseUrl, String tokenUri, String clientId, String secret) {
        return new OlapRefreshProperties(true, baseUrl, null, null, null, null, null, null, tokenUri, clientId, secret);
    }
}
