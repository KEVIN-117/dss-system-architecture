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
    entries = [e for e in history if e.get("service") == service]
    if not entries:
        return None
    return max(entries, key=lambda e: str(e.get("date", "")))


def render_index(history: list[HistoryEntry], repo: str) -> str:
    """Genera la portada estática con la última entrada de cada servicio."""
    rows: list[str] = []
    for service in SERVICES:
        name = html.escape(service)
        last = _latest(history, service)
        if last is None:
            rows.append(f'<tr>\n<td>{name}</td><td colspan="4">sin datos</td>\n</tr>')
            continue
        commit = str(last.get("commit", ""))
        commit_url = html.escape(f"https://github.com/{repo}/commit/{commit}")
        pct = html.escape(f"{float(str(last.get('line_pct', 0))):.1f} %")
        date = html.escape(str(last.get("date", "")))
        report = html.escape(str(last.get("report", "")))
        rows.append(
            "<tr>\n"
            f"<td>{name}</td><td>{pct}</td><td>{date}</td>"
            f'<td><a href="{commit_url}">{html.escape(commit[:7])}</a></td>'
            f'<td><a href="{report}">Ver reporte</a></td>\n'
            "</tr>"
        )
    body = "\n".join(rows)
    return (
        "<!doctype html>\n"
        '<html lang="es">\n<head>\n<meta charset="utf-8">\n'
        "<title>Cobertura de pruebas</title>\n</head>\n<body>\n"
        "<h1>Cobertura de pruebas en main</h1>\n"
        "<table>\n<tr>\n<th>Servicio</th><th>Líneas</th><th>Fecha (UTC)</th>"
        "<th>Commit</th><th>Reporte</th>\n</tr>\n"
        f"{body}\n</table>\n</body>\n</html>\n"
    )


def publish(
    *, site: Path, service: str, report: Path, commit: str, repo: str, run_url: str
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
    (site / "index.html").write_text(render_index(history, repo), encoding="utf-8")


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
    args = parser.parse_args()
    publish(
        site=args.site,
        service=args.service,
        report=args.report,
        commit=args.commit,
        repo=args.repo,
        run_url=args.run_url,
    )


if __name__ == "__main__":
    main()
