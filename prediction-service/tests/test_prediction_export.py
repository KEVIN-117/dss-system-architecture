"""CSV export of the published predictions (TBL-103.4): permission, scope, filters, cap, CSV format and audit."""
from __future__ import annotations

import csv
import io
import os
import re
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import training.population_publication as publication_module
from csv_export import BOM, csv_cell, csv_line, neutralize_formula
from inference import InferenceFailure, Principal, ProgramContext
from main import app
from training.population_publication import ExportTooLarge, PopulationPublicationService
from training.prediction_publication_store import PredictionPublicationStore

HEADER = "Estudiante,Programa,Clase predicha,Probabilidad del evento,Versión del modelo,Generada\r\n"


class Identity:
    def __init__(self, roles=("RECTOR",), permissions=("prediction:export",)):
        self.principal = Principal("actor-1", frozenset(roles), (), frozenset(permissions), "ana.rector")

    def authenticate(self, token):
        if token != "valid-token":
            raise InferenceFailure("INVALID_TOKEN", 401, "invalid")
        return self.principal


class Data:
    def resolve_context(self, program_ref, closure_id):
        return ProgramContext(program_ref, program_ref, 3, closure_id, 2026, 2, "2026-10-01T00:00:00+00:00")


class Policy:
    """The RECTOR sees every program; any other role is outside the academic scope."""

    def authorize(self, principal, context):
        if "RECTOR" not in principal.roles:
            raise InferenceFailure("INSUFFICIENT_SCOPE", 403, "outside scope")


ROWS = [
    ("ana", "P01", "POSITIVE_EVENT", 0.9),
    ("beto", "P01", "NEGATIVE_EVENT", 0.1),
    ("carla", "P01", "POSITIVE_EVENT", 0.6),
    ("=cmd|' /C calc'!A0", "P01", "NEGATIVE_EVENT", 0.3),
    ("dani,el", "P01", "POSITIVE_EVENT", 0.75),
]


def _published_store(directory: str) -> PredictionPublicationStore:
    store = PredictionPublicationStore(f"sqlite://{Path(directory) / 'publication.sqlite'}")
    store.create({
        "batch_id": "batch-1", "idempotency_key": "idempotency-key-0001",
        "request_digest": PredictionPublicationStore.digest("P01", "42", "rf", "1"),
        "event_code": "PROGRAM_DROPOUT_NEXT_EXPECTED_CLOSURE", "program_ref": "P01", "closure_id": "42",
        "model_id": "rf", "model_version": "1", "submitted_by": "actor-1",
        "authorized_scope": {"kind": "program"}, "created_at": "2026-11-03T10:00:00+00:00",
    }, "actor-1")
    store.claim("batch-1")
    store.publish("batch-1", [{
        "subject_ref": subject, "program_ref": program, "closure_id": "42", "predicted_class": klass,
        "event_probability": probability, "model_id": "rf", "model_version": "1",
        "generated_at": "2026-11-03T10:01:00+00:00",
    } for subject, program, klass, probability in ROWS], [])
    return store


class CsvFormatTests(unittest.TestCase):
    def test_line_is_comma_separated_with_crlf_and_quotes_when_needed(self):
        self.assertEqual(csv_line(["a", "b"]), "a,b\r\n")
        self.assertEqual(csv_line(['a,b', 'dice "hola"\nadiós']), '"a,b","dice ""hola""\nadiós"\r\n')
        self.assertEqual(csv_line(["x", None, 3]), "x,,3\r\n")
        self.assertEqual(BOM, "﻿")

    def test_cells_that_look_like_formulas_are_neutralized(self):
        for value in ("=SUM(A1)", "+1", "-1", "@cmd", "\tx", "\rx"):
            with self.subTest(value=value):
                self.assertEqual(neutralize_formula(value), f"'{value}")
                self.assertIn(f"'{value[0]}", csv_cell(value))
        self.assertEqual(neutralize_formula("hola=1"), "hola=1")

    def test_neutralizes_before_quoting_and_quotes_edge_whitespace(self):
        self.assertEqual(csv_line(["=A1,B1", ""]), "\"'=A1,B1\",\r\n")
        self.assertEqual(csv_cell(" a"), '" a"')


class ExportServiceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = _published_store(self.tmp.name)
        self.service = PopulationPublicationService(self.store, Identity(), Data(), Policy(), None)

    def tearDown(self):
        self.tmp.cleanup()

    def _audit(self):
        with self.store._connect() as c:
            return [dict(row) for row in c.execute("SELECT * FROM prediction_export_audit ORDER BY occurred_at").fetchall()]

    def _csv(self, **kwargs) -> str:
        export = self.service.export("valid-token", "P01", "42", **kwargs)
        return b"".join(export.stream()).decode("utf-8")

    @staticmethod
    def _rows(text: str) -> list[list[str]]:
        return list(csv.reader(io.StringIO(text[1:], newline="")))

    def test_streams_every_row_with_bom_header_and_default_order(self):
        text = self._csv()
        self.assertTrue(text.startswith(BOM + HEADER))
        rows = self._rows(text)
        self.assertEqual(len(rows), 1 + len(ROWS))
        # subject_ref ascending (byte order); the formula-looking subject is neutralized, the comma one quoted.
        self.assertEqual([row[0] for row in rows[1:]],
                         ["'=cmd|' /C calc'!A0", "ana", "beto", "carla", "dani,el"])
        self.assertIn("'=cmd|' /C calc'!A0,P01,NEGATIVE_EVENT,0.3,1,2026-11-03T10:01:00+00:00\r\n", text)
        self.assertIn('"dani,el",P01,POSITIVE_EVENT,0.75,1,', text)

    def test_filters_search_and_sort_are_reflected_in_the_rows(self):
        text = self._csv(sort=(("event_probability", "desc"),), predicted_classes=["POSITIVE_EVENT"], q="a")
        self.assertEqual([row[0] for row in self._rows(text)[1:]], ["ana", "dani,el", "carla"])
        self.assertTrue(all(row[2] == "POSITIVE_EVENT" for row in self._rows(text)[1:]))
        self.assertEqual(self._csv(program_refs=["P02"]), BOM + HEADER)

    def test_pages_through_results_in_batches(self):
        with patch.object(publication_module, "EXPORT_PAGE_SIZE", 2):
            text = self._csv(sort=(("event_probability", "asc"),))
        self.assertEqual([row[0] for row in self._rows(text)[1:]],
                         ["beto", "'=cmd|' /C calc'!A0", "carla", "dani,el", "ana"])

    def test_success_is_audited_with_actor_filters_and_row_count(self):
        self._csv(q="a", filters="q=a")
        started, row = self._audit()
        self.assertEqual((started["outcome"], started["row_count"], started["started_export_id"]), ("STARTED", 0, None))
        self.assertEqual(row["started_export_id"], started["export_id"])
        self.assertEqual((row["outcome"], row["row_count"], row["actor_subject"], row["actor_username"]),
                         ("SUCCESS", 4, "actor-1", "ana.rector"))
        self.assertEqual((row["program_ref"], row["closure_id"], row["filters"]), ("P01", "42", "q=a"))
        self.assertEqual(row["event_code"], "PROGRAM_DROPOUT_NEXT_EXPECTED_CLOSURE")

    def test_without_the_export_permission_it_is_forbidden_even_with_read_access(self):
        self.service.identity = Identity(("RECTOR",), ("analytics:read", "analytics:global"))
        with self.assertRaises(InferenceFailure) as error:
            self.service.export("valid-token", "P01", "42")
        self.assertEqual(error.exception.status_code, 403)
        self.assertEqual([row["outcome"] for row in self._audit()], ["DENIED"])

    def test_academic_scope_is_authorized_before_reading_rows(self):
        self.service.identity = Identity(("DIRECTOR",), ("prediction:export",))
        with patch.object(self.store, "get", side_effect=AssertionError("rows must not be read")):
            with self.assertRaises(InferenceFailure) as error:
                self.service.export("valid-token", "P01", "42")
        self.assertEqual(error.exception.status_code, 403)
        self.assertEqual([row["outcome"] for row in self._audit()], ["DENIED"])

    def test_over_the_cap_raises_before_streaming_and_is_audited(self):
        with self.assertRaises(ExportTooLarge) as error:
            self.service.export("valid-token", "P01", "42", max_rows=4)
        self.assertEqual(str(error.exception), "La exportación supera el máximo de 4 filas; aplica más filtros.")
        started, failure = self._audit()
        self.assertEqual([(started["outcome"], started["row_count"]), (failure["outcome"], failure["row_count"])],
                         [("STARTED", 0), ("FAILURE", 0)])
        self.assertEqual(failure["started_export_id"], started["export_id"])
        self.assertIn("Over the export cap of 4 rows", failure["failure_reason"])
        # A filter that brings it under the cap is accepted.
        self.assertEqual(self.service.export("valid-token", "P01", "42", max_rows=4, q="a").total, 4)

    def test_an_interrupted_stream_is_audited_as_a_failure(self):
        export = self.service.export("valid-token", "P01", "42")
        stream = export.stream()
        next(stream)
        stream.close()
        started, row = self._audit()
        self.assertEqual(row["outcome"], "FAILURE")
        self.assertEqual(row["started_export_id"], started["export_id"])

    def test_started_audit_failure_is_503_and_nothing_is_read_or_streamed(self):
        with patch.object(self.store, "record_export_audit", side_effect=RuntimeError("db down")), \
                patch.object(self.store, "get", side_effect=AssertionError("rows must not be read")), \
                self.assertLogs(publication_module.logger, level="ERROR"):
            with self.assertRaises(InferenceFailure) as error:
                self.service.export("valid-token", "P01", "42")
        self.assertEqual((error.exception.status_code, error.exception.code), (503, "EXPORT_AUDIT_UNAVAILABLE"))
        self.assertEqual(error.exception.detail,
                         "No se pudo registrar la auditoría de la exportación; inténtalo más tarde.")
        self.assertEqual(self._audit(), [])

    def test_terminal_audit_failure_does_not_break_the_export(self):
        export = self.service.export("valid-token", "P01", "42")
        real = self.store.record_export_audit

        def fail_terminal(entry):
            if entry["outcome"] in ("SUCCESS", "FAILURE"):
                raise RuntimeError("db down")
            real(entry)

        with patch.object(self.store, "record_export_audit", side_effect=fail_terminal), \
                self.assertLogs(publication_module.logger, level="ERROR") as logs:
            text = b"".join(export.stream()).decode("utf-8")
        self.assertEqual(len(self._rows(text)), 1 + len(ROWS))
        self.assertTrue(any("could not be stored" in line for line in logs.output))
        # The STARTED row stays as evidence.
        self.assertEqual([row["outcome"] for row in self._audit()], ["STARTED"])

    def test_denied_audit_failure_still_denies(self):
        self.service.identity = Identity(("RECTOR",), ("analytics:read",))
        with patch.object(self.store, "record_export_audit", side_effect=RuntimeError("db down")), \
                self.assertLogs(publication_module.logger, level="ERROR"):
            with self.assertRaises(InferenceFailure) as error:
                self.service.export("valid-token", "P01", "42")
        self.assertEqual(error.exception.status_code, 403)

    def test_no_published_batch_gives_a_header_only_file(self):
        with self.store._connect() as c:
            c.execute("UPDATE prediction_batches SET status='FAILED'")
        self.assertEqual(self._csv(), BOM + HEADER)

    def test_cap_comes_from_the_environment(self):
        with patch.dict(os.environ, {"PREDICTION_EXPORT_MAX_ROWS": "2"}):
            self.assertEqual(publication_module.export_max_rows(), 2)
            with self.assertRaises(ExportTooLarge):
                self.service.export("valid-token", "P01", "42")
        with patch.dict(os.environ, {"PREDICTION_EXPORT_MAX_ROWS": "no"}):
            self.assertEqual(publication_module.export_max_rows(), 10_000)


