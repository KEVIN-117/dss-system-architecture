package chronos.dw.admin.domain.exception;

/** The service-account token for olap-service could not be obtained from Keycloak. */
public class OlapTokenUnavailableException extends RuntimeException {

    public OlapTokenUnavailableException(String message) {
        super(message);
    }

    public OlapTokenUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
