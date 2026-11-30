package uatf.dss.authservice.application.port.in;

/** A field a list can be ordered by. {@link #publicName()} is the name clients send in {@code sort}. */
public interface SortField {

    String publicName();
}
