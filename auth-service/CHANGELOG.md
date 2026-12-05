# Changelog

## [1.21.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.20.0...auth-service-v1.21.0) (2026-12-05)


### Features

* **prediction-service:** exigir prediction:results:read para ver el riesgo por estudiante (EXP-011) ([#671](https://github.com/KEVIN-117/dss-system-architecture/issues/671)) ([da5388f](https://github.com/KEVIN-117/dss-system-architecture/commit/da5388f68279afb1c59a1bd040f12cb82d76e17d))

## [1.20.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.19.0...auth-service-v1.20.0) (2026-12-04)


### Features

* **academic-analytics:** exigir reports:export para exportar reportes y OLAP (EXP-005) ([#657](https://github.com/KEVIN-117/dss-system-architecture/issues/657)) ([00d2ca1](https://github.com/KEVIN-117/dss-system-architecture/commit/00d2ca17a31a1c238df5989112552abf971439ea))

## [1.19.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.18.0...auth-service-v1.19.0) (2026-12-03)


### Features

* **auth-service:** paginación estándar con Pageable y export de usuarios por keyset (IAM-029) ([#620](https://github.com/KEVIN-117/dss-system-architecture/issues/620)) ([efd7775](https://github.com/KEVIN-117/dss-system-architecture/commit/efd777501c7e548d98c5abe255c3a4c5713e2b02))

## [1.18.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.17.0...auth-service-v1.18.0) (2026-12-02)


### Features

* **auth-service:** paginar la auditoría con Spring Data y tamaño de página libre (IAM-028) ([#610](https://github.com/KEVIN-117/dss-system-architecture/issues/610)) ([db8cf87](https://github.com/KEVIN-117/dss-system-architecture/commit/db8cf87589d4b863470d2fd8051865ef87e9ad16))

## [1.17.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.16.0...auth-service-v1.17.0) (2026-12-02)


### Features

* **dw-control:** refresco automático de la caché OLAP tras cada publicación (LM-008) ([#599](https://github.com/KEVIN-117/dss-system-architecture/issues/599)) ([c3b6176](https://github.com/KEVIN-117/dss-system-architecture/commit/c3b617670b63a9800f8524baa9aaa1824ca50d4f))

## [1.16.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.15.0...auth-service-v1.16.0) (2026-12-01)


### Features

* Asignar los permisos de exportación CSV a roles y aplicar sus migraciones ([#571](https://github.com/KEVIN-117/dss-system-architecture/issues/571)) ([925ab4d](https://github.com/KEVIN-117/dss-system-architecture/commit/925ab4d9c86c401cd20307f3aae96d298f71d003))

## [1.15.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.14.0...auth-service-v1.15.0) (2026-11-30)


### Features

* orden, búsqueda, filtros y exportación CSV en el servidor (TBL-103) ([#542](https://github.com/KEVIN-117/dss-system-architecture/issues/542)) ([0dbd573](https://github.com/KEVIN-117/dss-system-architecture/commit/0dbd5733073273f33ade457adf9ec940466704db))

## [1.14.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.13.0...auth-service-v1.14.0) (2026-11-29)


### Features

* Contraseña temporal generada desde el admin-portal ([#460](https://github.com/KEVIN-117/dss-system-architecture/issues/460)) ([03dd870](https://github.com/KEVIN-117/dss-system-architecture/commit/03dd870d064aff2ae70b64ce66e704a276ac667c))

## [1.13.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.12.0...auth-service-v1.13.0) (2026-11-29)


### Features

* Retirar KEYCLOAK_PORTAL_ROLES y documentar roles por aplicación ([#446](https://github.com/KEVIN-117/dss-system-architecture/issues/446)) ([a486427](https://github.com/KEVIN-117/dss-system-architecture/commit/a486427fe49de2c3764cf3fe35f9a6d3aa5b38d9))

## [1.12.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.11.0...auth-service-v1.12.0) (2026-11-28)


### Features

* **auth-service:** contexto académico por permisos en lugar de rol fijo (IAM-023) ([#432](https://github.com/KEVIN-117/dss-system-architecture/issues/432)) ([0c9b3ad](https://github.com/KEVIN-117/dss-system-architecture/commit/0c9b3adb6aff54b6ae804f33fd6ad9c351fb4067))

## [1.11.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.10.0...auth-service-v1.11.0) (2026-11-28)


### Features

* Permisos de acceso a aplicaciones (portal:*) en Keycloak ([#423](https://github.com/KEVIN-117/dss-system-architecture/issues/423)) ([ea109bc](https://github.com/KEVIN-117/dss-system-architecture/commit/ea109bc373ddac78f59765216a497805e3339959))

## [1.10.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.9.0...auth-service-v1.10.0) (2026-11-26)


### Features

* Permisos de acceso a aplicaciones (portal:*) en Keycloak ([#420](https://github.com/KEVIN-117/dss-system-architecture/issues/420)) ([90e976a](https://github.com/KEVIN-117/dss-system-architecture/commit/90e976a4a18c2259d67478f0d53733d77993f0f7))

## [1.9.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.8.0...auth-service-v1.9.0) (2026-11-24)


### Features

* **bff, ml-connector, keycloak:** rutas /api/admin/ml/** y permiso prediction:forecast:read ([#399](https://github.com/KEVIN-117/dss-system-architecture/issues/399)) ([1806f1f](https://github.com/KEVIN-117/dss-system-architecture/commit/1806f1f690c389badccce6819cbea9034292d16f))

## [1.8.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.7.0...auth-service-v1.8.0) (2026-11-22)


### Features

* **iam:** Documentación y limpieza del modelo IAM ([#335](https://github.com/KEVIN-117/dss-system-architecture/issues/335)) ([3b559ef](https://github.com/KEVIN-117/dss-system-architecture/commit/3b559ef12c283d7d67c88de4b845817278f0528e))

## [1.7.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.6.0...auth-service-v1.7.0) (2026-11-20)


### Features

* **auth-service:** completed event handler keycloak-webhook ([#307](https://github.com/KEVIN-117/dss-system-architecture/issues/307)) ([9069bc8](https://github.com/KEVIN-117/dss-system-architecture/commit/9069bc84de1d4a4c0f49ea7db24ae0889f1fd0a7))

## [1.6.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.5.0...auth-service-v1.6.0) (2026-11-20)


### Features

* **auth-service:** Permitir varios contextos académicos por usuario ([#304](https://github.com/KEVIN-117/dss-system-architecture/issues/304)) ([6a6b460](https://github.com/KEVIN-117/dss-system-architecture/commit/6a6b4609e60894f4c352b3ef0535575bcf437966))

## [1.5.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.4.0...auth-service-v1.5.0) (2026-11-20)


### Features

* **auth-service:** API de gestión de clientes (aplicaciones) en auth-service ([#302](https://github.com/KEVIN-117/dss-system-architecture/issues/302)) ([aca1a0e](https://github.com/KEVIN-117/dss-system-architecture/commit/aca1a0e5a05bd0cd580958a3295da5ea9e8746d1))

## [1.4.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.3.0...auth-service-v1.4.0) (2026-11-20)


### Features

* **auth-service:** API de gestión de roles y permisos en auth-service ([#300](https://github.com/KEVIN-117/dss-system-architecture/issues/300)) ([a42d51e](https://github.com/KEVIN-117/dss-system-architecture/commit/a42d51ee00c76f6a693918d1be3e6319fe4667a7))

## [1.3.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.2.0...auth-service-v1.3.0) (2026-11-20)


### Features

* **auth-service:** Persistir la auditoría de operaciones administrativas ([#297](https://github.com/KEVIN-117/dss-system-architecture/issues/297)) ([bad9d94](https://github.com/KEVIN-117/dss-system-architecture/commit/bad9d94188122a2ba7579ec9fc0a26e04a4349b5))

## [1.2.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.1.0...auth-service-v1.2.0) (2026-11-20)


### Features

* implemented keycloak admin api adapter ([#294](https://github.com/KEVIN-117/dss-system-architecture/issues/294)) ([3186665](https://github.com/KEVIN-117/dss-system-architecture/commit/31866659b8e0f9f76b195d75d71cf904d5b85904))

## [1.1.0](https://github.com/KEVIN-117/dss-system-architecture/compare/auth-service-v1.0.0...auth-service-v1.1.0) (2026-10-22)


### Features

* integrar Admin Portal y actualizar servicios de datos ([3b0334a](https://github.com/KEVIN-117/dss-system-architecture/commit/3b0334aeb6e14e981264c3c0cd89dd4bcd5f60c4))

## 1.0.0 (2026-10-19)


### Bug Fixes

* **auth:** retry transient Maven Central errors ([#171](https://github.com/KEVIN-117/dss-system-architecture/issues/171)) ([15de171](https://github.com/KEVIN-117/dss-system-architecture/commit/15de1717be31c396b1d50432ca6d85d0a1fdbfac))
