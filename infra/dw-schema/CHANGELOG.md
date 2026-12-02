# Changelog

## [1.15.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.14.0...dw-migrator-v1.15.0) (2026-12-02)


### Features

* **dw-control:** refresco automático de la caché OLAP tras cada publicación (LM-008) ([#599](https://github.com/KEVIN-117/dss-system-architecture/issues/599)) ([c3b6176](https://github.com/KEVIN-117/dss-system-architecture/commit/c3b617670b63a9800f8524baa9aaa1824ca50d4f))

## [1.14.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.13.0...dw-migrator-v1.14.0) (2026-12-01)


### Features

* **dw:** materia institucional, grupo, dimensión docente, oferta académica y periodo ordenable (migraciones 0071–0078) ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **etl:** carga de dim_docente y titular por cursado ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** alcance académico de los cubos, de facultad a docente con dimensión temporal ([#458](https://github.com/KEVIN-117/dss-system-architecture/issues/458)) ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** drill jerárquico, barra temporal y consultas plantilla en el Espacio OLAP ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** Materia por facultad y carrera, Grupo, Docente, Paralelos y comparación temporal ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **portales:** periodo y ranking por materia en reportes guiados, puente al Espacio OLAP y plantilla de reprobación por docente ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))


### Bug Fixes

* **bff:** el listado de miembros GraphQL respeta el ámbito académico ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))

## [1.13.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.12.0...dw-migrator-v1.13.0) (2026-12-01)


### Features

* Asignar los permisos de exportación CSV a roles y aplicar sus migraciones ([#571](https://github.com/KEVIN-117/dss-system-architecture/issues/571)) ([925ab4d](https://github.com/KEVIN-117/dss-system-architecture/commit/925ab4d9c86c401cd20307f3aae96d298f71d003))

## [1.12.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.11.0...dw-migrator-v1.12.0) (2026-11-30)


### Features

* orden, búsqueda, filtros y exportación CSV en el servidor (TBL-103) ([#542](https://github.com/KEVIN-117/dss-system-architecture/issues/542)) ([0dbd573](https://github.com/KEVIN-117/dss-system-architecture/commit/0dbd5733073273f33ade457adf9ec940466704db))

## [1.11.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.10.0...dw-migrator-v1.11.0) (2026-11-26)


### Features

* **admin-portal:** asistente ML Studio, jobs y pronósticos; prediction-service en 18007 ([#403](https://github.com/KEVIN-117/dss-system-architecture/issues/403)) ([1dfff7e](https://github.com/KEVIN-117/dss-system-architecture/commit/1dfff7e5fe010735b11395a421dba42b843d86d3))

## [1.10.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.9.0...dw-migrator-v1.10.0) (2026-11-24)


### Features

* **prediction-service:** nuevos objetivos por estudiante y matrícula (clasificación y regresión) ([#395](https://github.com/KEVIN-117/dss-system-architecture/issues/395)) ([7a033e0](https://github.com/KEVIN-117/dss-system-architecture/commit/7a033e0f3eb30b6176121e0c0178ddf110550000))
* **prediction-service:** pronóstico de postulaciones y matriculados con regresión lineal ([#396](https://github.com/KEVIN-117/dss-system-architecture/issues/396)) ([ec627cc](https://github.com/KEVIN-117/dss-system-architecture/commit/ec627cc15cf5635562f1e237bc434b203a5f4483))

## [1.9.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.8.0...dw-migrator-v1.9.0) (2026-11-24)


### Features

* **prediction-service:** extracción de datasets por API y perfil exploratorio (EDA) ([#393](https://github.com/KEVIN-117/dss-system-architecture/issues/393)) ([37c4e57](https://github.com/KEVIN-117/dss-system-architecture/commit/37c4e57c10a9822f4819a93f43b1f8bf30441a0e))

## [1.8.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.7.1...dw-migrator-v1.8.0) (2026-11-22)


### Features

* **load-manager:** Esquema etl_control para catálogo, lanzamientos y programaciones ([#360](https://github.com/KEVIN-117/dss-system-architecture/issues/360)) ([4589484](https://github.com/KEVIN-117/dss-system-architecture/commit/45894843e437e177ac29553a194d1972ec03aaf1))

## [1.7.1](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.7.0...dw-migrator-v1.7.1) (2026-11-18)


### Bug Fixes

* **prediction:** auditoría PRED-011 — seguridad, robustez de jobs y contrato de features ([#257](https://github.com/KEVIN-117/dss-system-architecture/issues/257)) ([44eea0e](https://github.com/KEVIN-117/dss-system-architecture/commit/44eea0e7d2af3207d186f30d0f422d3c15c19617))

## [1.7.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.6.0...dw-migrator-v1.7.0) (2026-11-10)


### Features

* **dw-control:** add local compose service and db provisioning ([c4e60f3](https://github.com/KEVIN-117/dss-system-architecture/commit/c4e60f3c6bee2b40e09b5c0d549ee32aa45fb475))

## [1.6.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.5.0...dw-migrator-v1.6.0) (2026-11-10)


### Features

* **frontend:** conectar analítica académica del Director ([#159](https://github.com/KEVIN-117/dss-system-architecture/issues/159)) ([#242](https://github.com/KEVIN-117/dss-system-architecture/issues/242)) ([ea33bdf](https://github.com/KEVIN-117/dss-system-architecture/commit/ea33bdf357b69daa5c4d2378a1d7d7377514691c))

## [1.5.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.4.0...dw-migrator-v1.5.0) (2026-11-03)


### Features

* **prediction:** publish scoped program dropout predictions ([#150](https://github.com/KEVIN-117/dss-system-architecture/issues/150)) ([#228](https://github.com/KEVIN-117/dss-system-architecture/issues/228)) ([f542e00](https://github.com/KEVIN-117/dss-system-architecture/commit/f542e00e69c18372302669bfe2365e11bc9a5db5))

## [1.4.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.3.0...dw-migrator-v1.4.0) (2026-11-03)


### Features

* **prediction:** add scoped inference for program dropout ([#149](https://github.com/KEVIN-117/dss-system-architecture/issues/149)) ([#226](https://github.com/KEVIN-117/dss-system-architecture/issues/226)) ([b368950](https://github.com/KEVIN-117/dss-system-architecture/commit/b3689500e2a3826024bf3d5551070da56e657320))

## [1.3.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.2.0...dw-migrator-v1.3.0) (2026-11-03)


### Features

* **prediction:** version and activate evaluated model bundles ([#148](https://github.com/KEVIN-117/dss-system-architecture/issues/148)) ([#223](https://github.com/KEVIN-117/dss-system-architecture/issues/223)) ([d6c8429](https://github.com/KEVIN-117/dss-system-architecture/commit/d6c84291e17a347f374b1508f43605de366d62fb))

## [1.2.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.1.0...dw-migrator-v1.2.0) (2026-10-28)


### Features

* **prediction:** implement isolated RF and XGBoost training workers ([#146](https://github.com/KEVIN-117/dss-system-architecture/issues/146)) ([#203](https://github.com/KEVIN-117/dss-system-architecture/issues/203)) ([9f8974a](https://github.com/KEVIN-117/dss-system-architecture/commit/9f8974a5df6d4ffb6720d60a85ac94e58ad8d38f))

## [1.1.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-migrator-v1.0.0...dw-migrator-v1.1.0) (2026-10-24)


### Features

* **dw-control:** implement audited closure commands ([#177](https://github.com/KEVIN-117/dss-system-architecture/issues/177)) ([#194](https://github.com/KEVIN-117/dss-system-architecture/issues/194)) ([2e33f99](https://github.com/KEVIN-117/dss-system-architecture/commit/2e33f99a3378e046e9e53bc59174429a64a55761))

## 1.0.0 (2026-10-23)


### Features

* **dw-control:** expose protected closure queries ([#176](https://github.com/KEVIN-117/dss-system-architecture/issues/176)) ([#190](https://github.com/KEVIN-117/dss-system-architecture/issues/190)) ([e46ceb7](https://github.com/KEVIN-117/dss-system-architecture/commit/e46ceb76b7eb1cf707ae5a9a74e2cc575c4c629f))
* **dw-migrator:** package DW migrations for Dokploy ([#192](https://github.com/KEVIN-117/dss-system-architecture/issues/192)) ([8cc19c0](https://github.com/KEVIN-117/dss-system-architecture/commit/8cc19c0bb365fd7cc3f87453df4c0e3b57f19b5a))
* integrar Admin Portal y actualizar servicios de datos ([3b0334a](https://github.com/KEVIN-117/dss-system-architecture/commit/3b0334aeb6e14e981264c3c0cd89dd4bcd5f60c4))
