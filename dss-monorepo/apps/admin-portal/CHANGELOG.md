# Changelog

## [1.33.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.32.0...admin-portal-v1.33.0) (2026-12-06)


### Features

* **design-system:** permitir elegir el nivel de título en ChartFrame y Accordion (UI-106) ([#714](https://github.com/KEVIN-117/dss-system-architecture/issues/714)) ([7876aab](https://github.com/KEVIN-117/dss-system-architecture/commit/7876aabe8ae49dbe9a21f80f69c11a6506985765))

## [1.32.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.31.0...admin-portal-v1.32.0) (2026-12-05)


### Features

* **charts:** hacer accesibles los gráficos y la navegación del pronóstico (PRED-112) ([#704](https://github.com/KEVIN-117/dss-system-architecture/issues/704)) ([a628034](https://github.com/KEVIN-117/dss-system-architecture/commit/a6280349370194653be7eae8b63d441eb6164752))

## [1.31.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.30.0...admin-portal-v1.31.0) (2026-12-05)


### Features

* **charts:** mostrar el pronóstico por facultad y carrera según el rol (PRED-111) ([#695](https://github.com/KEVIN-117/dss-system-architecture/issues/695)) ([7cdd4ea](https://github.com/KEVIN-117/dss-system-architecture/commit/7cdd4ea3db59048f38e637e30382f5decc541fad))

## [1.30.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.29.0...admin-portal-v1.30.0) (2026-12-05)


### Features

* **design-system:** tamaño de página libre con atajos y memoria en portales de autoridad y ML Studio (TBL-109) ([49d6586](https://github.com/KEVIN-117/dss-system-architecture/commit/49d65867f85f3e4a0fc03beb74ce966d340cb152))


### Bug Fixes

* **bff:** rechazar limit y offset fuera de rango en predictionPublication en lugar de recortarlos (TBL-109) ([49d6586](https://github.com/KEVIN-117/dss-system-architecture/commit/49d65867f85f3e4a0fc03beb74ce966d340cb152))

## [1.29.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.28.0...admin-portal-v1.29.0) (2026-12-04)


### Features

* **design-system:** atajos y memoria del tamaño de página (TBL-108) ([#636](https://github.com/KEVIN-117/dss-system-architecture/issues/636)) ([d599dac](https://github.com/KEVIN-117/dss-system-architecture/commit/d599dac3f617378896ebf0af6b7c3b7856d6530d))

## [1.28.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.27.0...admin-portal-v1.28.0) (2026-12-03)


### Features

* **auth-service:** paginación estándar con Pageable y export de usuarios por keyset (IAM-029) ([#620](https://github.com/KEVIN-117/dss-system-architecture/issues/620)) ([efd7775](https://github.com/KEVIN-117/dss-system-architecture/commit/efd777501c7e548d98c5abe255c3a4c5713e2b02))

## [1.27.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.26.0...admin-portal-v1.27.0) (2026-12-03)


### Features

* **dw-control-service:** paginar con Pageable/Page y tamaño de página libre (LM-009) ([#615](https://github.com/KEVIN-117/dss-system-architecture/issues/615)) ([eaa0b1e](https://github.com/KEVIN-117/dss-system-architecture/commit/eaa0b1e3712bca77c3d1c67a5c576c2650acc63c))

## [1.26.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.25.0...admin-portal-v1.26.0) (2026-12-02)


### Features

* **auth-service:** paginar la auditoría con Spring Data y tamaño de página libre (IAM-028) ([#610](https://github.com/KEVIN-117/dss-system-architecture/issues/610)) ([db8cf87](https://github.com/KEVIN-117/dss-system-architecture/commit/db8cf87589d4b863470d2fd8051865ef87e9ad16))

## [1.25.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.24.1...admin-portal-v1.25.0) (2026-12-02)


### Features

* **dw-control:** refresco automático de la caché OLAP tras cada publicación (LM-008) ([#599](https://github.com/KEVIN-117/dss-system-architecture/issues/599)) ([c3b6176](https://github.com/KEVIN-117/dss-system-architecture/commit/c3b617670b63a9800f8524baa9aaa1824ca50d4f))


### Bug Fixes

* creted custom UUID generator, fix this bug for http crypto.randomUUID is not a function ([#595](https://github.com/KEVIN-117/dss-system-architecture/issues/595)) ([29fbeb1](https://github.com/KEVIN-117/dss-system-architecture/commit/29fbeb10cef169c1dcbcb0392b5d6eab1a19cace))

## [1.24.1](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.24.0...admin-portal-v1.24.1) (2026-12-01)


### Bug Fixes

* cierre academico selector bug ([#592](https://github.com/KEVIN-117/dss-system-architecture/issues/592)) ([e57cd82](https://github.com/KEVIN-117/dss-system-architecture/commit/e57cd825b89da970a05577c187fb4ba7b33a5ae1))

## [1.24.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.23.0...admin-portal-v1.24.0) (2026-11-30)


### Features

* filtros del servidor en lanzamientos ETL y jobs ML ([#566](https://github.com/KEVIN-117/dss-system-architecture/issues/566)) ([79dd8a2](https://github.com/KEVIN-117/dss-system-architecture/commit/79dd8a296ae16846f3add6453af0379a292b8a31)), closes [#561](https://github.com/KEVIN-117/dss-system-architecture/issues/561)

## [1.23.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.22.0...admin-portal-v1.23.0) (2026-11-30)


### Features

* limpieza de tablas, mejoras del DataTable y adaptador de URL compartido ([#557](https://github.com/KEVIN-117/dss-system-architecture/issues/557)) ([c3af4ee](https://github.com/KEVIN-117/dss-system-architecture/commit/c3af4ee1d7bd7f0f95b3fcb8cf1ebd6ef92b6e97))

## [1.22.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.21.0...admin-portal-v1.22.0) (2026-11-30)


### Features

* **admin-portal:** tablas grandes en modo servidor con DataTable y Closes ([#550](https://github.com/KEVIN-117/dss-system-architecture/issues/550)) ([0c90aff](https://github.com/KEVIN-117/dss-system-architecture/commit/0c90aff7bf9649a4092396b1d51cff0272b13ef5))

## [1.21.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.20.0...admin-portal-v1.21.0) (2026-11-30)


### Features

* orden, búsqueda, filtros y exportación CSV en el servidor (TBL-103) ([#542](https://github.com/KEVIN-117/dss-system-architecture/issues/542)) ([0dbd573](https://github.com/KEVIN-117/dss-system-architecture/commit/0dbd5733073273f33ade457adf9ec940466704db))

## [1.20.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.19.0...admin-portal-v1.20.0) (2026-11-30)


### Features

* **admin-portal:** Tablas pequeñas de admin-portal (IAM y ML) en modo cliente ([#530](https://github.com/KEVIN-117/dss-system-architecture/issues/530)) ([c30beff](https://github.com/KEVIN-117/dss-system-architecture/commit/c30beffe9aac10fc5d241ac0e5c02af2f4ac6c6f))

## [1.19.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.18.0...admin-portal-v1.19.0) (2026-11-30)


### Features

* Contrato de listas paginadas (ListQuery y Page&lt;T&gt;) en el BFF ([#526](https://github.com/KEVIN-117/dss-system-architecture/issues/526)) ([345a712](https://github.com/KEVIN-117/dss-system-architecture/commit/345a712333957274930a2f5c2bf5a2bbe9f95e98))

## [1.19.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.18.0...admin-portal-v1.19.0) (2026-11-30)


### Features

* Contrato de listas paginadas (ListQuery y Page&lt;T&gt;) en el BFF ([#526](https://github.com/KEVIN-117/dss-system-architecture/issues/526)) ([345a712](https://github.com/KEVIN-117/dss-system-architecture/commit/345a712333957274930a2f5c2bf5a2bbe9f95e98))

## [1.18.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.17.0...admin-portal-v1.18.0) (2026-11-30)


### Features

* **design-system:** DataTable dinámico con TanStack ([#517](https://github.com/KEVIN-117/dss-system-architecture/issues/517)) ([9935dcb](https://github.com/KEVIN-117/dss-system-architecture/commit/9935dcb68c5bc01ce2fc948a0171453a878a09bf)), closes [#510](https://github.com/KEVIN-117/dss-system-architecture/issues/510)

## [1.17.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.16.0...admin-portal-v1.17.0) (2026-11-29)


### Features

* **portales:** paleta oscura seleccionable en portales, Espacio OLAP y gráficos ([#491](https://github.com/KEVIN-117/dss-system-architecture/issues/491)) ([3e3999d](https://github.com/KEVIN-117/dss-system-architecture/commit/3e3999d48d825e3362f4cb5e4b5dba3d62b78272)), closes [#477](https://github.com/KEVIN-117/dss-system-architecture/issues/477)

## [1.16.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.15.0...admin-portal-v1.16.0) (2026-11-29)


### Features

* Contraseña temporal generada desde el admin-portal ([#460](https://github.com/KEVIN-117/dss-system-architecture/issues/460)) ([03dd870](https://github.com/KEVIN-117/dss-system-architecture/commit/03dd870d064aff2ae70b64ce66e704a276ac667c))

## [1.15.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.14.0...admin-portal-v1.15.0) (2026-11-28)


### Features

* entrada a las aplicaciones por portal:* y selector en la landing (IAM-024) ([#436](https://github.com/KEVIN-117/dss-system-architecture/issues/436)) ([573e2f9](https://github.com/KEVIN-117/dss-system-architecture/commit/573e2f930c7a22016c175ac8158a596983afef48))

## [1.14.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.13.0...admin-portal-v1.14.0) (2026-11-28)


### Features

* **auth-service:** contexto académico por permisos en lugar de rol fijo (IAM-023) ([#432](https://github.com/KEVIN-117/dss-system-architecture/issues/432)) ([0c9b3ad](https://github.com/KEVIN-117/dss-system-architecture/commit/0c9b3adb6aff54b6ae804f33fd6ad9c351fb4067))

## [1.13.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.12.0...admin-portal-v1.13.0) (2026-11-28)


### Features

* **admin-portal:** elegir la aplicación del rol (IAM-022) ([#429](https://github.com/KEVIN-117/dss-system-architecture/issues/429)) ([4739a42](https://github.com/KEVIN-117/dss-system-architecture/commit/4739a4275d24a04b60e01511f32370402b077a6a))
* Permisos de acceso a aplicaciones (portal:*) en Keycloak ([#423](https://github.com/KEVIN-117/dss-system-architecture/issues/423)) ([ea109bc](https://github.com/KEVIN-117/dss-system-architecture/commit/ea109bc373ddac78f59765216a497805e3339959))

## [1.12.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.11.0...admin-portal-v1.12.0) (2026-11-26)


### Features

* **admin-portal:** asistente ML Studio, jobs y pronósticos; prediction-service en 18007 ([#403](https://github.com/KEVIN-117/dss-system-architecture/issues/403)) ([1dfff7e](https://github.com/KEVIN-117/dss-system-architecture/commit/1dfff7e5fe010735b11395a421dba42b843d86d3))

## [1.11.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.10.0...admin-portal-v1.11.0) (2026-11-24)


### Features

* **prediction-service:** catálogo de tareas ML y eliminación del requisito DSA ([#389](https://github.com/KEVIN-117/dss-system-architecture/issues/389)) ([cb7f6e0](https://github.com/KEVIN-117/dss-system-architecture/commit/cb7f6e016877a58df1c3ca229db8fcaff1376460))

## [1.10.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.9.0...admin-portal-v1.10.0) (2026-11-24)


### Features

* **admin-portal:** sección Load Manager e indicador de ETL en el header (LM-007) ([#379](https://github.com/KEVIN-117/dss-system-architecture/issues/379)) ([58e9dd3](https://github.com/KEVIN-117/dss-system-architecture/commit/58e9dd3429ee27d8cb0294f7f765220cb3a8355f))

## [1.9.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.8.0...admin-portal-v1.9.0) (2026-11-22)


### Features

* **load-manager:** Implementado Hop Server como motor de ejecución del proyecto ETL ([#357](https://github.com/KEVIN-117/dss-system-architecture/issues/357)) ([285b9e4](https://github.com/KEVIN-117/dss-system-architecture/commit/285b9e408de4d764ae0763152bac0bfdd2693410))
* **ui-ux:** ui mejorado ([c056617](https://github.com/KEVIN-117/dss-system-architecture/commit/c0566170e0ff228d12531b1ee987482a239b6c78))

## [1.8.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.7.0...admin-portal-v1.8.0) (2026-11-22)


### Features

* **iam:** Documentación y limpieza del modelo IAM ([#335](https://github.com/KEVIN-117/dss-system-architecture/issues/335)) ([3b559ef](https://github.com/KEVIN-117/dss-system-architecture/commit/3b559ef12c283d7d67c88de4b845817278f0528e))

## [1.7.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.6.0...admin-portal-v1.7.0) (2026-11-21)


### Features

* **Admin-portal:** gestión de clientes y vista de auditoría ([#332](https://github.com/KEVIN-117/dss-system-architecture/issues/332)) ([e7a9f55](https://github.com/KEVIN-117/dss-system-architecture/commit/e7a9f553650e45d816b500bb6f5412802fd7747b))

## [1.6.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.5.0...admin-portal-v1.6.0) (2026-11-20)


### Features

* **Admin-portal:** gestión de roles y permisos ([#330](https://github.com/KEVIN-117/dss-system-architecture/issues/330)) ([7a74b91](https://github.com/KEVIN-117/dss-system-architecture/commit/7a74b9192561bafdf2b35696e84e3444d71bfe39))
* **Admin-portal:** users management ([#327](https://github.com/KEVIN-117/dss-system-architecture/issues/327)) ([638d675](https://github.com/KEVIN-117/dss-system-architecture/commit/638d675395f2156bf4766543c5ee187cd9d7e30c))

## [1.5.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.4.1...admin-portal-v1.5.0) (2026-11-20)


### Features

* **bff:** resolver permisos desde el token y eliminar el modelo fijo ([#316](https://github.com/KEVIN-117/dss-system-architecture/issues/316)) ([5a054b2](https://github.com/KEVIN-117/dss-system-architecture/commit/5a054b26b22a2333757f1ad641043b18b0724a4e))

## [1.4.1](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.4.0...admin-portal-v1.4.1) (2026-11-18)


### Bug Fixes

* fixed test and lint on apps ([ab889b1](https://github.com/KEVIN-117/dss-system-architecture/commit/ab889b1f8dece67a7599893037d9823be830c534))
* fixed test and lint on apps ([855e064](https://github.com/KEVIN-117/dss-system-architecture/commit/855e0646d3e541869c0607a1903dbdae7cad82b3))
* **prediction:** auditoría PRED-011 — seguridad, robustez de jobs y contrato de features ([#257](https://github.com/KEVIN-117/dss-system-architecture/issues/257)) ([44eea0e](https://github.com/KEVIN-117/dss-system-architecture/commit/44eea0e7d2af3207d186f30d0f422d3c15c19617))

## [1.4.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.3.0...admin-portal-v1.4.0) (2026-11-10)


### Features

* **prediction:** permitir carga de datasets preparados para entrenamiento ML ([#251](https://github.com/KEVIN-117/dss-system-architecture/issues/251)) ([0812d21](https://github.com/KEVIN-117/dss-system-architecture/commit/0812d210dad92261fcb087686d250d63525a8d1a))

## [1.3.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.2.0...admin-portal-v1.3.0) (2026-11-10)


### Features

* **frontend:** conectar analítica académica del Director ([#159](https://github.com/KEVIN-117/dss-system-architecture/issues/159)) ([#242](https://github.com/KEVIN-117/dss-system-architecture/issues/242)) ([ea33bdf](https://github.com/KEVIN-117/dss-system-architecture/commit/ea33bdf357b69daa5c4d2378a1d7d7377514691c))

## [1.2.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.1.0...admin-portal-v1.2.0) (2026-11-08)


### Features

* **frontend:** conectar Rector Dashboard con analítica institucional ([#238](https://github.com/KEVIN-117/dss-system-architecture/issues/238)) ([cdc8e08](https://github.com/KEVIN-117/dss-system-architecture/commit/cdc8e08c675ea40583e3284be0f4d171e5269aad))

## [1.1.0](https://github.com/KEVIN-117/dss-system-architecture/compare/admin-portal-v1.0.0...admin-portal-v1.1.0) (2026-11-06)


### Features

* **prediction:** add ML operations and load characterization ([#234](https://github.com/KEVIN-117/dss-system-architecture/issues/234)) ([3abe620](https://github.com/KEVIN-117/dss-system-architecture/commit/3abe620e77ae3eccfadd264d40e52a5488be483a))

## 1.0.0 (2026-10-28)


### Features

* **admin:** manage academic closures ([#199](https://github.com/KEVIN-117/dss-system-architecture/issues/199)) ([061b925](https://github.com/KEVIN-117/dss-system-architecture/commit/061b92592bcb54967631ffc32c9c2ccd4a41100d))
* **dw-control:** monitor ETL executions and publish image ([#200](https://github.com/KEVIN-117/dss-system-architecture/issues/200)) ([c1515fb](https://github.com/KEVIN-117/dss-system-architecture/commit/c1515fb32ad4aed8f73d6967a187aedb65e72730))
* integrar Admin Portal y actualizar servicios de datos ([3b0334a](https://github.com/KEVIN-117/dss-system-architecture/commit/3b0334aeb6e14e981264c3c0cd89dd4bcd5f60c4))
