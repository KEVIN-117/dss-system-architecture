# Changelog

## [1.12.3](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.12.2...olap-workspace-v1.12.3) (2026-12-07)


### Bug Fixes

* **olap-connector:** limitar la duración de las consultas MDX y responder la saturación (OLAP-108) ([#745](https://github.com/KEVIN-117/dss-system-architecture/issues/745)) ([c64d644](https://github.com/KEVIN-117/dss-system-architecture/commit/c64d644bcf4a3cab9da27c544198989f02611636))

## [1.12.2](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.12.1...olap-workspace-v1.12.2) (2026-12-06)


### Bug Fixes

* **academic-analytics:** ajustar casos límite de la vista de pronósticos por rol (PRED-114) ([#727](https://github.com/KEVIN-117/dss-system-architecture/issues/727)) ([091236e](https://github.com/KEVIN-117/dss-system-architecture/commit/091236e55292f1253917f84a9b154b03cee6ca50))

## [1.12.1](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.12.0...olap-workspace-v1.12.1) (2026-12-06)


### Bug Fixes

* **academic-analytics:** acotar el tiempo de espera de las consultas del pronóstico (PRED-113) ([#722](https://github.com/KEVIN-117/dss-system-architecture/issues/722)) ([b0fd4a7](https://github.com/KEVIN-117/dss-system-architecture/commit/b0fd4a786576c032f92ffda2335124e7406e0823))

## [1.12.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.11.0...olap-workspace-v1.12.0) (2026-12-06)


### Features

* **academic-analytics:** permitir elegir el nivel de título en ChartFrame y Accordion (UI-106) ([#714](https://github.com/KEVIN-117/dss-system-architecture/issues/714)) ([d43f5aa](https://github.com/KEVIN-117/dss-system-architecture/commit/d43f5aadcacb418c7863a70e9a11eb424932d304))

## [1.11.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.10.0...olap-workspace-v1.11.0) (2026-12-05)


### Features

* **academic-analytics:** hacer accesibles los gráficos y la navegación del pronóstico (PRED-112) ([#704](https://github.com/KEVIN-117/dss-system-architecture/issues/704)) ([78e04c7](https://github.com/KEVIN-117/dss-system-architecture/commit/78e04c79ed9592bf70069e0179ece5fb346ccfea))

## [1.10.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.9.0...olap-workspace-v1.10.0) (2026-12-05)


### Features

* **academic-analytics:** mostrar el pronóstico por facultad y carrera según el rol (PRED-111) ([#695](https://github.com/KEVIN-117/dss-system-architecture/issues/695)) ([f1dcd03](https://github.com/KEVIN-117/dss-system-architecture/commit/f1dcd037a2e7447dcc8d425b2d54ae9bb37a7079))

## [1.9.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.8.0...olap-workspace-v1.9.0) (2026-12-04)


### Features

* **academic-analytics:** exigir reports:export para exportar reportes y OLAP (EXP-005) ([#657](https://github.com/KEVIN-117/dss-system-architecture/issues/657)) ([00d2ca1](https://github.com/KEVIN-117/dss-system-architecture/commit/00d2ca17a31a1c238df5989112552abf971439ea))

## [1.8.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.7.0...olap-workspace-v1.8.0) (2026-12-01)


### Features

* **dw:** materia institucional, grupo, dimensión docente, oferta académica y periodo ordenable (migraciones 0071–0078) ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **etl:** carga de dim_docente y titular por cursado ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** alcance académico de los cubos, de facultad a docente con dimensión temporal ([#458](https://github.com/KEVIN-117/dss-system-architecture/issues/458)) ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** drill jerárquico, barra temporal y consultas plantilla en el Espacio OLAP ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** Materia por facultad y carrera, Grupo, Docente, Paralelos y comparación temporal ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **portales:** periodo y ranking por materia en reportes guiados, puente al Espacio OLAP y plantilla de reprobación por docente ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))


### Bug Fixes

* **bff:** el listado de miembros GraphQL respeta el ámbito académico ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))

## [1.7.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.6.0...olap-workspace-v1.7.0) (2026-11-30)


### Features

* **design-system:** DataTable dinámico con TanStack ([#517](https://github.com/KEVIN-117/dss-system-architecture/issues/517)) ([9935dcb](https://github.com/KEVIN-117/dss-system-architecture/commit/9935dcb68c5bc01ce2fc948a0171453a878a09bf)), closes [#510](https://github.com/KEVIN-117/dss-system-architecture/issues/510)

## [1.6.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.5.0...olap-workspace-v1.6.0) (2026-11-29)


### Features

* **portales:** paleta oscura seleccionable en portales, Espacio OLAP y gráficos ([#491](https://github.com/KEVIN-117/dss-system-architecture/issues/491)) ([3e3999d](https://github.com/KEVIN-117/dss-system-architecture/commit/3e3999d48d825e3362f4cb5e4b5dba3d62b78272)), closes [#477](https://github.com/KEVIN-117/dss-system-architecture/issues/477)

## [1.5.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.4.0...olap-workspace-v1.5.0) (2026-11-29)


### Features

* Contraseña temporal generada desde el admin-portal ([#460](https://github.com/KEVIN-117/dss-system-architecture/issues/460)) ([03dd870](https://github.com/KEVIN-117/dss-system-architecture/commit/03dd870d064aff2ae70b64ce66e704a276ac667c))

## [1.4.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.3.0...olap-workspace-v1.4.0) (2026-11-28)


### Features

* entrada a las aplicaciones por portal:* y selector en la landing (IAM-024) ([#436](https://github.com/KEVIN-117/dss-system-architecture/issues/436)) ([573e2f9](https://github.com/KEVIN-117/dss-system-architecture/commit/573e2f930c7a22016c175ac8158a596983afef48))

## [1.3.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.2.0...olap-workspace-v1.3.0) (2026-11-22)


### Features

* **iam:** Documentación y limpieza del modelo IAM ([#335](https://github.com/KEVIN-117/dss-system-architecture/issues/335)) ([3b559ef](https://github.com/KEVIN-117/dss-system-architecture/commit/3b559ef12c283d7d67c88de4b845817278f0528e))

## [1.2.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.1.1...olap-workspace-v1.2.0) (2026-11-20)


### Features

* **bff:** resolver permisos desde el token y eliminar el modelo fijo ([#316](https://github.com/KEVIN-117/dss-system-architecture/issues/316)) ([5a054b2](https://github.com/KEVIN-117/dss-system-architecture/commit/5a054b26b22a2333757f1ad641043b18b0724a4e))

## [1.1.1](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.1.0...olap-workspace-v1.1.1) (2026-11-18)


### Bug Fixes

* fixed test and lint on apps ([855e064](https://github.com/KEVIN-117/dss-system-architecture/commit/855e0646d3e541869c0607a1903dbdae7cad82b3))
* **prediction:** auditoría PRED-011 — seguridad, robustez de jobs y contrato de features ([#257](https://github.com/KEVIN-117/dss-system-architecture/issues/257)) ([44eea0e](https://github.com/KEVIN-117/dss-system-architecture/commit/44eea0e7d2af3207d186f30d0f422d3c15c19617))

## [1.1.0](https://github.com/KEVIN-117/dss-system-architecture/compare/olap-workspace-v1.0.0...olap-workspace-v1.1.0) (2026-11-10)


### Features

* **frontend:** conectar analítica académica del Director ([#159](https://github.com/KEVIN-117/dss-system-architecture/issues/159)) ([#242](https://github.com/KEVIN-117/dss-system-architecture/issues/242)) ([ea33bdf](https://github.com/KEVIN-117/dss-system-architecture/commit/ea33bdf357b69daa5c4d2378a1d7d7377514691c))

## 1.0.0 (2026-10-28)


### Features

* integrar Admin Portal y actualizar servicios de datos ([3b0334a](https://github.com/KEVIN-117/dss-system-architecture/commit/3b0334aeb6e14e981264c3c0cd89dd4bcd5f60c4))


### Bug Fixes

* **ci:** build workspace dependencies before Next apps ([#216](https://github.com/KEVIN-117/dss-system-architecture/issues/216)) ([b154a26](https://github.com/KEVIN-117/dss-system-architecture/commit/b154a26379fc0d3718b56d00769426266052f589))
