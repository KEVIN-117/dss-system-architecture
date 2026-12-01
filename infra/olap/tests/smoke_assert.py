#!/usr/bin/env python3
"""OLAP-105 smoke assertions (stdlib only).

Runs MDX through the Saiku REST API of the disposable olap-service and compares the
results with SQL run against the disposable DW. Started by run-smoke.sh.

Env: OLAP_SMOKE_SAIKU_PORT (18088), OLAP_SMOKE_ADMIN_PASSWORD, OLAP_SMOKE_COMPOSE_FILE,
     OLAP_SMOKE_PROJECT (dss-olap-smoke).
"""
import base64
import json
import os
import subprocess
import sys
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

PORT = os.environ.get("OLAP_SMOKE_SAIKU_PORT", "18088")
PASSWORD = os.environ.get("OLAP_SMOKE_ADMIN_PASSWORD", "smoke-Admin-2026-xyz")
HERE = os.path.dirname(os.path.abspath(__file__))
COMPOSE_FILE = os.environ.get("OLAP_SMOKE_COMPOSE_FILE", os.path.join(HERE, "olap-smoke.yml"))
PROJECT = os.environ.get("OLAP_SMOKE_PROJECT", "dss-olap-smoke")
BASE = f"http://127.0.0.1:{PORT}/rest/saiku/api"
AUTH = "Basic " + base64.b64encode(f"admin:{PASSWORD}".encode()).decode()

failures = []
checks = 0


def check(name, observed, expected):
    global checks
    checks += 1
    ok = observed == expected
    print(f"{'PASS' if ok else 'FAIL'} {name}\n     observed={observed!r}\n     expected={expected!r}")
    if not ok:
        failures.append(name)


def close(a, b, tol=1e-6):
    if a is None or b is None:
        return a is None and b is None
    return abs(float(a) - float(b)) <= tol


def check_close(name, observed, expected, tol=1e-6):
    global checks
    checks += 1
    ok = len(observed) == len(expected) and all(
        o[0] == e[0] and all(close(x, y, tol) for x, y in zip(o[1:], e[1:])) for o, e in zip(observed, expected))
    print(f"{'PASS' if ok else 'FAIL'} {name}\n     observed={observed!r}\n     expected={expected!r}")
    if not ok:
        failures.append(name)


def sql(query):
    out = subprocess.run(
        ["docker", "compose", "-p", PROJECT, "-f", COMPOSE_FILE, "exec", "-T", "postgres-dw",
         "psql", "-X", "-At", "-F", "|", "-v", "ON_ERROR_STOP=1", "-U", "dw_test", "-d", "dw_smoke", "-c", query],
        check=True, capture_output=True, text=True, encoding="utf-8").stdout
    rows = []
    for line in out.splitlines():
        rows.append([None if c == "" else c for c in line.split("|")])
    return rows


def num(v):
    return None if v is None else float(v)


