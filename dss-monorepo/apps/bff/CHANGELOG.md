# Changelog

## [1.29.1](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.29.0...bff-v1.29.1) (2026-12-07)


### Bug Fixes

* **olap-connector:** limitar la duración de las consultas MDX y responder la saturación (OLAP-108) ([#745](https://github.com/KEVIN-117/dss-system-architecture/issues/745)) ([c64d644](https://github.com/KEVIN-117/dss-system-architecture/commit/c64d644bcf4a3cab9da27c544198989f02611636))

## [1.29.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.28.0...bff-v1.29.0) (2026-12-05)


### Features

* **design-system:** tamaño de página libre con atajos y memoria en portales de autoridad y ML Studio (TBL-109) ([49d6586](https://github.com/KEVIN-117/dss-system-architecture/commit/49d65867f85f3e4a0fc03beb74ce966d340cb152))


### Bug Fixes

* **bff:** rechazar limit y offset fuera de rango en predictionPublication en lugar de recortarlos (TBL-109) ([49d6586](https://github.com/KEVIN-117/dss-system-architecture/commit/49d65867f85f3e4a0fc03beb74ce966d340cb152))

## [1.28.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.27.0...bff-v1.28.0) (2026-12-05)


### Features

* **prediction-service:** exigir prediction:results:read para ver el riesgo por estudiante (EXP-011) ([#671](https://github.com/KEVIN-117/dss-system-architecture/issues/671)) ([da5388f](https://github.com/KEVIN-117/dss-system-architecture/commit/da5388f68279afb1c59a1bd040f12cb82d76e17d))

## [1.27.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.26.0...bff-v1.27.0) (2026-12-04)


### Features

* **academic-analytics:** exigir reports:export para exportar reportes y OLAP (EXP-005) ([#657](https://github.com/KEVIN-117/dss-system-architecture/issues/657)) ([00d2ca1](https://github.com/KEVIN-117/dss-system-architecture/commit/00d2ca17a31a1c238df5989112552abf971439ea))

## [1.26.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.25.0...bff-v1.26.0) (2026-12-04)


### Features

* **academic-analytics:** exportar los reportes académicos a Excel (EXP-004) ([#650](https://github.com/KEVIN-117/dss-system-architecture/issues/650)) ([577ea3a](https://github.com/KEVIN-117/dss-system-architecture/commit/577ea3ae931c1dc6b8996141dd34af9f1b5be078))

## [1.25.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.24.0...bff-v1.25.0) (2026-12-04)


### Features

* **rector-dashboard:** exportar las predicciones a Excel (EXP-003) ([#647](https://github.com/KEVIN-117/dss-system-architecture/issues/647)) ([f078036](https://github.com/KEVIN-117/dss-system-architecture/commit/f078036f4b3fa5ede880c8d57910eeaba3e30074))

## [1.24.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.23.0...bff-v1.24.0) (2026-12-03)


### Features

* **auth-service:** paginación estándar con Pageable y export de usuarios por keyset (IAM-029) ([#620](https://github.com/KEVIN-117/dss-system-architecture/issues/620)) ([efd7775](https://github.com/KEVIN-117/dss-system-architecture/commit/efd777501c7e548d98c5abe255c3a4c5713e2b02))

## [1.23.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.22.0...bff-v1.23.0) (2026-12-03)


### Features

* **dw-control-service:** paginar con Pageable/Page y tamaño de página libre (LM-009) ([#615](https://github.com/KEVIN-117/dss-system-architecture/issues/615)) ([eaa0b1e](https://github.com/KEVIN-117/dss-system-architecture/commit/eaa0b1e3712bca77c3d1c67a5c576c2650acc63c))

## [1.22.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.21.0...bff-v1.22.0) (2026-12-02)


### Features

* **auth-service:** paginar la auditoría con Spring Data y tamaño de página libre (IAM-028) ([#610](https://github.com/KEVIN-117/dss-system-architecture/issues/610)) ([db8cf87](https://github.com/KEVIN-117/dss-system-architecture/commit/db8cf87589d4b863470d2fd8051865ef87e9ad16))

## [1.21.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.20.0...bff-v1.21.0) (2026-12-01)


### Features

* **dw:** materia institucional, grupo, dimensión docente, oferta académica y periodo ordenable (migraciones 0071–0078) ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **etl:** carga de dim_docente y titular por cursado ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** alcance académico de los cubos, de facultad a docente con dimensión temporal ([#458](https://github.com/KEVIN-117/dss-system-architecture/issues/458)) ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** drill jerárquico, barra temporal y consultas plantilla en el Espacio OLAP ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **olap:** Materia por facultad y carrera, Grupo, Docente, Paralelos y comparación temporal ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))
* **portales:** periodo y ranking por materia en reportes guiados, puente al Espacio OLAP y plantilla de reprobación por docente ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))


### Bug Fixes

* **bff:** el listado de miembros GraphQL respeta el ámbito académico ([34d3fc6](https://github.com/KEVIN-117/dss-system-architecture/commit/34d3fc666afb6f6e988a008d8e57848b77e2d5b0))

## [1.20.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.19.0...bff-v1.20.0) (2026-11-30)


### Features

* filtros del servidor en lanzamientos ETL y jobs ML ([#566](https://github.com/KEVIN-117/dss-system-architecture/issues/566)) ([79dd8a2](https://github.com/KEVIN-117/dss-system-architecture/commit/79dd8a296ae16846f3add6453af0379a292b8a31)), closes [#561](https://github.com/KEVIN-117/dss-system-architecture/issues/561)

## [1.19.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.18.0...bff-v1.19.0) (2026-11-30)


### Features

* orden, búsqueda, filtros y exportación CSV en el servidor (TBL-103) ([#542](https://github.com/KEVIN-117/dss-system-architecture/issues/542)) ([0dbd573](https://github.com/KEVIN-117/dss-system-architecture/commit/0dbd5733073273f33ade457adf9ec940466704db))

## [1.18.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.17.0...bff-v1.18.0) (2026-11-30)


### Features

* Contrato de listas paginadas (ListQuery y Page&lt;T&gt;) en el BFF ([#526](https://github.com/KEVIN-117/dss-system-architecture/issues/526)) ([345a712](https://github.com/KEVIN-117/dss-system-architecture/commit/345a712333957274930a2f5c2bf5a2bbe9f95e98))
* **design-system:** DataTable dinámico con TanStack ([#517](https://github.com/KEVIN-117/dss-system-architecture/issues/517)) ([9935dcb](https://github.com/KEVIN-117/dss-system-architecture/commit/9935dcb68c5bc01ce2fc948a0171453a878a09bf)), closes [#510](https://github.com/KEVIN-117/dss-system-architecture/issues/510)

## [1.17.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.16.2...bff-v1.17.0) (2026-11-29)


### Features

* **olap-service:** selector de miembros por ámbito, filtros y privacidad k≥5 ([#483](https://github.com/KEVIN-117/dss-system-architecture/issues/483)) ([c4d6527](https://github.com/KEVIN-117/dss-system-architecture/commit/c4d6527a17004e00bd6fdef5842b26bc37e43cdb))

## [1.16.2](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.16.1...bff-v1.16.2) (2026-11-29)


### Bug Fixes

* solve OLAP workpaces column inaccesible error ([#474](https://github.com/KEVIN-117/dss-system-architecture/issues/474)) ([a417da1](https://github.com/KEVIN-117/dss-system-architecture/commit/a417da1b90318a3c74b46fe4c9d3f874b534318f))

## [1.16.1](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.16.0...bff-v1.16.1) (2026-11-29)


### Bug Fixes

* **bff:** aplicar supresión k≥5 a resultados OLAP para usuarios no admin ([#462](https://github.com/KEVIN-117/dss-system-architecture/issues/462)) ([fbbd954](https://github.com/KEVIN-117/dss-system-architecture/commit/fbbd95485e2fe70c9d8c01ae032ba2cec0e4d60f)), closes [#461](https://github.com/KEVIN-117/dss-system-architecture/issues/461)

## [1.16.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.15.0...bff-v1.16.0) (2026-11-29)


### Features

* Contraseña temporal generada desde el admin-portal ([#460](https://github.com/KEVIN-117/dss-system-architecture/issues/460)) ([03dd870](https://github.com/KEVIN-117/dss-system-architecture/commit/03dd870d064aff2ae70b64ce66e704a276ac667c))

## [1.15.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.14.0...bff-v1.15.0) (2026-11-29)


### Features

* Retirar KEYCLOAK_PORTAL_ROLES y documentar roles por aplicación ([#446](https://github.com/KEVIN-117/dss-system-architecture/issues/446)) ([a486427](https://github.com/KEVIN-117/dss-system-architecture/commit/a486427fe49de2c3764cf3fe35f9a6d3aa5b38d9))

## [1.14.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.13.0...bff-v1.14.0) (2026-11-28)


### Features

* entrada a las aplicaciones por portal:* y selector en la landing (IAM-024) ([#436](https://github.com/KEVIN-117/dss-system-architecture/issues/436)) ([573e2f9](https://github.com/KEVIN-117/dss-system-architecture/commit/573e2f930c7a22016c175ac8158a596983afef48))

## [1.13.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.12.0...bff-v1.13.0) (2026-11-24)


### Features

* **bff, ml-connector, keycloak:** rutas /api/admin/ml/** y permiso prediction:forecast:read ([#399](https://github.com/KEVIN-117/dss-system-architecture/issues/399)) ([1806f1f](https://github.com/KEVIN-117/dss-system-architecture/commit/1806f1f690c389badccce6819cbea9034292d16f))

## [1.12.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.11.0...bff-v1.12.0) (2026-11-24)


### Features

* **matrculas:** panel analitico matriculas ([#381](https://github.com/KEVIN-117/dss-system-architecture/issues/381)) ([09de083](https://github.com/KEVIN-117/dss-system-architecture/commit/09de0839fd6226e8efe9edba09b32c4e0c28d5e0))

## [1.11.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.10.0...bff-v1.11.0) (2026-11-22)


### Features

* **BFF y dw-control-connector:** rutas /api/admin/dw/etl/** ([#368](https://github.com/KEVIN-117/dss-system-architecture/issues/368)) ([fb6d5eb](https://github.com/KEVIN-117/dss-system-architecture/commit/fb6d5eb6cd624fedefc19d408ecace7c1c8c1367))

## [1.10.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.9.1...bff-v1.10.0) (2026-11-22)


### Features

* **iam:** Documentación y limpieza del modelo IAM ([#335](https://github.com/KEVIN-117/dss-system-architecture/issues/335)) ([3b559ef](https://github.com/KEVIN-117/dss-system-architecture/commit/3b559ef12c283d7d67c88de4b845817278f0528e))

## [1.9.1](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.9.0...bff-v1.9.1) (2026-11-20)


### Bug Fixes

* **bff:** permitir desactivar el atributo Secure de las cookies con BFF_COOKIE_SECURE ([#325](https://github.com/KEVIN-117/dss-system-architecture/issues/325)) ([f47dd45](https://github.com/KEVIN-117/dss-system-architecture/commit/f47dd45496a648d0ef18ef8190cea87b63d1bbf3))

## [1.9.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.8.0...bff-v1.9.0) (2026-11-20)


### Features

* **bff:** rutas /api/admin/iam/** hacia auth-service ([#321](https://github.com/KEVIN-117/dss-system-architecture/issues/321)) ([f477342](https://github.com/KEVIN-117/dss-system-architecture/commit/f477342cb27785500148ffa60ebbb3c74360d6de))

## [1.8.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.7.0...bff-v1.8.0) (2026-11-20)


### Features

* **bff:** resolver permisos desde el token y eliminar el modelo fijo ([#316](https://github.com/KEVIN-117/dss-system-architecture/issues/316)) ([5a054b2](https://github.com/KEVIN-117/dss-system-architecture/commit/5a054b26b22a2333757f1ad641043b18b0724a4e))

## [1.7.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.6.0...bff-v1.7.0) (2026-11-20)


### Features

* **olap-service:** dss-permissions permissions authorization ([#311](https://github.com/KEVIN-117/dss-system-architecture/issues/311)) ([7e78cad](https://github.com/KEVIN-117/dss-system-architecture/commit/7e78cad227f9aab0b23c3052f8347804f66f233d))

## [1.6.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.5.2...bff-v1.6.0) (2026-11-20)


### Features

* **auth-service:** Permitir varios contextos académicos por usuario ([#304](https://github.com/KEVIN-117/dss-system-architecture/issues/304)) ([6a6b460](https://github.com/KEVIN-117/dss-system-architecture/commit/6a6b4609e60894f4c352b3ef0535575bcf437966))

## [1.5.2](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.5.1...bff-v1.5.2) (2026-11-19)


### Bug Fixes

* **rector-dashboard-e2e:** build BFF libs before e2e so auth-connector resolves ([#269](https://github.com/KEVIN-117/dss-system-architecture/issues/269)) ([d574257](https://github.com/KEVIN-117/dss-system-architecture/commit/d574257dd10dc0ef6105485611f02e48f033cdd6))

## [1.5.1](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.5.0...bff-v1.5.1) (2026-11-18)


### Bug Fixes

* **prediction:** auditoría PRED-011 — seguridad, robustez de jobs y contrato de features ([#257](https://github.com/KEVIN-117/dss-system-architecture/issues/257)) ([44eea0e](https://github.com/KEVIN-117/dss-system-architecture/commit/44eea0e7d2af3207d186f30d0f422d3c15c19617))

## [1.5.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.4.0...bff-v1.5.0) (2026-11-10)


### Features

* **prediction:** permitir carga de datasets preparados para entrenamiento ML ([#251](https://github.com/KEVIN-117/dss-system-architecture/issues/251)) ([0812d21](https://github.com/KEVIN-117/dss-system-architecture/commit/0812d210dad92261fcb087686d250d63525a8d1a))

## [1.4.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.3.0...bff-v1.4.0) (2026-11-10)


### Features

* **frontend:** conectar analítica académica del Director ([#159](https://github.com/KEVIN-117/dss-system-architecture/issues/159)) ([#242](https://github.com/KEVIN-117/dss-system-architecture/issues/242)) ([ea33bdf](https://github.com/KEVIN-117/dss-system-architecture/commit/ea33bdf357b69daa5c4d2378a1d7d7377514691c))

## [1.3.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.2.0...bff-v1.3.0) (2026-11-08)


### Features

* **frontend:** conectar Rector Dashboard con analítica institucional ([#238](https://github.com/KEVIN-117/dss-system-architecture/issues/238)) ([cdc8e08](https://github.com/KEVIN-117/dss-system-architecture/commit/cdc8e08c675ea40583e3284be0f4d171e5269aad))

## [1.2.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.1.0...bff-v1.2.0) (2026-11-08)


### Features

* **prediction:** add ML operations and load characterization ([#234](https://github.com/KEVIN-117/dss-system-architecture/issues/234)) ([3abe620](https://github.com/KEVIN-117/dss-system-architecture/commit/3abe620e77ae3eccfadd264d40e52a5488be483a))

## [1.1.0](https://github.com/KEVIN-117/dss-system-architecture/compare/bff-v1.0.0...bff-v1.1.0) (2026-11-03)


### Features

* **prediction:** publish scoped program dropout predictions ([#150](https://github.com/KEVIN-117/dss-system-architecture/issues/150)) ([#228](https://github.com/KEVIN-117/dss-system-architecture/issues/228)) ([f542e00](https://github.com/KEVIN-117/dss-system-architecture/commit/f542e00e69c18372302669bfe2365e11bc9a5db5))

## 1.0.0 (2026-10-28)


### Features

* **admin:** manage academic closures ([#199](https://github.com/KEVIN-117/dss-system-architecture/issues/199)) ([061b925](https://github.com/KEVIN-117/dss-system-architecture/commit/061b92592bcb54967631ffc32c9c2ccd4a41100d))
* **bff:** integrate DW control service ([#197](https://github.com/KEVIN-117/dss-system-architecture/issues/197)) ([d0aa0cc](https://github.com/KEVIN-117/dss-system-architecture/commit/d0aa0cc41cacb14d3c1417cf7579b10a674200a2))
* **dw-control:** monitor ETL executions and publish image ([#200](https://github.com/KEVIN-117/dss-system-architecture/issues/200)) ([c1515fb](https://github.com/KEVIN-117/dss-system-architecture/commit/c1515fb32ad4aed8f73d6967a187aedb65e72730))
* integrar Admin Portal y actualizar servicios de datos ([3b0334a](https://github.com/KEVIN-117/dss-system-architecture/commit/3b0334aeb6e14e981264c3c0cd89dd4bcd5f60c4))
