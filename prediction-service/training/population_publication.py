"""Authorized population scoring submission and publication reads."""
from __future__ import annotations

import logging
import os
import threading
import traceback
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable, Iterator, Literal, Sequence
from uuid import uuid4

import access_policy
from csv_export import BOM, ExportTooLarge, csv_line  # noqa: F401  (ExportTooLarge re-exported)
from inference import InferenceFailure, Principal
from inference_adapters import ConfiguredAcademicPolicy, DwPredictionDataProvider, KeycloakIdentityProvider
from training.model_registry import InvalidModelArtifact, ModelRegistry, NoActiveModel
from training.prediction_publication_store import PredictionPublicationStore, PublicationConflict
from training.publication_xlsx import build_xlsx

logger = logging.getLogger(__name__)

#: TBL-103.4: CSV of the published results; (header, field of the result row).
EXPORT_COLUMNS: tuple[tuple[str, str], ...] = (
    ("Estudiante", "subject_ref"),
    ("Programa", "program_ref"),
    ("Clase predicha", "predicted_class"),
    ("Probabilidad del evento", "event_probability"),
    ("Versión del modelo", "model_version"),
    ("Generada", "generated_at"),
)
DEFAULT_EXPORT_MAX_ROWS = 10_000
#: The workbook is built in memory and a sheet holds 1,048,575 rows: XLSX has its own, lower ceiling.
XLSX_MAX_ROWS = 100_000
EXPORT_PAGE_SIZE = 500
XLSX_CHUNK_SIZE = 64 * 1024

type ExportFormat = Literal["csv", "xlsx"]


def export_max_rows() -> int:
    """Row cap of a CSV export (``PREDICTION_EXPORT_MAX_ROWS``, default 10000)."""
    raw = os.getenv("PREDICTION_EXPORT_MAX_ROWS", "").strip()
    try:
        value = int(raw) if raw else DEFAULT_EXPORT_MAX_ROWS
    except ValueError:
        return DEFAULT_EXPORT_MAX_ROWS
    return value if value > 0 else DEFAULT_EXPORT_MAX_ROWS


@dataclass(frozen=True)
class PublicationExport:
    """An authorized, size-checked export; ``stream()`` yields the file and writes the terminal audit row when it ends."""

    total: int
    stream: Callable[[], Iterator[bytes]]
    #: Idempotent. Records the FAILURE of an export that was never (fully) sent if no terminal row exists yet.
    close: Callable[[], None] = lambda: None


class ExportStreamError(RuntimeError):
    """A streamed export was interrupted; the cause is only in the audit and the logs (it could echo the search)."""


