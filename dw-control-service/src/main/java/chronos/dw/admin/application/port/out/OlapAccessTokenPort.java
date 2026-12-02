package chronos.dw.admin.application.port.out;

/** Service-account access token for olap-service. */
public interface OlapAccessTokenPort {

    /** A valid access token, cached until shortly before it expires. */
    String token();

    /** Drops the cached token (for example after olap-service answered 401). */
    void invalidate();
}
