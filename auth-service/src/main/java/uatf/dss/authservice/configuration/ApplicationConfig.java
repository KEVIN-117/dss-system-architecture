package uatf.dss.authservice.configuration;

import org.springframework.context.annotation.Bean;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import uatf.dss.authservice.application.port.in.GetAuthUserProfileUseCase;
import uatf.dss.authservice.application.port.in.ListAcademicCatalogUseCase;
import uatf.dss.authservice.application.port.in.SyncUserUseCase;
import uatf.dss.authservice.application.port.in.SetUserAcademicContextsUseCase;
import uatf.dss.authservice.application.port.out.AcademicCatalogRepository;
import uatf.dss.authservice.application.port.out.AcademicContextRepository;
import uatf.dss.authservice.application.port.out.UserRepository;
import uatf.dss.authservice.application.service.GetAuthUserProfileService;
import uatf.dss.authservice.application.service.GetUserAcademicScopeService;
import uatf.dss.authservice.application.port.in.GetUserAcademicScopeUseCase;
import uatf.dss.authservice.application.service.ListAcademicCatalogService;
import uatf.dss.authservice.application.service.AcademicScopeResolver;
import uatf.dss.authservice.application.service.AdminUserDirectoryService;
import uatf.dss.authservice.application.service.SyncUserService;
import uatf.dss.authservice.application.service.SetUserAcademicContextsService;
import uatf.dss.authservice.application.service.AdminAuditRecorder;
import uatf.dss.authservice.application.service.ListAdminAuditService;
import uatf.dss.authservice.application.port.out.AdminAuditLogRepository;

import java.time.Clock;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import uatf.dss.authservice.application.port.in.IamUserAdministrationUseCase;
import uatf.dss.authservice.application.port.out.IdentityRealmAdminPort;
import uatf.dss.authservice.application.port.out.IdentityRoleAdminPort;
import uatf.dss.authservice.application.port.out.IdentityRoleMappingPort;
import uatf.dss.authservice.application.port.out.IdentityUserAdminPort;
import uatf.dss.authservice.application.service.IamUserAdministrationService;
import uatf.dss.authservice.application.service.TemporaryPasswordGenerator;
import uatf.dss.authservice.application.service.IamRoleAdministrationService;
import uatf.dss.authservice.application.service.IamClientAdministrationService;
import uatf.dss.authservice.application.port.in.IamClientAdministrationUseCase;
import uatf.dss.authservice.application.port.out.IdentityClientAdminPort;
import uatf.dss.authservice.application.port.in.IamRoleAdministrationUseCase;

@Configuration
@EnableConfigurationProperties(AuditProperties.class)
public class ApplicationConfig {

    @Bean
    public SyncUserUseCase syncUserUseCase(UserRepository userRepository) {
        return new SyncUserService(userRepository);
    }

    @Bean
    public GetAuthUserProfileUseCase userProfileUseCase(UserRepository userRepository, AcademicContextRepository contextRepository){
        return new GetAuthUserProfileService(userRepository, contextRepository);
    }

    @Bean
    public GetUserAcademicScopeUseCase userAcademicScopeUseCase(UserRepository userRepository, AcademicContextRepository contextRepository) {
        return new GetUserAcademicScopeService(userRepository, contextRepository);
    }

    @Bean
    public AcademicScopeResolver academicScopeResolver(
            IdentityRoleMappingPort identityRoleMappings,
            @Value("${jwt.auth.converter.permissions-client-id:dss-permissions}") String permissionsClientId) {
        return new AcademicScopeResolver(identityRoleMappings, permissionsClientId);
    }

    @Bean
    public AdminUserDirectoryService adminUserDirectoryService(UserRepository userRepository,
            AcademicContextRepository contextRepository, AcademicScopeResolver academicScopeResolver) {
        return new AdminUserDirectoryService(userRepository, contextRepository, academicScopeResolver);
    }

    @Bean
    public SetUserAcademicContextsUseCase setUserAcademicContextsUseCase(
            UserRepository userRepository,
            AcademicContextRepository contextRepository,
            AcademicCatalogRepository catalogRepository,
            AdminAuditRecorder adminAuditRecorder,
            AcademicScopeResolver academicScopeResolver) {
        return new SetUserAcademicContextsService(userRepository, contextRepository, catalogRepository,
                adminAuditRecorder, academicScopeResolver);
    }

    @Bean
    public AdminAuditRecorder adminAuditRecorder(AdminAuditLogRepository auditLogRepository) {
        return new AdminAuditRecorder(auditLogRepository, Clock.systemUTC());
    }

    @Bean
    public ListAdminAuditService listAdminAuditService(AdminAuditLogRepository auditLogRepository,
                                                       AuditProperties auditProperties) {
        return new ListAdminAuditService(auditLogRepository, auditProperties.maxPageSize());
    }

    @Bean
    public IamUserAdministrationUseCase iamUserAdministrationUseCase(
            IdentityUserAdminPort identityUsers,
            IdentityRoleAdminPort identityRoles,
            IdentityRoleMappingPort identityRoleMappings,
            IdentityRealmAdminPort identityRealm,
            UserRepository userRepository,
            SyncUserUseCase syncUserUseCase,
            AdminAuditRecorder adminAuditRecorder,
            AcademicScopeResolver academicScopeResolver,
            @Value("${jwt.auth.converter.permissions-client-id:dss-permissions}") String permissionsClientId,
            @Value("${app.iam.invitation-lifespan:72h}") Duration invitationLifespan) {
        return new IamUserAdministrationService(identityUsers, identityRoles, identityRoleMappings, identityRealm,
                new TemporaryPasswordGenerator(), userRepository, syncUserUseCase, adminAuditRecorder,
                academicScopeResolver, permissionsClientId, invitationLifespan);
    }

    @Bean
    public uatf.dss.authservice.application.port.in.IdentitySyncUseCase identitySyncUseCase(
            IdentityUserAdminPort identityUsers,
            IdentityRoleAdminPort identityRoles,
            IdentityRoleMappingPort identityRoleMappings,
            UserRepository userRepository,
            SyncUserUseCase syncUserUseCase,
            AdminAuditRecorder adminAuditRecorder) {
        return new uatf.dss.authservice.application.service.IdentitySyncService(identityUsers, identityRoles,
                identityRoleMappings, userRepository, syncUserUseCase, adminAuditRecorder, Clock.systemUTC());
    }

    @Bean
    public IamRoleAdministrationUseCase iamRoleAdministrationUseCase(
            IdentityRoleAdminPort identityRoles,
            AdminAuditRecorder adminAuditRecorder,
            @Value("${jwt.auth.converter.permissions-client-id:dss-permissions}") String permissionsClientId) {
        return new IamRoleAdministrationService(identityRoles, adminAuditRecorder, permissionsClientId);
    }

    @Bean
    public IamClientAdministrationUseCase iamClientAdministrationUseCase(
            IdentityClientAdminPort identityClients,
            AdminAuditRecorder adminAuditRecorder,
            @Value("${app.iam.clients.require-https:false}") boolean requireHttps) {
        return new IamClientAdministrationService(identityClients, adminAuditRecorder, requireHttps);
    }

    @Bean
    public ListAcademicCatalogUseCase listAcademicCatalogUseCase(AcademicCatalogRepository catalogRepository) {
        return new ListAcademicCatalogService(catalogRepository);
    }
}
