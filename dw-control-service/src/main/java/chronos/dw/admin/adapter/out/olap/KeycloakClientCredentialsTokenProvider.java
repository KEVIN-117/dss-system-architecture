package chronos.dw.admin.adapter.out.olap;

import chronos.dw.admin.application.port.out.OlapAccessTokenPort;
import chronos.dw.admin.configuration.OlapRefreshProperties;
import chronos.dw.admin.domain.exception.OlapTokenUnavailableException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

/**
 * OAuth2 client-credentials token for olap-service. The token is cached until shortly before it expires. The client
 * secret and the token are never logged or placed in exception messages.
 */
@Component
@ConditionalOnProperty(prefix = "app.olap.refresh", name = "enabled", havingValue = "true")
public class KeycloakClientCredentialsTokenProvider implements OlapAccessTokenPort {

    /** Renew this long before the token expires. */
    static final Duration EXPIRY_SKEW = Duration.ofSeconds(30);

    private static final ParameterizedTypeReference<Map<String, Object>> TOKEN_RESPONSE =
            new ParameterizedTypeReference<>() {};

    private final RestClient restClient;
    private final OlapRefreshProperties properties;
    private final Clock clock;

    private String cachedToken;
    private Instant renewAt = Instant.MIN;

    public KeycloakClientCredentialsTokenProvider(
            @Qualifier("olapTokenRestClient") RestClient restClient, OlapRefreshProperties properties, Clock clock) {
        this.restClient = restClient;
        this.properties = properties;
        this.clock = clock;
    }

    @Override
    public synchronized String token() {
        Instant now = clock.instant();
        if (cachedToken != null && now.isBefore(renewAt)) {
            return cachedToken;
        }
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("grant_type", "client_credentials");
        form.add("client_id", properties.clientId());
        form.add("client_secret", properties.clientSecret());

        Map<String, Object> response;
        try {
            response = restClient
                    .post()
                    .uri(properties.tokenUri())
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(form)
                    .retrieve()
                    .body(TOKEN_RESPONSE);
        } catch (RestClientResponseException exception) {
            throw new OlapTokenUnavailableException("Keycloak rejected the client-credentials request (HTTP "
                    + exception.getStatusCode().value() + ")");
        } catch (RestClientException exception) {
            throw new OlapTokenUnavailableException("Keycloak token endpoint is not reachable");
        }
        Object accessToken = response == null ? null : response.get("access_token");
        if (!(accessToken instanceof String token) || token.isBlank()) {
            throw new OlapTokenUnavailableException("Keycloak answered without an access_token");
        }
        long expiresIn = response.get("expires_in") instanceof Number number ? number.longValue() : 60L;
        Duration lifetime = Duration.ofSeconds(Math.max(expiresIn, 1));
        Duration skew = EXPIRY_SKEW.compareTo(lifetime.dividedBy(2)) < 0 ? EXPIRY_SKEW : lifetime.dividedBy(2);
        cachedToken = token;
        renewAt = now.plus(lifetime).minus(skew);
        return cachedToken;
    }

    @Override
    public synchronized void invalidate() {
        cachedToken = null;
        renewAt = Instant.MIN;
    }
}
