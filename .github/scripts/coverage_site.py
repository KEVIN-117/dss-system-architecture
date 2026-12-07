"""Publica reportes de cobertura en el árbol del sitio de GitHub Pages."""

import argparse
import html
import json
import shutil
import sys
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from pathlib import Path

from jacoco_summary import line_counter

SERVICES = ("auth-service", "dw-control-service", "prediction-service")
ENTRY_CANDIDATES = ("index.html", "html/index.html", "htmlcov/index.html")
HISTORY_FILE = "history.json"
HISTORY_LIMIT = 10
LOGO_PATH = "assets/dsa.png"
type HistoryEntry = dict[str, object]


def _xml_root_tag(xml_path: Path) -> str:
    try:
        return ET.parse(xml_path).getroot().tag
    except (OSError, ET.ParseError) as exc:
        sys.exit(f"No se pudo leer {xml_path}: {exc}")


def line_coverage(report_dir: Path) -> tuple[int, int]:
    """Devuelve (cubiertas, total) de líneas desde JaCoCo o Cobertura."""
    covered = total = None
    for xml_path in sorted(report_dir.glob("*.xml")):
        tag = _xml_root_tag(xml_path)
        if tag == "report":
            covered, total = line_counter(xml_path)
            break
        if tag == "coverage":
            root = ET.parse(xml_path).getroot()
            try:
                covered = int(root.get("lines-covered", ""))
                total = int(root.get("lines-valid", ""))
            except ValueError:
                sys.exit(f"{xml_path} no tiene lines-covered/lines-valid válidos")
            break
    if covered is None or total is None:
        sys.exit(f"{report_dir} no contiene un XML de JaCoCo ni de Cobertura")
    if total == 0:
        sys.exit(f"{report_dir}: reporte vacío (0 líneas instrumentadas)")
    return covered, total


def entry_html(report_dir: Path) -> str:
    """Devuelve la ruta relativa del HTML de entrada del reporte."""
    for candidate in ENTRY_CANDIDATES:
        if (report_dir / candidate).is_file():
            return candidate
    sys.exit(f"{report_dir} no contiene {', '.join(ENTRY_CANDIDATES)}")


def _load_history(site: Path) -> list[HistoryEntry]:
    path = site / HISTORY_FILE
    if not path.is_file():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        sys.exit(f"No se pudo leer {path}: {exc}")
    if not isinstance(data, list):
        sys.exit(f"{path} no contiene una lista")
    return data


def _latest(history: list[HistoryEntry], service: str) -> HistoryEntry | None:
    entries = [(i, e) for i, e in enumerate(history) if e.get("service") == service]
    if not entries:
        return None
    # Ante fechas iguales gana la última agregada al historial.
    return max(entries, key=lambda t: (str(t[1].get("date", "")), t[0]))[1]


