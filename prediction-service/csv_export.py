"""CSV writing for exports (TBL-103.4): UTF-8 BOM, ``,`` separator, RFC 4180 quoting, CRLF.

Mirrors ``neutralizeFormula`` / ``toCsv`` of the design system (``csv.ts``) and auth-service's ``CsvWriter``: a
cell that starts with ``=``, ``+``, ``-``, ``@``, TAB or CR gets a leading ``'`` so spreadsheets do not run it as a
formula; neutralization happens before quoting.
"""
from __future__ import annotations

import re
from typing import Any, Iterable

BOM = "﻿"
CRLF = "\r\n"
_FORMULA_START = re.compile(r"^[=+\-@\t\r]")
_NEEDS_QUOTES = re.compile(r'[",\r\n]|^\s|\s$')


def neutralize_formula(value: str) -> str:
    return f"'{value}" if _FORMULA_START.match(value) else value


def csv_cell(value: Any) -> str:
    text = "" if value is None else str(value)
    safe = neutralize_formula(text)
    return '"' + safe.replace('"', '""') + '"' if _NEEDS_QUOTES.search(safe) else safe


def csv_line(cells: Iterable[Any]) -> str:
    """One CSV record, with its CRLF."""
    return ",".join(csv_cell(cell) for cell in cells) + CRLF


class ExportTooLarge(Exception):
    """The export matches more rows than the cap; nothing is streamed (422)."""

    def __init__(self, max_rows: int):
        super().__init__(f"La exportación supera el máximo de {max_rows} filas; aplica más filtros.")
        self.max_rows = max_rows
