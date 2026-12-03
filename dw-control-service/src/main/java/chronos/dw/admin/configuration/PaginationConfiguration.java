package chronos.dw.admin.configuration;

import chronos.dw.admin.adapter.in.rest.StrictPageableHandlerMethodArgumentResolver;
import java.util.List;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Makes {@link StrictPageableHandlerMethodArgumentResolver} the resolver of {@code Pageable} (LM-009).
 *
 * <p>Boot's {@code DataWebAutoConfiguration} is {@code @ConditionalOnMissingBean(PageableHandlerMethodArgumentResolver)}
 * as a whole: declaring this bean makes it, and the {@code @EnableSpringDataWebSupport} it imports, back off. That
 * leaves no Spring Data resolver that could correct {@code size} or {@code page} before this one rejects them.
 * {@code PaginationContextTest} guards that there is exactly one.
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(PaginationProperties.class)
public class PaginationConfiguration {

    @Bean
    public PageableHandlerMethodArgumentResolver pageableResolver(PaginationProperties properties) {
        return new StrictPageableHandlerMethodArgumentResolver(properties.maxPageSize());
    }

    @Bean
    public WebMvcConfigurer pageableArgumentResolverConfigurer(PageableHandlerMethodArgumentResolver pageableResolver) {
        return new WebMvcConfigurer() {
            @Override
            public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
                resolvers.add(pageableResolver);
            }
        };
    }
}
