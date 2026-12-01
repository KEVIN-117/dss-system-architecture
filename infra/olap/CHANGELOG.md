# Changelog

## [1.2.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-home-init-v1.1.0...olap-home-init-v1.2.0) (2026-12-01)


### Features

* **dw:** materia institucional, grupo, dimensión docente, oferta académica y periodo ordenable (migraciones 0071–0078) ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **etl:** carga de dim_docente y titular por cursado ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** alcance académico de los cubos, de facultad a docente con dimensión temporal ([#458](https://github.com/KEVIN-117/dss-system-architecture/issues/458)) ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** drill jerárquico, barra temporal y consultas plantilla en el Espacio OLAP ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** Materia por facultad y carrera, Grupo, Docente, Paralelos y comparación temporal ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **portales:** periodo y ranking por materia en reportes guiados, puente al Espacio OLAP y plantilla de reprobación por docente ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))


### Bug Fixes

* **bff:** el listado de miembros GraphQL respeta el ámbito académico ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))

## [1.1.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-home-init-v1.0.0...olap-home-init-v1.1.0) (2026-11-25)


### Features

* **frontend:** conectar analítica académica del Director ([#159](https://github.com/KEVIN-117/dss-system-architecture/issues/159)) ([#242](https://github.com/KEVIN-117/dss-system-architecture/issues/242)) ([ea33bdf](https://github.com/KEVIN-117/dss-system-architecture/commit/ea33bdf357b69daa5c4d2378a1d7d7377514691c))
* **olap:** empaquetar olap-home-init en contenedor autonomo y CI/CD ([55a7d5f](https://github.com/KEVIN-117/dss-system-architecture/commit/55a7d5f0ba0a583563958bf9047cd150b6450bd2))


### Bug Fixes

* **prediction:** auditoría PRED-011 — seguridad, robustez de jobs y contrato de features ([#257](https://github.com/KEVIN-117/dss-system-architecture/issues/257)) ([44eea0e](https://github.com/KEVIN-117/dss-system-architecture/commit/44eea0e7d2af3207d186f30d0f422d3c15c19617))
