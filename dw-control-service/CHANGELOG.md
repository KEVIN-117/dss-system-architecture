# Changelog

## [1.12.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.11.0...dw-control-service-v1.12.0) (2026-12-04)


### Features

* **design-system:** atajos y memoria del tamaño de página (TBL-108) ([#636](https://github.com/KEVIN-117/dss-system-architecture/issues/636)) ([d599dac](https://github.com/KEVIN-117/dss-system-architecture/commit/d599dac3f617378896ebf0af6b7c3b7856d6530d))

## [1.11.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.10.0...dw-control-service-v1.11.0) (2026-12-03)


### Features

* **auth-service:** paginación estándar con Pageable y export de usuarios por keyset (IAM-029) ([#620](https://github.com/KEVIN-117/dss-system-architecture/issues/620)) ([efd7775](https://github.com/KEVIN-117/dss-system-architecture/commit/efd777501c7e548d98c5abe255c3a4c5713e2b02))

## [1.10.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.9.0...dw-control-service-v1.10.0) (2026-12-03)


### Features

* **dw-control-service:** paginar con Pageable/Page y tamaño de página libre (LM-009) ([#615](https://github.com/KEVIN-117/dss-system-architecture/issues/615)) ([eaa0b1e](https://github.com/KEVIN-117/dss-system-architecture/commit/eaa0b1e3712bca77c3d1c67a5c576c2650acc63c))

## [1.9.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.8.0...dw-control-service-v1.9.0) (2026-12-02)


### Features

* **dw-control:** refresco automático de la caché OLAP tras cada publicación (LM-008) ([#599](https://github.com/KEVIN-117/dss-system-architecture/issues/599)) ([c3b6176](https://github.com/KEVIN-117/dss-system-architecture/commit/c3b617670b63a9800f8524baa9aaa1824ca50d4f))

## [1.8.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.7.0...dw-control-service-v1.8.0) (2026-12-01)


### Features

* filtros del servidor en lanzamientos ETL y jobs ML ([#566](https://github.com/KEVIN-117/dss-system-architecture/issues/566)) ([79dd8a2](https://github.com/KEVIN-117/dss-system-architecture/commit/79dd8a296ae16846f3add6453af0379a292b8a31)), closes [#561](https://github.com/KEVIN-117/dss-system-architecture/issues/561)

## [1.7.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.6.2...dw-control-service-v1.7.0) (2026-11-30)


### Features

* orden, búsqueda, filtros y exportación CSV en el servidor (TBL-103) ([#542](https://github.com/KEVIN-117/dss-system-architecture/issues/542)) ([0dbd573](https://github.com/KEVIN-117/dss-system-architecture/commit/0dbd5733073273f33ade457adf9ec940466704db))

## [1.6.2](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.6.1...dw-control-service-v1.6.2) (2026-11-28)


### Bug Fixes

* fix pipeline error in IAM-024 ([#444](https://github.com/KEVIN-117/dss-system-architecture/issues/444)) ([8857260](https://github.com/KEVIN-117/dss-system-architecture/commit/885726079549ed182d249e404359db02c71cd8f9))

## [1.6.1](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.6.0...dw-control-service-v1.6.1) (2026-11-26)


### Bug Fixes

* **dw-control:** agregar reintentos tenacity y repositorio mirror para mitigar 429 de maven central ([2488df7](https://github.com/KEVIN-117/dss-system-architecture/commit/2488df79930569dc7c322fdfc71ff96efa3c4d45))

## [1.6.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.5.0...dw-control-service-v1.6.0) (2026-11-24)


### Features

* **admin-portal:** sección Load Manager e indicador de ETL en el header (LM-007) ([#379](https://github.com/KEVIN-117/dss-system-architecture/issues/379)) ([58e9dd3](https://github.com/KEVIN-117/dss-system-architecture/commit/58e9dd3429ee27d8cb0294f7f765220cb3a8355f))

## [1.6.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.5.0...dw-control-service-v1.6.0) (2026-11-24)


### Features

* **admin-portal:** sección Load Manager e indicador de ETL en el header (LM-007) ([#379](https://github.com/KEVIN-117/dss-system-architecture/issues/379)) ([58e9dd3](https://github.com/KEVIN-117/dss-system-architecture/commit/58e9dd3429ee27d8cb0294f7f765220cb3a8355f))

## [1.5.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.4.0...dw-control-service-v1.5.0) (2026-11-22)


### Features

* **dw-control-service:** API REST del Load Manager y permisos en Keycloak ([#365](https://github.com/KEVIN-117/dss-system-architecture/issues/365)) ([81919b4](https://github.com/KEVIN-117/dss-system-architecture/commit/81919b43b9e71437263529a3055f7d70adb3af0b))
* **dw-control-service:** programaciones cron fuera del horario operativo de la DSA ([#362](https://github.com/KEVIN-117/dss-system-architecture/issues/362)) ([34c3f7e](https://github.com/KEVIN-117/dss-system-architecture/commit/34c3f7e69ed939769301629b0564bb2eababac47))
* **dw-control-service:** programaciones cron fuera del horario operativo de la DSA ([#364](https://github.com/KEVIN-117/dss-system-architecture/issues/364)) ([700147d](https://github.com/KEVIN-117/dss-system-architecture/commit/700147d17d23135172b42173bf636b88d36c6121))

## [1.4.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.3.0...dw-control-service-v1.4.0) (2026-11-22)


### Features

* **iam:** Documentación y limpieza del modelo IAM ([#335](https://github.com/KEVIN-117/dss-system-architecture/issues/335)) ([3b559ef](https://github.com/KEVIN-117/dss-system-architecture/commit/3b559ef12c283d7d67c88de4b845817278f0528e))

## [1.3.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.2.1...dw-control-service-v1.3.0) (2026-11-20)


### Features

* **dw-control-service:** authorization with dss-permissions ([#308](https://github.com/KEVIN-117/dss-system-architecture/issues/308)) ([efdd8d2](https://github.com/KEVIN-117/dss-system-architecture/commit/efdd8d2ce1e17c97d04beff2bca795c329dbb7f1))

## [1.2.1](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.2.0...dw-control-service-v1.2.1) (2026-11-18)


### Bug Fixes

* **prediction:** auditoría PRED-011 — seguridad, robustez de jobs y contrato de features ([#257](https://github.com/KEVIN-117/dss-system-architecture/issues/257)) ([44eea0e](https://github.com/KEVIN-117/dss-system-architecture/commit/44eea0e7d2af3207d186f30d0f422d3c15c19617))

## [1.2.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.1.0...dw-control-service-v1.2.0) (2026-10-30)


### Features

* **data:** add reproducible synthetic OLTP seed generator ([#206](https://github.com/KEVIN-117/dss-system-architecture/issues/206)) ([#219](https://github.com/KEVIN-117/dss-system-architecture/issues/219)) ([b510261](https://github.com/KEVIN-117/dss-system-architecture/commit/b510261fd6b4e45f3e2d987c1480d2656ab74001))

## [1.1.0](https://github.com/KEVIN-117/dss-system-architecture/compare/dw-control-service-v1.0.0...dw-control-service-v1.1.0) (2026-10-25)


### Features

* **dw-control:** establish secure service foundation ([#188](https://github.com/KEVIN-117/dss-system-architecture/issues/188)) ([153be4b](https://github.com/KEVIN-117/dss-system-architecture/commit/153be4bf4dc2c6d91b99ed7dd6c05f52c2d64b64))
* **dw-control:** expose protected closure queries ([#176](https://github.com/KEVIN-117/dss-system-architecture/issues/176)) ([#190](https://github.com/KEVIN-117/dss-system-architecture/issues/190)) ([e46ceb7](https://github.com/KEVIN-117/dss-system-architecture/commit/e46ceb76b7eb1cf707ae5a9a74e2cc575c4c629f))
* **dw-control:** implement audited closure commands ([#177](https://github.com/KEVIN-117/dss-system-architecture/issues/177)) ([#194](https://github.com/KEVIN-117/dss-system-architecture/issues/194)) ([2e33f99](https://github.com/KEVIN-117/dss-system-architecture/commit/2e33f99a3378e046e9e53bc59174429a64a55761))
* **dw-control:** monitor ETL executions and publish image ([#200](https://github.com/KEVIN-117/dss-system-architecture/issues/200)) ([c1515fb](https://github.com/KEVIN-117/dss-system-architecture/commit/c1515fb32ad4aed8f73d6967a187aedb65e72730))
