from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

from inference import InferenceFailure
from main import app
from training.population_publication import PopulationPublicationService
from training.prediction_publication_store import PredictionPublicationStore


class FakePublicationService:
    def __init__(self):
        # Match the production service surface: the dispatcher drains the
        # committed outbox from this store after the service creates a batch.
        self.store = object()

    def submit(self, token, program_ref, cut_id, idempotency_key, event_type="program_dropout"):
        if token != "valid-token":
            raise InferenceFailure("INVALID_TOKEN", 401, "invalid")
        return {"batch_id": "9f321dd1-51cc-4da5-85d2-c6b686cbdf40", "status": "QUEUED", "program_ref": program_ref, "closure_id": cut_id}

    def current(self, token, program_ref, cut_id, limit, offset, event_type="program_dropout", **results_query):
        if token != "valid-token":
            raise InferenceFailure("INVALID_TOKEN", 401, "invalid")
        self.last_query = results_query
        return {"publication": None}

    def get_batch(self, token, batch_id, limit, offset, **results_query):
        if token == "out-of-scope":
            raise InferenceFailure("INSUFFICIENT_SCOPE", 403, "outside scope")
        if token != "valid-token":
            raise InferenceFailure("INVALID_TOKEN", 401, "invalid")
        self.last_query = results_query
        return {"batch_id": batch_id, "status": "PUBLISHED", "results": []}


class PredictionPublicationApiTests(unittest.TestCase):
    def setUp(self):
        app.state.publication_service = FakePublicationService()
        self.client = TestClient(app)

    def tearDown(self):
        del app.state.publication_service

    @patch("main._dispatch_pending_prediction_batches")
    def test_submit_returns_accepted_and_dispatches_committed_batch(self, dispatch):
        response = self.client.post("/v1/prediction-batches", json={
            "contract_version": "1.0", "event_type": "program_dropout", "program_ref": "P01",
            "academic_cut": {"cut_id": "42"},
        }, headers={"Authorization": "Bearer valid-token", "Idempotency-Key": "population-idempotency-01"})
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.json()["status"], "QUEUED")
        dispatch.assert_called_once_with(self.client.app.state.publication_service.store)

    def test_submit_and_query_require_authentication(self):
        response = self.client.post("/v1/prediction-batches", json={
            "program_ref": "P01", "academic_cut": {"cut_id": "42"},
        }, headers={"Idempotency-Key": "population-idempotency-02"})
        self.assertEqual(response.status_code, 401)
        response = self.client.get("/v1/prediction-publications?program_ref=P01&cut_id=42")
        self.assertEqual(response.status_code, 401)

    def test_empty_current_publication_is_explicit(self):
        response = self.client.get("/v1/prediction-publications?program_ref=P01&cut_id=42", headers={"Authorization": "Bearer valid-token"})
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["publication"])

    def test_batch_detail_propagates_server_side_scope_rejection(self):
        response = self.client.get("/v1/prediction-batches/9f321dd1-51cc-4da5-85d2-c6b686cbdf40", headers={"Authorization": "Bearer out-of-scope"})
        self.assertEqual(response.status_code, 403)

    def test_results_query_is_parsed_and_forwarded(self):
        headers = {"Authorization": "Bearer valid-token"}
        response = self.client.get(
            "/v1/prediction-publications?program_ref=P01&cut_id=42&sort=event_probability,desc&sort=subject_ref,asc"
            "&q=ana&predicted_class=POSITIVE_EVENT&predicted_class=NEGATIVE_EVENT&result_program_ref=P01",
            headers=headers)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.app.state.publication_service.last_query, {
            "sort": (("event_probability", "desc"), ("subject_ref", "asc")), "q": "ana",
            "predicted_classes": ["POSITIVE_EVENT", "NEGATIVE_EVENT"], "program_refs": ["P01"]})
        batch = self.client.get("/v1/prediction-batches/9f321dd1-51cc-4da5-85d2-c6b686cbdf40?sort=program_ref,desc",
                                headers=headers)
        self.assertEqual(batch.status_code, 200)
        self.assertEqual(self.client.app.state.publication_service.last_query["sort"], (("program_ref", "desc"),))

    def test_default_sort_is_subject_ref_ascending(self):
        self.client.get("/v1/prediction-publications?program_ref=P01&cut_id=42", headers={"Authorization": "Bearer valid-token"})
        self.assertEqual(self.client.app.state.publication_service.last_query["sort"], (("subject_ref", "asc"),))

    def test_invalid_results_query_is_rejected_with_422(self):
        headers = {"Authorization": "Bearer valid-token"}
        base = "/v1/prediction-publications?program_ref=P01&cut_id=42"
        for suffix in ("&sort=password,asc", "&sort=subject_ref,up", "&sort=subject_ref,asc&sort=subject_ref,desc",
                       "&sort=event_probability&sort=predicted_class&sort=subject_ref&sort=program_ref",
                       "&q=" + "x" * 65):
            with self.subTest(suffix=suffix):
                self.assertEqual(self.client.get(base + suffix, headers=headers).status_code, 422)
        self.assertEqual(self.client.get(
            "/v1/prediction-batches/9f321dd1-51cc-4da5-85d2-c6b686cbdf40?sort=nope,asc", headers=headers).status_code, 422)


