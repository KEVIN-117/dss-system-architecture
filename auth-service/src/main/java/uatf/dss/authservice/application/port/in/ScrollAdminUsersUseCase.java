package uatf.dss.authservice.application.port.in;

import java.util.List;

/** Keyset scan of the user directory, used by the CSV export: stable even if users change between batches. */
public interface ScrollAdminUsersUseCase {

    /**
     * Up to {@code limit} entries that follow {@code after} (the start when {@code null}) with the filters and order
     * of {@code query}.
     */
    List<AdminUserDirectoryEntry> execute(ListAdminUsersQuery query, AdminUserCursor after, int limit);
}
