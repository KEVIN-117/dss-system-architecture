package chronos.dw.admin.domain.model;

/** Orderings of the academic closure calendar. */
public enum AcademicClosureSortField implements SortField {
    GESTION("gestion"),
    PERIODO("periodo"),
    STATUS("status"),
    EFFECTIVE_AT("effectiveAt"),
    UPDATED_AT("updatedAt");

    private final String publicName;

    AcademicClosureSortField(String publicName) {
        this.publicName = publicName;
    }

    @Override
    public String publicName() {
        return publicName;
    }
}
