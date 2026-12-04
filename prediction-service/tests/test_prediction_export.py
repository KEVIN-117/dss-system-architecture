"""CSV export of the published predictions (TBL-103.4): permission, scope, filters, cap, CSV format and audit."""
from __future__ import annotations

import contextlib
import csv
import io
import logging
import os
import re
import tempfile
import threading
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from openpyxl import load_workbook

import main
import training.population_publication as publication_module
from csv_export import BOM, csv_cell, csv_line, neutralize_formula
from inference import InferenceFailure, Principal, ProgramContext
from main import app
from training.population_publication import (
    EXPORT_COLUMNS,
    ExportTooLarge,
    PopulationPublicationService,
)
from training.prediction_publication_store import InvalidResultsQuery, PredictionPublicationStore
from training.publication_xlsx import build_xlsx

XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
HEADERS = ["Estudiante", "Programa", "Clase predicha", "Probabilidad del evento", "Versión del modelo", "Generada"]
HEADER = "Estudiante,Programa,Clase predicha,Probabilidad del evento,Versión del modelo,Generada\r\n"


class Identity:
    def __init__(self, roles=("RECTOR",), permissions=("prediction:export", "prediction:results:read", "analytics:read", "analytics:global")):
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
        self._csv(q="a", filters="search=yes")
        started, row = self._audit()
        self.assertEqual((started["outcome"], started["row_count"], started["started_export_id"]), ("STARTED", 0, None))
        self.assertEqual(row["started_export_id"], started["export_id"])
        self.assertEqual((row["outcome"], row["row_count"], row["actor_subject"], row["actor_username"]),
                         ("SUCCESS", 4, "actor-1", "ana.rector"))
        self.assertEqual((row["program_ref"], row["closure_id"], row["filters"]), ("P01", "42", "format=csv; search=yes"))
        self.assertEqual(row["event_code"], "PROGRAM_DROPOUT_NEXT_EXPECTED_CLOSURE")

    def test_without_the_export_permission_it_is_forbidden_even_with_read_access(self):
        self.service.identity = Identity(("RECTOR",), ("analytics:read", "analytics:global"))
        with self.assertRaises(InferenceFailure) as error:
            self.service.export("valid-token", "P01", "42")
        self.assertEqual(error.exception.status_code, 403)
        self.assertEqual([row["outcome"] for row in self._audit()], ["DENIED"])

    def test_without_the_results_permission_it_is_forbidden_and_audited_as_denied(self):
        self.service.identity = Identity(("RECTOR",), ("prediction:export", "analytics:read", "analytics:global"))
        with patch.object(self.store, "get", side_effect=AssertionError("rows must not be read")):
            with self.assertRaises(InferenceFailure) as error:
                self.service.export("valid-token", "P01", "42")
        self.assertEqual(error.exception.status_code, 403)
        self.assertEqual([row["outcome"] for row in self._audit()], ["DENIED"])

    def test_without_global_scope_the_file_has_only_student_program_and_class(self):
        self.service.identity = Identity(("RECTOR",), ("prediction:export", "prediction:results:read", "analytics:read",
                                                       "analytics:faculty"))
        rows = self._rows(self._csv())
        self.assertEqual(rows[0], HEADERS[:3])
        self.assertTrue(all(len(row) == 3 for row in rows))
        self.assertEqual(rows[2], ["ana", "P01", "POSITIVE_EVENT"])

    def test_sorting_by_probability_without_global_scope_is_refused_before_the_started_row(self):
        self.service.identity = Identity(("RECTOR",), ("prediction:export", "prediction:results:read", "analytics:read",
                                                       "analytics:faculty"))
        with self.assertRaises(InvalidResultsQuery):
            self.service.export("valid-token", "P01", "42", sort=(("event_probability", "asc"),))
        self.assertEqual(self._audit(), [])

    def test_academic_scope_is_authorized_before_reading_rows(self):
        self.service.identity = Identity(("DIRECTOR",), ("prediction:export", "prediction:results:read"))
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


