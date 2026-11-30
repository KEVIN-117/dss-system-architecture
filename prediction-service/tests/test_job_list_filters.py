"""Server-side filters of the job list: subject (q), operator, creation range; store and HTTP."""
from __future__ import annotations

import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from main import app
from tests.test_dataset_extraction_job import record
from tests.test_training_api import FakeIdentity
from training.job_store import JobKind, JobStore

UTC = timezone.utc


def seed(store: JobStore) -> None:
    store.create(record("train-1", created_at="2026-01-01T00:00:00+00:00", dataset_ref="fixture:alpha-v1",
                        submitted_by="Ana.Perez@uatf.edu.bo"))
    store.create(record("extract-1", JobKind.EXTRACT_DATASET.value, created_at="2026-01-02T00:00:00+00:00",
                        dataset_ref="extract:none", params={"task_code": "STUDENT_DROPOUT", "cadence": "SEMESTRAL"}, submitted_by="luis_gomez"))
    store.create(record("forecast-1", JobKind.FORECAST.value, created_at="2026-01-03T00:00:00+00:00",
                        dataset_ref="forecast:none", params={"cadence": "ANNUAL", "series_codes": ["P01"]}, submitted_by="100%real"))
    store.create(record("other-1", created_at="2026-01-04T00:00:00+00:00", dataset_ref="fixture:beta-v1",
                        submitted_by="maria"))


def ids(items) -> list[str]:
    return [j.job_id for j in items]


class JobStoreFilterTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.store = JobStore(f"sqlite://{Path(self.tmp.name) / 'jobs.sqlite'}")
        seed(self.store)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_q_matches_dataset_algorithm_task_and_cadence_case_insensitively(self) -> None:
        self.assertEqual(ids(self.store.list_page(q="ALPHA")[0]), ["train-1"])
        self.assertEqual(ids(self.store.list_page(q="random_forest")[0]), ["other-1", "train-1"])
        self.assertEqual(ids(self.store.list_page(q="student_drop")[0]), ["extract-1"])
        self.assertEqual(ids(self.store.list_page(q="annual")[0]), ["forecast-1"])

    def test_q_does_not_search_the_whole_params_json(self) -> None:
        # series_codes lives in params but is not part of the searched subject fields.
        self.assertEqual(self.store.list_page(q="P01"), ([], 0))
        self.assertEqual(self.store.list_page(q="series_codes"), ([], 0))

    def test_submitted_by_is_contains_and_case_insensitive(self) -> None:
        self.assertEqual(ids(self.store.list_page(submitted_by="ana.perez")[0]), ["train-1"])
        self.assertEqual(ids(self.store.list_page(submitted_by="UATF")[0]), ["train-1"])

    def test_like_wildcards_in_input_are_literal(self) -> None:
        self.assertEqual(ids(self.store.list_page(submitted_by="%")[0]), ["forecast-1"])
        self.assertEqual(ids(self.store.list_page(submitted_by="100%")[0]), ["forecast-1"])
        self.assertEqual(ids(self.store.list_page(submitted_by="luis_g")[0]), ["extract-1"])
        self.assertEqual(ids(self.store.list_page(submitted_by="luis_")[0]), ["extract-1"])
        self.assertEqual(self.store.list_page(submitted_by="l_is"), ([], 0))
        self.assertEqual(self.store.list_page(q="alpha_v1"), ([], 0))
        self.assertEqual(self.store.list_page(q="%"), ([], 0))
        self.assertEqual(self.store.list_page(q="\\"), ([], 0))

    def test_created_range_is_inclusive_from_and_exclusive_to(self) -> None:
        start = datetime(2026, 1, 2, tzinfo=UTC)
        end = datetime(2026, 1, 4, tzinfo=UTC)
        self.assertEqual(ids(self.store.list_page(created_from=start, created_to=end)[0]),
                         ["forecast-1", "extract-1"])
        self.assertEqual(ids(self.store.list_page(created_from=start)[0]), ["other-1", "forecast-1", "extract-1"])
        self.assertEqual(ids(self.store.list_page(created_to=start)[0]), ["train-1"])

    def test_created_range_normalizes_other_offsets_to_utc(self) -> None:
        bolivia = timezone(timedelta(hours=-4))
        # 2026-01-01T20:00-04:00 is 2026-01-02T00:00Z, the exact creation instant of extract-1.
        moment = datetime(2026, 1, 1, 20, tzinfo=bolivia)
        self.assertEqual(ids(self.store.list_page(created_from=moment, created_to=moment + timedelta(days=1))[0]),
                         ["extract-1"])

    def test_filters_combine_with_and_and_total_uses_the_same_where(self) -> None:
        items, total = self.store.list_page(job_kind="TRAIN", q="fixture", created_from=datetime(2026, 1, 2, tzinfo=UTC))
        self.assertEqual((ids(items), total), (["other-1"], 1))
        items, total = self.store.list_page(q="fixture", limit=1, offset=1)
        self.assertEqual((ids(items), total), (["train-1"], 2))
        self.assertEqual(self.store.list_page(q="beta", submitted_by="ana"), ([], 0))

    def test_list_recent_passes_the_new_filters_through(self) -> None:
        self.assertEqual(ids(self.store.list_recent(q="beta")), ["other-1"])
        self.assertEqual(ids(self.store.list_recent(submitted_by="maria")), ["other-1"])
        self.assertEqual(ids(self.store.list_recent(created_to=datetime(2026, 1, 2, tzinfo=UTC))), ["train-1"])


class JobListApiFilterTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.env = patch.dict(os.environ, {"PREDICTION_DATABASE_URL": f"sqlite://{Path(self.tmp.name) / 'jobs.sqlite'}"})
        self.env.start()
        app.state.identity_provider = FakeIdentity()
        self.client = TestClient(app, headers={"Authorization": "Bearer operator-token"})
        seed(JobStore())

    def tearDown(self) -> None:
        del app.state.identity_provider
        self.env.stop()
        self.tmp.cleanup()

    def _ids(self, query: str) -> list[str]:
        response = self.client.get(f"/v1/jobs?{query}")
        self.assertEqual(response.status_code, 200, response.text)
        return [item["job_id"] for item in response.json()["items"]]

    def test_each_filter_and_the_total(self) -> None:
        self.assertEqual(self._ids("q=beta"), ["other-1"])
        self.assertEqual(self._ids("submitted_by=ANA"), ["train-1"])
        self.assertEqual(self._ids("created_from=2026-01-02T00:00:00Z&created_to=2026-01-04T00:00:00Z"),
                         ["forecast-1", "extract-1"])
        page = self.client.get("/v1/jobs?q=fixture&limit=1").json()
        self.assertEqual((len(page["items"]), page["total"]), (1, 2))

    def test_offset_datetimes_and_escaped_wildcards(self) -> None:
        self.assertEqual(self._ids("created_from=2026-01-01T20:00:00-04:00&created_to=2026-01-02T20:00:00-04:00"),
                         ["extract-1"])
        self.assertEqual(self._ids("submitted_by=%25"), ["forecast-1"])

    def test_invalid_values_are_rejected(self) -> None:
        for query in ("created_from=nope", "created_to=2026-01-01", "created_from=2026-01-01T00:00:00",
                      "created_from=2026-01-03T00:00:00Z&created_to=2026-01-02T00:00:00Z",
                      "created_from=2026-01-02T00:00:00Z&created_to=2026-01-02T00:00:00Z"):
            response = self.client.get(f"/v1/jobs?{query}")
            self.assertEqual(response.status_code, 422, query)
            self.assertEqual(response.json()["code"], "INVALID_JOBS_QUERY")
        self.assertEqual(self.client.get(f"/v1/jobs?q={'x' * 121}").status_code, 422)
        self.assertEqual(self.client.get(f"/v1/jobs?submitted_by={'x' * 256}").status_code, 422)
        self.assertEqual(self.client.get(f"/v1/jobs?q={'x' * 120}").status_code, 200)


if __name__ == "__main__":
    unittest.main()
