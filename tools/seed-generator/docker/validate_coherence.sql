-- Validación de COHERENCIA del seed OLTP sintético (complementa validate_seed.sql).
-- Uso: psql -v ON_ERROR_STOP=1 [-v start_year=2005 -v end_year=2026 -v group_capacity=50
--        -v max_groups_per_teacher=8 -v scenario=decline-growth] -f validate_coherence.sql
-- Salida solo agregada (sin filas individuales). Falla (RAISE EXCEPTION, mensajes
-- en español) si cualquier verificación obligatoria no se cumple; los avisos
-- (WARN) no hacen fallar la validación.

\if :{?start_year} \else \set start_year 2005 \endif
\if :{?end_year} \else \set end_year 2026 \endif
\if :{?group_capacity} \else \set group_capacity 50 \endif
\if :{?max_groups_per_teacher} \else \set max_groups_per_teacher 8 \endif
\if :{?scenario} \else \set scenario decline-growth \endif

\echo '== Coherencia: preparando vistas temporales'

CREATE TEMP TABLE coh_params AS
SELECT :start_year::int AS y0, :end_year::int AS y1,
       :group_capacity::int AS capacity, :max_groups_per_teacher::int AS max_groups,
       (SELECT max(nro_max_arrastres) FROM academico.alm_programas) AS max_arrastres;

