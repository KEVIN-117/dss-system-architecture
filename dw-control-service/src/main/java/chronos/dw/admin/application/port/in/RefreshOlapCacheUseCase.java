package chronos.dw.admin.application.port.in;

public interface RefreshOlapCacheUseCase {

    enum Outcome {
        /** Nothing new was published, or another instance owns the refresh. */
        NOTHING_TO_REFRESH,
        REFRESHED,
        FAILED,
        /** The refresh ran but the lease expired before it could be recorded. */
        LEASE_LOST
    }

    /** Refreshes the OLAP connection when a publication newer than the last refreshed one exists. */
    Outcome refreshIfPublished();
}
