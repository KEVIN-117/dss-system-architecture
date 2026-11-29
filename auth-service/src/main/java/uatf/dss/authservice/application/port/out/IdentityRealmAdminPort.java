package uatf.dss.authservice.application.port.out;

import java.util.Optional;

/** Reads realm-level settings of the identity provider (Keycloak Admin REST API). */
public interface IdentityRealmAdminPort {

    /** The realm's password policy string (e.g. {@code length(8) and digits(1)}), if one is configured. */
    Optional<String> passwordPolicy();
}