CREATE TEMP TABLE coh_results (
  seq serial, metric text NOT NULL, value text NOT NULL, status text NOT NULL,  -- OK | FAIL | WARN | INFO
  at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION pg_temp.chk(p_metric text, p_value text, p_ok boolean, p_severity text DEFAULT 'FAIL')
RETURNS void LANGUAGE sql AS $f$
  INSERT INTO coh_results (metric, value, status)
  VALUES (p_metric, coalesce(p_value, '(sin datos)'), CASE WHEN coalesce(p_ok, false) THEN 'OK' ELSE p_severity END);
$f$;

CREATE FUNCTION pg_temp.info(p_metric text, p_value text)
RETURNS void LANGUAGE sql AS $f$
  INSERT INTO coh_results (metric, value, status) VALUES (p_metric, p_value, 'INFO');
$f$;

-- Cursados con el programa dueño de la materia y el programa del alumno.
CREATE TEMP TABLE coh_notas AS
SELECT n.id_alumno, n.id_materia, n.grupo, n.id_gestion, n.id_periodo,
       greatest(n.nota, n.nota_2da, n.nota_ex_mesa) AS nota_final,
       n.estado AS estado_acta,
       m.id_programa AS id_programa_materia, a.id_programa AS id_programa_alumno
FROM academico.notas_planilla n
JOIN academico.pln_materias m ON m.id_materia = n.id_materia
JOIN academico.alumnos a ON a.id_alumno = n.id_alumno;
ANALYZE coh_notas;

CREATE TEMP TABLE coh_grupos AS
SELECT id_materia, grupo, id_gestion, id_periodo, count(*) AS inscritos
FROM coh_notas GROUP BY 1, 2, 3, 4;
ANALYZE coh_grupos;

DO $$
DECLARE
  p coh_params%ROWTYPE;
  v bigint; v2 bigint; v3 bigint; v3_num numeric; v4_num numeric;
  r numeric; r2 numeric;
  total_notas bigint;
  strict_dist text;
BEGIN
  IF current_database() <> 'jachasun_test' THEN
    RAISE EXCEPTION 'Validación solo permitida en jachasun_test (actual: %)', current_database();
  END IF;
  SELECT * INTO p FROM coh_params;
  SELECT count(*) INTO total_notas FROM coh_notas;
  PERFORM pg_temp.chk('notas_planilla: filas', total_notas::text, total_notas > 0);

  -- 1. Rango de años exacto ---------------------------------------------------
  PERFORM pg_temp.chk('años notas_planilla (min-max)',
    (SELECT min(id_gestion) || '-' || max(id_gestion) FROM coh_notas),
    (SELECT min(id_gestion) = p.y0 AND max(id_gestion) = p.y1 FROM coh_notas));
  PERFORM pg_temp.chk('años postulantes (min-max)',
    (SELECT min(id_gestion) || '-' || max(id_gestion) FROM public.postulantes),
    -- Incluye el stock inicial (ingresos previos a y0, hasta 10 años); el último año debe ser y1.
    (SELECT min(id_gestion) BETWEEN p.y0 - 10 AND p.y0 AND max(id_gestion) = p.y1 FROM public.postulantes));
  PERFORM pg_temp.chk('años dct_asignaciones (min-max)',
    (SELECT min(id_gestion) || '-' || max(id_gestion) FROM academico.dct_asignaciones),
    (SELECT min(id_gestion) = p.y0 AND max(id_gestion) = p.y1 FROM academico.dct_asignaciones));
  PERFORM pg_temp.chk('gestiones distintas en notas/postulantes/dct',
    (SELECT count(DISTINCT id_gestion) FROM coh_notas) || '/' ||
    (SELECT count(DISTINCT id_gestion) FROM public.postulantes) || '/' ||
    (SELECT count(DISTINCT id_gestion) FROM academico.dct_asignaciones),
    (SELECT count(DISTINCT id_gestion) FROM coh_notas) = p.y1 - p.y0 + 1
    AND (SELECT count(DISTINCT id_gestion) FROM public.postulantes) >= p.y1 - p.y0 + 1
    AND (SELECT count(DISTINCT id_gestion) FROM academico.dct_asignaciones) = p.y1 - p.y0 + 1);

  -- 2. Cobertura notas -> dct_asignaciones por (programa dueño, materia, grupo, gestión, periodo)
  SELECT coalesce(sum(g.inscritos), 0) INTO v
  FROM coh_grupos g
  JOIN academico.pln_materias m ON m.id_materia = g.id_materia
  WHERE NOT EXISTS (
    SELECT 1 FROM academico.dct_asignaciones d
    WHERE d.id_programa = m.id_programa AND d.id_materia = g.id_materia
      AND d.id_grupo = g.grupo AND d.id_gestion = g.id_gestion AND d.id_periodo = g.id_periodo);
  r := round(100.0 * (total_notas - v) / nullif(total_notas, 0), 3);
  -- La OLTP real cubre ~92 %; el generador deja ~2 % de grupos sin docente (sin fila dct).
  PERFORM pg_temp.chk('cobertura notas con dct del programa dueño (%, banda 95-99.9)', r::text || ' (' || v || ' sin dct)', r >= 95);
  PERFORM pg_temp.chk('cobertura notas con dct: no total (hay grupos sin docente)', r::text, r < 99.9, 'WARN');

  SELECT count(*) INTO v FROM academico.dct_asignaciones d
  WHERE NOT EXISTS (
    SELECT 1 FROM coh_grupos g
    WHERE g.id_materia = d.id_materia AND g.grupo = d.id_grupo
      AND g.id_gestion = d.id_gestion AND g.id_periodo = d.id_periodo);
  PERFORM pg_temp.chk('dct sin cursados (grupos vacíos)', v::text, v = 0);

  SELECT count(*) INTO v FROM academico.dct_asignaciones d
  JOIN academico.pln_materias m ON m.id_materia = d.id_materia
  WHERE m.id_programa <> d.id_programa;
  PERFORM pg_temp.chk('dct con programa distinto al dueño de la materia', v::text, v = 0);

  SELECT count(*) INTO v FROM academico.dct_asignaciones d
  JOIN academico.alm_programas pr ON pr.id_programa = d.id_programa
  WHERE pr.tipo = 'A' AND d.id_periodo NOT IN (1, 3);
  PERFORM pg_temp.chk('dct de programas anuales fuera de los periodos 1 y 3 (verano)', v::text, v = 0);

  SELECT count(*) INTO v FROM academico.dct_asignaciones d
  JOIN academico.alm_programas pr ON pr.id_programa = d.id_programa
  WHERE pr.tipo = 'S' AND d.id_periodo NOT IN (1, 2, 3);
  PERFORM pg_temp.chk('dct de programas semestrales fuera de periodos 1-3', v::text, v = 0);

  SELECT count(*) INTO v FROM coh_notas c
  JOIN academico.alm_programas pr ON pr.id_programa = c.id_programa_materia
  WHERE (pr.tipo = 'A' AND c.id_periodo NOT IN (1, 3)) OR (pr.tipo = 'S' AND c.id_periodo NOT IN (1, 2, 3));
  PERFORM pg_temp.chk('notas con periodo incompatible con el régimen de la materia', v::text, v = 0);

  -- 3. Grupos --------------------------------------------------------------------
  SELECT count(DISTINCT grupo), max(grupo) INTO v, v2 FROM coh_notas;
  PERFORM pg_temp.chk('grupos distintos / máximo en notas', v || ' / ' || v2, v > 1);

  SELECT round(100.0 * count(*) FILTER (WHERE n > 1) / nullif(count(*), 0), 1) INTO r
  FROM (SELECT count(*) AS n FROM coh_grupos GROUP BY id_materia, id_gestion, id_periodo) t;
  PERFORM pg_temp.chk('(materia, gestión, periodo) con más de un grupo (%, real 18.7; banda 15-25)', r::text, r BETWEEN 15 AND 25, 'WARN');

  SELECT count(*) INTO v FROM coh_grupos g
  JOIN academico.pln_materias m ON m.id_materia = g.id_materia
  JOIN academico.dct_asignaciones d ON d.id_programa = m.id_programa AND d.id_materia = g.id_materia
    AND d.id_grupo = g.grupo AND d.id_gestion = g.id_gestion AND d.id_periodo = g.id_periodo
  WHERE g.inscritos > d.cupo_max;
  SELECT max(inscritos) INTO v2 FROM coh_grupos;
  PERFORM pg_temp.chk('grupos sobre su cupo_max (máx inscritos ' || v2 || ')', v::text, v = 0);

  SELECT count(*) - count(DISTINCT (id_programa, id_materia, id_grupo, id_gestion, id_periodo)) INTO v
  FROM academico.dct_asignaciones;
  PERFORM pg_temp.chk('dct: duplicados de la clave (programa, materia, grupo, gestión, periodo)', v::text, v = 0);

  -- 4. Docentes ---------------------------------------------------------------------
  -- Como en la OLTP real, tipo_docente es siempre NULL y estado es 1 / 0 / NULL.
  SELECT count(*) FILTER (WHERE tipo_docente IS NOT NULL), count(*) FILTER (WHERE estado = 1), count(*) FILTER (WHERE estado = 0) INTO v, v2, v3 FROM academico.dct_asignaciones;
  PERFORM pg_temp.chk('dct con tipo_docente no nulo (real: 0)', v::text, v = 0);
  PERFORM pg_temp.info('dct estado = 1 / estado = 0', v2 || ' / ' || v3);

  SELECT count(*) INTO v FROM academico.dct_asignaciones WHERE id_docente = 0;
  PERFORM pg_temp.info('dct con id_docente = 0 (sin docente)', v::text);

  SELECT max(c) INTO v FROM (
    SELECT count(*) AS c FROM academico.dct_asignaciones WHERE id_docente <> 0
    GROUP BY id_docente, id_gestion, id_periodo) t;
  PERFORM pg_temp.chk('carga máxima de un docente (grupos/periodo; máx ' || p.max_groups || ')', v::text, v <= p.max_groups);

  SELECT count(*) INTO v FROM academico.dct_asignaciones d
  JOIN academico.docentes t ON t.id_docente = d.id_docente
  WHERE t.id_programa <> d.id_programa;
  PERFORM pg_temp.chk('dct con docente de otro programa', v::text, v = 0);

  PERFORM pg_temp.info('docentes / grupos dct',
    (SELECT count(*) FROM academico.docentes) || ' / ' || (SELECT count(*) FROM academico.dct_asignaciones));

  -- 5. Cursados en otra carrera ----------------------------------------------------------------
  SELECT count(*) INTO v FROM coh_notas WHERE id_programa_materia <> id_programa_alumno;
  r := round(100.0 * v / nullif(total_notas, 0), 3);
  PERFORM pg_temp.chk('cursados de otra carrera (%, rango 3-5)', r::text || ' (' || v || ' filas)', r BETWEEN 3 AND 5);

  SELECT count(*) INTO v FROM coh_notas c
  JOIN academico.alm_programas pa ON pa.id_programa = c.id_programa_alumno
  JOIN academico.alm_programas pm ON pm.id_programa = c.id_programa_materia
  WHERE c.id_programa_materia <> c.id_programa_alumno AND pa.id_facultad <> pm.id_facultad;
  PERFORM pg_temp.chk('cursados cruzados fuera de la facultad del alumno', v::text, v = 0);

  -- Cursados cruzados cuyo grupo no tiene dct del programa dueño (solo los ~2 % de grupos sin docente).
  SELECT count(*) INTO v2 FROM coh_notas WHERE id_programa_materia <> id_programa_alumno;
  SELECT coalesce(sum(g.inscritos), 0) INTO v
  FROM (SELECT DISTINCT c.id_materia, c.grupo, c.id_gestion, c.id_periodo
        FROM coh_notas c WHERE c.id_programa_materia <> c.id_programa_alumno) x
  JOIN coh_grupos g USING (id_materia, grupo, id_gestion, id_periodo)
  JOIN academico.pln_materias m ON m.id_materia = g.id_materia
  WHERE NOT EXISTS (
    SELECT 1 FROM academico.dct_asignaciones d
    WHERE d.id_programa = m.id_programa AND d.id_materia = g.id_materia
      AND d.id_grupo = g.grupo AND d.id_gestion = g.id_gestion AND d.id_periodo = g.id_periodo);
  PERFORM pg_temp.chk('grupos de cursados cruzados sin dct del programa dueño (inscritos; aviso sobre 15 % de los cruzados (real: ~8 % de las notas sin dct))', v::text || ' de ' || v2, v <= 0.15 * v2, 'WARN');

  -- 6. Arrastres ----------------------------------------------------------------------------------------
  -- nro_max_arrastres = materias arrastradas a la vez (no tope de intentos). Real: 1 intento 73 %, 2: 16 %, 3: 6 %, 4+: 6 %.
  SELECT max(c) INTO v FROM (SELECT count(*) AS c FROM coh_notas GROUP BY id_alumno, id_materia) t;
  PERFORM pg_temp.chk('intentos máximos por (alumno, materia) (tope 6)', v::text, v <= 6);
  SELECT string_agg(b || ': ' || pct || ' %', ' | ' ORDER BY b) INTO strict_dist FROM (
    SELECT b, round(100.0 * n / sum(n) OVER (), 1) AS pct FROM (
      SELECT least(c, 4)::text AS b, count(*) AS n
      FROM (SELECT count(*) AS c FROM coh_notas GROUP BY id_alumno, id_materia) t GROUP BY 1) d) e;
  PERFORM pg_temp.info('distribución de intentos (real 1: 73 | 2: 16 | 3: 6 | 4+: 6)', strict_dist);
  SELECT round(100.0 * (total_notas - count(*)) / nullif(total_notas, 0), 1) INTO r FROM (SELECT 1 FROM coh_notas GROUP BY id_alumno, id_materia) t;
  PERFORM pg_temp.chk('filas de recursado (% de cursados; real 30-37)', r::text, r BETWEEN 25 AND 42, 'WARN');

  -- 7. Postulantes <-> alumnos ---------------------------------------------------------------------------------
  SELECT count(*) INTO v FROM academico.alumnos a
  WHERE NOT EXISTS (SELECT 1 FROM public.postulantes q WHERE q.id_alumno = a.id_alumno);
  PERFORM pg_temp.chk('alumnos sin postulante con el mismo id_alumno', v::text, v = 0);

  SELECT count(*) INTO v FROM public.postulantes q
  WHERE q.estado = 'A' AND NOT EXISTS (SELECT 1 FROM academico.alumnos a WHERE a.id_alumno = q.id_alumno);
  PERFORM pg_temp.chk('postulantes admitidos sin alumno con el mismo id_alumno', v::text, v = 0);

  SELECT count(*) INTO v FROM public.postulantes q
  JOIN academico.alumnos a ON a.id_alumno = q.id_alumno
  JOIN public.uatf_datos d ON d.id_ra = a.id_ra
  WHERE q.id_ra <> a.id_ra OR q.id_programa <> a.id_programa
     OR q.nro_dip IS DISTINCT FROM d.nro_dip OR a.id_postulante IS DISTINCT FROM q.id_alumno;
  PERFORM pg_temp.chk('postulante y alumno de distinta persona (ra/programa/dip/id_postulante)', v::text, v = 0);

  SELECT count(*) INTO v FROM public.postulantes q
  JOIN (SELECT id_alumno, min(id_gestion) AS g FROM coh_notas GROUP BY id_alumno) f ON f.id_alumno = q.id_alumno
  WHERE q.id_gestion > f.g;
  PERFORM pg_temp.chk('alumnos con cursado anterior a su gestión de admisión', v::text, v = 0);

  -- 8. Notas y rendimiento ----------------------------------------------------------------------------------------
  SELECT count(*) INTO v FROM academico.notas_planilla
  WHERE least(nota, nota_2da, nota_ex_mesa, pparcial, sparcial, tparcial, cparcial) < 0
     OR greatest(nota, nota_2da, nota_ex_mesa, pparcial, sparcial, tparcial, cparcial) > 100;
  PERFORM pg_temp.chk('notas fuera del rango 0-100', v::text, v = 0);

  SELECT count(*), min(pct), max(pct) INTO v, r, r2 FROM (
    SELECT id_programa_alumno, 100.0 * count(*) FILTER (WHERE nota_final >= 51) / nullif(count(*) FILTER (WHERE nota_final > 0), 0) AS pct
    FROM coh_notas GROUP BY 1 HAVING count(*) >= 500) t;
  SELECT count(*) INTO v2 FROM (
    SELECT 100.0 * count(*) FILTER (WHERE nota_final >= 51) / nullif(count(*) FILTER (WHERE nota_final > 0), 0) AS pct
    FROM coh_notas GROUP BY id_programa_alumno HAVING count(*) >= 500) t WHERE pct < 30 OR pct > 90;
  PERFORM pg_temp.chk('aprobación por carrera (% sobre cursados con nota; carreras evaluadas ' || v || ', mín ' || round(r, 1) || ', máx ' || round(r2, 1) || '; fuera de 30-90; real p10 41, p90 75', v2::text, v2 = 0);

  -- Deserción del primer año (aviso): admitidos sin cursado en la gestión siguiente y no titulados.
  SELECT count(*), count(*) FILTER (WHERE f.id_alumno IS NULL) INTO v, v2
  FROM public.postulantes q
  LEFT JOIN (SELECT DISTINCT id_alumno, id_gestion FROM coh_notas) f
    ON f.id_alumno = q.id_alumno AND f.id_gestion = q.id_gestion + 1
  WHERE q.estado = 'A' AND q.id_gestion BETWEEN p.y0 AND p.y1 - 1;
  r := round(100.0 * v2 / nullif(v, 0), 1);
  PERFORM pg_temp.chk('deserción primer año (% de admitidos sin cursado al año siguiente; real 30-40 con 1 sola gestión, banda 25-40, solo aviso)', r::text, r BETWEEN 25 AND 40, 'WARN');

  -- Rendimiento global (real ~51 %, 47-57 % por gestión) y notas en cero (real ~20 %).
  SELECT round(100.0 * count(*) FILTER (WHERE nota_final >= 51) / nullif(count(*), 0), 1),
         round(100.0 * count(*) FILTER (WHERE nota_final = 0) / nullif(count(*), 0), 1) INTO r, r2 FROM coh_notas;
    PERFORM pg_temp.chk('aprobación global (GREATEST(nota, nota_2da, nota_ex_mesa) >= 51; banda 45-52)', r::text, r BETWEEN 45 AND 52, 'WARN');
  PERFORM pg_temp.chk('notas con nota final 0 (%; real ~20, banda 15-25)', r2::text, r2 BETWEEN 15 AND 25, 'WARN');

  -- Histograma de nota (real: 0:20 1-10:5.7 11-20:5.8 21-30:6.7 31-40:10.7 41-50:9.0 51-60:25.8 61-70:9.9 71-80:4.4 81-90:1.5 91-100:0.3).
  WITH h AS (
    SELECT CASE WHEN nota = 0 THEN 0 ELSE least(10, ceil(nota / 10.0))::int END AS b, count(*) AS n
    FROM academico.notas_planilla GROUP BY 1),
  ref(b, pct) AS (VALUES (0,20.0),(1,5.7),(2,5.8),(3,6.7),(4,10.7),(5,9.0),(6,25.8),(7,9.9),(8,4.4),(9,1.5),(10,0.3))
  SELECT round(sum(abs(coalesce(100.0 * h.n / (SELECT sum(n) FROM h), 0) - ref.pct)), 1) INTO r
  FROM ref LEFT JOIN h USING (b);
  PERFORM pg_temp.chk('histograma de notas: distancia L1 vs real (puntos %, banda <= 15)', r::text, r <= 15, 'WARN');

  -- Contraste entre carreras y materias (dificultad por carrera/materia): dispersión visible.
  SELECT percentile_cont(0.1) WITHIN GROUP (ORDER BY pct), percentile_cont(0.9) WITHIN GROUP (ORDER BY pct), min(pct), max(pct) INTO r, r2, v3_num, v4_num FROM (
    SELECT 100.0 * count(*) FILTER (WHERE nota_final >= 51) / count(*) AS pct FROM coh_notas GROUP BY id_programa_alumno HAVING count(*) >= 500) t;
  PERFORM pg_temp.chk('aprobación por carrera: p10 / p90 / mín / máx (objetivo 30-65 %; dispersión p90-p10 >= 10)',
    round(r, 1) || ' / ' || round(r2, 1) || ' / ' || round(v3_num, 1) || ' / ' || round(v4_num, 1), (r2 - r) >= 10);
  PERFORM pg_temp.chk('aprobación por carrera dentro de 25-70 % (mín / máx)', round(v3_num, 1) || ' / ' || round(v4_num, 1), v3_num >= 25 AND v4_num <= 70, 'WARN');
  SELECT percentile_cont(0.1) WITHIN GROUP (ORDER BY pct), percentile_cont(0.9) WITHIN GROUP (ORDER BY pct) INTO r, r2 FROM (
    SELECT 100.0 * count(*) FILTER (WHERE nota_final >= 51) / count(*) AS pct FROM coh_notas GROUP BY id_materia HAVING count(*) >= 300) t;
  PERFORM pg_temp.chk('aprobación por materia: p10 / p90 (dispersión p90-p10 >= 15)', round(r, 1) || ' / ' || round(r2, 1), (r2 - r) >= 15, 'WARN');

  -- Nombres de materias: sin el marcador genérico "NIVEL n ASIGNATURA m"; Tecnologías Emergentes en SIS.
  SELECT count(*) INTO v FROM academico.pln_materias WHERE materia ~ 'NIVEL [0-9]+ ASIGNATURA [0-9]+';
  PERFORM pg_temp.chk('materias con nombre genérico "NIVEL n ASIGNATURA m"', v::text, v = 0);
  SELECT count(*), coalesce(min(m.ciclo), 0) INTO v, v2 FROM academico.pln_materias m
  WHERE m.id_programa = 'SIS' AND upper(m.materia) LIKE 'TECNOLOG%EMERGENTES%';
  PERFORM pg_temp.chk('SIS tiene la materia TECNOLOGÍAS EMERGENTES (cantidad / ciclo; ciclo 8-10)', v || ' / ' || v2, v = 1 AND v2 BETWEEN 8 AND 10);
  SELECT count(*) INTO v FROM coh_notas c JOIN academico.pln_materias m ON m.id_materia = c.id_materia
  WHERE m.id_programa = 'SIS' AND upper(m.materia) LIKE 'TECNOLOG%EMERGENTES%';
  PERFORM pg_temp.chk('cursados de TECNOLOGÍAS EMERGENTES', v::text, v > 0);
  SELECT count(DISTINCT c.id_gestion) INTO v FROM coh_notas c JOIN academico.pln_materias m ON m.id_materia = c.id_materia
  WHERE m.id_programa = 'SIS' AND upper(m.materia) LIKE 'TECNOLOG%EMERGENTES%' AND c.id_gestion BETWEEN greatest(p.y0, 2007) AND p.y1;
  PERFORM pg_temp.chk('gestiones (desde 2007) con cursados de TECNOLOGÍAS EMERGENTES', v::text || ' de ' || (p.y1 - greatest(p.y0, 2007) + 1), v = p.y1 - greatest(p.y0, 2007) + 1, 'WARN');
  SELECT count(*) INTO v FROM (
    SELECT c.id_gestion, c.id_periodo FROM coh_notas c JOIN academico.pln_materias m ON m.id_materia = c.id_materia
    WHERE m.id_programa = 'SIS' AND upper(m.materia) LIKE 'TECNOLOG%EMERGENTES%' GROUP BY 1, 2 HAVING count(DISTINCT c.grupo) > 1) t;
  PERFORM pg_temp.chk('periodos de TECNOLOGÍAS EMERGENTES con más de un grupo', v::text, v > 0, 'WARN');
  SELECT round(100.0 * count(*) FILTER (WHERE nota_final < 51) / nullif(count(*), 0), 1) INTO r FROM coh_notas c JOIN academico.pln_materias m ON m.id_materia = c.id_materia
  WHERE m.id_programa = 'SIS' AND upper(m.materia) LIKE 'TECNOLOG%EMERGENTES%';
  PERFORM pg_temp.chk('TECNOLOGÍAS EMERGENTES: % reprobado (visible: >= 25)', coalesce(r::text, '0'), coalesce(r, 0) >= 25);

  -- estado: código observado en la OLTP real (~99 % A), sin relación con aprobación o abandono.
  SELECT round(100.0 * count(*) FILTER (WHERE estado = 'A') / count(*), 2) INTO r FROM academico.notas_planilla;
  PERFORM pg_temp.chk('notas_planilla.estado = A (%; real 98.4-98.5 en 2005-2022)', r::text, r BETWEEN 97 AND 100);
  SELECT count(*) INTO v FROM academico.notas_planilla WHERE estado = 'A' AND greatest(nota, nota_2da, nota_ex_mesa) < 51;
  PERFORM pg_temp.info('filas estado = A con nota final < 51 (esperado: muchas)', v::text);
  -- nota_ex_mesa: igual que la OLTP real 2005-2022 (100 % en 0; casi nunca > 0 y solo para quien no aprobó antes).
  SELECT round(100.0 * count(*) FILTER (WHERE nota_ex_mesa = 0) / count(*), 2), count(*) FILTER (WHERE nota_ex_mesa IS NULL) INTO r, v FROM academico.notas_planilla;
  PERFORM pg_temp.chk('nota_ex_mesa = 0 (%; real 100 en 2005-2022, banda >= 99)', r::text, r >= 99);
  PERFORM pg_temp.chk('nota_ex_mesa NULL (real 0 en 2005-2022)', v::text, v = 0);
  SELECT count(*) INTO v FROM academico.notas_planilla
  WHERE nota_ex_mesa > 0 AND (nota >= 51 OR nota_2da >= 51 OR nota < 31);
  PERFORM pg_temp.chk('nota_ex_mesa > 0 incoherente (con nota >= 51, 2.ª instancia aprobada o nota < 31)', v::text, v = 0);

  -- Verano (periodo 3): real ~5 % de filas semestrales y ~3 % de anuales; dct cubre esos grupos.
  SELECT round(100.0 * count(*) FILTER (WHERE c.id_periodo = 3 AND pr.tipo = 'S') / nullif(count(*) FILTER (WHERE pr.tipo = 'S'), 0), 1),
         round(100.0 * count(*) FILTER (WHERE c.id_periodo = 3 AND pr.tipo = 'A') / nullif(count(*) FILTER (WHERE pr.tipo = 'A'), 0), 1) INTO r, r2
  FROM coh_notas c JOIN academico.alm_programas pr ON pr.id_programa = c.id_programa_alumno;
  PERFORM pg_temp.chk('verano periodo 3: % de filas semestrales (real ~5, banda 3-8)', r::text, r BETWEEN 3 AND 8, 'WARN');
  PERFORM pg_temp.chk('verano periodo 3: % de filas anuales (real ~3, banda 1.5-5)', r2::text, r2 BETWEEN 1.5 AND 5, 'WARN');
  SELECT count(*) INTO v FROM academico.dct_asignaciones WHERE id_periodo = 3;
  PERFORM pg_temp.chk('dct de verano (periodo 3) existentes', v::text, v > 0);

  -- Docentes activos por gestión (real 560-710; la real termina parcial en 2022).
  SELECT min(n), max(n) INTO v, v2 FROM (
    SELECT id_gestion, count(DISTINCT id_docente) AS n FROM academico.dct_asignaciones
    WHERE id_docente <> 0 AND id_gestion <= least(p.y1, 2021) GROUP BY 1) t;
  PERFORM pg_temp.chk('docentes activos por gestión hasta 2021 (mín-máx; real 560-710)', v || '-' || v2, v >= 540 AND v2 <= 730, 'WARN');
  SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY c), percentile_cont(0.9) WITHIN GROUP (ORDER BY c) INTO r, r2 FROM (
    SELECT count(*) AS c FROM academico.dct_asignaciones WHERE id_docente <> 0 GROUP BY id_docente, id_gestion, id_periodo) t;
  PERFORM pg_temp.chk('grupos por docente y periodo p50/p90 (real 3/6)', r || '/' || r2, r BETWEEN 2 AND 4 AND r2 BETWEEN 5 AND 8, 'WARN');
  SELECT round(100.0 * count(*) FILTER (WHERE tiempo = 'TC') / count(*), 1), round(100.0 * count(*) FILTER (WHERE tiempo = 'TH') / count(*), 1) INTO r, r2 FROM academico.docentes;
  PERFORM pg_temp.chk('docentes.tiempo TC/TH % (real 38/33; resto NULL)', r || '/' || r2, r BETWEEN 30 AND 46 AND r2 BETWEEN 25 AND 41, 'WARN');

  -- Tamaño de grupos (real p50 16, p90 72) y proporción de grupo 1 (real 81 %).
  SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY inscritos), percentile_cont(0.9) WITHIN GROUP (ORDER BY inscritos) INTO r, r2 FROM coh_grupos;
  PERFORM pg_temp.info('inscritos por grupo p50/p90 (real 16/72)', r || '/' || r2);
  SELECT round(100.0 * count(*) FILTER (WHERE grupo = 1) / count(*), 1) INTO r FROM coh_notas;
  PERFORM pg_temp.info('filas en el grupo 1 (%; real 81)', r::text);

  -- Rampa de carreras con cursados (real ~43 en 2005 a ~55 en 2019).
  SELECT count(DISTINCT id_programa_materia) INTO v FROM coh_notas WHERE id_gestion = p.y0;
  SELECT count(DISTINCT id_programa_materia) INTO v2 FROM coh_notas WHERE id_gestion = least(p.y1, 2019);
  PERFORM pg_temp.chk('carreras con cursados en y0 / 2019 (real 43/55)', v || '/' || v2, (p.y0 <> 2005 OR v BETWEEN 40 AND 46) AND (p.y1 < 2019 OR v2 BETWEEN 52 AND 58), 'WARN');

  -- Volumen (real ~120k notas en 2005, ~190k en 2021; total 3-3.5 M).
  SELECT count(*) INTO v FROM coh_notas WHERE id_gestion = p.y0;
  PERFORM pg_temp.chk('notas en la primera gestión (real ~120k, banda 100-140k)', v::text, p.y0 <> 2005 OR v BETWEEN 100000 AND 140000, 'WARN');
  PERFORM pg_temp.chk('notas totales (real 3-3.5 M para 2005-2026; solo se evalúa si el rango tiene >= 20 gestiones)', total_notas::text, p.y1 - p.y0 < 19 OR total_notas BETWEEN 3000000 AND 3600000, 'WARN');

  -- Admisión: códigos numéricos reales (FAIL) y participación por gestión.
  SELECT count(*) INTO v FROM public.postulantes WHERE id_acceso IS DISTINCT FROM examen::text;
  PERFORM pg_temp.chk('postulantes con id_acceso distinto del código examen (texto)', v::text, v = 0);
  SELECT count(*) INTO v FROM public.postulantes WHERE id_acceso IN ('PA', 'CN', 'EX', 'ID');
  PERFORM pg_temp.chk('postulantes con siglas antiguas PA/CN/EX/ID en id_acceso', v::text, v = 0);
  SELECT count(*) INTO v FROM public.postulantes q WHERE NOT EXISTS (SELECT 1 FROM public.prs_examen e WHERE e.id_examen = q.examen);
  PERFORM pg_temp.chk('postulantes con examen inexistente en prs_examen', v::text, v = 0);
  SELECT string_agg(g::text, ',') INTO strict_dist FROM (
    SELECT id_gestion AS g FROM public.postulantes WHERE id_gestion >= p.y0 GROUP BY 1
    HAVING 100.0 * count(*) FILTER (WHERE examen IN (1, 3, 20, 44)) / count(*) NOT BETWEEN 50 AND 80
        OR 100.0 * count(*) FILTER (WHERE examen IN (2, 4, 35)) / count(*) NOT BETWEEN 8 AND 27
        OR 100.0 * count(*) FILTER (WHERE examen = 5) / count(*) NOT BETWEEN 2 AND 15
        OR 100.0 * count(*) FILTER (WHERE examen = 6) / count(*) NOT BETWEEN 1 AND 4) t;
  PERFORM pg_temp.chk('gestiones con PSA(50-80)/CPU(8-27)/ID(2-15)/AEA(1-4) fuera de banda', coalesce(strict_dist, 'ninguna'), strict_dist IS NULL);
  SELECT count(*) INTO v FROM (
    SELECT examen FROM public.postulantes WHERE id_gestion >= p.y0 AND examen NOT IN (1, 3, 20, 44, 2, 4, 35, 5, 6)
    GROUP BY examen HAVING 100.0 * count(*) / (SELECT count(*) FROM public.postulantes WHERE id_gestion >= p.y0) >= 1) t;
  PERFORM pg_temp.chk('modalidades menores con >= 1 % de los postulantes', v::text, v = 0);
  SELECT string_agg(g::text || ':' || a::text, ' ' ORDER BY g) INTO strict_dist FROM (
    SELECT id_gestion AS g, round(100.0 * count(*) FILTER (WHERE estado = 'A') / count(*), 0) AS a FROM public.postulantes WHERE id_gestion >= p.y0 GROUP BY 1
    HAVING 100.0 * count(*) FILTER (WHERE estado = 'A') / count(*) NOT BETWEEN 56 AND 71) t;
  PERFORM pg_temp.chk('gestiones con admitidos fuera de 56-71 %', coalesce(strict_dist, 'ninguna'), strict_dist IS NULL, 'WARN');
