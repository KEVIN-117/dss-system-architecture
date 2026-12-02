package chronos.dw.admin.configuration;

import java.net.http.HttpClient;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

/**
 * Wiring of the OLAP cache refresh (LM-008). The HTTP clients exist only when {@code app.olap.refresh.enabled=true},
 * so a disabled instance does not need the olap-service URL or the Keycloak secret.
 */
@Configuration
@ConditionalOnProperty(prefix = "app.olap.refresh", name = "enabled", havingValue = "true")
public class OlapRefreshConfiguration {

    @Bean
    RestClient olapRefreshRestClient(RestClient.Builder builder, OlapRefreshProperties properties) {
        return client(builder, properties).baseUrl(properties.baseUrl()).build();
    }

    @Bean
    RestClient olapTokenRestClient(RestClient.Builder builder, OlapRefreshProperties properties) {
        return client(builder, properties).build();
    }

    private static RestClient.Builder client(RestClient.Builder builder, OlapRefreshProperties properties) {
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(properties.connectTimeout())
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(properties.readTimeout());
        return builder.clone().requestFactory(requestFactory);
    }
}