class _Principal:
    subject = "actor-1"
    permissions = frozenset({"prediction:results:read", "analytics:read", "analytics:global"})
    roles = frozenset()


class _Identity:
    def authenticate(self, token):
        return _Principal()


class _Data:
    def resolve_context(self, program_ref, closure_id):
        return SimpleNamespace(program_code=program_ref, cut_id=closure_id)


class _ScopedPolicy:
    """Authorizes only program P01, like a dean of a single career."""

    def authorize(self, principal, context):
        if context.program_code != "P01":
            raise InferenceFailure("INSUFFICIENT_SCOPE", 403, "outside scope")


class PublicationResultsScopeTests(unittest.TestCase):
    """Result filters only narrow rows; they never widen the caller's academic scope."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        store = PredictionPublicationStore(f"sqlite://{Path(self.tmp.name) / 'publication.sqlite'}")
        for program, batch_id in (("P01", "batch-p01"), ("P02", "batch-p02")):
            store.create({
                "batch_id": batch_id, "idempotency_key": f"idempotency-{batch_id}",
                "request_digest": PredictionPublicationStore.digest(program, "42", "rf", "1"),
                "event_code": "PROGRAM_DROPOUT_NEXT_EXPECTED_CLOSURE", "program_ref": program, "closure_id": "42",
                "model_id": "rf", "model_version": "1", "submitted_by": "actor-1",
                "authorized_scope": {"kind": "program"}, "created_at": "2026-11-03T10:00:00+00:00",
            }, "actor-1")
            store.claim(batch_id)
            store.publish(batch_id, [{
                "subject_ref": f"{program}-student", "program_ref": program, "closure_id": "42",
                "predicted_class": "POSITIVE_EVENT", "event_probability": 0.5, "model_id": "rf",
                "model_version": "1", "generated_at": "2026-11-03T10:01:00+00:00",
            }], [])
        self.service = PopulationPublicationService(store=store, identity=_Identity(), data=_Data(), policy=_ScopedPolicy())

    def tearDown(self):
        self.tmp.cleanup()

    def test_program_filter_outside_the_authorized_program_returns_no_rows(self):
        own = self.service.current("t", "P01", "42", program_refs=["P01"])["publication"]
        self.assertEqual([row["subject_ref"] for row in own["results"]], ["P01-student"])
        other = self.service.current("t", "P01", "42", program_refs=["P02"])["publication"]
        self.assertEqual((other["results"], other["filtered_count"], other["result_count"], other["has_more"]), ([], 0, 1, False))

    def test_filters_cannot_reach_an_unauthorized_program_or_batch(self):
        with self.assertRaises(InferenceFailure) as current:
            self.service.current("t", "P02", "42", program_refs=["P02"], q="P02")
        self.assertEqual(current.exception.status_code, 403)
        with self.assertRaises(InferenceFailure) as batch:
            self.service.get_batch("t", "batch-p02", program_refs=["P02"])
        self.assertEqual(batch.exception.status_code, 403)


if __name__ == "__main__":
    unittest.main()