def mdx(cube, text):
    """Execute MDX; returns a list of [row header names..., data cell values...]."""
    body = {
        "name": "smoke", "queryType": "MDX", "type": "MDX", "mdx": text,
        "cube": {"uniqueName": f"[uatf-dw].[UATF_DW].[UATF_DW].[{cube}]", "name": cube,
                 "connection": "uatf-dw", "catalog": "UATF_DW", "schema": "UATF_DW"},
    }
    req = urllib.request.Request(
        BASE + "/query/execute", data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json; charset=utf-8", "Authorization": AUTH})
    with urllib.request.urlopen(req, timeout=180) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    if isinstance(data, dict) and data.get("error"):
        raise RuntimeError(f"MDX error: {data['error']}\n{text}")
    rows = []
    for line in data["cellset"][1:]:
        out = []
        for cell in line:
            if cell["type"] == "ROW_HEADER":
                out.append(cell["value"])
            elif cell["type"] == "DATA_CELL":
                raw = cell["properties"].get("raw")
                v = cell["value"]
                out.append(float(raw) if raw not in (None, "") else (v if v not in ("", None) else None))
        rows.append(out)
    return rows


def by_row(rows):
    return {r[0]: r[1:] for r in rows}


R = "Rendimiento académico"
GP = "[Periodo].[Gestión y periodo]"


def main():
    # ---------------------------------------------------------------- (a) schema and four cubes
    cubes = json.loads(urllib.request.urlopen(urllib.request.Request(
        BASE + "/discover", headers={"Authorization": AUTH}), timeout=60).read().decode("utf-8"))
    names = sorted(c["name"] for c in cubes[0]["catalogs"][0]["schemas"][0]["cubes"])
    check("(a) schema loads and lists every cube", names, sorted(
        ["Admisión", "Matrícula", "Permanencia y deserción", "Rendimiento académico", "Rendimiento estudiantil"]))

    expect = {
        "Admisión": ("Postulaciones", "SELECT count(*) FROM dw.fact_admision"),
        "Matrícula": ("Estudiantes matriculados", "SELECT count(*) FROM dw.fact_retencion_desercion"),
        "Permanencia y deserción": ("Estudiantes en el periodo", "SELECT count(*) FROM dw.fact_retencion_desercion"),
        R: ("Inscripciones en materias", "SELECT count(*) FROM dw.mv_fact_cursado_olap"),
    }
    for cube, (measure, q) in expect.items():
        got = mdx(cube, f"SELECT {{[Measures].[{measure}]}} ON COLUMNS FROM [{cube}]")
        got_total = got[0][0] if got else None
        check(f"(a) {cube}: [{measure}] total", got_total, num(sql(q)[0][0]))
        got_t = mdx(cube, f"SELECT {{[Measures].[{measure}]}} ON COLUMNS, {GP}.[Gestión].Members ON ROWS FROM [{cube}]")
        check(f"(a) {cube}: gestión members answer on the shared TIME dimension",
              [r[0] for r in got_t], ["2023", "2024", "2025"])
    got = mdx("Rendimiento estudiantil", "SELECT {[Measures].[Estudiantes programados]} ON COLUMNS FROM [Rendimiento estudiantil]")
    check("(a) Rendimiento estudiantil answers a basic query (empty fixture: no rows loaded)", len(got), 1)

    # Crecimiento de postulaciones (Admisión, ParallelPeriod, k >= 5 guard) still works on the TIME dimension.
    adm = by_row(mdx("Admisión", f"SELECT {{[Measures].[Postulaciones],[Measures].[Crecimiento de postulaciones]}} ON COLUMNS, {GP}.[Gestión].Members ON ROWS FROM [Admisión]"))
    sq = {int(r[0]): int(r[1]) for r in sql("SELECT id_gestion_origen, count(*) FROM dw.fact_admision GROUP BY 1")}
    exp25 = (sq[2025] - sq[2024]) / sq[2024] if sq.get(2024, 0) >= 5 else None
    check("(a) Admisión 'Crecimiento de postulaciones' 2025 vs gestión 2024", [adm["2025"][1]], [exp25])

    # ---------------------------------------------------------------- (b) Materia
    mat_rows = sql("SELECT materia_etiqueta FROM dw.vw_dim_materia_olap")
    for hier, level in (("Nivel y materia", "Materia"), ("Nivel y materia", "Nivel"), ("Sigla", "Sigla"),
                        ("Facultad, carrera y ciclo", "Facultad"), ("Facultad, carrera y ciclo", "Carrera que dicta"),
                        ("Facultad, carrera y ciclo", "Ciclo"), ("Facultad, carrera y ciclo", "Materia")):
        rows = mdx(R, f"SELECT {{[Measures].[Inscripciones en materias]}} ON COLUMNS, [Materia].[{hier}].[{level}].Members ON ROWS FROM [{R}]")
        bad = [r[0] for r in rows if r[0] is None or str(r[0]).lower() in ("#null", "null", "")]
        check(f"(b) Materia [{hier}].[{level}] has no null members ({len(rows)} members)", bad, [])
    rows = mdx(R, f"SELECT {{[Measures].[Inscripciones en materias]}} ON COLUMNS, [Materia].[Nivel y materia].[Materia].Members ON ROWS FROM [{R}]")
    check("(b) [Materia].[Nivel y materia].[Materia] members = vw_dim_materia_olap rows (frontend path kept)",
          sorted(r[0] for r in rows), sorted(r[0] for r in mat_rows))
    lv = {r[0]: r[1] for r in mdx(R, f"SELECT {{[Measures].[Inscripciones en materias]}} ON COLUMNS, [Materia].[Nivel y materia].[Nivel].Members ON ROWS FROM [{R}]")}
    check("(b) Nivel labels for technical/null members", sorted(lv),
          sorted({r[0] for r in sql("SELECT coalesce(nivel_academico::text,'Sin nivel') FROM dw.vw_dim_materia_olap")}))

    # Drill Facultad > Carrera que dicta > Ciclo > Materia
    F = "[Materia].[Facultad, carrera y ciclo]"
    tree = mdx(R, (
        "WITH MEMBER [Measures].[F] AS Ancestor(" + F + ".CurrentMember, " + F + ".[Facultad]).Name "
        "MEMBER [Measures].[C] AS Ancestor(" + F + ".CurrentMember, " + F + ".[Carrera que dicta]).Name "
        "MEMBER [Measures].[Y] AS Ancestor(" + F + ".CurrentMember, " + F + ".[Ciclo]).Name "
        "SELECT {[Measures].[F],[Measures].[C],[Measures].[Y]} ON COLUMNS, " + F + ".[Materia].Members ON ROWS "
        f"FROM [{R}]"))
    got_tree = sorted((r[1], r[2], r[3], r[0]) for r in tree)
    exp_tree = sorted((r[0], r[1], r[2], r[3]) for r in sql(
        "SELECT facultad, carrera, coalesce(ciclo::text,'Sin ciclo'), materia_etiqueta FROM dw.vw_dim_materia_olap"))
    check("(b) drill Facultad > Carrera que dicta > Ciclo > Materia equals SQL (owner program)", got_tree, exp_tree)
    for level, q in (("Facultad", "SELECT count(DISTINCT facultad_codigo) FROM dw.vw_dim_materia_olap"),
                     ("Carrera que dicta", "SELECT count(DISTINCT (facultad_codigo, carrera_codigo)) FROM dw.vw_dim_materia_olap"),
                     ("Ciclo", "SELECT count(DISTINCT (facultad_codigo, carrera_codigo, coalesce(ciclo,-1))) FROM dw.vw_dim_materia_olap")):
        got = mdx(R, f"SELECT {{[Measures].[Inscripciones en materias]}} ON COLUMNS, {F}.[{level}].Members ON ROWS FROM [{R}]")
        check(f"(b) {level} members are unique under their parent (count)", len(got), int(sql(q)[0][0]))
    owner = by_row(mdx(R, f"SELECT {{[Measures].[Inscripciones en materias],[Measures].[Materias reprobadas]}} ON COLUMNS, {F}.[Facultad].Members ON ROWS FROM [{R}]"))
    exp = {r[0]: [num(r[1]), num(r[2])] for r in sql(
        "SELECT m.facultad, count(*), sum(f.conteo_reprobado) FROM dw.mv_fact_cursado_olap f "
        "JOIN dw.vw_dim_materia_olap m USING (materia_sk) GROUP BY 1")}
    check("(b) Inscripciones/reprobadas by owner Facultad equal SQL",
          {k: v for k, v in owner.items() if v[0] is not None}, exp)

    # ---------------------------------------------------------------- (c) chronological Periodo
    per = mdx(R, (
        "WITH MEMBER [Measures].[K] AS Ancestor(" + GP + ".CurrentMember, " + GP + ".[Gestión]).Name || '-' || " + GP + ".CurrentMember.Name "
        f"SELECT {{[Measures].[K]}} ON COLUMNS, {GP}.[Periodo].Members ON ROWS FROM [{R}]"))
    exp = [r[0] for r in sql("SELECT gestion || '-Periodo ' || periodo FROM dw.vw_dim_periodo_olap ORDER BY periodo_orden")]
    check("(c) Periodo members come out in chronological order (sk order is reversed)", [r[1] for r in per], exp)
    sks = [r[0] for r in sql("SELECT periodo_academico_sk FROM dw.vw_dim_periodo_olap ORDER BY periodo_orden")]
    check("(c) fixture sanity: surrogate keys are NOT in chronological order", sks != sorted(sks), True)
    ges = mdx(R, f"SELECT {{[Measures].[Inscripciones en materias]}} ON COLUMNS, {GP}.[Gestión].Members ON ROWS FROM [{R}]")
    check("(c) Gestión members ascending", [r[0] for r in ges], ["2023", "2024", "2025"])

    # ---------------------------------------------------------------- (d) ParallelPeriod
    cm = mdx(R, (
        f"SELECT {{[Measures].[Materias reprobadas],[Measures].[Reprobadas mismo periodo gestión anterior],"
        "[Measures].[Variación de reprobadas],[Measures].[Tasa de reprobación],"
        f"[Measures].[Variación de tasa de reprobación (puntos)]}} ON COLUMNS, {GP}.[Gestión].Members ON ROWS FROM [{R}]"))
    agg = {int(r[0]): (int(r[1]), int(r[2])) for r in sql(
        "SELECT p.gestion, sum(f.conteo_reprobado), sum(f.conteo_aprobado) FROM dw.mv_fact_cursado_olap f "
        "JOIN dw.vw_dim_periodo_olap p USING (periodo_academico_sk) GROUP BY 1")}
    exp = []
    for g in (2023, 2024, 2025):
        rep, apr = agg[g]
        prev = agg.get(g - 1)
        rate = rep / (rep + apr)
        exp.append([str(g), float(rep), float(prev[0]) if prev else None, float(rep - prev[0]) if prev else None,
                    rate, (rate - prev[0] / (prev[0] + prev[1])) * 100 if prev else None])
    check_close("(d) gestión: reprobadas, ParallelPeriod previous, variation and rate variation (points) vs SQL", cm, exp)

    # Below Gestión: same position in the previous gestión (documented regime mixing).
    pp = mdx(R, (
        "WITH MEMBER [Measures].[K] AS Ancestor(" + GP + ".CurrentMember, " + GP + ".[Gestión]).Name || '-' || " + GP + ".CurrentMember.Name "
        f"SELECT {{[Measures].[K],[Measures].[Materias reprobadas],[Measures].[Reprobadas mismo periodo gestión anterior]}} ON COLUMNS, {GP}.[Periodo].Members ON ROWS FROM [{R}]"))
    pj = {(int(r[0]), int(r[1])): int(r[2]) for r in sql(
        "SELECT p.gestion, p.periodo, sum(f.conteo_reprobado) FROM dw.mv_fact_cursado_olap f "
        "JOIN dw.vw_dim_periodo_olap p USING (periodo_academico_sk) GROUP BY 1, 2")}
    exp = []
    for r in pp:
        g, p = r[1].split("-Periodo ")
        g, p = int(g), int(p)
        exp.append([r[1], float(pj[(g, p)]), float(pj[(g - 1, p)]) if (g - 1, p) in pj else None])
    check_close("(d) periodo level: ParallelPeriod = same periodo of gestión-1 (empty when it does not exist)",
                [[r[1], r[2], r[3]] for r in pp], exp)
    allm = mdx(R, f"SELECT {{[Measures].[Reprobadas mismo periodo gestión anterior],[Measures].[Variación de reprobadas],[Measures].[Variación de tasa de reprobación (puntos)]}} ON COLUMNS FROM [{R}]")
    check("(d) all-level (no gestión) comparison is empty", allm[0], [None, None, None])

    # k>=5 on the previous gestión: the BFF only masks the current cell, so the three comparison
    # members must be empty when the parallel cell has fewer than 5 students (or is empty).
    kq = mdx(R, (
        "SELECT {[Measures].[Materias reprobadas],[Measures].[Conteo de privacidad],"
        "[Measures].[Reprobadas mismo periodo gestión anterior],[Measures].[Variación de reprobadas],"
        "[Measures].[Variación de tasa de reprobación (puntos)]} ON COLUMNS, "
        f"CrossJoin([Docente].[Docente].[Docente].Members, {GP}.[Gestión].Members) ON ROWS FROM [{R}]"))
    cell = {}
    for r in sql(
            "SELECT d.docente, p.gestion, count(DISTINCT f.estudiante_sk), sum(f.conteo_reprobado), "
            "sum(f.conteo_aprobado) FROM dw.mv_fact_cursado_olap f "
            "JOIN dw.vw_dim_docente_olap d USING (docente_sk) "
            "JOIN dw.vw_dim_periodo_olap p USING (periodo_academico_sk) GROUP BY 1, 2"):
        cell[(r[0], int(r[1]))] = (int(r[2]), int(r[3]), int(r[4]))
    got, exp, small_prev = [], [], 0
    for r in kq:
        if r[2] is None:
            continue  # empty cell: no facts for this docente and gestión
        key = (r[0], int(r[1]))
        cur = cell[key]
        prev = cell.get((key[0], key[1] - 1))
        ok = prev is not None and prev[0] >= 5
        small_prev += int(prev is not None and prev[0] < 5 and cur[0] >= 5)
        rate = lambda c: c[1] / (c[1] + c[2]) if c[1] + c[2] else None
        pts = None
        if ok and rate(cur) is not None and rate(prev) is not None:
            pts = (rate(cur) - rate(prev)) * 100
        got.append([f"{key[0]}|{key[1]}", r[4], r[5], r[6]])
        exp.append([f"{key[0]}|{key[1]}", float(prev[1]) if ok else None,
                    float(cur[1] - prev[1]) if ok else None, pts])
    check("(d) fixture has a cell with previous < 5 students and current >= 5", small_prev >= 1, True)
    check_close("(d) k>=5: reprobadas anterior / variación / variación de tasa are empty when the previous cell has < 5 students",
                sorted(got), sorted(exp))

    # ---------------------------------------------------------------- (e) Docente and Grupo totals
    doc = mdx(R, (
        "SELECT {[Measures].[Inscripciones en materias],[Measures].[Materias reprobadas],[Measures].[Conteo de privacidad]} ON COLUMNS, "
        f"[Docente].[Docente].[Docente].Members ON ROWS FROM [{R}]"))
    got = sorted([r[0]] + [num(x) for x in r[1:]] for r in doc if r[1] is not None)
    exp = sorted([r[0], num(r[1]), num(r[2]), num(r[3])] for r in sql(
        "SELECT d.docente, count(*), sum(f.conteo_reprobado), count(DISTINCT f.estudiante_sk) FROM dw.mv_fact_cursado_olap f "
        "JOIN dw.vw_dim_docente_olap d USING (docente_sk) GROUP BY 1"))
    check("(e) totals by Docente = SQL GROUP BY docente_sk (inscripciones, reprobadas, conteo de privacidad)", got, exp)
    props = mdx(R, (
        "WITH MEMBER [Measures].[Ded] AS [Docente].[Docente].CurrentMember.Properties(\"Dedicación\") "
        "MEMBER [Measures].[Tit] AS [Docente].[Docente].CurrentMember.Properties(\"Título\") "
        f"SELECT {{[Measures].[Ded],[Measures].[Tit]}} ON COLUMNS, [Docente].[Docente].[Docente].Members ON ROWS FROM [{R}]"))
    exp = sorted([r[0], r[1], r[2]] for r in sql("SELECT docente, dedicacion, abre_titulo FROM dw.vw_dim_docente_olap WHERE docente_sk > 0"))
    got = sorted([r[0], r[1], r[2]] for r in props if r[0] in {e[0] for e in exp})
    check("(e) Docente member properties Dedicación and Título", got, exp)

    grp = mdx(R, f"SELECT {{[Measures].[Inscripciones en materias],[Measures].[Materias reprobadas]}} ON COLUMNS, [Grupo].[Grupo].[Grupo].Members ON ROWS FROM [{R}]")
    got = sorted([r[0], num(r[1]), num(r[2])] for r in grp if r[1] is not None)
    exp = sorted([r[0], num(r[1]), num(r[2])] for r in sql(
        "SELECT coalesce(grupo_degenerado::text, 'Sin grupo'), count(*), sum(conteo_reprobado) "
        "FROM dw.mv_fact_cursado_olap GROUP BY 1"))
    check("(e) totals by Grupo = SQL GROUP BY grupo_degenerado (NULL labelled 'Sin grupo')", got, exp)
    tot = mdx(R, f"SELECT {{[Measures].[Inscripciones en materias]}} ON COLUMNS FROM [{R}]")[0][0]
    check("(e) sum over Docente = sum over Grupo = fact total",
          [sum(r[1] for r in doc if r[1] is not None), sum(r[1] for r in grp if r[1] is not None)], [tot, tot])

    # ---------------------------------------------------------------- (f) Oferta académica and new measures
    of = mdx(R, (
        "SELECT {[Measures].[Inscripciones en materias],[Measures].[Materias reprobadas],[Measures].[Estudiantes reprobados],"
        "[Measures].[Nota promedio de reprobados]} ON COLUMNS, "
        "[Oferta académica].[Facultad y carrera que dicta].[Carrera que dicta].Members ON ROWS "
        f"FROM [{R}]"))
    got = sorted([r[0]] + [num(x) for x in r[1:]] for r in of if r[1] is not None)
    exp = sorted([r[0], num(r[1]), num(r[2]), num(r[3]), num(r[4])] for r in sql(
        "SELECT p.carrera, count(*), sum(f.conteo_reprobado), count(DISTINCT f.estudiante_reprobado_sk), avg(f.nota_reprobado) "
        "FROM dw.vw_fact_cursado_olap f JOIN (SELECT DISTINCT ON (programa_sk) * FROM dw.vw_dim_programa_olap) p "
        "ON p.programa_sk = f.programa_oferta_sk GROUP BY 1"))
    exp = sorted(exp, key=lambda r: r[0])
    # Technical programa_oferta_sk = -1 collapses with 'Sin carrera'; the distinct-count/avg merge is done by SQL grouping on the label.
    check_close("(f) Oferta académica by Carrera que dicta (inscripciones, reprobadas, est. reprobados, nota prom.) = SQL",
                sorted(got, key=lambda r: r[0]), exp)
    fa = by_row(mdx(R, (
        "SELECT {[Measures].[Inscripciones en materias]} ON COLUMNS, "
        f"[Oferta académica].[Facultad y carrera que dicta].[Facultad].Members ON ROWS FROM [{R}]")))
    exp = {r[0]: [num(r[1])] for r in sql(
        "SELECT p.facultad, count(*) FROM dw.vw_fact_cursado_olap f JOIN (SELECT DISTINCT ON (programa_sk) * FROM dw.vw_dim_programa_olap) p "
        "ON p.programa_sk = f.programa_oferta_sk GROUP BY 1")}
    check("(f) Oferta académica by Facultad = SQL", {k: v for k, v in fa.items() if v[0] is not None}, exp)
    ow = mdx(R, f"SELECT {{[Measures].[Estudiantes reprobados],[Measures].[Nota promedio de reprobados],[Measures].[Estudiantes]}} ON COLUMNS FROM [{R}]")[0]
    exp = sql("SELECT count(DISTINCT estudiante_reprobado_sk), avg(nota_reprobado), count(DISTINCT estudiante_sk) FROM dw.vw_fact_cursado_olap")[0]
    check_close("(f) total Estudiantes reprobados / Nota promedio de reprobados / Estudiantes = SQL",
                [["all"] + ow], [["all"] + [num(x) for x in exp]])
    sc = by_row(mdx(R, (
        "SELECT {[Measures].[Inscripciones en materias]} ON COLUMNS, "
        f"[Ámbito de facultad].[Facultad].[Facultad].Members ON ROWS FROM [{R}]")))
    exp = {r[0]: [num(r[1])] for r in sql(
        "SELECT p.facultad, count(*) FROM dw.vw_fact_cursado_olap f JOIN dw.vw_dim_programa_olap p USING (programa_sk) GROUP BY 1")}
    check("(f) Ámbito de facultad still applies to the student's program (unchanged)",
          {k: v for k, v in sc.items() if v[0] is not None}, exp)

    # ---------------------------------------------------------------- (g) Paralelos (OLAP-107)
    # Distinct count over materia|periodo|grupo: "Grupo 1" of two materias is two paralelos, and a
    # group without a name is not a paralelo (a cell with facts and only unnamed groups shows 0).
    M_ = "[Materia].[Facultad, carrera y ciclo].[Materia]"
    par_total = mdx(R, f"SELECT {{[Measures].[Paralelos]}} ON COLUMNS FROM [{R}]")[0][0]
    exp_total = num(sql("SELECT count(DISTINCT (materia_sk, periodo_academico_sk, grupo_degenerado)) "
                        "FROM dw.vw_fact_cursado_olap WHERE grupo_degenerado IS NOT NULL")[0][0])
    check("(g) Paralelos total = distinct (materia, periodo, grupo) with a group", par_total, exp_total)
    by_name = num(sql("SELECT count(DISTINCT grupo_degenerado) FROM dw.vw_fact_cursado_olap")[0][0])
    check("(g) fixture sanity: counting group NAMES alone would collapse paralelos", by_name < exp_total, True)
    check("(g) Paralelos is not the distinct group names", par_total != by_name, True)

    dm = mdx(R, (
        "SELECT {[Measures].[Paralelos],[Measures].[Inscripciones en materias]} ON COLUMNS, "
        f"NON EMPTY CrossJoin([Docente].[Docente].[Docente].Members, {M_}.Members) ON ROWS FROM [{R}]"))
    got = sorted([f"{r[0]}|{r[1]}", num(r[2]), num(r[3])] for r in dm)
    exp = sorted([f"{r[0]}|{r[1]}", num(r[2]), num(r[3])] for r in sql(
        "SELECT d.docente, m.materia_etiqueta, "
        "count(DISTINCT (f.periodo_academico_sk, f.grupo_degenerado)) FILTER (WHERE f.grupo_degenerado IS NOT NULL), count(*) "
        "FROM dw.mv_fact_cursado_olap f JOIN dw.vw_dim_docente_olap d USING (docente_sk) "
        "JOIN dw.vw_dim_materia_olap m USING (materia_sk) GROUP BY 1, 2"))
    check_close("(g) Paralelos per Docente x Materia = its distinct (periodo, grupo) in SQL", got, exp)

    pm = by_row(mdx(R, f"SELECT {{[Measures].[Paralelos]}} ON COLUMNS, {M_}.Members ON ROWS FROM [{R}]"))
    pm = {k: v[0] for k, v in pm.items() if v[0] is not None}
    check("(g) Paralelos adds up across Materia (a paralelo belongs to one materia): sum = total",
          sum(pm.values()), par_total)
    pp_ = mdx(R, f"SELECT {{[Measures].[Paralelos]}} ON COLUMNS, {GP}.[Periodo].Members ON ROWS FROM [{R}]")
    check("(g) Paralelos adds up across Periodo: sum = total", sum(r[1] for r in pp_ if r[1] is not None), par_total)
    check("(g) Paralelos per Materia = SQL", sorted(pm.items()), sorted((r[0], num(r[1])) for r in sql(
        "SELECT m.materia_etiqueta, count(DISTINCT (f.periodo_academico_sk, f.grupo_degenerado)) "
        "FILTER (WHERE f.grupo_degenerado IS NOT NULL) "
        "FROM dw.mv_fact_cursado_olap f JOIN dw.vw_dim_materia_olap m USING (materia_sk) GROUP BY 1")))

    # Slicing by gestión keeps the count exact (the time bar of the guided report and the preset).
    g24 = mdx(R, (f"SELECT {{[Measures].[Paralelos]}} ON COLUMNS, {M_}.Members ON ROWS FROM [{R}] "
                  f"WHERE ({GP}.[Gestión].[2024])"))
    check("(g) Paralelos per Materia sliced by gestión 2024 = SQL",
          sorted((r[0], r[1]) for r in g24 if r[1] is not None), sorted((r[0], num(r[1])) for r in sql(
              "SELECT m.materia_etiqueta, count(DISTINCT (f.periodo_academico_sk, f.grupo_degenerado)) "
              "FILTER (WHERE f.grupo_degenerado IS NOT NULL) "
              "FROM dw.mv_fact_cursado_olap f JOIN dw.vw_dim_materia_olap m USING (materia_sk) "
              "JOIN dw.vw_dim_periodo_olap p USING (periodo_academico_sk) WHERE p.gestion = 2024 GROUP BY 1")))

    # Privacy pairing: every Paralelos cell comes with its Conteo de privacidad in the same row, so the
    # BFF can mask it. The fixture has a Docente x gestión cell below k with a non-empty Paralelos.
    pv = mdx(R, (
        "SELECT {[Measures].[Paralelos],[Measures].[Conteo de privacidad]} ON COLUMNS, "
        f"NON EMPTY CrossJoin([Docente].[Docente].[Docente].Members, {GP}.[Gestión].Members) ON ROWS FROM [{R}]"))
    check("(g) every non-empty Paralelos cell is paired with a Conteo de privacidad",
          [r for r in pv if r[3] is None], [])
    check("(g) fixture has a Paralelos cell with fewer than 5 students (BFF masks it) and one with 5 or more",
          [any(r[3] < 5 for r in pv), any(r[3] >= 5 for r in pv)], [True, True])

    print(f"\n{checks - len(failures)}/{checks} checks passed")
    if failures:
        print("FAILED: " + "; ".join(failures))
        sys.exit(1)


if __name__ == "__main__":
    main()