def _sheet_rows(content: bytes) -> list[tuple]:
    workbook = load_workbook(io.BytesIO(content))
    return list(workbook.active.iter_rows(values_only=True))


def _csv_rows_as_cells(csv_rows: list[list[str]]) -> list[tuple]:
    """CSV rows (text) as the workbook stores them: number as float, date as naive Bolivia time (UTC-4)."""
    return [(row[0], row[1], row[2], float(row[3]), row[4],
             datetime.fromisoformat(row[5]).astimezone(timezone(timedelta(hours=-4))).replace(tzinfo=None))
            for row in csv_rows]


class XlsxExportServiceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = _published_store(self.tmp.name)
        self.service = PopulationPublicationService(self.store, Identity(), Data(), Policy(), None)

    def tearDown(self):
        self.tmp.cleanup()

    def _audit(self):
        with self.store._connect() as c:
            return [dict(row) for row in c.execute("SELECT * FROM prediction_export_audit ORDER BY occurred_at").fetchall()]

    def _xlsx(self, **kwargs) -> bytes:
        export = self.service.export("valid-token", "P01", "42", export_format="xlsx", **kwargs)
        return b"".join(export.stream())

    def test_rows_and_order_match_the_csv(self):
        kwargs = {"sort": (("event_probability", "desc"),), "predicted_classes": ["POSITIVE_EVENT"]}
        xlsx_rows = _sheet_rows(self._xlsx(**kwargs))
        csv_text = b"".join(self.service.export("valid-token", "P01", "42", **kwargs).stream()).decode("utf-8")
        csv_rows = list(csv.reader(io.StringIO(csv_text[1:], newline="")))
        self.assertEqual(list(xlsx_rows[0]), HEADERS)
        self.assertEqual(xlsx_rows[1:], _csv_rows_as_cells(csv_rows[1:]))
        self.assertEqual([row[0] for row in xlsx_rows[1:]], ["ana", "dani,el", "carla"])

    def test_probability_is_a_number_and_generated_is_a_bolivia_date(self):
        rows = _sheet_rows(self._xlsx(sort=(("event_probability", "asc"),)))
        first = rows[1]
        self.assertIsInstance(first[3], float)
        self.assertEqual(first[3], 0.1)
        self.assertIsInstance(first[5], datetime)
        self.assertEqual(first[5], datetime(2026, 11, 3, 6, 1))  # 10:01 UTC is 06:01 in Bolivia (UTC-4)
        self.assertEqual(first[4], "1")

    def test_formula_like_text_is_stored_as_text_not_as_a_formula(self):
        content = build_xlsx(EXPORT_COLUMNS_FOR_TESTS, [
            {"subject_ref": "=1+1", "program_ref": "+SUM(A1)", "predicted_class": "@x", "event_probability": 0.5,
             "model_version": "-1", "generated_at": "2026-11-03T10:01:00+00:00"}])
        cells = load_workbook(io.BytesIO(content)).active[2]
        self.assertEqual([cell.value for cell in cells[:3]], ["'=1+1", "'+SUM(A1)", "'@x"])
        self.assertEqual(cells[3].value, 0.5)
        for cell in (*cells[:3], cells[4]):
            self.assertEqual(cell.data_type, "s")
        self.assertNotIn(b"<f>", _raw_sheet(content))

    def test_formula_like_subject_from_the_store_stays_text(self):
        rows = _sheet_rows(self._xlsx())
        self.assertEqual(rows[1][0], "'=cmd|' /C calc'!A0")
        self.assertEqual(load_workbook(io.BytesIO(self._xlsx())).active["A2"].data_type, "s")

    def test_null_values_are_empty_cells(self):
        content = build_xlsx(EXPORT_COLUMNS_FOR_TESTS, [
            {"subject_ref": "x", "program_ref": None, "predicted_class": None, "event_probability": None,
             "model_version": None, "generated_at": None}])
        self.assertEqual(_sheet_rows(content)[1], ("x", None, None, None, None, None))

    def test_generated_at_without_zone_is_utc_and_unparseable_is_neutralized_text(self):
        def generated(value):
            row = {"subject_ref": "x", "generated_at": value}
            return _sheet_rows(build_xlsx(EXPORT_COLUMNS_FOR_TESTS, [row]))[1][5]

        self.assertEqual(generated("2026-11-03T10:01:00"), datetime(2026, 11, 3, 6, 1))
        self.assertEqual(generated("2026-11-03T10:01:00Z"), datetime(2026, 11, 3, 6, 1))
        self.assertEqual(generated("ayer"), "ayer")
        self.assertEqual(generated("=1+1"), "'=1+1")

    def test_success_is_audited_with_format_first_and_linked(self):
        self._xlsx(q="a", predicted_classes=["POSITIVE_EVENT"], filters="search=yes; predicted_class=POSITIVE_EVENT")
        started, row = self._audit()
        self.assertEqual((started["outcome"], started["started_export_id"]), ("STARTED", None))
        self.assertEqual((row["outcome"], row["row_count"], row["started_export_id"]),
                         ("SUCCESS", 3, started["export_id"]))
        self.assertTrue(started["filters"].startswith("format=xlsx"))
        self.assertTrue(row["filters"].startswith("format=xlsx; search=yes"))

    def test_csv_audit_also_starts_with_the_format(self):
        b"".join(self.service.export("valid-token", "P01", "42").stream())
        self.assertEqual([row["filters"] for row in self._audit()], ["format=csv", "format=csv"])

    def test_a_user_filter_cannot_impersonate_the_format(self):
        self._xlsx(filters="format=csv")
        self.assertTrue(all(row["filters"].startswith("format=xlsx") for row in self._audit()))

    def test_over_the_cap_raises_before_building_the_workbook(self):
        with patch.object(publication_module, "build_xlsx", side_effect=AssertionError("must not build")), \
                self.assertRaises(ExportTooLarge):
            self.service.export("valid-token", "P01", "42", export_format="xlsx", max_rows=4)
        self.assertEqual([row["outcome"] for row in self._audit()], ["STARTED", "FAILURE"])

    def test_a_generation_failure_is_a_503_with_one_linked_failure_and_no_file(self):
        with patch.object(publication_module, "build_xlsx", side_effect=RuntimeError("boom")), \
                self.assertRaises(InferenceFailure) as error:
            self.service.export("valid-token", "P01", "42", export_format="xlsx")
        self.assertEqual((error.exception.status_code, error.exception.code), (503, "EXPORT_GENERATION_FAILED"))
        started, failure = self._audit()
        self.assertEqual([started["outcome"], failure["outcome"]], ["STARTED", "FAILURE"])
        self.assertEqual(failure["started_export_id"], started["export_id"])
        self.assertEqual(failure["failure_reason"], "RuntimeError")

    def test_a_read_failure_is_a_503_with_one_linked_failure(self):
        real = self.store.get
        calls = []

        def flaky(*args, **kwargs):
            calls.append(1)
            if len(calls) > 1:  # the size probe works; the first page fails
                raise RuntimeError("db down")
            return real(*args, **kwargs)

        with patch.object(self.store, "get", side_effect=flaky), self.assertRaises(InferenceFailure) as error:
            self.service.export("valid-token", "P01", "42", export_format="xlsx")
        self.assertEqual(error.exception.status_code, 503)
        self.assertEqual([row["outcome"] for row in self._audit()], ["STARTED", "FAILURE"])

    def test_a_disconnect_while_sending_is_one_failure_and_never_a_success(self):
        export = self.service.export("valid-token", "P01", "42", export_format="xlsx")
        stream = export.stream()
        next(stream)
        stream.close()
        outcomes = [row["outcome"] for row in self._audit()]
        self.assertEqual(outcomes, ["STARTED", "FAILURE"])

    def test_close_from_inside_the_audit_write_does_not_deadlock(self):
        """A generator closed while ``close`` is auditing (e.g. by the garbage collector) re-enters the finish."""
        export = self.service.export("valid-token", "P01", "42")
        stream = export.stream()
        next(stream)
        real = self.store.record_export_audit

        def audit_and_close_the_generator(entry):
            if entry["outcome"] == "FAILURE":
                stream.close()
            real(entry)

        outcome: list[BaseException | None] = []

        def run():
            try:
                with patch.object(self.store, "record_export_audit", side_effect=audit_and_close_the_generator):
                    export.close()
                outcome.append(None)
            except BaseException as exc:  # noqa: BLE001
                outcome.append(exc)

        worker = threading.Thread(target=run, daemon=True)
        worker.start()
        worker.join(5)
        self.assertFalse(worker.is_alive(), "close() deadlocked")
        self.assertEqual(outcome, [None])
        self.assertEqual([row["outcome"] for row in self._audit()], ["STARTED", "FAILURE"])

    def test_xlsx_has_its_own_row_ceiling_below_the_configured_cap(self):
        with patch.object(publication_module, "XLSX_MAX_ROWS", 4):
            with self.assertRaises(ExportTooLarge) as error:
                self.service.export("valid-token", "P01", "42", export_format="xlsx", max_rows=10_000)
            self.assertEqual(str(error.exception), "La exportación supera el máximo de 4 filas; aplica más filtros.")
            self.assertEqual([row["outcome"] for row in self._audit()], ["STARTED", "FAILURE"])
            # The CSV keeps the configured cap.
            export = self.service.export("valid-token", "P01", "42", max_rows=10_000)
            self.assertEqual(len(_csv_lines(b"".join(export.stream()))), 6)
            # Under the ceiling the workbook is built as usual, and a lower configured cap still wins.
            self.assertEqual(len(_sheet_rows(self._xlsx(q="a", max_rows=10_000))), 5)
            with self.assertRaises(ExportTooLarge) as error:
                self.service.export("valid-token", "P01", "42", export_format="xlsx", max_rows=2, q="a")
            self.assertIn("máximo de 2 filas", str(error.exception))

    def test_closing_an_export_that_was_never_sent_records_one_linked_failure(self):
        for fmt in ("csv", "xlsx"):
            with self.subTest(fmt=fmt):
                export = self.service.export("valid-token", "P01", "42", export_format=fmt)
                export.close()
                export.close()
        rows = self._audit()
        self.assertEqual([row["outcome"] for row in rows].count("FAILURE"), 2)
        self.assertEqual([row["outcome"] for row in rows].count("SUCCESS"), 0)
        for failure in (row for row in rows if row["outcome"] == "FAILURE"):
            started = next(row for row in rows if row["export_id"] == failure["started_export_id"])
            self.assertEqual(started["outcome"], "STARTED")
            self.assertEqual(failure["failure_reason"], "ClientDisconnect")

    def test_closing_after_a_completed_send_adds_nothing(self):
        for fmt in ("csv", "xlsx"):
            export = self.service.export("valid-token", "P01", "42", export_format=fmt)
            b"".join(export.stream())
            export.close()
        self.assertEqual([row["outcome"] for row in self._audit()].count("SUCCESS"), 2)
        self.assertEqual([row["outcome"] for row in self._audit()].count("FAILURE"), 0)

    def test_a_close_that_wins_the_race_leaves_the_stream_without_a_second_terminal_row(self):
        for fmt in ("csv", "xlsx"):
            with self.subTest(fmt=fmt):
                export = self.service.export("valid-token", "P01", "42", export_format=fmt)
                stream = export.stream()
                next(stream)
                export.close()
                b"".join(stream)  # the generator keeps running in the threadpool after the response was cancelled
        outcomes = [row["outcome"] for row in self._audit()]
        self.assertEqual((outcomes.count("STARTED"), outcomes.count("FAILURE"), outcomes.count("SUCCESS")), (2, 2, 0))

    def test_a_mid_stream_csv_error_is_replaced_by_a_generic_one_without_its_message(self):
        export = self.service.export("valid-token", "P01", "42", q="carla")
        stream = export.stream()
        next(stream)
        with patch.object(self.store, "get", side_effect=RuntimeError("bad parameter carla")), \
                self.assertLogs(publication_module.logger, level="ERROR") as logs, \
                self.assertRaises(publication_module.ExportStreamError) as error:
            b"".join(stream)
        self.assertNotIn("carla", str(error.exception))
        self.assertIsNone(error.exception.__cause__)
        self.assertTrue(error.exception.__suppress_context__)
        self.assertNotIn("carla", "\n".join(logs.output))
        self.assertIn("RuntimeError", "\n".join(logs.output))
        self.assertEqual([row["outcome"] for row in self._audit()], ["STARTED", "FAILURE"])

    def test_a_completed_send_records_exactly_one_success(self):
        self._xlsx()
        self.assertEqual([row["outcome"] for row in self._audit()], ["STARTED", "SUCCESS"])

    def test_error_text_never_reaches_the_audit_or_the_logs(self):
        real = self.store.get
        calls = []

        def leaky(*args, **kwargs):
            calls.append(1)
            if len(calls) > 1:
                raise RuntimeError(f"invalid input for q={kwargs.get('q')}")
            return real(*args, **kwargs)

        for fmt in ("csv", "xlsx"):
            calls.clear()
            with self.subTest(fmt=fmt), patch.object(self.store, "get", side_effect=leaky), \
                    self.assertLogs(publication_module.logger, level="DEBUG") as logs:
                try:
                    export = self.service.export("valid-token", "P01", "42", export_format=fmt, q="carla")
                    b"".join(export.stream())
                except (InferenceFailure, RuntimeError):
                    pass
            self.assertEqual(len(calls), 2)  # the simulated error was raised
            self.assertNotIn("carla", " ".join(logs.output))
            failures = [row for row in self._audit() if row["outcome"] == "FAILURE" and row["filters"].startswith(f"format={fmt}")]
            self.assertEqual(len(failures), 1)
            self.assertEqual(failures[0]["failure_reason"], "RuntimeError")
            for row in self._audit():
                self.assertNotIn("carla", " ".join(str(value) for value in row.values()))


