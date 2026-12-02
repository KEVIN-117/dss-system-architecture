package chronos.dw.admin.adapter.out.olap;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import chronos.dw.admin.application.port.out.OlapAccessTokenPort;
import chronos.dw.admin.configuration.OlapRefreshProperties;
import chronos.dw.admin.domain.exception.OlapTokenUnavailableException;
import chronos.dw.admin.domain.model.OlapRefreshResult;
import java.net.SocketTimeoutException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

class OlapSaikuRefreshClientTest {

    private static final String BASE = "http://olap-service:8080";
    private static final String PATH = BASE + "/rest/saiku/service-account-dw-control-olap-refresh/discover/";

    private MockRestServiceServer server;
    private OlapSaikuRefreshClient client;
    private final Tokens tokens = new Tokens();

    @BeforeEach
    void setUp() {
        OlapRefreshProperties properties = new OlapRefreshProperties(
                true, BASE, "uatf-dw", null, null, null, null, null, "http://kc/token", "dw-control-olap-refresh", "x");
        RestClient.Builder builder = RestClient.builder().baseUrl(BASE);
        server = MockRestServiceServer.bindTo(builder).build();
        client = new OlapSaikuRefreshClient(builder.build(), tokens, properties);
    }

    @Test
    void callsTheRefreshEndpointWithTheBearerToken() {
        server.expect(requestTo(PATH + "uatf-dw/refresh"))
                .andExpect(method(HttpMethod.GET))
                .andExpect(header("Authorization", "Bearer tok-1"))
                .andRespond(withSuccess("[{\"uid\":\"uatf-dw\",\"name\":\"uatf-dw\"}]", MediaType.APPLICATION_JSON));

        OlapRefreshResult result = client.refresh("uatf-dw");

        assertThat(result.succeeded()).isTrue();
        assertThat(result.httpStatus()).isEqualTo(200);
        server.verify();
    }

    @Test
    void pathSegmentsAreEncoded() {
        server.expect(requestTo(PATH + "a%20b%2Fc/refresh"))
                .andRespond(withSuccess("[{\"name\":\"x\"}]", MediaType.APPLICATION_JSON));

        assertThat(client.refresh("a b/c").succeeded()).isTrue();
        server.verify();
    }

    @Test
    void serverErrorIsAFailureWithTheStatus() {
        server.expect(requestTo(PATH + "uatf-dw/refresh")).andRespond(withServerError());

        OlapRefreshResult result = client.refresh("uatf-dw");

        assertThat(result.succeeded()).isFalse();
        assertThat(result.httpStatus()).isEqualTo(500);
        assertThat(result.error()).doesNotContain("tok-1");
    }

    @Test
    void unauthorizedDropsTheCachedToken() {
        server.expect(requestTo(PATH + "uatf-dw/refresh")).andRespond(withStatus(HttpStatus.UNAUTHORIZED));

        OlapRefreshResult result = client.refresh("uatf-dw");

        assertThat(result.succeeded()).isFalse();
        assertThat(result.httpStatus()).isEqualTo(401);
        assertThat(tokens.invalidations).isEqualTo(1);
    }

    @Test
    void emptyJsonArrayIsAFailure() {
        server.expect(requestTo(PATH + "uatf-dw/refresh")).andRespond(withSuccess(" [ ] ", MediaType.APPLICATION_JSON));

        OlapRefreshResult result = client.refresh("uatf-dw");

        assertThat(result.succeeded()).isFalse();
        assertThat(result.httpStatus()).isEqualTo(200);
        assertThat(result.error()).contains("empty connection list");
    }

    @Test
    void timeoutIsAFailureWithoutStatus() {
        server.expect(requestTo(PATH + "uatf-dw/refresh"))
                .andRespond(withException(new SocketTimeoutException("Read timed out")));

        OlapRefreshResult result = client.refresh("uatf-dw");

        assertThat(result.succeeded()).isFalse();
        assertThat(result.httpStatus()).isNull();
        assertThat(result.error()).contains("not reachable or timed out");
    }

    @Test
    void tokenFailureIsAFailureWithoutCallingOlap() {
        tokens.failure =
                new OlapTokenUnavailableException("Keycloak rejected the client-credentials request (HTTP 401)");

        OlapRefreshResult result = client.refresh("uatf-dw");

        assertThat(result.succeeded()).isFalse();
        assertThat(result.error()).contains("Keycloak rejected");
        server.verify();
    }

    private static final class Tokens implements OlapAccessTokenPort {
        int invalidations;
        RuntimeException failure;

        @Override
        public String token() {
            if (failure != null) {
                throw failure;
            }
            return "tok-1";
        }

        @Override
        public void invalidate() {
            invalidations++;
        }
    }
}
