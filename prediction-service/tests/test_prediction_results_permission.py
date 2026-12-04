"""EXP-011: seeing the risk of a student needs ``prediction:results:read`` and, without global scope, only the risk level."""

from __future__ import annotations

import csv
import io
import tempfile
import unittest
from pathlib import Path
from typing import Any, ClassVar
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from openpyxl import load_workbook

from inference import (
    InferenceFailure,
    PredictionService,
    Principal,
    ProgramContext,
    authorize_program_context,
)
from main import app
from training.population_publication import PopulationPublicationService
from training.prediction_publication_store import PredictionPublicationStore

RESULTS_READ = "prediction:results:read"
BATCH_ID = "9f321dd1-51cc-4da5-85d2-c6b686cbdf40"
RESTRICTED_KEYS = {"subject_ref", "program_ref", "predicted_class"}
RESTRICTED_HEADERS = ["Estudiante", "Programa", "Clase predicha"]
FULL_HEADERS = ["Estudiante", "Programa", "Clase predicha", "Probabilidad del evento", "Versión del modelo", "Generada"]

PRINCIPALS = {
    "rector": Principal(
        "u-rector",
        frozenset({"RECTOR"}),
        (),
        frozenset({"analytics:read", "analytics:global", RESULTS_READ, "prediction:export"}),
        "rector",
    ),
    "decano": Principal(
        "u-decano",
        frozenset({"DECANO"}),
        ({"facultyId": 3, "careerId": None},),
        frozenset({"analytics:read", "analytics:faculty", RESULTS_READ, "prediction:export"}),
        "decano",
    ),
    "director": Principal(
        "u-director",
        frozenset({"DIRECTOR"}),
        ({"facultyId": 3, "careerId": "P01"},),
        frozenset({"analytics:read", "analytics:career", RESULTS_READ, "prediction:export"}),
        "director",
    ),
    "no-permission": Principal(
        "u-nope",
        frozenset({"RECTOR"}),
        (),
        frozenset({"analytics:read", "analytics:global", "prediction:export"}),
        "nope",
    ),
    "decano-no-permission": Principal(
        "u-nope-2",
        frozenset({"DECANO"}),
        ({"facultyId": 3, "careerId": None},),
        frozenset({"analytics:read", "analytics:faculty", "prediction:export"}),
        "nope2",
    ),
}
RESTRICTED_USERS = ("decano", "director")


class Identity:
    def authenticate(self, token: str) -> Principal:
        if token not in PRINCIPALS:
            raise InferenceFailure("INVALID_TOKEN", 401, "invalid")
        return PRINCIPALS[token]


