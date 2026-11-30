package chronos.dw.admin.domain.model;

/** A field a listing can be ordered by. {@link #publicName()} is the name clients send in {@code sort}. */
public interface SortField {

    String publicName();
}
