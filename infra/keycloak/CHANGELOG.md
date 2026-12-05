# Changelog

## [1.17.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.16.0...keycloak-v1.17.0) (2026-12-05)


### Features

* **prediction-service:** exigir prediction:results:read para ver el riesgo por estudiante (EXP-011) ([#671](https://github.com/KEVIN-117/dss-system-architecture/issues/671)) ([da5388f](https://github.com/KEVIN-117/dss-system-architecture/commit/da5388f68279afb1c59a1bd040f12cb82d76e17d))

## [1.16.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.15.0...keycloak-v1.16.0) (2026-12-04)


### Features

* **academic-analytics:** exigir reports:export para exportar reportes y OLAP (EXP-005) ([#657](https://github.com/KEVIN-117/dss-system-architecture/issues/657)) ([00d2ca1](https://github.com/KEVIN-117/dss-system-architecture/commit/00d2ca17a31a1c238df5989112552abf971439ea))

## [1.15.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.14.0...keycloak-v1.15.0) (2026-12-02)


### Features

* **dw-control:** refresco automático de la caché OLAP tras cada publicación (LM-008) ([#599](https://github.com/KEVIN-117/dss-system-architecture/issues/599)) ([c3b6176](https://github.com/KEVIN-117/dss-system-architecture/commit/c3b617670b63a9800f8524baa9aaa1824ca50d4f))

## [1.14.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.13.0...keycloak-v1.14.0) (2026-12-01)


### Features

* Asignar los permisos de exportación CSV a roles y aplicar sus migraciones ([#571](https://github.com/KEVIN-117/dss-system-architecture/issues/571)) ([925ab4d](https://github.com/KEVIN-117/dss-system-architecture/commit/925ab4d9c86c401cd20307f3aae96d298f71d003))

## [1.13.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.12.0...keycloak-v1.13.0) (2026-11-30)


### Features

* orden, búsqueda, filtros y exportación CSV en el servidor (TBL-103) ([#542](https://github.com/KEVIN-117/dss-system-architecture/issues/542)) ([0dbd573](https://github.com/KEVIN-117/dss-system-architecture/commit/0dbd5733073273f33ade457adf9ec940466704db))

## [1.12.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.11.0...keycloak-v1.12.0) (2026-11-30)


### Features

* Tema de Keycloak con paleta oscura seleccionable ([#504](https://github.com/KEVIN-117/dss-system-architecture/issues/504)) ([a8519ab](https://github.com/KEVIN-117/dss-system-architecture/commit/a8519aba84eb8d016d2364c56d11b2d7fd1f530b))

## [1.11.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.10.0...keycloak-v1.11.0) (2026-11-29)


### Features

* Contraseña temporal generada desde el admin-portal ([#460](https://github.com/KEVIN-117/dss-system-architecture/issues/460)) ([03dd870](https://github.com/KEVIN-117/dss-system-architecture/commit/03dd870d064aff2ae70b64ce66e704a276ac667c))

## [1.10.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.9.0...keycloak-v1.10.0) (2026-11-29)


### Features

* Retirar KEYCLOAK_PORTAL_ROLES y documentar roles por aplicación ([#446](https://github.com/KEVIN-117/dss-system-architecture/issues/446)) ([a486427](https://github.com/KEVIN-117/dss-system-architecture/commit/a486427fe49de2c3764cf3fe35f9a6d3aa5b38d9))

## [1.9.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.8.0...keycloak-v1.9.0) (2026-11-26)


### Features

* Permisos de acceso a aplicaciones (portal:*) en Keycloak ([#420](https://github.com/KEVIN-117/dss-system-architecture/issues/420)) ([90e976a](https://github.com/KEVIN-117/dss-system-architecture/commit/90e976a4a18c2259d67478f0d53733d77993f0f7))

## [1.8.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.7.0...keycloak-v1.8.0) (2026-11-24)


### Features

* **bff, ml-connector, keycloak:** rutas /api/admin/ml/** y permiso prediction:forecast:read ([#399](https://github.com/KEVIN-117/dss-system-architecture/issues/399)) ([1806f1f](https://github.com/KEVIN-117/dss-system-architecture/commit/1806f1f690c389badccce6819cbea9034292d16f))

## [1.7.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.6.0...keycloak-v1.7.0) (2026-11-22)


### Features

* **dw-control-service:** API REST del Load Manager y permisos en Keycloak ([#365](https://github.com/KEVIN-117/dss-system-architecture/issues/365)) ([81919b4](https://github.com/KEVIN-117/dss-system-architecture/commit/81919b43b9e71437263529a3055f7d70adb3af0b))

## [1.6.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.5.1...keycloak-v1.6.0) (2026-11-22)


### Features

* **iam:** Documentación y limpieza del modelo IAM ([#335](https://github.com/KEVIN-117/dss-system-architecture/issues/335)) ([3b559ef](https://github.com/KEVIN-117/dss-system-architecture/commit/3b559ef12c283d7d67c88de4b845817278f0528e))

## [1.5.1](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.5.0...keycloak-v1.5.1) (2026-11-20)


### Bug Fixes

* **keycloak:** permitir callback y logout del BFF en la IP pública ([#323](https://github.com/KEVIN-117/dss-system-architecture/issues/323)) ([b1a2d7b](https://github.com/KEVIN-117/dss-system-architecture/commit/b1a2d7b601d7040897e698266f19861b844f15bd))

## [1.5.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.4.0...keycloak-v1.5.0) (2026-11-20)


### Features

* **prediction-service:** authorization with permission and many academic context ([#314](https://github.com/KEVIN-117/dss-system-architecture/issues/314)) ([df0136a](https://github.com/KEVIN-117/dss-system-architecture/commit/df0136aae1984d0a99d48c84a66681b3839bf507))

## [1.4.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.3.0...keycloak-v1.4.0) (2026-11-19)


### Features

* Admin api service enabled ([#291](https://github.com/KEVIN-117/dss-system-architecture/issues/291)) ([eb816dd](https://github.com/KEVIN-117/dss-system-architecture/commit/eb816dd31f589adb3348302169d292bf6d993377))

## [1.3.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.2.0...keycloak-v1.3.0) (2026-10-25)


### Features

* **bff:** integrate DW control service ([#197](https://github.com/KEVIN-117/dss-system-architecture/issues/197)) ([d0aa0cc](https://github.com/KEVIN-117/dss-system-architecture/commit/d0aa0cc41cacb14d3c1417cf7579b10a674200a2))

## [1.2.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.1.0...keycloak-v1.2.0) (2026-10-22)


### Features

* **dw-control:** establish secure service foundation ([#188](https://github.com/KEVIN-117/dss-system-architecture/issues/188)) ([153be4b](https://github.com/KEVIN-117/dss-system-architecture/commit/153be4bf4dc2c6d91b99ed7dd6c05f52c2d64b64))

## [1.1.0](https://github.com/KEVIN-117/dss-system-architecture/compare/keycloak-v1.0.0...keycloak-v1.1.0) (2026-10-22)


### Features

* integrar Admin Portal y actualizar servicios de datos ([3b0334a](https://github.com/KEVIN-117/dss-system-architecture/commit/3b0334aeb6e14e981264c3c0cd89dd4bcd5f60c4))

## 1.0.0 (2026-10-19)


### Features

* refine academic Header and automate container releases ([#165](https://github.com/KEVIN-117/dss-system-architecture/issues/165)) ([e726525](https://github.com/KEVIN-117/dss-system-architecture/commit/e7265250c3c217c5cdc3a247a01180eb625e8225))
