---
type: "query"
date: "2026-12-02T12:35:02.526950+00:00"
question: "Why does UserService bridge ~40 communities?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["UserService", "ThinQueryService", "FilesystemRepositoryManager", "IDatasourceManager", "ISessionService"]
---

# Q: Why does UserService bridge ~40 communities?

## Answer

Traced from the UserService node (olap-service saiku-service UserService.java L28, degree 169, all EXTRACTED). It is a singleton Spring bean (userServiceBean in saiku-beans.xml) injected by setter into 19 beans: REST resources, repository manager, datasource manager, ThinQueryService, scheduler. It is the single identity/role oracle for olap-service: getCurrentUserRoles (ThinQueryService cache-key isolation), isAdmin/getAdminRoles (FilesystemRepositoryManager ACLs), isEnabled fail-closed (scheduler owner gate), getActiveUsername/getSessionId (session). Bridge is real but confined to olap-service; community labels prepare_dataset and test_evaluation_metrics.py on Java communities are label carryover artifacts.

## Outcome

- Signal: useful

## Source Nodes

- UserService
- ThinQueryService
- FilesystemRepositoryManager
- IDatasourceManager
- ISessionService