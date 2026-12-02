package chronos.dw.admin.adapter.out.olap;

import chronos.dw.admin.application.port.out.OlapAccessTokenPort;
import chronos.dw.admin.application.port.out.OlapCachePort;
import chronos.dw.admin.configuration.OlapRefreshProperties;
import chronos.dw.admin.domain.exception.OlapTokenUnavailableException;
import chronos.dw.admin.domain.model.OlapRefreshResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * olap-service adapter: {@code GET /rest/saiku/{username}/discover/{connection}/refresh} with a Bearer token.
 *
 * <p>The endpoint catches its own exceptions and answers {@code 200 []} when the connection does not exist or the
 * reload failed, so a 2xx with an empty JSON array is treated as a failure, like any non-2xx.
 */
@Component
@ConditionalOnProperty(prefix = "app.olap.refresh", name = "enabled", havingValue = "true")
public class OlapSaikuRefreshClient implements OlapCachePort {

    private static final Logger LOG = LoggerFactory.getLogger(OlapSaikuRefreshClient.class);

    static final String REFRESH_PATH = "/rest/saiku/{username}/discover/{connection}/refresh";

    private final RestClient restClient;
    private final OlapAccessTokenPort tokens;
    private final OlapRefreshProperties properties;

    public OlapSaikuRefreshClient(
            @Qualifier("olapRefreshRestClient") RestClient restClient,
            OlapAccessTokenPort tokens,
            OlapRefreshProperties properties) {
        this.restClient = restClient;
        this.tokens = tokens;
        this.properties = properties;
    }

    @Override
    public OlapRefreshResult refresh(String connectionName) {
        String token;
        try {
            token = tokens.token();
        } catch (OlapTokenUnavailableException exception) {
            return OlapRefreshResult.failure(null, exception.getMessage());
        }
        try {
            return restClient
                    .get()
                    .uri(uri -> uri.path(REFRESH_PATH).build(properties.username(), connectionName))
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                    .accept(MediaType.APPLICATION_JSON)
                    .exchange((request, response) -> {
                        int status = response.getStatusCode().value();
                        if (status == 401) {
                            tokens.invalidate();
                            return OlapRefreshResult.failure(
                                    status,
                                    "olap-service answered HTTP 401: check that the token URI uses the same host as"
                                            + " olap-service's KEYCLOAK_ISSUER_URI (token iss) and the olap-service"
                                            + " audience");
                        }
                        if (!response.getStatusCode().is2xxSuccessful()) {
                            return OlapRefreshResult.failure(status, "olap-service answered HTTP " + status);
                        }
                        String body =
                                new String(response.getBody().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
                        if (isEmptyList(body)) {
                            return OlapRefreshResult.failure(
                                    status,
                                    "olap-service answered an empty connection list: connection '" + connectionName
                                            + "' was not found or its reload failed");
                        }
                        return OlapRefreshResult.success(status);
                    });
        } catch (RestClientException | java.io.UncheckedIOException exception) {
            LOG.debug(
                    "olap-service refresh call failed: {}", exception.getClass().getSimpleName());
            return OlapRefreshResult.failure(
                    null,
                    "olap-service is not reachable or timed out ("
                            + exception.getClass().getSimpleName() + ")");
        }
    }

    static boolean isEmptyList(String body) {
        return body == null || body.isBlank() || "[]".equals(body.replaceAll("\\s", ""));
    }
}
