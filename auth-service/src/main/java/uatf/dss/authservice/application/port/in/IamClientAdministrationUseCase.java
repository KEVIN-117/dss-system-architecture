package uatf.dss.authservice.application.port.in;

import java.util.List;

/**
 * Manages applications (OAuth clients) from the admin portal (IAM-008). Every write is audited (IAM-005); secrets
 * are returned once and never stored in the audit log or written to logs.
 */
public interface IamClientAdministrationUseCase {

    /** Hard cap of clients read from the identity provider per list request. */
    int MAX_LISTED_CLIENTS = 1000;

    /**
     * Keycloak cannot count clients, so the matching ones are read (up to {@link #MAX_LISTED_CLIENTS}), ordered and
     * paged in memory. {@code sort} empty means {@code clientId} ascending; {@code clientId} always breaks ties.
     */
    PagedResult<IamClientViews.Client> listClients(String search, int page, int size,
                                                   List<SortOrder<IamClientSortField>> sort);

    IamClientViews.Client getClient(String clientId);

    IamClientViews.CreatedClient createClient(IamClientCommands.CreateClient command);

    IamClientViews.Client updateClient(IamClientCommands.UpdateClient command);

    IamClientViews.IssuedSecret rotateSecret(IamClientCommands.RotateSecret command);
}