class Data:
    def load_features(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        return {"signal": 1}

    def resolve_context(self, program_ref: str, closure_id: str) -> ProgramContext:
        return ProgramContext(program_ref, program_ref, 3, closure_id, 2026, 2, "2026-10-01T00:00:00+00:00")


class Policy:
    def authorize(self, principal: Principal, context: ProgramContext) -> None:
        authorize_program_context(principal, context)


ROWS = [("ana", "POSITIVE_EVENT", 0.9), ("beto", "NEGATIVE_EVENT", 0.1), ("carla", "POSITIVE_EVENT", 0.6)]


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


class PublicationRoutesTests(unittest.TestCase):
    QUERY = "program_ref=P01&cut_id=42"

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.store = PredictionPublicationStore(f"sqlite://{Path(self.tmp.name) / 'publication.sqlite'}")
        self.store.create(
            {
                "batch_id": BATCH_ID,
                "idempotency_key": "idempotency-key-0001",
                "request_digest": PredictionPublicationStore.digest("P01", "42", "rf", "1"),
                "event_code": "PROGRAM_DROPOUT_NEXT_EXPECTED_CLOSURE",
                "program_ref": "P01",
                "closure_id": "42",
                "model_id": "rf",
                "model_version": "1",
                "submitted_by": "actor-1",
                "authorized_scope": {"kind": "program"},
                "created_at": "2026-11-03T10:00:00+00:00",
            },
            "actor-1",
        )
        self.store.claim(BATCH_ID)
        self.store.publish(
            BATCH_ID,
            [
                {
                    "subject_ref": subject,
                    "program_ref": "P01",
                    "closure_id": "42",
                    "predicted_class": klass,
                    "event_probability": probability,
                    "model_id": "rf",
                    "model_version": "1",
                    "generated_at": "2026-11-03T10:01:00+00:00",
                }
                for subject, klass, probability in ROWS
            ],
            [],
        )
        app.state.publication_service = PopulationPublicationService(self.store, Identity(), Data(), Policy(), None)
        self.client = TestClient(app)

    def tearDown(self) -> None:
        del app.state.publication_service
        self.tmp.cleanup()

    def _audit(self) -> list[dict[str, Any]]:
        with self.store._connect() as c:
            return [dict(row) for row in c.execute("SELECT * FROM prediction_export_audit").fetchall()]

    def _paths(self) -> dict[str, str]:
        return {
            "current": f"/v1/prediction-publications?{self.QUERY}",
            "export": f"/v1/prediction-publications/export?{self.QUERY}",
            "batch": f"/v1/prediction-batches/{BATCH_ID}",
        }

    # C1 -------------------------------------------------------------------------------------------------------
    def test_without_the_permission_every_results_route_is_403_even_with_scope(self) -> None:
        for token in ("no-permission", "decano-no-permission"):
            for name, path in self._paths().items():
                with self.subTest(token=token, route=name):
                    response = self.client.get(path, headers=_auth(token))
                    self.assertEqual(response.status_code, 403)
                    self.assertEqual(response.json()["code"], "INSUFFICIENT_SCOPE")
                    self.assertNotIn("ana", response.text)

    def test_without_a_session_every_results_route_is_401(self) -> None:
        for name, path in self._paths().items():
            with self.subTest(route=name):
                self.assertEqual(self.client.get(path).status_code, 401)

    def test_denied_exports_are_audited_without_student_data(self) -> None:
        self.client.get(self._paths()["export"] + "&q=ana", headers=_auth("no-permission"))
        (row,) = self._audit()
        self.assertEqual(row["outcome"], "DENIED")
        self.assertNotIn("ana", str(row))

    def test_the_academic_scope_is_still_checked_with_the_permission(self) -> None:
        for name in ("current", "export"):
            with self.subTest(route=name):
                path = self._paths()[name].replace("P01", "P02")
                self.assertEqual(self.client.get(path, headers=_auth("director")).status_code, 403)

    # C2 / C4 ---------------------------------------------------------------------------------------------------
    def test_restricted_users_get_only_student_program_and_risk_level(self) -> None:
        for token in RESTRICTED_USERS:
            with self.subTest(token=token):
                current = self.client.get(self._paths()["current"], headers=_auth(token))
                self.assertEqual(current.status_code, 200)
                rows = current.json()["publication"]["results"]
                self.assertEqual(len(rows), 3)
                self.assertTrue(all(set(row) == RESTRICTED_KEYS for row in rows))
                batch = self.client.get(self._paths()["batch"], headers=_auth(token))
                self.assertEqual(batch.status_code, 200)
                self.assertTrue(all(set(row) == RESTRICTED_KEYS for row in batch.json()["results"]))

    def test_restricted_filter_by_class_still_works(self) -> None:
        response = self.client.get(
            self._paths()["current"] + "&predicted_class=POSITIVE_EVENT", headers=_auth("decano")
        )
        self.assertEqual([row["subject_ref"] for row in response.json()["publication"]["results"]], ["ana", "carla"])

    def test_the_rector_receives_the_same_fields_as_before(self) -> None:
        rows = self.client.get(self._paths()["current"], headers=_auth("rector")).json()["publication"]["results"]
        self.assertTrue(
            all({"event_probability", "model_version", "generated_at", "model_id"} <= set(row) for row in rows)
        )
        batch = self.client.get(self._paths()["batch"], headers=_auth("rector")).json()
        self.assertTrue(all("event_probability" in row for row in batch["results"]))

    def test_csv_columns_by_scope(self) -> None:
        for token, headers in (("rector", FULL_HEADERS), *((user, RESTRICTED_HEADERS) for user in RESTRICTED_USERS)):
            with self.subTest(token=token):
                response = self.client.get(self._paths()["export"], headers=_auth(token))
                self.assertEqual(response.status_code, 200)
                rows = list(csv.reader(io.StringIO(response.content.decode("utf-8-sig"), newline="")))
                self.assertEqual(rows[0], headers)
                self.assertEqual(len(rows), 1 + len(ROWS))
                self.assertTrue(all(len(row) == len(headers) for row in rows))
                if token != "rector":
                    self.assertNotIn("0.9", response.text)
                    self.assertNotIn("2026-11-03", response.text)

    def test_xlsx_columns_by_scope(self) -> None:
        for token, headers in (("rector", FULL_HEADERS), *((user, RESTRICTED_HEADERS) for user in RESTRICTED_USERS)):
            with self.subTest(token=token):
                response = self.client.get(self._paths()["export"] + "&format=xlsx", headers=_auth(token))
                self.assertEqual(response.status_code, 200)
                sheet = list(load_workbook(io.BytesIO(response.content)).active.iter_rows(values_only=True))
                self.assertEqual(list(sheet[0]), headers)
                self.assertEqual(len(sheet), 1 + len(ROWS))
                self.assertTrue(all(len(row) == len(headers) for row in sheet))

    # C3 --------------------------------------------------------------------------------------------------------
    def test_sorting_by_probability_is_422_without_global_scope(self) -> None:
        sorts = ("&sort=event_probability,desc", "&sort=subject_ref,asc&sort=event_probability")
        for token in RESTRICTED_USERS:
            for name, path in self._paths().items():
                for sort in sorts:
                    with self.subTest(token=token, route=name, sort=sort):
                        response = self.client.get(
                            path + ("&" if "?" in path else "?") + sort[1:], headers=_auth(token)
                        )
                        self.assertEqual(response.status_code, 422)
                        self.assertEqual(response.json()["code"], "INVALID_RESULTS_QUERY")
        self.assertEqual(self._audit(), [])

    def test_sorting_by_probability_is_allowed_for_the_rector(self) -> None:
        for name, path in self._paths().items():
            with self.subTest(route=name):
                response = self.client.get(
                    path + ("&" if "?" in path else "?") + "sort=event_probability,desc", headers=_auth("rector")
                )
                self.assertEqual(response.status_code, 200)
        rows = self.client.get(
            self._paths()["current"] + "&sort=event_probability,desc", headers=_auth("rector")
        ).json()["publication"]["results"]
        self.assertEqual([row["subject_ref"] for row in rows], ["ana", "carla", "beto"])

    def test_restricted_users_may_sort_by_the_visible_fields(self) -> None:
        response = self.client.get(
            self._paths()["current"] + "&sort=predicted_class,asc&sort=subject_ref,desc", headers=_auth("director")
        )
        self.assertEqual(response.status_code, 200)


class PredictRouteTests(unittest.TestCase):
    BODY: ClassVar[dict[str, Any]] = {
        "contract_version": "1.0",
        "subject_ref": "100",
        "program_ref": "P01",
        "academic_cut": {"cut_id": "42"},
    }

    def setUp(self) -> None:
        bundle = Mock()
        bundle.model_id, bundle.version, bundle.manifest = "rf", "v1", {}
        registry = Mock()
        registry.active.return_value = bundle
        app.state.prediction_service = PredictionService(registry, Identity(), Data(), Policy())
        self.scored = {
            "event_code": "NEXT_CLOSURE_DROPOUT",
            "task_kind": "classification",
            "predicted_class": "POSITIVE_EVENT",
            "event_probability": 0.83,
            "predicted_value": 2.5,
            "prediction_interval": {"80": {"lower": 1.0, "upper": 4.0}},
        }
        patcher = patch("inference.score_bundle", side_effect=lambda bundle, features: dict(self.scored))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.client = TestClient(app)

    def tearDown(self) -> None:
        del app.state.prediction_service

    def _post(self, token: str | None):
        return self.client.post("/v1/predictions", json=self.BODY, headers=_auth(token) if token else {})

    def test_without_the_permission_it_is_403_and_without_session_401(self) -> None:
        for token in ("no-permission", "decano-no-permission"):
            with self.subTest(token=token):
                self.assertEqual(self._post(token).status_code, 403)
        self.assertEqual(self._post(None).status_code, 401)

    def test_restricted_users_get_the_class_but_no_numbers(self) -> None:
        for token in RESTRICTED_USERS:
            with self.subTest(token=token):
                response = self._post(token)
                self.assertEqual(response.status_code, 200)
                body = response.json()
                self.assertEqual(body["predicted_class"], "POSITIVE_EVENT")
                self.assertIsNone(body["event_probability"])
                self.assertIsNone(body["predicted_value"])
                self.assertIsNone(body["prediction_interval"])

    def test_the_rector_keeps_the_full_prediction(self) -> None:
        body = self._post("rector").json()
        self.assertEqual((body["event_probability"], body["predicted_value"]), (0.83, 2.5))
        self.assertEqual(body["prediction_interval"], {"80": {"lower": 1.0, "upper": 4.0}})

    def test_the_scope_is_still_checked(self) -> None:
        response = self.client.post(
            "/v1/predictions", json={**self.BODY, "program_ref": "P02"}, headers=_auth("director")
        )
        self.assertEqual(response.status_code, 403)


if __name__ == "__main__":
    unittest.main()
