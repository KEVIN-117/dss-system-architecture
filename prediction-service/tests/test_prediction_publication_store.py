from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from training.prediction_publication_store import InvalidResultsQuery, PredictionPublicationStore, parse_result_sort


class PredictionPublicationStoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = PredictionPublicationStore(f"sqlite://{Path(self.tmp.name) / 'publication.sqlite'}")

    def tearDown(self):
        self.tmp.cleanup()

    def _batch(self, batch_id: str, key: str = "idempotency-key-0001"):
        return {
            "batch_id": batch_id,
            "idempotency_key": key,
            "request_digest": PredictionPublicationStore.digest("P01", "42", "rf", "1"),
            "event_code": "PROGRAM_DROPOUT_NEXT_EXPECTED_CLOSURE",
            "program_ref": "P01",
            "closure_id": "42",
            "model_id": "rf",
            "model_version": "1",
            "submitted_by": "actor-1",
            "authorized_scope": {"kind": "program", "program_ref": "P01", "faculty_id": 3, "roles": ["RECTOR"]},
            "created_at": "2026-11-03T10:00:00+00:00",
        }

    def test_running_batch_is_hidden_until_results_and_status_commit_together(self):
        batch = self.store.create(self._batch("batch-a"), "actor-1")
        self.assertEqual(batch["status"], "QUEUED")
        self.assertTrue(self.store.claim("batch-a"))
        self.assertIsNone(self.store.current("P01", "42"))
        self.assertNotIn("results", self.store.get("batch-a", include_results=True))

        self.store.publish("batch-a", [{
            "subject_ref": "student-1", "program_ref": "P01", "closure_id": "42",
            "predicted_class": "POSITIVE_EVENT", "event_probability": 0.75,
            "model_id": "rf", "model_version": "1", "generated_at": "2026-11-03T10:01:00+00:00",
        }], ["6f811a64-f88c-4a0d-8bd3-6d359beaf498"])
        current = self.store.current("P01", "42")
        self.assertEqual(current["status"], "PUBLISHED")
        publication = self.store.get("batch-a", include_results=True)
        self.assertEqual(publication["result_count"], 1)
        self.assertEqual(publication["results"][0]["model_version"], "1")

    def test_failed_or_queued_recalculation_does_not_replace_current_publication(self):
        first = self._batch("batch-a")
        self.store.create(first, "actor-1")
        self.store.claim("batch-a")
        self.store.publish("batch-a", [], [])
        second = self._batch("batch-b", "idempotency-key-0002")
        self.store.create(second, "actor-1")
        self.store.fail("batch-b", {"code": "FAILED"})
        self.assertEqual(self.store.current("P01", "42")["batch_id"], "batch-a")

    def test_idempotency_rejects_reuse_for_different_request(self):
        self.store.create(self._batch("batch-a"), "actor-1")
        changed = self._batch("batch-b")
        changed["request_digest"] = "0" * 64
        with self.assertRaises(ValueError):
            self.store.create(changed, "actor-1")

    def test_outbox_pending_and_dispatch_state(self):
        self.store.create(self._batch("batch-a"), "actor-1")
        self.assertEqual(self.store.pending(), ["batch-a"])
        self.store.mark_dispatched("batch-a", RuntimeError("broker down"))
        self.assertEqual(self.store.pending(), [])

    def _publish_rows(self):
        self.store.create(self._batch("batch-a"), "actor-1")
        self.store.claim("batch-a")
        rows = [
            ("ana_01", "P01", "POSITIVE_EVENT", 0.9),
            ("bob%10", "P01", "NEGATIVE_EVENT", 0.2),
            ("Carla", "P01", "POSITIVE_EVENT", 0.9),
            ("dario", "P01", "NEGATIVE_EVENT", None),
            ("eva", "P02", None, None),
            ("anaX01", "P01", "NEGATIVE_EVENT", 0.5),
        ]
        self.store.publish("batch-a", [{
            "subject_ref": subject, "program_ref": program, "closure_id": "42", "predicted_class": klass,
            "event_probability": probability, "model_id": "rf", "model_version": "1",
            "generated_at": "2026-11-03T10:01:00+00:00",
        } for subject, program, klass, probability in rows], [])

    def _page(self, **kwargs):
        return self.store.get("batch-a", include_results=True, limit=100, **kwargs)

    @staticmethod
    def _subjects(page):
        return [row["subject_ref"] for row in page["results"]]

    def test_default_order_is_subject_ref_ascending_and_counts_the_whole_batch(self):
        self._publish_rows()
        page = self._page()
        self.assertEqual(self._subjects(page), ["Carla", "anaX01", "ana_01", "bob%10", "dario", "eva"])
        self.assertEqual((page["result_count"], page["filtered_count"], page["has_more"]), (6, 6, False))

    def test_each_sort_field_ascending_and_descending_with_tie_breaker(self):
        self._publish_rows()
        cases = {
            "event_probability,asc": ["bob%10", "anaX01", "Carla", "ana_01", "dario", "eva"],
            "event_probability,desc": ["Carla", "ana_01", "anaX01", "bob%10", "dario", "eva"],
            "predicted_class,asc": ["anaX01", "bob%10", "dario", "Carla", "ana_01", "eva"],
            "predicted_class,desc": ["Carla", "ana_01", "anaX01", "bob%10", "dario", "eva"],
            "subject_ref,desc": ["eva", "dario", "bob%10", "ana_01", "anaX01", "Carla"],
            "program_ref,desc": ["eva", "Carla", "anaX01", "ana_01", "bob%10", "dario"],
            "program_ref,asc": ["Carla", "anaX01", "ana_01", "bob%10", "dario", "eva"],
        }
        for sort, expected in cases.items():
            with self.subTest(sort=sort):
                self.assertEqual(self._subjects(self._page(sort=parse_result_sort([sort]))), expected)

    def test_nulls_are_last_in_both_directions(self):
        self._publish_rows()
        for direction in ("asc", "desc"):
            page = self._page(sort=parse_result_sort([f"event_probability,{direction}"]))
            self.assertEqual(self._subjects(page)[-2:], ["dario", "eva"])
            self.assertIsNone(page["results"][-1]["event_probability"])

    def test_multiple_sorts_apply_in_order(self):
        self._publish_rows()
        page = self._page(sort=parse_result_sort(["predicted_class,asc", "event_probability,desc"]))
        self.assertEqual(self._subjects(page), ["anaX01", "bob%10", "dario", "Carla", "ana_01", "eva"])

    def test_search_is_case_insensitive_contains_and_escapes_wildcards(self):
        self._publish_rows()
        self.assertEqual(self._subjects(self._page(q="ANA")), ["anaX01", "ana_01"])
        self.assertEqual(self._subjects(self._page(q="a_0")), ["ana_01"])   # "_" is literal, not "any char"
        self.assertEqual(self._subjects(self._page(q="%1")), ["bob%10"])     # "%" is literal
        self.assertEqual(self._subjects(self._page(q="%")), ["bob%10"])
        self.assertEqual(self._subjects(self._page(q="no-such")), [])
        self.assertEqual(self._page(q="'; DROP TABLE x;--")["filtered_count"], 0)

    def test_filters_narrow_and_filtered_count_drives_has_more(self):
        self._publish_rows()
        page = self._page(predicted_classes=["POSITIVE_EVENT"])
        self.assertEqual((self._subjects(page), page["filtered_count"], page["result_count"]), (["Carla", "ana_01"], 2, 6))
        both = self._page(predicted_classes=["POSITIVE_EVENT", "NEGATIVE_EVENT"], program_refs=["P01"], q="a")
        self.assertEqual(self._subjects(both), ["Carla", "anaX01", "ana_01", "dario"])
        self.assertEqual(self._subjects(self._page(program_refs=["P02"])), ["eva"])
        self.assertEqual(self._subjects(self._page(program_refs=["P99"])), [])
        first = self.store.get("batch-a", include_results=True, limit=1, offset=0, predicted_classes=["NEGATIVE_EVENT"])
        self.assertEqual((first["filtered_count"], first["has_more"]), (3, True))
        last = self.store.get("batch-a", include_results=True, limit=2, offset=2, predicted_classes=["NEGATIVE_EVENT"])
        self.assertEqual((len(last["results"]), last["has_more"]), (1, False))

    def test_invalid_sort_and_filter_inputs_are_rejected(self):
        self._publish_rows()
        for bad in (["password,asc"], ["subject_ref,sideways"], ["subject_ref,asc", "subject_ref,desc"],
                    ["event_probability", "predicted_class", "subject_ref", "program_ref"], ["subject_ref;DROP,asc"]):
            with self.subTest(sort=bad), self.assertRaises(InvalidResultsQuery):
                parse_result_sort(bad)
        self.assertEqual(parse_result_sort(["event_probability"]), (("event_probability", "asc"),))
        with self.assertRaises(InvalidResultsQuery):
            self._page(q="x" * 65)
        with self.assertRaises(InvalidResultsQuery):
            self._page(predicted_classes=[str(i) for i in range(51)])


if __name__ == "__main__":
    unittest.main()
