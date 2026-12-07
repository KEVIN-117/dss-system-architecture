"""Tests de coverage_site.py (stdlib unittest)."""

import contextlib
import io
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


def day(n: int) -> str:
    return f"2026-01-{n:02d}T00:00:00+00:00"


def table_of(page: str) -> str:
    return page[page.index("<table") : page.index("</table>")]


class RenderIndexTest(unittest.TestCase):
    def test_portada_tarjetas_y_sin_datos(self) -> None:
        history = [
            entry("auth-service", commit="a" * 40, pct=81.25),
            entry("dw-control-service", commit="b" * 40, pct=70.0),
        ]
        page = coverage_site.render_index(history, REPO)
        self.assertEqual(page.count("<article"), 3)
        self.assertIn("81.2 %", page)
        self.assertIn("70.0 %", page)
        self.assertIn("<dt>Líneas</dt><dd>1 de 2</dd>", page)
        self.assertIn("<dt>Actualizado</dt>", page)
        self.assertIn("<dt>Commit</dt>", page)
        self.assertIn(
            '<time datetime="2026-01-01T00:00:00+00:00">2026-01-01 00:00 UTC</time>',
            page,
        )
        self.assertIn(f"https://github.com/{REPO}/commit/{'a' * 40}", page)
        self.assertIn(">aaaaaaa</a>", page)
        self.assertEqual(page.count(">Ver reporte</a>"), 2)
        self.assertIn('href="auth-service/index.html"', page)
        self.assertIn('href="dw-control-service/index.html"', page)
        self.assertEqual(page.count("Sin datos"), 1)
        orden = [page.index(f"<h3>{s}</h3>") for s in coverage_site.SERVICES]
        self.assertEqual(orden, sorted(orden))
        sin_datos = page[page.index("<h3>prediction-service</h3>") :]
        sin_datos = sin_datos[: sin_datos.index("</article>")]
        self.assertIn("Sin datos", sin_datos)
        self.assertNotIn("<a ", sin_datos)

    def test_portada_estructura_semantica(self) -> None:
        page = coverage_site.render_index([entry("auth-service")], REPO)
        self.assertIn('<html lang="es">', page)
        self.assertIn('name="viewport"', page)
        for tag in ("<header", "<main", "<footer", "<h1>", "<caption>"):
            self.assertIn(tag, page)
        self.assertIn('scope="col"', page)
        self.assertIn('aria-hidden="true"', page)
        self.assertIn("width: 50.0%", page)
        self.assertIn(f"https://github.com/{REPO}", page.split("<footer")[1])

    def test_fechas_formateadas_en_time(self) -> None:
        iso = "2026-12-07T00:57:20+00:00"
        page = coverage_site.render_index([entry("auth-service", date=iso)], REPO)
        time_tag = f'<time datetime="{iso}">2026-12-07 00:57 UTC</time>'
        # subtitulo, tarjeta e historial
        self.assertEqual(page.count(time_tag), 3)
        self.assertNotIn(f">{iso}<", page)

    def test_fecha_con_otra_zona_se_muestra_en_utc(self) -> None:
        iso = "2026-12-07T01:30:00-03:00"
        page = coverage_site.render_index([entry("auth-service", date=iso)], REPO)
        self.assertIn("2026-12-07 04:30 UTC</time>", page)

    def test_fecha_invalida_no_rompe(self) -> None:
        raw = "ayer <b>tarde</b>"
        page = coverage_site.render_index([entry("auth-service", date=raw)], REPO)
        self.assertIn(
            '<time datetime="ayer &lt;b&gt;tarde&lt;/b&gt;">'
            "ayer &lt;b&gt;tarde&lt;/b&gt;</time>",
            page,
        )
        self.assertNotIn("<b>", page)

    def test_caption_historial_sin_numero(self) -> None:
        page = coverage_site.render_index([], REPO)
        self.assertIn(
            "<caption>Publicaciones recientes, m\u00e1s nuevas primero</caption>", page
        )

    def test_tarjetas_usan_h3(self) -> None:
        page = coverage_site.render_index([entry("auth-service")], REPO)
        self.assertEqual(page.count("<h3>"), 3)
        self.assertNotIn("<article>\n<h2>", page)

    def test_empate_de_fecha_gana_la_ultima_agregada(self) -> None:
        history = [
            entry("auth-service", date=day(5), commit="a" * 40, pct=60.0),
            entry("auth-service", date=day(5), commit="b" * 40, pct=65.0),
        ]
        page = coverage_site.render_index(history, REPO)
        card = page[page.index("<article") : page.index("</article>")]
        self.assertIn("65.0 %", card)
        self.assertIn(">bbbbbbb<", card)
        recent = coverage_site.recent_history(history)
        self.assertEqual(recent[0][0]["commit"], "b" * 40)
        self.assertAlmostEqual(recent[0][1] or 0.0, 5.0)
        self.assertIsNone(recent[1][1])
        rows = table_of(page).split("<tbody>")[1]
        self.assertLess(rows.index(">bbbbbbb<"), rows.index(">aaaaaaa<"))
        self.assertIn('class="num up">+5.0<', rows)

    def test_historia_vacia(self) -> None:
        page = coverage_site.render_index([], REPO)
        self.assertEqual(page.count("Sin datos"), 3)
        self.assertEqual(page.count("<article"), 3)
        self.assertNotIn("Ver reporte", page)

    def test_toma_la_entrada_mas_reciente(self) -> None:
        history = [
            entry("auth-service", date="2026-02-01T00:00:00+00:00", pct=90.0),
            entry("auth-service", date="2026-03-01T00:00:00+00:00", pct=60.0),
            entry("auth-service", date="2026-01-01T00:00:00+00:00", pct=10.0),
        ]
        page = coverage_site.render_index(history, REPO)
        card = page[page.index("<article") : page.index("</article>")]
        self.assertIn("60.0 %", card)
        self.assertNotIn("90.0 %", card)
        self.assertNotIn("10.0 %", card)

    def test_historial_ultimas_diez_con_variacion(self) -> None:
        pcts = [50.0, 51.2, 50.8, 50.8, 52.0, 52.0, 53.0, 52.6, 52.6, 54.0, 55.0]
        history = [
            entry("auth-service", date=day(n), commit=f"{n:02d}" * 20, pct=pct)
            for n, pct in zip(range(2, 13), pcts, strict=True)
        ]
        history.append(entry("dw-control-service", date=day(20), commit="d" * 40))
        self.assertEqual(len(history), 12)

        recent = coverage_site.recent_history(history)
        self.assertEqual(len(recent), coverage_site.HISTORY_LIMIT)
        self.assertEqual(
            [str(e["date"]) for e, _ in recent],
            [day(20)] + [day(n) for n in range(12, 3, -1)],
        )
        deltas = [d for _, d in recent]
        self.assertIsNone(deltas[0])
        # El día 4 se compara con el día 3, que queda fuera de las 10 mostradas.
        self.assertAlmostEqual(deltas[-1] or 0.0, -0.4)

        rows = table_of(coverage_site.render_index(history, REPO)).split("<tbody>")[1]
        self.assertEqual(rows.count("<tr"), 10)
        self.assertEqual(rows.count("\u2014"), 1)  # solo dw-control-service
        # Signo menos tipográfico (U+2212) para bajadas; "+" para subidas.
        self.assertIn('class="num up">+1.2<', rows)
        self.assertIn('class="num down">\u22120.4<', rows)
        self.assertIn('class="num">0.0<', rows)
        self.assertLess(rows.index(day(20)), rows.index(day(12)))
        self.assertNotIn(day(3), rows)

    def test_portada_tokens_claro_y_oscuro_sin_script(self) -> None:
        page = coverage_site.render_index([entry("auth-service")], REPO)
        claro, oscuro = page.split("@media (prefers-color-scheme: dark)")
        for token in (
            "--background: #f5f9ff",
            "--foreground: #0b1a38",
            "--card: #ffffff",
            "--primary: #1d4ed8",
            "--primary-foreground: #ffffff",
            "--muted: #edf3fa",
            "--muted-foreground: #456181",
            "--border: #cbd9eb",
            "--ring: #06b6d4",
            "--success: #0e7490",
            "--destructive: #dc2626",
            "--radius: 0.75rem",
            "color-scheme: light dark",
        ):
            self.assertIn(token, claro)
        for token in (
            "--background: #1d2431",
            "--foreground: #eef2f8",
            "--card: #252d3c",
            "--primary: #7cb0ff",
            "--primary-foreground: #0d1626",
            "--muted: #2a3240",
            "--muted-foreground: #b3bdcd",
            "--border: #455064",
            "--ring: #7cc8ff",
            "--success: #6ee7d2",
            "--destructive: #ff9aa2",
        ):
            self.assertIn(token, oscuro)
        self.assertNotIn("<script", page.lower())
        self.assertIn(":focus-visible", page)

    def test_escapa_html(self) -> None:
        history = [
            entry("auth-service", commit="<script>alert(1)</script>"),
        ]
        history[0]["report"] = 'auth-service/"><img src=x>'
        history[0]["date"] = "<b>fecha</b>"
        page = coverage_site.render_index(history, "o/r<b>")
        self.assertNotIn("<script", page.lower())
        self.assertNotIn("<img", page)
        self.assertNotIn("<b>", page)
        self.assertIn("&lt;script&gt;", page)

    def test_logo_opcional(self) -> None:
        sin = coverage_site.render_index([], REPO)
        self.assertNotIn("<img", sin)
        con = coverage_site.render_index([], REPO, logo="assets/dsa.png")
        self.assertIn('<img src="assets/dsa.png"', con)
        self.assertIn('alt="', con)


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

    def publish(
        self, service: str, commit: str = "c" * 40, logo: Path | None = None
    ) -> None:
        coverage_site.publish(
            site=self.site,
            service=service,
            report=self.report,
            commit=commit,
            repo=REPO,
            run_url="https://github.com/org/repo/actions/runs/9",
            logo=logo,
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
        self.assertEqual(index.count("<article"), 3)
        # Otro commit del mismo servicio sí agrega.
        self.publish("auth-service", commit="2" * 40)
        self.assertEqual(len(self.history()), 3)

    def test_publish_copia_logo(self) -> None:
        logo = self.root / "dsa.png"
        logo.write_bytes(b"png")
        self.publish("auth-service", logo=logo)
        self.assertEqual((self.site / "assets/dsa.png").read_bytes(), b"png")
        self.assertIn(
            '<img src="assets/dsa.png"', (self.site / "index.html").read_text("utf-8")
        )

    def test_publish_reutiliza_logo_existente(self) -> None:
        write(self.site / "assets/dsa.png", "previo")
        self.publish("auth-service")
        self.assertEqual((self.site / "assets/dsa.png").read_text("utf-8"), "previo")
        self.assertIn(
            '<img src="assets/dsa.png"', (self.site / "index.html").read_text("utf-8")
        )

    def test_publish_logo_inexistente_avisa_por_stderr(self) -> None:
        missing = self.root / "no-existe.png"
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            self.publish("auth-service", logo=missing)
        self.assertIn(f"::warning::Logo no encontrado: {missing}", err.getvalue())

    def test_publish_sin_logo_no_avisa(self) -> None:
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            self.publish("auth-service")
        self.assertEqual(err.getvalue(), "")

    def test_publish_sin_logo_no_falla(self) -> None:
        self.publish("auth-service")
        self.assertFalse((self.site / "assets").exists())
        self.assertNotIn("<img", (self.site / "index.html").read_text("utf-8"))
        self.publish("dw-control-service", logo=self.root / "no-existe.png")
        self.assertFalse((self.site / "assets").exists())
        self.assertNotIn("<img", (self.site / "index.html").read_text("utf-8"))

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


JACOCO_CSS = "body, td {\n  font-family:sans-serif;\n}\n"
COVERAGEPY_CSS = '@charset "UTF-8";\nbody { background: #fff; }\n'
JACOCO_PAGE = (
    '<?xml version="1.0" encoding="UTF-8"?><html><head>'
    '<link rel="stylesheet" href="jacoco-resources/report.css"/></head>'
    "<body onload=\"initialSort(['breadcrumb'])\"><h1>x</h1></body></html>"
)
COVERAGEPY_PAGE = (
    "<!DOCTYPE html>\n<html>\n<head>\n"
    '<link rel="stylesheet" href="style_cb_4667309f.css" type="text/css">\n'
    '</head>\n<body class="indexfile">\n<header>x</header>\n</body>\n</html>\n'
)
NAV_OPEN = '<nav class="dss-nav"'


def nav_after_body(page: str) -> bool:
    start = page.index("<body")
    return page[page.index(">", start) + 1 :].startswith(NAV_OPEN)


class ThemeReportTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.site = Path(self._tmp.name) / "site"
        self.target = self.site / "auth-service"

    def theme(self, service: str = "auth-service") -> None:
        coverage_site.theme_report(self.target, service, site=self.site)

    def read(self, rel: str) -> str:
        return (self.target / rel).read_text(encoding="utf-8")

    def test_tema_jacoco_conserva_original_y_agrega_capa(self) -> None:
        write(self.target / "jacoco-resources/report.css", JACOCO_CSS)
        write(self.target / "pkg/jacoco-resources/report.css", JACOCO_CSS)
        self.theme()
        for rel in ("jacoco-resources/report.css", "pkg/jacoco-resources/report.css"):
            css = self.read(rel)
            self.assertTrue(css.startswith(JACOCO_CSS))
            layer = css[len(JACOCO_CSS) :]
            self.assertIn(coverage_site.THEME_MARKER, layer)
            self.assertIn(coverage_site._TOKENS_CSS, layer)
            self.assertIn(coverage_site._JACOCO_CSS, layer)
            self.assertTrue(css.endswith(coverage_site._JACOCO_CSS))
            claro, oscuro = layer.split("@media (prefers-color-scheme: dark)", 1)
            self.assertIn("--background: #f5f9ff", claro)
            self.assertIn("--background: #1d2431", oscuro)
            self.assertNotIn("<script", css.lower())

    def test_tema_coveragepy_conserva_original_y_agrega_capa(self) -> None:
        write(self.target / "htmlcov/style_cb_4667309f.css", COVERAGEPY_CSS)
        self.theme()
        css = self.read("htmlcov/style_cb_4667309f.css")
        self.assertTrue(css.startswith(COVERAGEPY_CSS))
        self.assertTrue(css.endswith(coverage_site._COVERAGEPY_CSS))
        self.assertIn(coverage_site.THEME_MARKER, css)
        self.assertIn("--background: #1d2431", css)
        self.assertNotIn("img[src$", css)
        self.assertIn("header.sticky { top: 0; }", css)

    def test_nav_en_cada_pagina_con_ruta_relativa(self) -> None:
        write(self.target / "index.html", JACOCO_PAGE)
        write(self.target / "chronos.auth/Foo.java.html", JACOCO_PAGE)
        write(self.target / "html/index.html", COVERAGEPY_PAGE)
        self.theme("auth-<b>&service")
        expected = {
            "index.html": "../index.html",
            "chronos.auth/Foo.java.html": "../../index.html",
            "html/index.html": "../../index.html",
        }
        for rel, href in expected.items():
            page = self.read(rel)
            self.assertEqual(page.count(NAV_OPEN), 1, rel)
            self.assertEqual(page.count("dss-nav"), 1, rel)
            self.assertTrue(nav_after_body(page), rel)
            self.assertIn(f'<a href="{href}">\u2190 Portada</a>', page)
            self.assertIn("<strong>auth-&lt;b&gt;&amp;service</strong>", page)
            self.assertNotIn("<b>", page)
        self.assertIn("onload=", self.read("index.html"))

    def test_reporte_desconocido_sin_capa(self) -> None:
        write(self.target / "index.html", JACOCO_PAGE)
        write(self.target / "otro.css", "a { color: red; }\n")
        self.theme()
        self.assertEqual(self.read("otro.css"), "a { color: red; }\n")
        self.assertEqual(self.read("index.html").count(NAV_OPEN), 1)
        self.assertIn('href="../index.html"', self.read("index.html"))

    def test_html_sin_body_queda_igual(self) -> None:
        fragment = "<html><head></head><p>sin cuerpo</p></html>"
        write(self.target / "fragmento.html", fragment)
        write(self.target / "index.html", JACOCO_PAGE)
        self.theme()
        self.assertEqual(self.read("fragmento.html"), fragment)
        self.assertEqual(self.read("index.html").count(NAV_OPEN), 1)

    def test_theme_report_idempotente(self) -> None:
        write(self.target / "jacoco-resources/report.css", JACOCO_CSS)
        write(self.target / "htmlcov/style_cb_1.css", COVERAGEPY_CSS)
        write(self.target / "index.html", JACOCO_PAGE)
        self.theme()
        snapshot = {
            p.relative_to(self.target): p.read_bytes()
            for p in self.target.rglob("*")
            if p.is_file()
        }
        self.theme()
        again = {
            p.relative_to(self.target): p.read_bytes()
            for p in self.target.rglob("*")
            if p.is_file()
        }
        self.assertEqual(snapshot, again)
        css = self.read("jacoco-resources/report.css")
        self.assertEqual(css.count(coverage_site.THEME_MARKER), 1)

    def test_bytes_no_utf8_se_conservan(self) -> None:
        raw = b"<html><body>caf\xe9 \xff</body></html>"
        path = self.target / "latin.html"
        path.parent.mkdir(parents=True)
        path.write_bytes(raw)
        self.theme()
        out = path.read_bytes()
        self.assertIn(b"caf\xe9 \xff</body>", out)
        self.assertEqual(out.count(NAV_OPEN.encode()), 1)

    def test_utf8_se_conserva(self) -> None:
        write(
            self.target / "index.html",
            JACOCO_PAGE.replace("<h1>x", "<h1>\u00f1and\u00fa"),
        )
        self.theme()
        self.assertIn("<h1>\u00f1and\u00fa</h1>", self.read("index.html"))

    def test_publish_aplica_tema(self) -> None:
        root = Path(self._tmp.name)
        report = root / "report"
        write(report / "jacoco.xml", JACOCO_XML)
        write(report / "index.html", JACOCO_PAGE)
        write(report / "jacoco-resources/report.css", JACOCO_CSS)
        site = root / "pub"
        site.mkdir()
        coverage_site.publish(
            site=site,
            service="auth-service",
            report=report,
            commit="c" * 40,
            repo=REPO,
            run_url="https://github.com/org/repo/actions/runs/9",
        )
        page = (site / "auth-service/index.html").read_text(encoding="utf-8")
        self.assertEqual(page.count(NAV_OPEN), 1)
        self.assertIn('href="../index.html"', page)
        css = (site / "auth-service/jacoco-resources/report.css").read_text("utf-8")
        self.assertTrue(css.startswith(JACOCO_CSS))
        self.assertIn(coverage_site.THEME_MARKER, css)
        self.assertNotIn(NAV_OPEN, (site / "index.html").read_text("utf-8"))
        self.assertEqual((report / "index.html").read_text("utf-8"), JACOCO_PAGE)

    def test_jacoco_oscuro_chip_en_columna_ordenada(self) -> None:
        dark = coverage_site._JACOCO_CSS.split("@media (prefers-color-scheme: dark)")[1]
        self.assertIn("table.coverage thead td.up", dark)
        self.assertIn("table.coverage thead td.down", dark)
        self.assertIn("background-color: #b3bdcd", dark)
        self.assertIn("color: #0d1626", dark)

    def test_publish_tematiza_coveragepy(self) -> None:
        root = Path(self._tmp.name)
        report = root / "pyreport"
        write(report / "coverage.xml", COBERTURA_XML)
        write(report / "htmlcov/index.html", COVERAGEPY_PAGE)
        write(report / "htmlcov/style_cb_4667309f.css", COVERAGEPY_CSS)
        site = root / "pub2"
        site.mkdir()
        coverage_site.publish(
            site=site,
            service="prediction-service",
            report=report,
            commit="d" * 40,
            repo=REPO,
            run_url="https://github.com/org/repo/actions/runs/9",
        )
        css = (site / "prediction-service/htmlcov/style_cb_4667309f.css").read_text(
            "utf-8"
        )
        self.assertTrue(css.startswith(COVERAGEPY_CSS))
        self.assertTrue(css.endswith(coverage_site._COVERAGEPY_CSS))
        page = (site / "prediction-service/htmlcov/index.html").read_text("utf-8")
        self.assertEqual(page.count(NAV_OPEN), 1)
        self.assertTrue(nav_after_body(page))
        self.assertIn('<a href="../../index.html">\u2190 Portada</a>', page)
        self.assertIn("<strong>prediction-service</strong>", page)


if __name__ == "__main__":
    unittest.main()
