-- OLAP-104 (contract 11 v2): synthetic teacher assignments for 2025/2. id_ayudante and tipo_docente exist
-- in the real DDL but are never extracted; the fixture keeps them to prove they are ignored.
CREATE TABLE academico.dct_asignaciones (
    id_dct_asignaciones INTEGER PRIMARY KEY,
    id_docente INTEGER NOT NULL DEFAULT 0,
    id_programa CHAR(3) NOT NULL,
    id_materia INTEGER NOT NULL,
    id_grupo SMALLINT NOT NULL,
    id_gestion SMALLINT NOT NULL,
    id_periodo SMALLINT NOT NULL,
    estado SMALLINT,
    _estado CHAR(1) NOT NULL DEFAULT 'A',
    tipo_docente VARCHAR,
    id_ayudante INTEGER,
    UNIQUE (id_programa, id_materia, id_grupo, id_gestion, id_periodo)
);

INSERT INTO academico.dct_asignaciones (
    id_dct_asignaciones, id_docente, id_programa, id_materia, id_grupo, id_gestion, id_periodo,
    estado, _estado, tipo_docente, id_ayudante
) VALUES
    -- 9003 (P01 student, P01-owned 501, group 2): primary match; the ayudante is ignored.
    (1, 7001, 'P01', 501, 2, 2025, 2, 1, 'A', NULL, 7004),
    -- 9007 (P02 student, P01-owned 501, group 2): the owner-program row above wins over this P02 row.
    (2, 7003, 'P02', 501, 2, 2025, 2, 1, 'A', NULL, NULL),
    -- 9004 (P02 student, P01-owned 503, group 1): no P01 row, so the student's-program fallback applies.
    (3, 7002, 'P02', 503, 1, 2025, 2, 1, 'A', NULL, NULL),
    -- 9005 (P01 student, 502, group 1): only an inactive row exists, so no assignment (docente_sk = -1).
    (4, 7002, 'P01', 502, 1, 2025, 2, 1, 'I', NULL, NULL),
    -- Active row of another period, not extracted when the cut is (2025, 1).
    (5, 7001, 'P01', 501, 1, 2025, 1, 1, 'A', NULL, NULL);

GRANT SELECT ON academico.dct_asignaciones TO dw_fixture_reader;
