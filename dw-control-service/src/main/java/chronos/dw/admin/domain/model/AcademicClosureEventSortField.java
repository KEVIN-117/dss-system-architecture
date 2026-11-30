package chronos.dw.admin.domain.model;

/** Orderings of the transition events of one academic closure. */
public enum AcademicClosureEventSortField implements SortField {
    OCCURRED_AT("occurredAt"),
    FROM_STATUS("fromStatus"),
    TO_STATUS("toStatus"),
    ACTOR_SUBJECT("actorSubject");

    private final String publicName;

    AcademicClosureEventSortField(String publicName) {
        this.publicName = publicName;
    }

    @Override
    public String publicName() {
        return publicName;
    }
}
