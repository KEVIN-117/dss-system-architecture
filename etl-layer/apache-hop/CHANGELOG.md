# Changelog

## [1.5.0](https://github.com/KEVIN-117/dss-system-architecture/compare/apache-hop-v1.4.0...apache-hop-v1.5.0) (2026-12-01)


### Features

* **dw:** materia institucional, grupo, dimensión docente, oferta académica y periodo ordenable (migraciones 0071–0078) ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **etl:** carga de dim_docente y titular por cursado ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** alcance académico de los cubos, de facultad a docente con dimensión temporal ([#458](https://github.com/KEVIN-117/dss-system-architecture/issues/458)) ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** drill jerárquico, barra temporal y consultas plantilla en el Espacio OLAP ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** Materia por facultad y carrera, Grupo, Docente, Paralelos y comparación temporal ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **portales:** periodo y ranking por materia en reportes guiados, puente al Espacio OLAP y plantilla de reprobación por docente ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))


### Bug Fixes

* **bff:** el listado de miembros GraphQL respeta el ámbito académico ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))

## [1.4.0](https://github.com/KEVIN-117/dss-system-architecture/compare/apache-hop-v1.3.1...apache-hop-v1.4.0) (2026-11-22)


### Features

* **load-manager:** Implementado Hop Server como motor de ejecución del proyecto ETL ([#357](https://github.com/KEVIN-117/dss-system-architecture/issues/357)) ([285b9e4](https://github.com/KEVIN-117/dss-system-architecture/commit/285b9e408de4d764ae0763152bac0bfdd2693410))

## [1.3.1](https://github.com/KEVIN-117/dss-system-architecture/compare/apache-hop-v1.3.0...apache-hop-v1.3.1) (2026-11-18)


### Bug Fixes

* **prediction:** auditoría PRED-011 — seguridad, robustez de jobs y contrato de features ([#257](https://github.com/KEVIN-117/dss-system-architecture/issues/257)) ([44eea0e](https://github.com/KEVIN-117/dss-system-architecture/commit/44eea0e7d2af3207d186f30d0f422d3c15c19617))
* Verify Apache Hop and DW migrations / Validate Hop project and Compose files ([c2844f7](https://github.com/KEVIN-117/dss-system-architecture/commit/c2844f71d748a6129a1e863209881562dc9ffcdc))
* Verify Apache Hop and DW migrations / Validate Hop project and Compose files ([b8c6021](https://github.com/KEVIN-117/dss-system-architecture/commit/b8c6021b5e973c9554d66741e407a90dbd084877))

## [1.3.0](https://github.com/KEVIN-117/dss-system-architecture/compare/apache-hop-v1.2.1...apache-hop-v1.3.0) (2026-11-03)


### Features

* **prediction:** version and activate evaluated model bundles ([#148](https://github.com/KEVIN-117/dss-system-architecture/issues/148)) ([#223](https://github.com/KEVIN-117/dss-system-architecture/issues/223)) ([d6c8429](https://github.com/KEVIN-117/dss-system-architecture/commit/d6c84291e17a347f374b1508f43605de366d62fb))

## [1.2.1](https://github.com/KEVIN-117/dss-system-architecture/compare/apache-hop-v1.2.0...apache-hop-v1.2.1) (2026-10-30)


### Bug Fixes

* **hop:** make project environment configs writable ([#221](https://github.com/KEVIN-117/dss-system-architecture/issues/221)) ([428e208](https://github.com/KEVIN-117/dss-system-architecture/commit/428e208e8ca67ce6bd1a4f59f6fb9bb2c0b7d6b6))

## [1.2.0](https://github.com/KEVIN-117/dss-system-architecture/compare/apache-hop-v1.1.0...apache-hop-v1.2.0) (2026-10-26)


### Features

* **prediction:** add PRED-002 dataset validation foundation ([#153](https://github.com/KEVIN-117/dss-system-architecture/issues/153)) ([cf6091d](https://github.com/KEVIN-117/dss-system-architecture/commit/cf6091d112a89ad46d6a822ade29b63bb3e2d862))

## [1.1.0](https://github.com/KEVIN-117/dss-system-architecture/compare/apache-hop-v1.0.0...apache-hop-v1.1.0) (2026-10-22)


### Features

* integrar Admin Portal y actualizar servicios de datos ([3b0334a](https://github.com/KEVIN-117/dss-system-architecture/commit/3b0334aeb6e14e981264c3c0cd89dd4bcd5f60c4))

## 1.0.0 (2026-10-19)


### Features

* refine academic Header and automate container releases ([#165](https://github.com/KEVIN-117/dss-system-architecture/issues/165)) ([e726525](https://github.com/KEVIN-117/dss-system-architecture/commit/e7265250c3c217c5cdc3a247a01180eb625e8225))