# Tokens copiados a mano de dss-monorepo/libs/ui/design-system/src/styles/globals.css
# (`:root` claro y `.dark` Pizarra). Si cambian allí, hay que actualizarlos aquí.
_CSS = """\
:root {
  color-scheme: light dark;
  --radius: 0.75rem;
  --background: #f5f9ff;
  --foreground: #0b1a38;
  --card: #ffffff;
  --card-foreground: #0b1a38;
  --primary: #1d4ed8;
  --primary-foreground: #ffffff;
  --secondary: #e8f0fb;
  --muted: #edf3fa;
  --muted-foreground: #456181;
  --border: #cbd9eb;
  --ring: #06b6d4;
  --success: #0e7490;
  --destructive: #dc2626;
  --shadow: 0 1px 2px rgb(11 26 56 / 6%), 0 4px 16px rgb(11 26 56 / 6%);
}
@media (prefers-color-scheme: dark) {
  :root {
    --background: #1d2431;
    --foreground: #eef2f8;
    --card: #252d3c;
    --card-foreground: #eef2f8;
    --primary: #7cb0ff;
    --primary-foreground: #0d1626;
    --secondary: #2e3748;
    --muted: #2a3240;
    --muted-foreground: #b3bdcd;
    --border: #455064;
    --ring: #7cc8ff;
    --success: #6ee7d2;
    --destructive: #ff9aa2;
    --shadow: 0 1px 2px rgb(0 0 0 / 30%), 0 4px 16px rgb(0 0 0 / 25%);
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--background);
  color: var(--foreground);
  font-family: 'Geist Variable', 'Geist', ui-sans-serif, system-ui, sans-serif;
  line-height: 1.5;
}
.wrap { max-width: 72rem; margin: 0 auto; padding: 2rem 1.25rem 3rem; }
a { color: var(--primary); text-decoration: none; }
a:hover, a:focus-visible { text-decoration: underline; }
:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.mono, .num {
  font-family: 'Geist Mono Variable', ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums;
}
header { display: flex; align-items: center; gap: 1rem; margin-bottom: 2.5rem; }
header img { height: 2.5rem; width: auto; border-radius: calc(var(--radius) / 2); }
.brand { margin: 0; font-size: 0.875rem; font-weight: 600; color: var(--muted-foreground); }
h1 { margin: 0; font-size: clamp(1.5rem, 4vw, 2rem); line-height: 1.2; }
.subtitle { margin: 0.25rem 0 0; color: var(--muted-foreground); font-size: 0.9375rem; }
h2 { margin: 0 0 1rem; font-size: 1.125rem; }
section + section { margin-top: 3rem; }
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
  gap: 1.25rem;
}
article {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1.5rem;
  background: var(--card);
  color: var(--card-foreground);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
}
article h3 { margin: 0; font-size: 1rem; }
.pct { margin: 0; font-size: 2.5rem; font-weight: 700; line-height: 1; }
.bar { height: 0.5rem; background: var(--muted); border-radius: 999px; overflow: hidden; }
.bar > div { height: 100%; background: var(--primary); border-radius: 999px; }
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.375rem 1rem;
  margin: 0;
}
dt { font-size: 0.8125rem; color: var(--muted-foreground); }
dd {
  margin: 0;
  font-family: 'Geist Mono Variable', ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums;
  font-size: 0.8125rem;
  text-align: right;
}
.empty { margin: 0; color: var(--muted-foreground); }
.button {
  align-self: flex-start;
  margin-top: auto;
  padding: 0.5rem 1rem;
  background: var(--primary);
  color: var(--primary-foreground);
  border-radius: calc(var(--radius) - 0.25rem);
  font-size: 0.875rem;
  font-weight: 600;
}
.button:hover, .button:focus-visible { color: var(--primary-foreground); }
.table-wrap {
  overflow-x: auto;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
}
table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
caption { padding: 1rem 1rem 0.5rem; text-align: left; color: var(--muted-foreground); }
th, td { padding: 0.625rem 1rem; text-align: left; white-space: nowrap; }
thead th { background: var(--secondary); border-bottom: 1px solid var(--border); }
tbody tr + tr td { border-top: 1px solid var(--border); }
.up { color: var(--success); }
.down { color: var(--destructive); }
footer { margin-top: 3rem; color: var(--muted-foreground); font-size: 0.875rem; }
"""


def _pct(entry: HistoryEntry) -> float:
    return float(str(entry.get("line_pct", 0)))


def recent_history(
    history: list[HistoryEntry],
) -> list[tuple[HistoryEntry, float | None]]:
    """Últimas HISTORY_LIMIT publicaciones (más nuevas primero) con su variación.

    La variación es en puntos porcentuales contra la publicación anterior del mismo
    servicio, calculada sobre todo el historial; es None en la primera de cada uno.
    """
    previous: dict[str, float] = {}
    rows: list[tuple[HistoryEntry, float | None]] = []
    ordered = sorted(
        enumerate(history), key=lambda t: (str(t[1].get("date", "")), t[0])
    )
    for _, item in ordered:
        service = str(item.get("service", ""))
        pct = _pct(item)
        before = previous.get(service)
        rows.append((item, None if before is None else round(pct - before, 1)))
        previous[service] = pct
    return rows[::-1][:HISTORY_LIMIT]


