package uatf.dss.authservice.application.port.in;

/** Orderings of the IAM clients list (the columns the admin table shows). */
public enum IamClientSortField implements SortField {
    CLIENT_ID("clientId"),
    NAME("name"),
    TYPE("type"),
    ENABLED("enabled");

    private final String publicName;

    IamClientSortField(String publicName) {
        this.publicName = publicName;
    }

    @Override
    public String publicName() {
        return publicName;
    }
}
