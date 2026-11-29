package uatf.dss.authservice.application.port.in;

import uatf.dss.authservice.domain.model.AcademicScope;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Responses of {@link IamUserAdministrationUseCase}. Identity provider ids and credentials are never exposed. */
public final class IamUserViews {

    private IamUserViews() {
    }

    /**
     * @param invitationSent only set on creation: {@code false} when the user was created but the invitation e-mail
     *                       could not be sent (it can be resent with the actions-email endpoint)
     * @param academicScope  derived from the user's effective analytics permissions, not from role names
     */
    public record IamUser(
            UUID id,
            String username,
            String email,
            String firstName,
            String lastName,
            boolean enabled,
            boolean emailVerified,
            Instant createdAt,
            Boolean invitationSent,
            AcademicScope academicScope) {
    }

    /** The generated password is shown once; {@code temporary} means the user must change it at the next login. */
    public record TemporaryPassword(String password, boolean temporary) {
        @Override
        public String toString() {
            return "TemporaryPassword[password=****, temporary=" + temporary + "]";
        }
    }

    public record IamRole(String name, String description) {
    }

    /**
     * @param direct    assigned to the user itself
     * @param effective direct plus everything inherited through composite roles
     */
    public record IamAssignments(List<IamRole> direct, List<IamRole> effective) {
    }
}
