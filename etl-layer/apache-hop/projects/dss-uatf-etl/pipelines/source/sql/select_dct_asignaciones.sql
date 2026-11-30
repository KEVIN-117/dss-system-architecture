-- Contract 11 v2: active teacher assignments through the requested academic cut.
-- JDBC parameters: gestion (smallint) for the null check, then gestion/periodo (smallint).
-- id_ayudante, tipo_docente and free-text columns are not extracted (only the single titular per group).
SELECT
    id_dct_asignaciones,
    id_docente,
    id_programa,
    id_materia,
    id_grupo,
    id_gestion,
    id_periodo,
    estado,
    _estado
FROM academico.dct_asignaciones
WHERE _estado = 'A'
  AND (?::smallint IS NULL OR (id_gestion, id_periodo) <= (?::smallint, ?::smallint))
ORDER BY id_gestion, id_periodo, id_programa, id_materia, id_grupo;
