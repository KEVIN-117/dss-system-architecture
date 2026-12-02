package chronos.dw.admin.domain.model;

/**
 * Outcome of one refresh call to olap-service.
 *
 * @param succeeded whether olap-service reloaded the connection
 * @param httpStatus HTTP status answered, or {@code null} when there was no answer (timeout, connection refused)
 * @param error sanitized failure description, {@code null} on success; never contains the access token
 */
public record OlapRefreshResult(boolean succeeded, Integer httpStatus, String error) {

    public static OlapRefreshResult success(int httpStatus) {
        return new OlapRefreshResult(true, httpStatus, null);
    }

    public static OlapRefreshResult failure(Integer httpStatus, String error) {
        return new OlapRefreshResult(false, httpStatus, error);
    }
}
