package uatf.dss.authservice.application.port.in;

/** Orderings of the administrative user directory (the columns the admin table shows). */
public enum AdminUserSortField implements SortField {
    USERNAME("username"),
    NAME("name"),
    EMAIL("email"),
    ACTIVE("active");

    private final String publicName;

    AdminUserSortField(String publicName) {
        this.publicName = publicName;
    }

    @Override
    public String publicName() {
        return publicName;
    }
}
