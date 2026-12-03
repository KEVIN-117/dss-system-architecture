package uatf.dss.authservice.adapter.in.web;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.List;

/**
 * Makes {@link StrictPageableHandlerMethodArgumentResolver} the resolver of {@code Pageable} (IAM-029).
 *
 * <p>Boot's {@code DataWebAutoConfiguration} is {@code @ConditionalOnMissingBean(PageableHandlerMethodArgumentResolver)}
 * as a whole: declaring this bean makes it, and the {@code @EnableSpringDataWebSupport} it imports, back off. That
 * leaves no Spring Data resolver that could correct {@code size} or {@code page} before this one rejects them.
 * It lives in {@code adapter.in.web} because the architecture rules forbid {@code configuration} to depend on the web
 * adapter and the web adapter to depend on {@code configuration}. {@code PaginationContextTest} guards that there is
 * exactly one.
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(PaginationProperties.class)
public class WebPaginationConfiguration {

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
