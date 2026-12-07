"""Tests de coverage_site.py (stdlib unittest)."""

import json
import tempfile
import unittest
from pathlib import Path

import coverage_site

JACOCO_XML = """<?xml version="1.0" encoding="UTF-8"?>
<report name="svc">
  <package name="a">
    <counter type="LINE" missed="8" covered="2"/>
  </package>
  <counter type="LINE" missed="1" covered="3"/>
</report>
"""

COBERTURA_XML = """<?xml version="1.0" ?>
<coverage lines-valid="200" lines-covered="150" line-rate="0.75">
  <packages/>
</coverage>
"""

COBERTURA_EMPTY_XML = """<?xml version="1.0" ?>
<coverage lines-valid="0" lines-covered="0" line-rate="0"/>
"""

JACOCO_EMPTY_XML = """<?xml version="1.0" encoding="UTF-8"?>
<report name="svc"><counter type="LINE" missed="0" covered="0"/></report>
"""

REPO = "org/repo"


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def entry(
    service: str,
    date: str = "2026-01-01T00:00:00+00:00",
    commit: str = "abcdef1234567890",
    pct: float = 50.0,
) -> dict[str, object]:
    return {
        "service": service,
        "date": date,
        "commit": commit,
        "line_pct": pct,
        "covered": 1,
        "total": 2,
        "report": f"{service}/index.html",
        "run_url": "https://github.com/org/repo/actions/runs/1",
    }


