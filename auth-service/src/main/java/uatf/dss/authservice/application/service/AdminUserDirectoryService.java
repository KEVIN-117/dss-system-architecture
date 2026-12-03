package uatf.dss.authservice.application.service;

import uatf.dss.authservice.application.port.in.AdminUserDirectoryEntry;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import uatf.dss.authservice.application.port.in.AdminUserCursor;
import uatf.dss.authservice.application.port.in.ScrollAdminUsersUseCase;
import uatf.dss.authservice.application.port.in.GetAdminUserByIdUseCase;
import uatf.dss.authservice.application.port.in.ListAdminUsersQuery;
import uatf.dss.authservice.application.port.in.ListAdminUsersUseCase;
import uatf.dss.authservice.application.port.out.AcademicContextRepository;
import uatf.dss.authservice.application.port.out.UserRepository;
import uatf.dss.authservice.domain.exception.notfound.UserNotFoundException;
import uatf.dss.authservice.domain.model.User;
import uatf.dss.authservice.domain.model.UserAcademicContext;

import java.util.List;
import java.util.Map;
import java.util.UUID;

public class AdminUserDirectoryService implements ListAdminUsersUseCase, ScrollAdminUsersUseCase, GetAdminUserByIdUseCase {

    private final UserRepository userRepository;
    private final AcademicContextRepository contextRepository;
    private final AcademicScopeResolver scopeResolver;

    public AdminUserDirectoryService(UserRepository userRepository, AcademicContextRepository contextRepository,
                                     AcademicScopeResolver scopeResolver) {
        this.userRepository = userRepository;
        this.contextRepository = contextRepository;
        this.scopeResolver = scopeResolver;
    }

    @Override
    public Page<AdminUserDirectoryEntry> execute(ListAdminUsersQuery query, Pageable pageable) {
        Page<User> users = userRepository.searchDirectory(
                query.query(), query.active(), query.role(), query.facultyId(), query.careerId(), query.effectiveSort(), pageable);
        return users.map(new EntryMapper(users.getContent())::toEntry);
    }

    @Override
    public List<AdminUserDirectoryEntry> execute(ListAdminUsersQuery query, AdminUserCursor after, int limit) {
        List<User> users = userRepository.scrollDirectory(
                query.query(), query.active(), query.role(), query.facultyId(), query.careerId(), query.effectiveSort(), after, limit);
        var mapper = new EntryMapper(users);
        return users.stream().map(mapper::toEntry).toList();
    }

    @Override
    public AdminUserDirectoryEntry execute(UUID userId) {
        User user = userRepository.findById(userId).orElseThrow(UserNotFoundException::new);
        return toEntry(user, userRepository.findRoleNamesByUserId(userId), contextRepository.findAllByUserId(userId));
    }

    /** Loads the roles and academic contexts of a batch of users once, then maps each of them. */
    private final class EntryMapper {

        private final Map<UUID, List<String>> rolesByUser;
        private final Map<UUID, List<UserAcademicContext>> contextsByUser;

        EntryMapper(List<User> users) {
            List<UUID> ids = users.stream().map(User::id).toList();
            this.rolesByUser = userRepository.findRoleNamesByUserIds(ids);
            this.contextsByUser = contextRepository.findAllByUserIds(ids);
        }

        AdminUserDirectoryEntry toEntry(User user) {
            return AdminUserDirectoryService.this.toEntry(user, rolesByUser.getOrDefault(user.id(), List.of()),
                    contextsByUser.getOrDefault(user.id(), List.of()));
        }
    }

    private AdminUserDirectoryEntry toEntry(User user, List<String> roles, List<UserAcademicContext> academicContexts) {
        List<String> sortedRoles = roles.stream().sorted().toList();
        var contexts = academicContexts.stream()
                .sorted(java.util.Comparator.comparing((UserAcademicContext context) -> context.facultyId() == null ? 0 : context.facultyId())
                        .thenComparing(context -> context.careerId() == null ? "" : context.careerId()))
                .toList();
        return new AdminUserDirectoryEntry(user.id(), user.username(), user.email().email(), user.firstName(), user.lastName(),
                user.isActive(), sortedRoles, scopeResolver.resolve(user.keycloakId().toString()), contexts);
    }
}
