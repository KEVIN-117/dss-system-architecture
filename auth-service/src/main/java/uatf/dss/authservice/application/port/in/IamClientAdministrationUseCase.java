package uatf.dss.authservice.application.port.in;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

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
    Page<IamClientViews.Client> listClients(String search, List<SortOrder<IamClientSortField>> sort, Pageable pageable);

    IamClientViews.Client getClient(String clientId);

    IamClientViews.CreatedClient createClient(IamClientCommands.CreateClient command);

    IamClientViews.Client updateClient(IamClientCommands.UpdateClient command);

    IamClientViews.IssuedSecret rotateSecret(IamClientCommands.RotateSecret command);
}
