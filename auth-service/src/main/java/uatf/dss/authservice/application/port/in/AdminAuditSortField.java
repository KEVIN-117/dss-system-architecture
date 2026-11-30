package uatf.dss.authservice.application.port.in;

/** Orderings of the administrative audit log. */
public enum AdminAuditSortField implements SortField {
    OCCURRED_AT("occurredAt"),
    ACTOR("actor"),
    ACTION("action"),
    OUTCOME("outcome");

    private final String publicName;

    AdminAuditSortField(String publicName) {
        this.publicName = publicName;
    }

    @Override
    public String publicName() {
        return publicName;
    }
}
