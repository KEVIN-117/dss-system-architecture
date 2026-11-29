package uatf.dss.authservice.adapter.out.keycloak;

import org.springframework.http.HttpMethod;
import uatf.dss.authservice.application.port.out.IdentityRealmAdminPort;

import java.util.Optional;

import static uatf.dss.authservice.adapter.out.keycloak.KeycloakAdminHttpClient.Call;

/** {@link IdentityRealmAdminPort} on {@code /admin/realms/{realm}}. */
class KeycloakRealmAdminAdapter implements IdentityRealmAdminPort {

    private final KeycloakAdminHttpClient http;

    KeycloakRealmAdminAdapter(KeycloakAdminHttpClient http) {
        this.http = http;
    }

    @Override
    public Optional<String> passwordPolicy() {
        KeycloakRepresentations.RealmRepresentation realm = http.fetch(
                Call.of(HttpMethod.GET, "obtener la política de contraseñas del realm", ""),
                KeycloakRepresentations.RealmRepresentation.class);
        return realm == null || realm.passwordPolicy() == null || realm.passwordPolicy().isBlank()
                ? Optional.empty()
                : Optional.of(realm.passwordPolicy());
    }
}