def _format_delta(delta: float | None) -> tuple[str, str]:
    """Devuelve (texto, clase CSS). Las bajadas usan el signo menos U+2212."""
    if delta is None:
        return "—", ""
    if delta > 0:
        return f"+{delta:.1f}", "up"
    if delta < 0:
        return f"−{abs(delta):.1f}", "down"
    return "0.0", ""


def _time(raw: object) -> str:
    """Fecha como `AAAA-MM-DD HH:MM UTC` en <time>; si no parsea, el texto original."""
    text = str(raw)
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        shown = text
    else:
        if parsed.tzinfo is not None:
            parsed = parsed.astimezone(UTC)
        shown = f"{parsed:%Y-%m-%d %H:%M} UTC"
    return f'<time datetime="{html.escape(text)}">{html.escape(shown)}</time>'


def _card(service: str, last: HistoryEntry | None, repo: str) -> str:
    name = html.escape(service)
    if last is None:
        return f'<article>\n<h3>{name}</h3>\n<p class="empty">Sin datos</p>\n</article>'
    commit = str(last.get("commit", ""))
    commit_url = html.escape(f"https://github.com/{repo}/commit/{commit}")
    pct = _pct(last)
    width = min(max(pct, 0.0), 100.0)
    covered = html.escape(str(last.get("covered", "")))
    total = html.escape(str(last.get("total", "")))
    return (
        f"<article>\n<h3>{name}</h3>\n"
        f'<p class="pct num">{html.escape(f"{pct:.1f} %")}</p>\n'
        f'<div class="bar" aria-hidden="true"><div style="width: {width:.1f}%"></div></div>\n'
        "<dl>\n"
        f"<dt>Líneas</dt><dd>{covered} de {total}</dd>\n"
        f"<dt>Actualizado</dt><dd>{_time(last.get('date', ''))}</dd>\n"
        f'<dt>Commit</dt><dd><a href="{commit_url}">{html.escape(commit[:7])}</a></dd>\n'
        "</dl>\n"
        f'<a class="button" href="{html.escape(str(last.get("report", "")))}">'
        "Ver reporte</a>\n</article>"
    )


def _history_row(item: HistoryEntry, delta: float | None, repo: str) -> str:
    text, css = _format_delta(delta)
    commit = str(item.get("commit", ""))
    commit_url = html.escape(f"https://github.com/{repo}/commit/{commit}")
    cls = f' class="num {css}"' if css else ' class="num"'
    return (
        f'<tr><td class="num">{_time(item.get("date", ""))}</td>'
        f"<td>{html.escape(str(item.get('service', '')))}</td>"
        f'<td class="num">{html.escape(f"{_pct(item):.1f} %")}</td>'
        f"<td{cls}>{text}</td>"
        f'<td><a class="mono" href="{commit_url}">{html.escape(commit[:7])}</a></td></tr>'
    )