class ExportApiTests(unittest.TestCase):
    PATH = "/v1/prediction-publications/export?program_ref=P01&cut_id=42"
    AUTH = {"Authorization": "Bearer valid-token"}

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = _published_store(self.tmp.name)
        app.state.publication_service = PopulationPublicationService(self.store, Identity(), Data(), Policy(), None)
        self.client = TestClient(app)

    def tearDown(self):
        del app.state.publication_service
        self.tmp.cleanup()

    def test_requires_authentication(self):
        self.assertEqual(self.client.get(self.PATH).status_code, 401)

    def test_streams_a_csv_attachment_without_caching(self):
        response = self.client.get(self.PATH + "&sort=event_probability,desc&predicted_class=POSITIVE_EVENT", headers=self.AUTH)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "text/csv; charset=utf-8")
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertRegex(response.headers["content-disposition"],
                         r'^attachment; filename="predicciones-\d{8}-\d{4}\.csv"$')
        self.assertTrue(response.content.startswith(b"\xef\xbb\xbf"))
        lines = response.content.decode("utf-8-sig").split("\r\n")
        self.assertEqual(lines[0], HEADER.rstrip("\r\n"))
        self.assertEqual([row[0] for row in csv.reader(io.StringIO("\r\n".join(lines[1:]), newline="")) if row],
                         ["ana", "dani,el", "carla"])
        (row,) = [r for r in self._audit() if r["outcome"] == "SUCCESS"]
        self.assertEqual(row["row_count"], 3)
        self.assertIn("predicted_class=POSITIVE_EVENT", row["filters"])
        self.assertIn("sort=event_probability,desc", row["filters"])

    def _audit(self):
        with self.store._connect() as c:
            return [dict(row) for row in c.execute("SELECT * FROM prediction_export_audit").fetchall()]

    def test_read_permission_alone_is_forbidden(self):
        app.state.publication_service.identity = Identity(("RECTOR",), ("analytics:read",))
        response = self.client.get(self.PATH, headers=self.AUTH)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "INSUFFICIENT_SCOPE")

    def test_scope_outside_the_program_is_forbidden(self):
        app.state.publication_service.identity = Identity(("DIRECTOR",), ("prediction:export",))
        self.assertEqual(self.client.get(self.PATH, headers=self.AUTH).status_code, 403)

    def test_over_the_cap_is_422_with_a_spanish_message_and_no_csv(self):
        with patch.dict(os.environ, {"PREDICTION_EXPORT_MAX_ROWS": "3"}):
            response = self.client.get(self.PATH, headers=self.AUTH)
        self.assertEqual(response.status_code, 422)
        body = response.json()
        self.assertEqual(body["code"], "EXPORT_LIMIT_EXCEEDED")
        self.assertEqual(body["detail"], "La exportación supera el máximo de 3 filas; aplica más filtros.")
        self.assertNotIn("text/csv", response.headers["content-type"])

    def test_started_audit_failure_is_a_503_problem_and_no_csv(self):
        with patch.object(self.store, "record_export_audit", side_effect=RuntimeError("db down")), \
                self.assertLogs(publication_module.logger, level="ERROR"):
            response = self.client.get(self.PATH, headers=self.AUTH)
        self.assertEqual(response.status_code, 503)
        body = response.json()
        self.assertEqual(body["code"], "EXPORT_AUDIT_UNAVAILABLE")
        self.assertEqual(body["detail"], "No se pudo registrar la auditoría de la exportación; inténtalo más tarde.")
        self.assertNotIn("text/csv", response.headers["content-type"])
        self.assertNotIn(b"Estudiante", response.content)

    def test_invalid_sort_is_422_and_nothing_is_audited(self):
        response = self.client.get(self.PATH + "&sort=password,asc", headers=self.AUTH)
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["code"], "INVALID_RESULTS_QUERY")
        self.assertEqual(self._audit(), [])

    def test_filename_stamp_has_the_documented_shape(self):
        response = self.client.get(self.PATH, headers=self.AUTH)
        self.assertTrue(re.search(r"predicciones-\d{8}-\d{4}\.csv", response.headers["content-disposition"]))


if __name__ == "__main__":
    unittest.main()
