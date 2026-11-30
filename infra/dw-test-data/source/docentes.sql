-- OLAP-104 (contract 10 v2): synthetic teachers. Only the contract columns of academico.docentes exist here;
-- PII columns of the real table (ci, fec_nac, telefono, mail, ...) are deliberately absent.
CREATE TABLE academico.docentes_tiempo (
    tiempo VARCHAR(3) PRIMARY KEY,
    descripcion VARCHAR(100),
    horas SMALLINT
);

CREATE TABLE academico.docentes (
    id_docente INTEGER PRIMARY KEY,
    nombres VARCHAR(25) NOT NULL,
    paterno VARCHAR(20),
    materno VARCHAR(20),
    abre_titulo CHAR(32),
    estado CHAR(1) NOT NULL DEFAULT 'A',
    tiempo VARCHAR(3) REFERENCES academico.docentes_tiempo (tiempo),
    id_programa CHAR(3)
);

INSERT INTO academico.docentes_tiempo (tiempo, descripcion, horas) VALUES
    ('TC', 'Tiempo completo', 40),
    ('MT', 'Medio tiempo', 20),
    ('TH', 'Tiempo horario', NULL);

INSERT INTO academico.docentes (
    id_docente, nombres, paterno, materno, abre_titulo, estado, tiempo, id_programa
) VALUES
    -- 7001: titular of P01/501 group 2 (primary join, ayudante registered, cross-program cursado).
    (7001, 'Docente', 'Sintetico', 'Uno', 'Lic.', 'A', 'TC', 'P01'),
    -- 7002: titular of P02/503 group 1, found only through the student's-program fallback.
    (7002, 'Docente', 'Sintetico', 'Dos', 'Ing.', 'A', 'MT', 'P02'),
    -- 7003: registered under the student's program for 501 group 2; must lose to the owner program.
    (7003, 'Docente', 'Sintetico', NULL, NULL, 'A', 'TH', NULL),
    -- 7004: ayudante of 7001's group; never selected as titular.
    (7004, 'Ayudante', 'Sintetico', 'Cuatro', 'Univ.', 'A', NULL, 'P01');

GRANT SELECT ON academico.docentes, academico.docentes_tiempo TO dw_fixture_reader;