class LineCoverageTest(unittest.TestCase):
    def test_jacoco(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            write(Path(tmp) / "jacoco.xml", JACOCO_XML)
            self.assertEqual(coverage_site.line_coverage(Path(tmp)), (3, 4))

    def test_jacoco_con_nombre_distinto(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            write(Path(tmp) / "jacocoTestReport.xml", JACOCO_XML)
            self.assertEqual(coverage_site.line_coverage(Path(tmp)), (3, 4))

    def test_cobertura(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            write(Path(tmp) / "coverage.xml", COBERTURA_XML)
            self.assertEqual(coverage_site.line_coverage(Path(tmp)), (150, 200))

    def test_sin_xml_termina(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            write(Path(tmp) / "index.html", "<html/>")
            with self.assertRaises(SystemExit):
                coverage_site.line_coverage(Path(tmp))

    def test_total_cero_termina(self) -> None:
        for name, xml in (
            ("jacoco.xml", JACOCO_EMPTY_XML),
            ("coverage.xml", COBERTURA_EMPTY_XML),
        ):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as tmp:
                write(Path(tmp) / name, xml)
                with self.assertRaises(SystemExit):
                    coverage_site.line_coverage(Path(tmp))


class EntryHtmlTest(unittest.TestCase):
    def test_tres_ubicaciones(self) -> None:
        for rel in ("index.html", "html/index.html", "htmlcov/index.html"):
            with self.subTest(rel=rel), tempfile.TemporaryDirectory() as tmp:
                write(Path(tmp) / rel, "<html/>")
                self.assertEqual(coverage_site.entry_html(Path(tmp)), rel)

    def test_prioridad(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            write(Path(tmp) / "html/index.html", "<html/>")
            write(Path(tmp) / "index.html", "<html/>")
            self.assertEqual(coverage_site.entry_html(Path(tmp)), "index.html")

    def test_sin_html_termina(self) -> None:
        with tempfile.TemporaryDirectory() as tmp, self.assertRaises(SystemExit):
            coverage_site.entry_html(Path(tmp))


class RenderIndexTest(unittest.TestCase):
    def test_portada_marca_sin_datos(self) -> None:
        history = [
            entry("auth-service", commit="a" * 40, pct=81.25),
            entry("dw-control-service", commit="b" * 40, pct=70.0),
        ]
        page = coverage_site.render_index(history, REPO)
        self.assertEqual(page.count("<tr>"), 4)  # cabecera + 3 servicios
        self.assertIn("81.2 %", page)
        self.assertIn("70.0 %", page)
        self.assertIn("2026-01-01T00:00:00+00:00", page)
        self.assertIn(f"https://github.com/{REPO}/commit/{'a' * 40}", page)
        self.assertIn(">aaaaaaa</a>", page)
        self.assertIn('href="auth-service/index.html"', page)
        self.assertIn("prediction-service", page)
        self.assertEqual(page.count("sin datos"), 1)

    def test_historia_vacia(self) -> None:
        page = coverage_site.render_index([], REPO)
        self.assertEqual(page.count("sin datos"), 3)

    def test_toma_la_entrada_mas_reciente(self) -> None:
        history = [
            entry("auth-service", date="2026-02-01T00:00:00+00:00", pct=90.0),
            entry("auth-service", date="2026-03-01T00:00:00+00:00", pct=60.0),
            entry("auth-service", date="2026-01-01T00:00:00+00:00", pct=10.0),
        ]
        page = coverage_site.render_index(history, REPO)
        self.assertIn("60.0 %", page)
        self.assertNotIn("90.0 %", page)
        self.assertNotIn("10.0 %", page)

    def test_escapa_html(self) -> None:
        history = [
            entry("auth-service", commit="<script>alert(1)</script>"),
        ]
        history[0]["report"] = 'auth-service/"><img src=x>'
        page = coverage_site.render_index(history, "o/r<b>")
        self.assertNotIn("<script>", page)
        self.assertNotIn("<img", page)
        self.assertNotIn("<b>", page)
        self.assertIn("&lt;script&gt;", page)


class PublishTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.site = self.root / "site"
        self.site.mkdir()
        self.report = self.root / "report"
        write(self.report / "jacoco.xml", JACOCO_XML)
        write(self.report / "index.html", "<html>nuevo</html>")

    def publish(self, service: str, commit: str = "c" * 40) -> None:
        coverage_site.publish(
            site=self.site,
            service=service,
            report=self.report,
            commit=commit,
            repo=REPO,
            run_url="https://github.com/org/repo/actions/runs/9",
        )

    def history(self) -> list[dict[str, object]]:
        data: list[dict[str, object]] = json.loads(
            (self.site / "history.json").read_text(encoding="utf-8")
        )
        return data

    def test_publish_reemplaza_solo_su_carpeta(self) -> None:
        write(self.site / "auth-service/viejo.html", "viejo")
        write(self.site / "dw-control-service/index.html", "dw")
        self.publish("auth-service")
        self.assertFalse((self.site / "auth-service/viejo.html").exists())
        self.assertEqual(
            (self.site / "auth-service/index.html").read_text(encoding="utf-8"),
            "<html>nuevo</html>",
        )
        self.assertEqual(
            (self.site / "dw-control-service/index.html").read_text(encoding="utf-8"),
            "dw",
        )
        self.assertTrue((self.site / "index.html").exists())

    def test_publish_agrega_entrada_history(self) -> None:
        self.publish("auth-service", commit="1" * 40)
        self.publish("auth-service", commit="2" * 40)
        history = self.history()
        self.assertEqual(len(history), 2)
        last = history[-1]
        self.assertEqual(last["service"], "auth-service")
        self.assertEqual(last["commit"], "2" * 40)
        self.assertEqual(last["line_pct"], 75.0)
        self.assertEqual((last["covered"], last["total"]), (3, 4))
        self.assertEqual(last["report"], "auth-service/index.html")
        self.assertEqual(last["run_url"], "https://github.com/org/repo/actions/runs/9")
        self.assertIn("date", last)
        self.assertIn("auth-service", (self.site / "index.html").read_text("utf-8"))

    def test_publish_mismo_commit_no_duplica_history(self) -> None:
        self.publish("auth-service", commit="1" * 40)
        self.publish("dw-control-service", commit="1" * 40)
        self.publish("auth-service", commit="1" * 40)
        history = self.history()
        pairs = [(e["service"], e["commit"]) for e in history]
        self.assertEqual(pairs.count(("auth-service", "1" * 40)), 1)
        self.assertEqual(len(history), 2)
        # La entrada reemplazada queda al final (la más reciente).
        self.assertEqual(history[-1]["service"], "auth-service")
        index = (self.site / "index.html").read_text("utf-8")
        self.assertEqual(index.count("<td>auth-service</td>"), 1)
        self.assertEqual(index.count("<td>dw-control-service</td>"), 1)
        # Otro commit del mismo servicio sí agrega.
        self.publish("auth-service", commit="2" * 40)
        self.assertEqual(len(self.history()), 3)

    def test_publish_sin_history_previo(self) -> None:
        self.assertFalse((self.site / "history.json").exists())
        self.publish("prediction-service")
        self.assertEqual(len(self.history()), 1)

    def test_publish_idempotente_en_carpeta(self) -> None:
        self.publish("auth-service")
        self.publish("auth-service")
        files = sorted(p.name for p in (self.site / "auth-service").iterdir())
        self.assertEqual(files, ["index.html", "jacoco.xml"])

    def test_servicio_desconocido_termina(self) -> None:
        with self.assertRaises(SystemExit):
            self.publish("otro-service")
        self.assertFalse((self.site / "otro-service").exists())

    def test_reporte_sin_xml_termina_sin_tocar_sitio(self) -> None:
        (self.report / "jacoco.xml").unlink()
        write(self.site / "auth-service/index.html", "previo")
        with self.assertRaises(SystemExit):
            self.publish("auth-service")
        self.assertEqual(
            (self.site / "auth-service/index.html").read_text(encoding="utf-8"),
            "previo",
        )

    def test_total_cero_termina(self) -> None:
        write(self.report / "jacoco.xml", JACOCO_EMPTY_XML)
        with self.assertRaises(SystemExit):
            self.publish("auth-service")


if __name__ == "__main__":
    unittest.main()
