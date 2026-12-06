"""Tests de jacoco_summary.py (stdlib unittest)."""

import contextlib
import io
import sys
import tempfile
import unittest
from collections.abc import Iterator
from pathlib import Path
from unittest import mock

import jacoco_summary

NESTED_REPORT = """<?xml version="1.0" encoding="UTF-8"?>
<report name="svc">
  <package name="a">
    <class name="a/B">
      <counter type="LINE" missed="9" covered="1"/>
    </class>
    <counter type="LINE" missed="8" covered="2"/>
  </package>
  <counter type="LINE" missed="1" covered="3"/>
</report>
"""

NO_ROOT_LINE_REPORT = """<?xml version="1.0" encoding="UTF-8"?>
<report name="svc">
  <package name="a">
    <counter type="LINE" missed="8" covered="2"/>
  </package>
  <counter type="BRANCH" missed="1" covered="3"/>
</report>
"""

EMPTY_REPORT = """<?xml version="1.0" encoding="UTF-8"?>
<report name="svc">
  <counter type="LINE" missed="0" covered="0"/>
</report>
"""


class JacocoSummaryTest(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)

    def write_xml(self, content: str) -> Path:
        path = self.tmp / "jacoco.xml"
        path.write_text(content, encoding="utf-8")
        return path

    @contextlib.contextmanager
    def run_main(self, xml: Path) -> Iterator[io.StringIO]:
        out = io.StringIO()
        argv = ["jacoco_summary.py", str(xml), "svc"]
        with mock.patch.object(sys, "argv", argv), contextlib.redirect_stdout(out):
            yield out

    def test_usa_solo_el_contador_line_de_la_raiz(self) -> None:
        xml = self.write_xml(NESTED_REPORT)
        with self.run_main(xml) as out:
            jacoco_summary.main()
        self.assertEqual(out.getvalue(), "### Cobertura svc: 75.0 % de líneas (3/4)\n")

    def test_archivo_inexistente_termina_con_error(self) -> None:
        missing = self.tmp / "no-existe.xml"
        with self.run_main(missing), self.assertRaises(SystemExit) as ctx:
            jacoco_summary.main()
        self.assertNotIn(ctx.exception.code, (0, None))
        self.assertIn("No se pudo leer", str(ctx.exception.code))

    def test_sin_contador_line_en_la_raiz_termina_con_error(self) -> None:
        xml = self.write_xml(NO_ROOT_LINE_REPORT)
        with self.run_main(xml), self.assertRaises(SystemExit) as ctx:
            jacoco_summary.main()
        self.assertIn("no tiene contador LINE", str(ctx.exception.code))

    def test_reporte_vacio_termina_con_error(self) -> None:
        xml = self.write_xml(EMPTY_REPORT)
        with self.run_main(xml) as out, self.assertRaises(SystemExit) as ctx:
            jacoco_summary.main()
        self.assertIn("reporte vacío", str(ctx.exception.code))
        self.assertEqual(out.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
