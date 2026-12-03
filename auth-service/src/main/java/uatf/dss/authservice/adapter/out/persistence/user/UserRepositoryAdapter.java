package uatf.dss.authservice.adapter.out.persistence.user;

import org.springframework.stereotype.Repository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.transaction.annotation.Transactional;
import uatf.dss.authservice.adapter.out.persistence.role.RoleEntity;
import uatf.dss.authservice.adapter.out.persistence.role.SpringDataRoleRepository;
import uatf.dss.authservice.application.port.in.AdminUserCursor;
import uatf.dss.authservice.application.port.in.AdminUserSortField;
import uatf.dss.authservice.application.port.in.SortOrder;
import uatf.dss.authservice.application.port.out.UserRepository;
import uatf.dss.authservice.domain.exception.notfound.UserNotFoundException;
import uatf.dss.authservice.domain.model.User;
import java.util.Optional;
import java.util.List;
import java.util.UUID;
import java.util.HashSet;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.Collection;
import java.util.Map;

@Repository
public class UserRepositoryAdapter implements UserRepository {

    private final SpringDataUserRepository springDataRepository;
    private final SpringDataRoleRepository springDataRoleRepository;
    private final UserPersistenceMapper mapper;

    public UserRepositoryAdapter(
            SpringDataUserRepository springDataRepository,
            SpringDataRoleRepository springDataRoleRepository,
            UserPersistenceMapper mapper) {
        this.springDataRepository = springDataRepository;
        this.springDataRoleRepository = springDataRoleRepository;
        this.mapper = mapper;
    }

    @Override
    public Optional<User> findByKeycloakId(UUID keycloakId) {
        return springDataRepository.findByKeycloakId(keycloakId)
                .map(mapper::toDomain);
    }

    @Override
    @Transactional
    public User save(User user) {
        if (user.id() == null) {
            return mapper.toDomain(springDataRepository.save(mapper.toEntity(user)));
        }

        return springDataRepository.findById(user.id())
                .map(existingEntity -> {
                    mapper.updateEntity(user, existingEntity);
                    return mapper.toDomain(existingEntity);
                })
                .orElseGet(() -> mapper.toDomain(springDataRepository.save(mapper.toEntity(user))));
    }

    @Override
    public Optional<User> findById(UUID id) {
        return springDataRepository.findById(id).map(mapper::toDomain);
    }

    @Override
    public List<String> findRoleNamesByUserId(UUID id) {
        return springDataRepository.findRoleNamesByUserId(id);
    }

    @Override
    public Map<UUID, List<String>> findRoleNamesByUserIds(Collection<UUID> ids) {
        if (ids.isEmpty()) return Map.of();
        return springDataRepository.findRoleNamesByUserIds(List.copyOf(ids)).stream()
                .collect(Collectors.groupingBy(row -> (UUID) row[0],
                        Collectors.mapping(row -> (String) row[1], Collectors.toList())));
    }

    @Override
    @Transactional
    public void replaceRoleSnapshot(UUID userId, Set<String> roleNames) {
        UserEntity user = springDataRepository.findById(userId).orElseThrow(UserNotFoundException::new);
        Set<String> requestedNames = roleNames == null ? Set.of() : Set.copyOf(roleNames);
        if (requestedNames.isEmpty()) {
            user.setRoles(new HashSet<>());
            return;
        }
        // Roles are data owned by Keycloak (IAM-004): a role seen for the first time is registered, never rejected.
        Set<RoleEntity> resolvedRoles = new HashSet<>(springDataRoleRepository.findAllByNameIn(requestedNames));
        Set<String> missing = new HashSet<>(requestedNames);
        resolvedRoles.forEach(role -> missing.remove(role.getName()));
        if (!missing.isEmpty()) {
            missing.forEach(springDataRoleRepository::insertIfAbsent);
            resolvedRoles = new HashSet<>(springDataRoleRepository.findAllByNameIn(requestedNames));
        }
        user.setRoles(resolvedRoles);
    }

    @Override
    public Optional<User> findByEmail(String email) {
        return springDataRepository.findByEmail(email).map(mapper::toDomain);
    }

    @Override
    public void delete(UUID id) {
        UserEntity entity = springDataRepository.findById(id).orElseThrow(UserNotFoundException::new);
        entity.setActive(false);
        springDataRepository.save(entity);
    }

    @Override
    @Transactional
    public boolean markDeleted(UUID keycloakId, java.time.Instant deletedAt) {
        return springDataRepository.findByKeycloakId(keycloakId)
                .filter(entity -> entity.getDeletedAt() == null)
                .map(entity -> {
                    String tombstone = "deleted-" + keycloakId;
                    entity.setUsername(tombstone);
                    entity.setEmail(tombstone + "@deleted.invalid");
                    entity.setFirstName(null);
                    entity.setLastName(null);
                    entity.setActive(false);
                    entity.setDeletedAt(deletedAt);
                    entity.getRoles().clear();
                    entity.getAcademicContexts().clear();
                    return true;
                })
                .orElse(false);
    }

    @Override
    public List<UUID> findKeycloakIdsByRoleNames(Collection<String> roleNames) {
        if (roleNames == null || roleNames.isEmpty()) return List.of();
        return springDataRepository.findLiveKeycloakIdsByRoleNames(Set.copyOf(roleNames));
    }

    @Override
    public Set<String> findAssignedRoleNames() {
        return Set.copyOf(springDataRepository.findRoleNamesOfLiveUsers());
    }

    @Override
    public Set<UUID> findLiveKeycloakIds() {
        return Set.copyOf(springDataRepository.findLiveKeycloakIds());
    }

    @Override
    public boolean existsByEmail(String email) {
        return springDataRepository.existsByEmail(email);
    }

    @Override
    @Transactional(readOnly = true)
    public Page<User> searchDirectory(String query, Boolean active, String role, Integer facultyId, String careerId,
                                      List<SortOrder<AdminUserSortField>> sort, Pageable pageable) {
        var specification = UserDirectorySpecifications.directory(query, active, role, facultyId, careerId,
                effectiveSort(sort), null);
        // Only page and size are taken from the caller: the order is fixed by the specification.
        return springDataRepository.findAll(specification,
                PageRequest.of(pageable.getPageNumber(), pageable.getPageSize())).map(mapper::toDomain);
    }

    @Override
    @Transactional(readOnly = true)
    public List<User> scrollDirectory(String query, Boolean active, String role, Integer facultyId, String careerId,
                                      List<SortOrder<AdminUserSortField>> sort, AdminUserCursor after, int limit) {
        var specification = UserDirectorySpecifications.directory(query, active, role, facultyId, careerId,
                effectiveSort(sort), after);
        List<UserEntity> rows = springDataRepository.findBy(specification, fluent -> fluent.limit(limit).all());
        return rows.stream().map(mapper::toDomain).toList();
    }

    private static List<SortOrder<AdminUserSortField>> effectiveSort(List<SortOrder<AdminUserSortField>> sort) {
        return sort == null || sort.isEmpty() ? List.of(new SortOrder<>(AdminUserSortField.USERNAME, true)) : sort;
    }
}
