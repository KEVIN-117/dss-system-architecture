"""Imprime en Markdown el % de líneas cubiertas de un reporte XML de JaCoCo."""

import argparse
import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def line_counter(xml_path: Path) -> tuple[int, int]:
    """Devuelve (cubiertas, total) del contador LINE de nivel <report>."""
    try:
        root = ET.parse(xml_path).getroot()
    except (OSError, ET.ParseError) as exc:
        sys.exit(f"No se pudo leer {xml_path}: {exc}")
    for counter in root.findall("counter"):
        if counter.get("type") == "LINE":
            missed = int(counter.get("missed", "0"))
            covered = int(counter.get("covered", "0"))
            return covered, covered + missed
    sys.exit(f"{xml_path} no tiene contador LINE a nivel <report>")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("xml", type=Path, help="ruta a jacoco.xml")
    parser.add_argument("service", help="nombre del servicio")
    args = parser.parse_args()

    covered, total = line_counter(args.xml)
    if total == 0:
        sys.exit(
            f"{args.xml}: reporte vacío (0 líneas instrumentadas); "
            "¿el agente de JaCoCo se adjuntó a los tests?"
        )
    pct = 100.0 * covered / total
    sys.stdout.write(
        f"### Cobertura {args.service}: {pct:.1f} % de líneas ({covered}/{total})\n"
    )


if __name__ == "__main__":
    main()
