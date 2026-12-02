package chronos.dw.admin.adapter.out.olap;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import chronos.dw.admin.configuration.OlapRefreshProperties;
import chronos.dw.admin.domain.exception.OlapTokenUnavailableException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

class KeycloakClientCredentialsTokenProviderTest {

    private static final String TOKEN_URI = "http://keycloak:8080/realms/r/protocol/openid-connect/token";
    private static final String SECRET = "very-secret-client-value";

    private MockRestServiceServer server;
    private KeycloakClientCredentialsTokenProvider provider;
    private MutableClock clock;

    @BeforeEach
    void setUp() {
        OlapRefreshProperties properties = new OlapRefreshProperties(
                true,
                "http://olap:8080",
                "uatf-dw",
                null,
                null,
                null,
                null,
                null,
                TOKEN_URI,
                "dw-control-olap-refresh",
                SECRET);
        RestClient.Builder builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        clock = new MutableClock(Instant.parse("2026-12-01T10:00:00Z"));
        provider = new KeycloakClientCredentialsTokenProvider(builder.build(), properties, clock);
    }

    private void expectToken(String token, int expiresIn) {
        server.expect(once(), requestTo(TOKEN_URI))
                .andExpect(method(HttpMethod.POST))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_FORM_URLENCODED))
                .andExpect(content().string(containsString("grant_type=client_credentials")))
                .andExpect(content().string(containsString("client_id=dw-control-olap-refresh")))
                .andRespond(withSuccess(
                        "{\"access_token\":\"" + token + "\",\"expires_in\":" + expiresIn
                                + ",\"token_type\":\"Bearer\"}",
                        MediaType.APPLICATION_JSON));
    }

    @Test
    void cachesTheTokenUntilNearExpiryThenRenews() {
        expectToken("tok-1", 300);
        expectToken("tok-2", 300);

        assertThat(provider.token()).isEqualTo("tok-1");
        clock.advance(Duration.ofSeconds(200));
        assertThat(provider.token()).isEqualTo("tok-1");
        clock.advance(Duration.ofSeconds(80)); // 280 s: inside the 30 s skew of a 300 s token
        assertThat(provider.token()).isEqualTo("tok-2");
        server.verify();
    }

    @Test
    void invalidateForcesANewToken() {
        expectToken("tok-1", 300);
        expectToken("tok-2", 300);

        assertThat(provider.token()).isEqualTo("tok-1");
        provider.invalidate();
        assertThat(provider.token()).isEqualTo("tok-2");
        server.verify();
    }

    @Test
    void secretIsNotLoggedNorLeakedInErrors() {
        Logger root = (Logger) LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        root.addAppender(appender);
        try {
            expectToken("tok-1", 300);
            provider.token();
            server.reset();
            provider.invalidate();
            server.expect(once(), requestTo(TOKEN_URI)).andRespond(withStatus(HttpStatus.UNAUTHORIZED));

            assertThatThrownBy(provider::token)
                    .isInstanceOf(OlapTokenUnavailableException.class)
                    .hasMessageContaining("HTTP 401")
                    .hasMessageNotContaining(SECRET);
        } finally {
            root.detachAppender(appender);
        }
        assertThat(appender.list).allSatisfy(event -> assertThat(event.getFormattedMessage())
                .doesNotContain(SECRET)
                .doesNotContain("tok-1"));
    }

    @Test
    void responseWithoutAccessTokenFails() {
        server.expect(once(), requestTo(TOKEN_URI)).andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));

        assertThatThrownBy(provider::token).isInstanceOf(OlapTokenUnavailableException.class);
    }

    private static final class MutableClock extends Clock {
        private Instant now;

        MutableClock(Instant now) {
            this.now = now;
        }

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public java.time.ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