def _csv_lines(content: bytes) -> list[str]:
    return [line for line in content.decode("utf-8-sig").split("\r\n") if line]


EXPORT_COLUMNS_FOR_TESTS = EXPORT_COLUMNS


def _raw_sheet(content: bytes) -> bytes:
    import zipfile
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        return archive.read("xl/worksheets/sheet1.xml")


def _access_record(path: str) -> logging.LogRecord:
    """A record shaped like uvicorn's access log: msg ``%s - "%s %s HTTP/%s" %d`` and these args."""
    return logging.LogRecord("uvicorn.access", logging.INFO, __file__, 1, '%s - "%s %s HTTP/%s" %d',
                             ("127.0.0.1:50000", "GET", path, "1.1", 200), None)


class AccessLogRedactionTests(unittest.TestCase):
    def _line(self, path: str) -> str:
        record = _access_record(path)
        self.assertTrue(main.SearchTextRedactor().filter(record))
        return record.getMessage()

    def test_the_value_of_q_is_masked_and_the_rest_of_the_line_is_kept(self):
        self.assertEqual(
            self._line("/v1/prediction-publications/export?program_ref=P01&q=ana%20x&format=xlsx"),
            '127.0.0.1:50000 - "GET /v1/prediction-publications/export?program_ref=P01&q=***&format=xlsx HTTP/1.1" 200')
        self.assertIn("?q=***&", self._line("/v1/prediction-publications/current?q=ana&limit=5"))
        self.assertTrue(self._line("/v1/x?a=1&q=").endswith('a=1&q=*** HTTP/1.1" 200'))

    def test_the_percent_encoded_parameter_name_is_masked_too(self):
        line = self._line("/v1/x?a=1&%71=ana&%71%3D=b")
        self.assertNotIn("ana", line)
        self.assertIn("a=1&%71=***", line)

    def test_other_parameters_and_lookalikes_are_untouched(self):
        for path in ("/v1/x?sort=a,q=b", "/v1/x?aq=1&query=2", "/v1/jobs/q=5", "/v1/x"):
            with self.subTest(path=path):
                self.assertEqual(self._line(path), f'127.0.0.1:50000 - "GET {path} HTTP/1.1" 200')

    def test_it_is_installed_once_when_the_app_starts(self):
        access = logging.getLogger("uvicorn.access")
        for existing in [f for f in access.filters if isinstance(f, main.SearchTextRedactor)]:
            access.removeFilter(existing)
        with TestClient(app), TestClient(app):
            pass
        self.assertEqual(len([f for f in access.filters if isinstance(f, main.SearchTextRedactor)]), 1)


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
        app.state.publication_service.identity = Identity(("DIRECTOR",), ("prediction:export", "prediction:results:read"))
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

    def test_xlsx_is_an_attachment_with_the_same_rows_as_the_csv(self):
        query = "&sort=event_probability,desc&predicted_class=POSITIVE_EVENT"
        response = self.client.get(self.PATH + query + "&format=xlsx", headers=self.AUTH)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], XLSX_TYPE)
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertRegex(response.headers["content-disposition"],
                         r'^attachment; filename="predicciones-\d{8}-\d{4}\.xlsx"$')
        csv_response = self.client.get(self.PATH + query, headers=self.AUTH)
        csv_rows = list(csv.reader(io.StringIO(csv_response.content.decode("utf-8-sig"), newline="")))
        xlsx_rows = _sheet_rows(response.content)
        self.assertEqual(xlsx_rows[0], tuple(csv_rows[0]))
        self.assertEqual(xlsx_rows[1:], _csv_rows_as_cells(csv_rows[1:]))
        self.assertEqual([row[0] for row in xlsx_rows[1:]], ["ana", "dani,el", "carla"])

    def test_xlsx_audit_has_started_and_success_with_the_format(self):
        self.client.get(self.PATH + "&format=xlsx", headers=self.AUTH)
        rows = self._audit()
        self.assertEqual(sorted(r["outcome"] for r in rows), ["STARTED", "SUCCESS"])
        success = next(r for r in rows if r["outcome"] == "SUCCESS")
        self.assertEqual(success["row_count"], 5)
        self.assertTrue(success["filters"].startswith("format=xlsx"))

    def _call_asgi(self, fmt: str, asgi_version: str):
        """Run the app over raw ASGI with a client that is already gone when the response starts."""
        import asyncio

        async def receive():
            return {"type": "http.disconnect"}

        async def send(message):
            if message["type"] == "http.response.start":
                raise OSError("client gone")

        scope = {"type": "http", "asgi": {"version": "3.0", "spec_version": asgi_version}, "http_version": "1.1",
                 "method": "GET", "scheme": "http", "path": "/v1/prediction-publications/export",
                 "raw_path": b"/v1/prediction-publications/export", "root_path": "",
                 "query_string": f"program_ref=P01&cut_id=42&format={fmt}".encode(),
                 "headers": [(b"authorization", b"Bearer valid-token")], "client": ("127.0.0.1", 1),
                 "server": ("testserver", 80), "state": {}}
        with contextlib.suppress(Exception):  # the disconnect surfaces as an exception
            asyncio.run(app(scope, receive, send))

    def test_a_disconnect_before_the_first_byte_still_leaves_one_failure(self):
        for fmt in ("csv", "xlsx"):
            for asgi_version in ("2.3", "2.4"):
                with self.subTest(fmt=fmt, asgi=asgi_version):
                    before = len(self._audit())
                    self._call_asgi(fmt, asgi_version)
                    new = self._audit()[before:]
                    self.assertEqual(sorted(row["outcome"] for row in new), ["FAILURE", "STARTED"])
                    failure = next(row for row in new if row["outcome"] == "FAILURE")
                    started = next(row for row in new if row["outcome"] == "STARTED")
                    self.assertEqual(failure["started_export_id"], started["export_id"])

    def test_xlsx_above_its_row_ceiling_is_422_with_the_real_ceiling_and_csv_is_not(self):
        with patch.object(publication_module, "XLSX_MAX_ROWS", 3):
            response = self.client.get(self.PATH + "&format=xlsx", headers=self.AUTH)
            self.assertEqual(response.status_code, 422)
            self.assertEqual(response.json()["code"], "EXPORT_LIMIT_EXCEEDED")
            self.assertIn("máximo de 3 filas", response.json()["detail"])
            self.assertEqual(self.client.get(self.PATH, headers=self.AUTH).status_code, 200)

    def test_xlsx_requires_authentication(self):
        self.assertEqual(self.client.get(self.PATH + "&format=xlsx").status_code, 401)

    def test_xlsx_without_the_export_permission_is_forbidden(self):
        app.state.publication_service.identity = Identity(("RECTOR",), ("analytics:read",))
        self.assertEqual(self.client.get(self.PATH + "&format=xlsx", headers=self.AUTH).status_code, 403)

    def test_xlsx_outside_the_program_scope_is_forbidden(self):
        app.state.publication_service.identity = Identity(("DIRECTOR",), ("prediction:export", "prediction:results:read"))
        response = self.client.get(self.PATH + "&format=xlsx", headers=self.AUTH)
        self.assertEqual(response.status_code, 403)
        self.assertNotIn(XLSX_TYPE, response.headers["content-type"])

    def test_xlsx_over_the_cap_is_422(self):
        with patch.dict(os.environ, {"PREDICTION_EXPORT_MAX_ROWS": "3"}):
            response = self.client.get(self.PATH + "&format=xlsx", headers=self.AUTH)
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["code"], "EXPORT_LIMIT_EXCEEDED")

    def test_xlsx_generation_failure_is_503_without_a_file(self):
        with patch.object(publication_module, "build_xlsx", side_effect=RuntimeError("boom")):
            response = self.client.get(self.PATH + "&format=xlsx", headers=self.AUTH)
        self.assertEqual(response.status_code, 503)
        self.assertNotIn(XLSX_TYPE, response.headers["content-type"])
        self.assertEqual([r["outcome"] for r in self._audit() if r["outcome"] != "STARTED"], ["FAILURE"])

    def test_unknown_format_is_422_and_nothing_is_audited(self):
        for value in ("pdf", "XLSX", ""):
            with self.subTest(value=value):
                self.assertEqual(self.client.get(self.PATH + f"&format={value}", headers=self.AUTH).status_code, 422)
        self.assertEqual(self._audit(), [])

    def test_without_format_the_csv_is_byte_identical_to_the_previous_output(self):
        expected = (BOM + HEADER +
                    "'=cmd|' /C calc'!A0,P01,NEGATIVE_EVENT,0.3,1,2026-11-03T10:01:00+00:00\r\n"
                    "ana,P01,POSITIVE_EVENT,0.9,1,2026-11-03T10:01:00+00:00\r\n"
                    "beto,P01,NEGATIVE_EVENT,0.1,1,2026-11-03T10:01:00+00:00\r\n"
                    "carla,P01,POSITIVE_EVENT,0.6,1,2026-11-03T10:01:00+00:00\r\n"
                    '"dani,el",P01,POSITIVE_EVENT,0.75,1,2026-11-03T10:01:00+00:00\r\n').encode("utf-8")
        plain = self.client.get(self.PATH, headers=self.AUTH)
        explicit = self.client.get(self.PATH + "&format=csv", headers=self.AUTH)
        self.assertEqual(plain.content, expected)
        self.assertEqual(explicit.content, expected)
        self.assertEqual(plain.headers["content-type"], "text/csv; charset=utf-8")

    def test_a_database_error_echoing_the_search_text_does_not_leak_it(self):
        real = self.store.get
        calls = []

        def leaky(*args, **kwargs):
            calls.append(1)
            if len(calls) > 1:
                raise RuntimeError(f"bad parameter {kwargs['q']}")
            return real(*args, **kwargs)

        for fmt in ("csv", "xlsx"):
            calls.clear()
            with self.subTest(fmt=fmt), patch.object(self.store, "get", side_effect=leaky), \
                    self.assertLogs(level=logging.DEBUG) as logs, contextlib.suppress(RuntimeError):
                # the test client re-raises an interrupted stream
                self.client.get(self.PATH + f"&format={fmt}&q=carla", headers=self.AUTH)
            self.assertEqual(len(calls), 2)  # the simulated error was raised
            self.assertNotIn("carla", " ".join(line for line in logs.output if ":httpx:" not in line))
            failures = [row for row in self._audit() if row["outcome"] == "FAILURE" and row["filters"].startswith(f"format={fmt}")]
            self.assertEqual(len(failures), 1)
            for row in self._audit():
                self.assertNotIn("carla", " ".join(str(value) for value in row.values()))

    def test_the_failure_logs_keep_the_frames_but_not_the_message(self):
        real = self.store.get
        # (format, call that fails): the size probe is call 1 (logged by the endpoint), the first page call 2
        # (logged by the service only for the workbook, which is built before the response exists).
        for fmt, fail_at in (("csv", 1), ("xlsx", 1), ("xlsx", 2)):
            calls = []

            def leaky(*args, _calls=calls, _fail_at=None, **kwargs):
                _calls.append(1)
                if len(_calls) == _fail_at:
                    raise RuntimeError(f"bad parameter {kwargs['q']}")
                return real(*args, **kwargs)

            with self.subTest(fmt=fmt, fail_at=fail_at), \
                    patch.object(self.store, "get", side_effect=lambda *a, _l=leaky, _f=fail_at, **k: _l(*a, _fail_at=_f, **k)), \
                    self.assertLogs(level=logging.ERROR) as logs:
                self.client.get(self.PATH + f"&format={fmt}&q=ana", headers=self.AUTH)
            text = "\n".join(line for line in logs.output if ":httpx:" not in line)
            self.assertNotIn("bad parameter ana", text)  # the source line is in a frame; the value is not
            self.assertIn("RuntimeError", text)
            self.assertIn("test_prediction_export.py", text)  # a frame: the file of the failing call
            self.assertIn("leaky", text)

    def test_the_search_text_is_neither_audited_nor_logged(self):
        for fmt in ("csv", "xlsx"):
            with self.subTest(fmt=fmt), self.assertLogs(level=logging.DEBUG) as logs:
                response = self.client.get(self.PATH + f"&format={fmt}&q=carla", headers=self.AUTH)
            self.assertEqual(response.status_code, 200)
            body = response.content.decode("utf-8-sig") if fmt == "csv" else str(_sheet_rows(response.content))
            self.assertIn("carla", body)  # the search matched a row, so the filter was applied
            # The test client's own request log (httpx) is not the service's.
            self.assertNotIn("carla", " ".join(line for line in logs.output if ":httpx:" not in line))
            self.assertTrue([line for line in logs.output if ":httpx:" not in line])
            rows = [row for row in self._audit() if row["filters"].startswith(f"format={fmt}")]
            self.assertEqual(len(rows), 2)
            for row in rows:
                self.assertNotIn("carla", " ".join(str(value) for value in row.values()))
                self.assertIn("search=yes", row["filters"])


if __name__ == "__main__":
    unittest.main()