END $$;

-- 9. Narrativa decline-growth (misma lógica que validate_seed.sql) -----------------------------------------------
SELECT (:'scenario' = 'decline-growth' AND :start_year <= 2009 AND :end_year >= 2020) AS expect_trend \gset
\if :expect_trend
DO $$
DECLARE
  slope_post_decline numeric; slope_post_growth numeric;
  slope_pass_decline numeric; slope_pass_growth numeric;
  enrolled_floor bigint; enrolled_last bigint;
BEGIN
  CREATE TEMP TABLE coh_kpi AS
  SELECT q.gestion, q.postulantes, 100.0 * c.aprobados / nullif(c.con_nota, 0) AS pct_aprobacion, m.matriculados
  FROM (SELECT id_gestion AS gestion, count(*) AS postulantes FROM public.postulantes GROUP BY 1) q
  JOIN (SELECT id_gestion AS gestion, count(*) FILTER (WHERE nota_final >= 51) AS aprobados,
               count(*) FILTER (WHERE nota_final > 0) AS con_nota FROM coh_notas GROUP BY 1) c USING (gestion)
  JOIN (SELECT id_gestion AS gestion, count(DISTINCT id_alumno) AS matriculados FROM public.matriculas GROUP BY 1) m USING (gestion);

  SELECT regr_slope(postulantes, gestion) INTO slope_post_decline FROM coh_kpi WHERE gestion BETWEEN 2010 AND 2015;
  SELECT regr_slope(postulantes, gestion) INTO slope_post_growth FROM coh_kpi WHERE gestion >= 2016;
  SELECT regr_slope(pct_aprobacion, gestion) INTO slope_pass_decline FROM coh_kpi WHERE gestion BETWEEN 2010 AND 2015;
  SELECT regr_slope(pct_aprobacion, gestion) INTO slope_pass_growth FROM coh_kpi WHERE gestion >= 2016;
  SELECT min(matriculados) INTO enrolled_floor FROM coh_kpi WHERE gestion BETWEEN 2014 AND 2018;
  SELECT matriculados INTO enrolled_last FROM coh_kpi ORDER BY gestion DESC LIMIT 1;

  PERFORM pg_temp.chk('narrativa: demanda cae 2010-2015 (pendiente)', round(slope_post_decline, 1)::text, slope_post_decline < 0);
  PERFORM pg_temp.chk('narrativa: demanda crece desde 2016 (pendiente)', round(slope_post_growth, 1)::text, slope_post_growth > 0);
  PERFORM pg_temp.chk('narrativa: rendimiento cae 2010-2015 (pendiente % aprob.)', round(slope_pass_decline, 2)::text, slope_pass_decline < 0);
  PERFORM pg_temp.chk('narrativa: rendimiento mejora desde 2016 (pendiente % aprob.)', round(slope_pass_growth, 2)::text, slope_pass_growth > 0);
  PERFORM pg_temp.chk('narrativa: la matrícula se recupera (piso 2014-2018 vs última)', enrolled_floor || ' -> ' || enrolled_last, enrolled_last > enrolled_floor);
END $$;
\endif

\echo '== Resultados de coherencia (agregados)'
SELECT metric AS verificacion, value AS valor, status AS estado FROM coh_results ORDER BY seq;

DO $$
DECLARE failures text;
BEGIN
  SELECT string_agg(metric || ' = ' || value, '; ' ORDER BY seq) INTO failures
  FROM coh_results WHERE status = 'FAIL';
  IF failures IS NOT NULL THEN
    RAISE EXCEPTION 'Coherencia del seed: %', failures;
  END IF;
  IF EXISTS (SELECT 1 FROM coh_results WHERE status = 'WARN') THEN
    RAISE NOTICE 'Coherencia OK con avisos (ver estado WARN)';
  ELSE
    RAISE NOTICE 'Coherencia OK';
  END IF;
END $$;
