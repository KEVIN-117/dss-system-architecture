package chronos.dw.admin.configuration;

import java.net.URI;
import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

/**
 * Automatic olap-service connection refresh after each DW publication (LM-008, {@code app.olap.refresh.*}).
 *
 * <p>Calls {@code GET {baseUrl}/rest/saiku/{username}/discover/{connection}/refresh} with a client-credentials token.
 * The {@code {username}} path segment is only a route placeholder in olap-service (it is never compared with the
 * token principal), so it defaults to the service account's name for readable access logs.
 *
 * @param enabled run the refresh job in this instance (off by default; several instances are safe)
 * @param baseUrl olap-service root, for example {@code http://olap-service:8080}
 * @param connection Saiku connection to refresh
 * @param username value of the {@code {username}} path segment
 * @param intervalMs delay between two checks for a new publication
 * @param leaseSeconds how long a claimed refresh is reserved for this instance
 * @param connectTimeout HTTP connect timeout
 * @param readTimeout HTTP read timeout; generous because reloading a Mondrian connection is slow
 * @param tokenUri Keycloak token endpoint
 * @param clientId confidential client with a service account that holds {@code olap:user}
 * @param clientSecret client secret; environment only, never logged
 */
@ConfigurationProperties(prefix = "app.olap.refresh")
public record OlapRefreshProperties(
        Boolean enabled,
        String baseUrl,
        String connection,
        String username,
        Long intervalMs,
        Integer leaseSeconds,
        Duration connectTimeout,
        Duration readTimeout,
        String tokenUri,
        String clientId,
        String clientSecret) {

    public static final String DEFAULT_USERNAME = "service-account-dw-control-olap-refresh";

    @ConstructorBinding
    public OlapRefreshProperties {
        enabled = enabled != null && enabled;
        baseUrl = trimToNull(baseUrl);
        connection = blank(connection) ? "uatf-dw" : connection.trim();
        username = blank(username) ? DEFAULT_USERNAME : username.trim();
        intervalMs = intervalMs == null ? 60_000L : intervalMs;
        leaseSeconds = leaseSeconds == null ? 120 : leaseSeconds;
        connectTimeout = connectTimeout == null ? Duration.ofSeconds(5) : connectTimeout;
        readTimeout = readTimeout == null ? Duration.ofSeconds(60) : readTimeout;
        tokenUri = trimToNull(tokenUri);
        clientId = trimToNull(clientId);
        clientSecret = trimToNull(clientSecret);
        if (enabled) {
            if (intervalMs < 1_000) {
                throw new IllegalArgumentException("app.olap.refresh.interval-ms must be at least 1000");
            }
            if (leaseSeconds < 30 || leaseSeconds > 3600) {
                throw new IllegalArgumentException("app.olap.refresh.lease-seconds must be between 30 and 3600");
            }
            requireHttpUrl(baseUrl, "app.olap.refresh.base-url (DW_CONTROL_OLAP_REFRESH_BASE_URL)");
            requireHttpUrl(tokenUri, "app.olap.refresh.token-uri (DW_CONTROL_OLAP_REFRESH_TOKEN_URI)");
            require(clientId, "app.olap.refresh.client-id (DW_CONTROL_OLAP_REFRESH_CLIENT_ID)");
            require(clientSecret, "app.olap.refresh.client-secret (DW_CONTROL_OLAP_REFRESH_CLIENT_SECRET)");
        }
    }

    /** Disabled configuration. */
    public static OlapRefreshProperties disabled() {
        return new OlapRefreshProperties(null, null, null, null, null, null, null, null, null, null, null);
    }

    @Override
    public String toString() {
        return "OlapRefreshProperties[enabled=" + enabled + ", baseUrl=" + baseUrl + ", connection=" + connection
                + ", username=" + username + ", intervalMs=" + intervalMs + ", clientId=" + clientId
                + ", clientSecret=" + (clientSecret == null ? "<unset>" : "***") + "]";
    }

    private static void require(String value, String name) {
        if (value == null) {
            throw new IllegalArgumentException(name + " is required when app.olap.refresh.enabled=true");
        }
    }

    private static void requireHttpUrl(String value, String name) {
        require(value, name);
        URI uri;
        try {
            uri = URI.create(value);
        } catch (IllegalArgumentException exception) {
            throw new IllegalArgumentException(name + " is not a valid URL");
        }
        if (uri.getHost() == null || !("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))) {
            throw new IllegalArgumentException(name + " must be an absolute http(s) URL");
        }
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private static String trimToNull(String value) {
        return blank(value) ? null : value.trim();
    }
}