class PopulationPublicationService:
    def __init__(self, store: Any | None = None, identity: Any | None = None,
                 data: Any | None = None, policy: Any | None = None, registry: Any | None = None):
        self.store = store or PredictionPublicationStore()
        self.identity = identity or KeycloakIdentityProvider()
        self.data = data or DwPredictionDataProvider()
        self.policy = policy or ConfiguredAcademicPolicy()
        self.registry = registry or ModelRegistry(__import__("pathlib").Path(os.getenv("WORKER_ARTIFACTS_DIR", "/app/artifacts")))

    def academic_options(self, access_token: str) -> dict[str, Any]:
        """Return only DW program/cut combinations visible to this principal."""
        principal = self.identity.authenticate(access_token)
        if access_policy.ANALYTICS_READ not in principal.permissions:
            raise InferenceFailure("INSUFFICIENT_SCOPE", 403, "The account cannot view prediction programs.")
        contexts = self.data.list_available_contexts()
        programs: dict[str, dict[str, Any]] = {}
        cuts: list[dict[str, Any]] = []
        for context, program_name in contexts:
            try:
                self.policy.authorize(principal, context)
            except InferenceFailure as exc:
                if exc.status_code == 403:
                    continue
                raise
            programs[context.program_code] = {
                "program_ref": context.program_code,
                "name": program_name,
                "faculty_id": context.faculty_id,
                "faculty_name": context.faculty_name,
                "faculty_abbreviation": context.faculty_abbreviation,
            }
            cuts.append({
                "program_ref": context.program_code,
                "cut_id": context.cut_id,
                "academic_year": context.academic_year,
                "academic_period": context.academic_period,
                "cadence": context.cadence,
            })
        return {
            "programs": sorted(programs.values(), key=lambda item: (item["name"], item["program_ref"])),
            "cuts": cuts,
        }

    def submit(self, access_token: str, program_ref: str, closure_id: str, idempotency_key: str,
               event_type: str = "program_dropout") -> dict[str, Any]:
        principal = self.identity.authenticate(access_token)
        # prediction:publish, always within the academic scope.
        if not access_policy.has_permission(principal, access_policy.PREDICTION_PUBLISH):
            raise InferenceFailure("INSUFFICIENT_SCOPE", 403, "The account cannot start population scoring.")
        event_code = _population_event_code(event_type)
        context = self.data.resolve_context(program_ref, closure_id)
        self.policy.authorize(principal, context)
        try:
            bundle = self.registry.active(event_code, context.cadence)
        except NoActiveModel as exc:
            raise InferenceFailure("NO_ACTIVE_MODEL", 503, "No approved model is active for this event and cadence.") from exc
        except InvalidModelArtifact as exc:
            raise InferenceFailure("ACTIVE_MODEL_UNAVAILABLE", 503, "The active model bundle is unavailable.") from exc
        digest = self.store.digest(program_ref, context.cut_id, bundle.model_id, bundle.version, event_code)
        scope = principal.subject
        existing = self.store.find_by_key(idempotency_key, scope)
        if existing:
            if existing["request_digest"] != digest:
                raise InferenceFailure("IDEMPOTENCY_CONFLICT", 409, "Idempotency-Key was already used for a different publication request.")
            return _public_batch(existing)
        batch = {
            "batch_id": str(uuid4()), "idempotency_key": idempotency_key,
            "request_digest": digest, "event_code": event_code,
            "program_ref": program_ref, "closure_id": context.cut_id,
            "model_id": bundle.model_id, "model_version": bundle.version,
            "submitted_by": principal.subject,
            "authorized_scope": {"kind": "program", "program_ref": context.program_code,
                                 "faculty_id": context.faculty_id, "roles": sorted(principal.roles),
                                 "permissions": sorted(principal.permissions)},
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        try:
            return _public_batch(self.store.create(batch, scope))
        except PublicationConflict as exc:
            # A concurrent request reused the key with a different body.
            raise InferenceFailure("IDEMPOTENCY_CONFLICT", 409, "Idempotency-Key was already used for a different publication request.") from exc

    def current(self, access_token: str, program_ref: str, closure_id: str, limit: int = 100, offset: int = 0,
                event_type: str = "program_dropout", sort: Sequence[tuple[str, str]] | None = None,
                q: str | None = None, predicted_classes: Sequence[str] | None = None,
                program_refs: Sequence[str] | None = None) -> dict[str, Any]:
        # Authorization is always on the requested program; the filters only narrow its rows.
        principal = self.identity.authenticate(access_token)
        access_policy.require_results_read(principal)
        event_code = _population_event_code(event_type)
        context = self.data.resolve_context(program_ref, closure_id)
        self.policy.authorize(principal, context)
        access_policy.ensure_sortable(principal, sort)
        batch = self.store.current(program_ref, context.cut_id, event_code)
        if not batch:
            return {"publication": None}
        publication = self.store.get(batch["batch_id"], include_results=True, limit=limit, offset=offset,
                                     sort=sort, q=q, predicted_classes=predicted_classes, program_refs=program_refs)
        return {"publication": _public_batch(publication, principal)}

    def export(self, access_token: str, program_ref: str, closure_id: str, event_type: str = "program_dropout", *,
               sort: Sequence[tuple[str, str]] | None = None, q: str | None = None,
               predicted_classes: Sequence[str] | None = None, program_refs: Sequence[str] | None = None,
               filters: str = "", max_rows: int | None = None,
               export_format: ExportFormat = "csv") -> PublicationExport:
        """Authorize an export of the current publication's rows and check its size before anything is streamed.

        Same authorization (the requested program's academic scope) and the same ``store.get`` WHERE/ORDER BY
        builder as ``current``; additionally needs ``prediction:export``. Every attempt after authentication leaves
        a ``prediction_export_audit`` row. Once authorized, a STARTED row is written first and is mandatory: if it
        cannot be stored the export fails with a 503 ``EXPORT_AUDIT_UNAVAILABLE`` and nothing is read or sent. The
        terminal row (SUCCESS with the row count, or FAILURE over the cap / on a stream error) points to it through
        ``started_export_id`` and is best-effort (logged on failure). Missing permission or scope is DENIED
        (best-effort). Raises ``ExportTooLarge`` over the cap.

        ``export_format`` is ``csv`` (streamed page by page) or ``xlsx``. The workbook is built in memory before
        the response exists, so a read or build error is a 503 ``EXPORT_GENERATION_FAILED`` with its FAILURE row;
        its SUCCESS row is written when the send ends, like the CSV's. ``format=`` leads the audited ``filters``
        and is set here, so a caller-supplied filter text cannot impersonate it. The audit never stores the search
        text, and a failure reason is the exception class only: database errors can echo query parameters.
        """
        limit = max_rows if max_rows is not None else export_max_rows()
        if export_format == "xlsx":
            limit = min(limit, XLSX_MAX_ROWS)
        audited_filters = "; ".join(part for part in (f"format={export_format}", filters) if part)
        principal = self.identity.authenticate(access_token)
        event_code = _population_event_code(event_type)

        def audit(outcome: str, row_count: int = 0, reason: str | None = None, *,
                  started_id: str | None = None, mandatory: bool = False) -> str:
            """Append one audit row and return its id. Best-effort (logged) unless ``mandatory``, which raises."""
            entry = {"export_id": str(uuid4()), "occurred_at": datetime.now(timezone.utc).isoformat(),
                     "actor_subject": principal.subject, "actor_username": principal.username,
                     "program_ref": program_ref, "closure_id": closure_id, "event_code": event_code,
                     "filters": audited_filters, "row_count": row_count, "outcome": outcome, "failure_reason": reason,
                     "started_export_id": started_id}
            try:
                self.store.record_export_audit(entry)
            except Exception:
                logger.exception("Prediction export audit could not be stored export_id=%s outcome=%s",
                                 entry["export_id"], outcome)
                if mandatory:
                    raise
            logger.info("Prediction export outcome=%s actor=%s program=%s cut=%s event=%s rows=%s filters=%s",
                        outcome, principal.subject, program_ref, closure_id, event_code, row_count, audited_filters)
            return entry["export_id"]

        try:
            if not access_policy.has_permission(principal, access_policy.PREDICTION_EXPORT):
                raise InferenceFailure("INSUFFICIENT_SCOPE", 403, "The account cannot export predictions.")
            access_policy.require_results_read(principal)
            # Authorization is always on the requested program; the filters only narrow its rows.
            context = self.data.resolve_context(program_ref, closure_id)
            self.policy.authorize(principal, context)
        except InferenceFailure as exc:
            if exc.status_code == 403:
                audit("DENIED", reason=exc.detail)
            raise
        # Before the STARTED row: an invalid query is not an export attempt.
        access_policy.ensure_sortable(principal, sort)
        allowed = access_policy.result_fields(principal)
        columns = [(header, field) for header, field in EXPORT_COLUMNS if allowed is None or field in allowed]
        # Fail closed: the STARTED row must be durable before any prediction row is read or sent.
        try:
            started_id = audit("STARTED", mandatory=True)
        except Exception as exc:
            raise InferenceFailure("EXPORT_AUDIT_UNAVAILABLE", 503,
                                   "No se pudo registrar la auditoría de la exportación; inténtalo más tarde.") from exc
        query = {"sort": sort, "q": q, "predicted_classes": predicted_classes, "program_refs": program_refs}
        total = 0
        try:
            batch = self.store.current(program_ref, context.cut_id, event_code)
            if batch:
                probe = self.store.get(batch["batch_id"], include_results=True, limit=1, offset=0, **query)
                total = int((probe or {}).get("filtered_count") or 0)
        except Exception as exc:
            audit("FAILURE", reason=type(exc).__name__, started_id=started_id)
            raise
        if total > limit:
            audit("FAILURE", reason=f"Over the export cap of {limit} rows ({total} matched).", started_id=started_id)
            raise ExportTooLarge(limit)

        def result_rows() -> Iterator[dict[str, Any]]:
            offset = 0
            while batch and offset < total:
                page = self.store.get(batch["batch_id"], include_results=True, limit=EXPORT_PAGE_SIZE,
                                      offset=offset, **query) or {}
                rows = page.get("results") or []
                if not rows:
                    break
                yield from access_policy.restrict_rows(principal, rows)
                offset += len(rows)

        # Exactly one terminal row per STARTED: the generator (threadpool) and ``close`` (event loop) race for it.
        # The claim is taken once and never released, and the audit write happens outside any lock: closing an
        # abandoned generator while ``close`` audits re-enters ``finish`` in the same thread and must return.
        terminal = threading.Lock()
        progress = {"written": 0}

        def finish(outcome: str, reason: str | None = None) -> None:
            if not terminal.acquire(blocking=False):
                return
            # Completing the record never hides the export's own outcome; the STARTED row stays as evidence.
            audit(outcome, progress["written"], reason, started_id=started_id)

        def close() -> None:
            finish("FAILURE", "ClientDisconnect")

        def log_failure(what: str, exc: Exception) -> None:
            # Class and frames only: the message of a database error can echo the query parameters.
            logger.error("Prediction export %s failed error=%s frames:\n%s", what, type(exc).__name__,
                         "".join(traceback.format_tb(exc.__traceback__)))

        if export_format == "xlsx":
            try:
                rows = list(result_rows())
                content = build_xlsx(columns, rows)
            except Exception as exc:  # noqa: BLE001  (any read or build error is a 503 with its FAILURE row)
                log_failure("generation", exc)
                finish("FAILURE", type(exc).__name__)
                raise InferenceFailure("EXPORT_GENERATION_FAILED", 503,
                                       "No se pudo generar el archivo de la exportación; inténtalo más tarde.") from None

            def stream_xlsx() -> Iterator[bytes]:
                try:
                    for start in range(0, len(content), XLSX_CHUNK_SIZE):
                        yield content[start:start + XLSX_CHUNK_SIZE]
                except BaseException as exc:  # includes GeneratorExit when the client disconnects
                    finish("FAILURE", type(exc).__name__)
                    raise
                progress["written"] = len(rows)
                finish("SUCCESS")

            return PublicationExport(total=total, stream=stream_xlsx, close=close)

        def stream() -> Iterator[bytes]:
            try:
                yield (BOM + csv_line(header for header, _ in columns)).encode("utf-8")
                for row in result_rows():
                    yield csv_line(row.get(field) for _, field in columns).encode("utf-8")
                    progress["written"] += 1
            except Exception as exc:  # noqa: BLE001
                # The download must break, but uvicorn prints the exception: replace it with one without a message.
                log_failure("stream", exc)
                finish("FAILURE", type(exc).__name__)
                raise ExportStreamError("La exportación se interrumpió.") from None
            except BaseException as exc:  # GeneratorExit when the client disconnects, or a cancellation
                finish("FAILURE", type(exc).__name__)
                raise
            finish("SUCCESS")

        return PublicationExport(total=total, stream=stream, close=close)

    def get_batch(self, access_token: str, batch_id: str, limit: int = 100, offset: int = 0,
                  sort: Sequence[tuple[str, str]] | None = None, q: str | None = None,
                  predicted_classes: Sequence[str] | None = None,
                  program_refs: Sequence[str] | None = None) -> dict[str, Any]:
        principal = self.identity.authenticate(access_token)
        access_policy.require_results_read(principal)
        batch = self.store.get(batch_id)
        if not batch:
            raise InferenceFailure("RESOURCE_NOT_FOUND", 404, "Prediction batch was not found.")
        context = self.data.resolve_context(batch["program_ref"], str(batch["closure_id"]))
        self.policy.authorize(principal, context)
        access_policy.ensure_sortable(principal, sort)
        return _public_batch(self.store.get(batch_id, include_results=True, limit=limit, offset=offset, sort=sort, q=q,
                                            predicted_classes=predicted_classes, program_refs=program_refs) or batch,
                             principal)


def _population_event_code(event_type: str) -> str:
    """Catalog event of a student-level task; course-level tasks have no population batch."""
    from feature_contract import STUDENT_CUT_EVENTS
    from ml_tasks import UnknownTask, task_for_event_type
    try:
        task = task_for_event_type(event_type)
    except UnknownTask as exc:
        raise InferenceFailure("INVALID_REQUEST", 400, "The requested prediction event is not supported.") from exc
    if task.code not in STUDENT_CUT_EVENTS:
        raise InferenceFailure("INVALID_REQUEST", 400, "Population publication is available for student-level events only.")
    return task.code


def _public_batch(batch: dict[str, Any], principal: Principal | None = None) -> dict[str, Any]:
    """Keep authorization evidence internal; expose only publication contract fields.

    With a ``principal`` the result rows are reduced to what it may see (EXP-011); ``submit`` has no rows.
    """
    public = {key: value for key, value in batch.items() if key not in {"authorized_scope", "submitted_by", "idempotency_scope", "idempotency_key", "request_digest"}}
    if principal is not None and public.get("results") is not None:
        public["results"] = access_policy.restrict_rows(principal, public["results"])
    return public
