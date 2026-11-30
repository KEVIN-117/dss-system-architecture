package chronos.dw.admin.domain.model;

/** Orderings of the ETL execution history. */
public enum EtlExecutionSortField implements SortField {
    REQUESTED_AT("requestedAt"),
    STARTED_AT("startedAt"),
    ENDED_AT("endedAt"),
    STATUS("status"),
    EXECUTION_KIND("executionKind"),
    GESTION("gestion"),
    PERIODO("periodo");

    private final String publicName;

    EtlExecutionSortField(String publicName) {
        this.publicName = publicName;
    }

    @Override
    public String publicName() {
        return publicName;
    }
}
