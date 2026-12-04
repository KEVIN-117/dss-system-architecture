"""XLSX workbook of the published predictions (EXP-002), built in memory.

Text always goes through ``write_string`` after ``neutralize_formula`` so a cell is never read as a formula;
probabilities are numbers and ``generated_at`` is a date in Bolivia time (UTC-4).
"""
from __future__ import annotations

import io
import math
from collections.abc import Iterable, Mapping, Sequence
from datetime import UTC, datetime, timedelta, timezone
from typing import Any, SupportsFloat

import xlsxwriter

from csv_export import neutralize_formula

SHEET_NAME = "Predicciones"
BOLIVIA = timezone(timedelta(hours=-4))  # no DST
_NUMBER_FIELDS = frozenset({"event_probability"})
_DATE_FIELDS = frozenset({"generated_at"})


def _bolivia_time(value: object) -> datetime | None:
    """``generated_at`` as a naive UTC-4 datetime (Excel has no zones); a value without zone is UTC."""
    if isinstance(value, datetime):
        moment = value
    elif isinstance(value, str):
        try:
            moment = datetime.fromisoformat(value.strip())
        except ValueError:
            return None
    else:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return moment.astimezone(BOLIVIA).replace(tzinfo=None)


def _number(value: object) -> float | None:
    if isinstance(value, bool) or not isinstance(value, str | SupportsFloat):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def build_xlsx(columns: Sequence[tuple[str, str]], rows: Iterable[Mapping[str, Any]]) -> bytes:
    """Workbook bytes; ``columns`` are ``(header, field)`` pairs and ``rows`` are result mappings."""
    buffer = io.BytesIO()
    workbook = xlsxwriter.Workbook(buffer, {"in_memory": True, "strings_to_formulas": False,
                                            "strings_to_numbers": False, "strings_to_urls": False})
    try:
        sheet = workbook.add_worksheet(SHEET_NAME)
        header_format = workbook.add_format({"bold": True})
        date_format = workbook.add_format({"num_format": "yyyy-mm-dd hh:mm"})
        for index, (header, _) in enumerate(columns):
            sheet.write_string(0, index, neutralize_formula(header), header_format)
        for row_number, row in enumerate(rows, start=1):
            for index, (_, field) in enumerate(columns):
                value = row.get(field)
                if value is None or value == "":
                    continue
                if field in _NUMBER_FIELDS and (number := _number(value)) is not None:
                    sheet.write_number(row_number, index, number)
                elif field in _DATE_FIELDS and (moment := _bolivia_time(value)) is not None:
                    sheet.write_datetime(row_number, index, moment, date_format)
                else:
                    sheet.write_string(row_number, index, neutralize_formula(str(value)))
        sheet.freeze_panes(1, 0)
        sheet.set_column(0, len(columns) - 1, 24)
    finally:
        workbook.close()
    return buffer.getvalue()