def render_index(
    history: list[HistoryEntry], repo: str, *, logo: str | None = None
) -> str:
    """Genera la portada estática: una tarjeta por servicio y el historial reciente."""
    cards = "\n".join(_card(s, _latest(history, s), repo) for s in SERVICES)
    rows = "\n".join(_history_row(e, d, repo) for e, d in recent_history(history))
    dates = [str(e.get("date", "")) for e in history]
    updated = _time(max(dates)) if dates else "sin publicaciones"
    img = f'<img src="{html.escape(logo)}" alt="Logo de DSS-Chronos">\n' if logo else ""
    repo_url = html.escape(f"https://github.com/{repo}")
    return (
        "<!doctype html>\n"
        '<html lang="es">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f"<title>Cobertura de pruebas</title>\n<style>\n{_CSS}</style>\n</head>\n<body>\n"
        '<div class="wrap">\n'
        f'<header>\n{img}<div>\n<p class="brand">DSS-Chronos</p>\n'
        "<h1>Cobertura de pruebas en main</h1>\n"
        f'<p class="subtitle">Última actualización: <span class="num">{updated}</span></p>\n'
        "</div>\n</header>\n<main>\n"
        '<section aria-labelledby="servicios">\n<h2 id="servicios">Servicios</h2>\n'
        f'<div class="grid">\n{cards}\n</div>\n</section>\n'
        '<section aria-labelledby="historial">\n<h2 id="historial">Historial reciente</h2>\n'
        '<div class="table-wrap">\n<table>\n'
        "<caption>Publicaciones recientes, más nuevas primero</caption>\n"
        '<thead><tr><th scope="col">Fecha</th><th scope="col">Servicio</th>'
        '<th scope="col">Líneas</th><th scope="col">Variación</th>'
        '<th scope="col">Commit</th></tr></thead>\n'
        f"<tbody>\n{rows}\n</tbody>\n</table>\n</div>\n</section>\n</main>\n"
        f'<footer>\n<p><a href="{repo_url}">{html.escape(repo)}</a> · '
        "Generado por coverage_site.py</p>\n</footer>\n</div>\n</body>\n</html>\n"
    )


def _site_logo(site: Path, logo: Path | None) -> str | None:
    """Copia el logo al sitio y devuelve su ruta relativa, o None si no hay."""
    target = site / LOGO_PATH
    if logo is not None and not logo.is_file():
        sys.stderr.write(f"::warning::Logo no encontrado: {logo}\n")
    if logo is not None and logo.is_file():
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(logo, target)
    return LOGO_PATH if target.is_file() else None


def publish(
    *,
    site: Path,
    service: str,
    report: Path,
    commit: str,
    repo: str,
    run_url: str,
    logo: Path | None = None,
) -> None:
    """Reemplaza site/<service>/, agrega la entrada al historial y regenera la portada."""
    if service not in SERVICES:
        sys.exit(f"Servicio desconocido: {service}. Válidos: {', '.join(SERVICES)}")
    covered, total = line_coverage(report)
    entry_path = entry_html(report)

    target = site / service
    if target.exists():
        shutil.rmtree(target)
    shutil.copytree(report, target)

    # Idempotente ante re-runs: una sola entrada por (servicio, commit). La previa
    # se descarta y la nueva va al final, que es la que la portada toma como última.
    history = [
        e
        for e in _load_history(site)
        if not (e.get("service") == service and e.get("commit") == commit)
    ]
    history.append(
        {
            "service": service,
            "date": datetime.now(UTC).isoformat(timespec="seconds"),
            "commit": commit,
            "line_pct": round(100.0 * covered / total, 1),
            "covered": covered,
            "total": total,
            "report": f"{service}/{entry_path}",
            "run_url": run_url,
        }
    )
    (site / HISTORY_FILE).write_text(
        json.dumps(history, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    (site / "index.html").write_text(
        render_index(history, repo, logo=_site_logo(site, logo)), encoding="utf-8"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    pub = sub.add_parser("publish", help="publica el reporte de un servicio")
    pub.add_argument("--site", type=Path, required=True)
    pub.add_argument("--service", required=True)
    pub.add_argument("--report", type=Path, required=True)
    pub.add_argument("--commit", required=True)
    pub.add_argument("--repo", required=True)
    pub.add_argument("--run-url", required=True)
    pub.add_argument("--logo", type=Path)
    args = parser.parse_args()
    publish(
        site=args.site,
        service=args.service,
        report=args.report,
        commit=args.commit,
        repo=args.repo,
        run_url=args.run_url,
        logo=args.logo,
    )


if __name__ == "__main__":
    main()
