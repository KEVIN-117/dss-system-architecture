"""Permission-based access to prediction-service (IAM-013).

Permissions come from the catalog client of the token (``resource_access.dss-permissions.roles``) and are
managed from the admin portal, so changing who may read, publish or train needs no deployment:

* ``analytics:read`` plus a scope permission reads predictions: ``analytics:global`` (institution-wide),
  ``analytics:faculty`` (faculty contexts) or ``analytics:career`` (career contexts). The scope of a user is the
  union of all their academic contexts (IAM-009) across all their scope permissions.
* ``prediction:publish`` starts population scoring, always within that academic scope.
* ``prediction:export`` downloads the published results as CSV (TBL-103.4), within the same academic scope;
  reading alone never allows it.
* ``prediction:results:read`` (EXP-011) shows the risk of each student, on top of the rest. Without the global
  scope (dean, director) a result row carries only student, program and risk level, and sorting by probability
  is refused.
* ``prediction:train`` trains models and manages datasets and models.

The role lists of the coexistence (``PREDICTION_ALLOWED_ROLES``, ``PREDICTION_BATCH_SUBMITTER_ROLES``,
``PREDICTION_TRAINING_ROLES`` and ``PREDICTION_LEGACY_ROLES_ENABLED``) were retired in IAM-019 and are ignored.
"""
from __future__ import annotations

import os
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from inference import (  # noqa: F401  (re-exported for callers of the access policy)
    ANALYTICS_CAREER,
    ANALYTICS_FACULTY,
    ANALYTICS_GLOBAL,
    ANALYTICS_READ,
    PREDICTION_RESULTS_READ,
    RESTRICTED_RESULT_FIELDS,
    InferenceFailure,
    Principal,
    has_global_scope,
    require_results_read,
)
from training.prediction_publication_store import InvalidResultsQuery

PREDICTION_PUBLISH = "prediction:publish"
PREDICTION_TRAIN = "prediction:train"
#: TBL-103.4: export the published results of a program as CSV; distinct from reading them.
PREDICTION_EXPORT = "prediction:export"
#: PRED-104/PRED-106: read program forecasts (aggregated counts, no student data).
PREDICTION_FORECAST_READ = "prediction:forecast:read"


def permissions_client_id() -> str:
    return os.getenv("KEYCLOAK_PERMISSIONS_CLIENT_ID", "").strip() or "dss-permissions"


def has_permission(principal: Principal, permission: str) -> bool:
    return permission in principal.permissions


def result_fields(principal: Principal) -> tuple[str, ...] | None:
    """Fields of a result row the principal may see; ``None`` is every field (global scope)."""
    return None if has_global_scope(principal) else RESTRICTED_RESULT_FIELDS


def restrict_rows(principal: Principal, rows: Iterable[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """The only place where result rows are reduced: keeps an allowlist of fields, never removes a blocklist."""
    allowed = result_fields(principal)
    return [dict(row) if allowed is None else {field: row[field] for field in allowed if field in row} for row in rows]


def ensure_sortable(principal: Principal, sort: Sequence[tuple[str, str]] | None) -> None:
    """Ordering by probability would reveal the hidden number: refused (422) without the global scope."""
    if result_fields(principal) is not None and any(field == "event_probability" for field, _ in (sort or ())):
        raise InvalidResultsQuery("Sorting by event_probability is not allowed for this account.")
