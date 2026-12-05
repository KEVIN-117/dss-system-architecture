"""PRED-110: /v1/academic-options names the faculty of each program."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from inference import Principal, ProgramContext
from training.population_publication import PopulationPublicationService
from training.prediction_publication_store import PredictionPublicationStore


class FakeIdentity:
    def authenticate(self, token: str) -> Principal:
        return Principal("actor-1", frozenset({"RECTOR"}), (), frozenset({"analytics:read", "analytics:global"}))


def _context(code: str, faculty_id: int, name: str | None = None, abbreviation: str | None = None) -> ProgramContext:
    return ProgramContext(
        code, code, faculty_id, "42", 2026, 1, "2026-06-01T00:00:00+00:00", "SEMESTRAL", name, abbreviation
    )


class FakeData:
    """Catalog data only: program names and faculties."""

    def list_available_contexts(self) -> list[tuple[ProgramContext, str]]:
        return [
            (_context("SIS", 1, "Ciencias y Tecnología", "FCyT"), "Sistemas"),
            (_context("MED", 2), "Medicina"),
        ]


class FakePolicy:
    def authorize(self, principal: Principal, context: ProgramContext) -> None:
        return None


def test_academic_options_include_faculty_name() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        store = PredictionPublicationStore(f"sqlite://{Path(tmp) / 'publication.sqlite'}")
        service = PopulationPublicationService(
            store=store, identity=FakeIdentity(), data=FakeData(), policy=FakePolicy(), registry=object()
        )
        programs = {item["program_ref"]: item for item in service.academic_options("token")["programs"]}
    assert programs["SIS"]["faculty_id"] == 1
    assert programs["SIS"]["faculty_name"] == "Ciencias y Tecnología"
    assert programs["SIS"]["faculty_abbreviation"] == "FCyT"
    assert programs["MED"]["faculty_name"] is None
    assert programs["MED"]["faculty_abbreviation"] is None


if __name__ == "__main__":
    unittest.main()
