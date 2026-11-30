package chronos.dw.admin.domain.model;

/** Orderings of the Load Manager launch history. */
public enum EtlLaunchSortField implements SortField {
    REQUESTED_AT("requestedAt"),
    STARTED_AT("startedAt"),
    FINISHED_AT("finishedAt"),
    STATUS("status"),
    PROCESS_CODE("processCode"),
    TRIGGER("trigger");

    private final String publicName;

    EtlLaunchSortField(String publicName) {
        this.publicName = publicName;
    }

    @Override
    public String publicName() {
        return publicName;
    }
}
