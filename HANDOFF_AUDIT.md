# Auditoría Técnica e Inventario de Entrega — El Negocio en el Bolsillo (ENB)

**Fecha de auditoría:** 2026-12-13  
**Alcance:** Inspección integral del repositorio actual de ENB sin modificar el código de la aplicación, la arquitectura, las reglas de seguridad ni los datos de Firestore.  
**Objetivo:** Entregar una radiografía fiel y accionable para que un desarrollador externo continúe el proyecto e implemente la integración real de **Mercado Pago**.

---

## 1. Inventario completo del código fuente (131 archivos auditados)

> Nota: el conteo excluye `node_modules/`, `dist/`, `.git/` y directorios internos del entorno de desarrollo. Los archivos creados para esta entrega (`README.md`, `HANDOFF_AUDIT.md`) y la actualización de `.env.example` no alteran ningún módulo ejecutable.

### 1.1 Archivos raíz de configuración, reglas, pruebas y documentación (19 archivos)

| Archivo | Tipo | Función principal | Dependencias | Estado |
| :--- | :--- | :--- | :--- | :--- |
| `package.json` | Configuración | Manifiesto npm, scripts (`dev`, `build`, `lint`, `test:unit`, `test:rules`) y dependencias. | Ecosistema Node/Vite/Firebase | Completo *(nombre/versión de plantilla `react-example`/`0.0.0`; contiene 3 deps no usadas)* |
| `bun.lock` | Configuración | Lockfile de resolución determinística de dependencias (Bun). | `package.json` | Completo |
| `tsconfig.json` | Configuración | Configuración del compilador TypeScript (`ES2022`, `react-jsx`, `noEmit`). | `vite/client`, `vite-plugin-pwa/client` | Completo |
| `vite.config.ts` | Configuración | Bundler Vite, Tailwind v4, `VitePWA` (Workbox + manifest) y copia de `src/assets`. | `@vitejs/plugin-react`, `@tailwindcss/vite`, `vite-plugin-pwa` | Completo |
| `eslint.config.js` | Configuración | Configuración Flat ESLint para auditar `firestore.rules`. | `@firebase/eslint-plugin-security-rules` | Completo |
| `index.html` | Ejecutable / Entrada | Documento HTML raíz, metadatos SEO/OG, fuentes Google Fonts y carga de `/src/main.tsx`. | `/src/main.tsx`, `/manifest.webmanifest`, iconos en `public/` | Completo |
| `metadata.json` | Configuración | Metadatos de la app para el entorno de publicación/AI Studio. | — | Completo *(declara capacidad Gemini aunque Luxy es local)* |
| `.gitignore` | Configuración | Exclusiones de Git (`node_modules`, `dist`, `.env*`, etc.). | — | Funcional *(no excluye `dev-dist/` ni `DRAFT_firestore.rules`)* |
| `.env.example` | Configuración | Plantilla de variables de entorno sin secretos (actualizada para entrega). | — | Completo |
| `firebase.json` | Configuración | Apunta a `firestore.rules` y configura el emulador local de Firestore (`127.0.0.1:8080`). | `firestore.rules` | Completo |
| `firebase-applet-config.json` | Configuración | Configuración web pública del cliente Firebase (incluye `firestoreDatabaseId` nombrada). | Consumido por `src/firebase/config.ts` | Completo *(revisar estrategia por ambiente antes de publicar en repo público)* |
| `firebase-blueprint.json` | Documentación / Esquema | Blueprint JSON formal de las **42 colecciones** y entidades de Firestore. | Sincronizado con `firestore.rules` | Completo |
| `firestore.rules` | Reglas de seguridad | Reglas de seguridad Firestore v2 (2.259 líneas, 42 colecciones, RBAC 5 roles, ledgers inmutables, bloqueo anti-bypass de suscripciones). | Desplegado en Firestore | Completo y verificado |
| `DRAFT_firestore.rules` | Archivo legado | Borrador anterior de reglas (1.317 líneas). **No referenciado** por `firebase.json`. | Ninguna | Obsoleto / residual *(conservar hasta limpieza acordada)* |
| `firestore.rules.test.ts` | Pruebas | Suite estática de contrato de seguridad (verifica 42 colecciones, Dirty Dozen, aislamiento `employee`, bloqueo de planes pagos). | `firestore.rules`, `firebase-blueprint.json`, `node:test` | Completo (pasa) |
| `firestore.emulator.test.ts` | Pruebas | Suite funcional contra Firebase Emulator (602 líneas; cubre 23 colecciones base y RBAC). | `@firebase/rules-unit-testing`, `firebase/firestore`, `firestore.rules` | Parcial *(cubre 23 de las 42 colecciones; requiere Java + Firebase CLI)* |
| `ROLES_MATRIX.md` | Documentación | Matriz RBAC detallada por módulo y rol. | — | Desfasada levemente *(indica 36 colecciones; hoy hay 42)* |
| `security_spec.md` | Documentación | Especificación de invariantes Zero-Trust y los 12 ataques "Dirty Dozen". | — | Completo |
| `walkthrough.md` | Documentación | Resumen de hallazgos de seguridad corregidos y pruebas PoC. | — | Completo *(menciona 38 colecciones de etapa previa)* |

### 1.2 Recursos públicos y artefactos generados (11 archivos)

| Archivo | Tipo | Función principal | Dependencias | Estado |
| :--- | :--- | :--- | :--- | :--- |
| `public/manifest.webmanifest` | Configuración PWA | Web App Manifest (nombre, íconos, colores, modo `standalone`). | Referenciado por `index.html` | Completo |
| `public/icon.svg` | Recurso estático | Ícono vectorial del sitio. | `index.html`, `vite.config.ts` | Completo |
| `public/apple-touch-icon.png` | Recurso estático | Ícono PWA para iOS. | `index.html`, `vite.config.ts` | Completo |
| `public/pwa-192x192.png` | Recurso estático | Ícono PWA 192x192. | `manifest.webmanifest`, `vite.config.ts` | Completo |
| `public/pwa-512x512.png` | Recurso estático | Ícono PWA 512x512. | `manifest.webmanifest`, `vite.config.ts` | Completo |
| `public/pwa-maskable-512x512.png` | Recurso estático | Ícono maskable PWA 512x512. | `manifest.webmanifest`, `vite.config.ts` | Completo |
| `public/assets/aistudio/4BDA15ED-589F-43A4-84B6-21528EBBF446_f3b132ec.png` | Recurso estático | Logotipo oficial de ENB usado en splash, cabecera, favicon y OG. | `BrandLogo.tsx`, `index.html`, `vite.config.ts` | En uso |
| `public/assets/aistudio/Paste_December_05__2026_-_8_57AM_ec225359` | Recurso residual | Imagen pegada sin extensión. **Sin referencias en código**. | Ninguna | Huérfano / residual |
| `public/assets/aistudio/Paste_December_05__2026_-_9_37AM_643e5f0b` | Recurso residual | Imagen pegada sin extensión. **Sin referencias en código**. | Ninguna | Huérfano / residual |
| `dev-dist/sw.js` | Generado (dev) | Service Worker generado por `vite-plugin-pwa` en modo desarrollo. | `vite.config.ts` (`devOptions.enabled`) | Generado automáticamente |
| `dev-dist/workbox-afac4cd2.js` | Generado (dev) | Runtime Workbox generado en modo desarrollo. | `dev-dist/sw.js` | Generado automáticamente |

### 1.3 Raíz de `src/` y assets internos (4 archivos)

| Archivo | Tipo | Función principal | Dependencias | Estado |
| :--- | :--- | :--- | :--- | :--- |
| `src/main.tsx` | Código ejecutable | Punto de entrada React (`createRoot`) y registro del Service Worker (`virtual:pwa-register`). | `react-dom/client`, `./App.tsx`, `./index.css` | Completo |
| `src/index.css` | Estilos globales | Importación de Tailwind CSS v4, tokens institucionales azul cobalto (`--enb-*`), animaciones y soporte `safe-area` / impresión. | `@import "tailwindcss"` | Completo |
| `src/App.tsx` | Código ejecutable | Orquestador global (3.206 líneas): sesión Auth, membresía activa, 15+ suscripciones Firestore, entorno demo aislado DEV, enrutamiento de 18 vistas y conexión de handlers. | Todos los servicios Firebase, módulos de dominio y vistas en `src/components/` | Completo *(archivo extenso; candidato futuro a modularización)* |
| `src/assets/images/luxy_assistant_fox_1796656981507.jpg` | Recurso estático | Avatar oficial de la mascota/copiloto **Luxy**. | `src/components/LuxyAvatar.tsx` | En uso |

### 1.4 Hooks personalizados (`src/hooks/`, 3 archivos)

| Archivo | Tipo | Función principal | Dependencias | Estado |
| :--- | :--- | :--- | :--- | :--- |
| `src/hooks/useOfflineContingency.ts` | Código ejecutable | Gestiona cola offline en `localStorage`, snapshot local y sincronización manual/automática con servidor. | `react`, `offlineContingency`, `types`, `stage2Validation`, `offlineSyncService` | Completo |
| `src/hooks/useOnlineStatus.ts` | Código ejecutable | Escucha eventos `online`/`offline` del navegador. | `react` | Completo |
| `src/hooks/usePWAInstall.ts` | Código ejecutable | Captura `beforeinstallprompt`, detecta modo standalone e iOS Safari. | `react` | Completo |

### 1.5 Servicios Firebase y Firestore (`src/firebase/`, 15 archivos)

| Archivo | Tipo | Función principal | Dependencias | Estado |
| :--- | :--- | :--- | :--- | :--- |
| `src/firebase/config.ts` | Código ejecutable | Inicializa Firebase App, Auth (`es`, Google) y Firestore con base nombrada (`firestoreDatabaseId`) + `memoryLocalCache()`. | `firebase/app`, `firebase/auth`, `firebase/firestore`, `firebase-applet-config.json` | Completo |
| `src/firebase/errors.ts` | Código ejecutable | Estandariza errores Firestore/Auth en español (`handleFirestoreError`, `getFriendlyErrorMessage`, `translateAuthError`). | `./config` | Completo |
| `src/firebase/authService.ts` | Código ejecutable | Google Sign-In, registro/login por email, recuperación, reenvío/verificación de correo y sincronización `/users/{uid}`. | `./config`, `./errors`, `validation`, `firebase/auth`, `firebase/firestore` | Completo |
| `src/firebase/businessService.ts` | Código ejecutable | Creación atómica de comercio + dueño, suscripción en vivo a membresías y rol propio (revocación inmediata), configuración y alta/edición de miembros. | `./config`, `./errors`, `./stage6Service`, `types`, `validation`, `stage3Analytics` | Completo |
| `src/firebase/productService.ts` | Código ejecutable | Suscripciones y CRUD de categorías/productos, ajuste atómico de stock + `inventoryMovements`, aumentos masivos + `priceHistory` e importación CSV por lotes. | `./config`, `./errors`, `./stage6Service`, `types`, `validation` | Completo |
| `src/firebase/salesService.ts` | Código ejecutable | Transacción atómica de venta (`sales`, `items`, stock, `inventoryMovements`, `cashMovements` para cobro simple o dividido, deuda de cliente), anulación y pedidos. | `./config`, `./errors`, `./stage6Service`, `paymentAccounts`, `stage2Validation`, `types`, `validation` | Completo |
| `src/firebase/financeService.ts` | Código ejecutable | Sesiones de caja por turno (apertura, cierre automático/arqueo), movimientos unificados/transferencias internas, compras atómicas con recepción de stock y gastos. | `./config`, `./errors`, `./stage6Service`, `stage2Validation`, `types`, `validation` | Completo |
| `src/firebase/moduleReadinessService.ts` | Código ejecutable | Contadores operativos, CRUD de clientes/proveedores, cobro de cuenta corriente (`clientPayments`) y restauración de backups en lotes con verificación RBAC. | `./config`, `./errors`, `./stage6Service`, `paymentAccounts`, `stage5Tools`, `types`, `validation` | Completo |
| `src/firebase/stage6Service.ts` | Código ejecutable | Registro y lectura de `auditLogs`, `priceHistory`, `clientPayments`, estado de `alerts` y lectura/escritura segura de `subscriptions`. | `./config`, `./errors`, `stage6Alerts`, `types`, `validation` | Completo *(suscripciones pagas quedan en `pending_payment` sin webhook)* |
| `src/firebase/stage65Service.ts` | Código ejecutable | Preferencias analíticas, lectura paginada/cacheada de ventas para inteligencia, agenda semanal de proveedores, lista de compras y conversión a compra. | `./config`, `./errors`, `./stage6Service`, `stage65Purchasing`, `stage2Validation`, `types`, `validation` | Completo |
| `src/firebase/stage7Service.ts` | Código ejecutable | Suscripción, creación (`draft`/`prepared`), edición y confirmación explícita de envío (`sent`) en `communications`. | `./config`, `./errors`, `./stage6Service`, `stage7Communications`, `types`, `validation` | Completo |
| `src/firebase/staffService.ts` | Código ejecutable | Servicio integral de Personal (1.824 líneas): `employees`, `workSchedules`, `attendanceRecords`, `staffRequests`, `staffTasks`, `staffTaskTemplates`, `staffPayments` (con vinculación opcional a caja/gasto), `staffNotifications`, estimaciones y overrides laborales. | `./config`, `./errors`, `./stage6Service`, `stage9Staff`, `stage2Validation`, `paymentAccounts`, `types`, `validation` | Completo |
| `src/firebase/financialIntelligenceService.ts` | Código ejecutable | Persistencia y suscripción de `fiscalProfile` y `taxObligations` (calendario fiscal argentino). | `./config`, `./errors`, `./stage6Service`, `financialIntelligence`, `types`, `validation` | Completo |
| `src/firebase/marketComparatorService.ts` | Código ejecutable | Persistencia de competidores (`marketCompetitors`) y relevamientos de precios (`competitorPrices`). | `./config`, `./errors`, `./stage6Service`, `marketPriceComparator`, `types`, `validation` | Completo |
| `src/firebase/offlineSyncService.ts` | Código ejecutable | Reconciliación con servidor de ventas/movimientos/gastos encolados offline y rebase de precios al catálogo vigente. | `./config`, `./salesService`, `./financeService`, `./errors`, `offlineContingency`, `validation` | Completo |

### 1.6 Lógica de negocio pura (`src/domain/`, 24 archivos ejecutables)

| Archivo | Tipo | Función principal | Dependencias internas | Estado |
| :--- | :--- | :--- | :--- | :--- |
| `src/domain/types.ts` | Tipos / Dominio | Definición central de tipos TypeScript, roles, permisos helper (`canManageOperations`, `canManageSettings`, etc.) y etiquetas para las 42 colecciones. | Ninguna | Completo |
| `src/domain/validation.ts` | Código ejecutable | Sanitización, límites de esquema, formateo monetario, validadores de comercio/categoría/producto/stock, márgenes y simulador masivo de precios. | `types` | Completo |
| `src/domain/stage2Validation.ts` | Código ejecutable | Validadores de ventas, caja, compras, gastos, pedidos, fechas ISO locales y resumen de sesión de caja. | `types`, `paymentAccounts`, `validation` | Completo |
| `src/domain/paymentAccounts.ts` | Código ejecutable | Motor de cobros divididos, clasificación de cuentas (efectivo físico vs. digitales calculadas vs. crédito pendiente), transferencias internas neutras, continuidad entre turnos y cierre automático/consolidado diario. | `types`, `validation` | Completo |
| `src/domain/stage3Analytics.ts` | Código ejecutable | Analítica de reportes por período, rentabilidad, desglose por medio de pago, IVA orientativo y exportación CSV. | `types`, `paymentAccounts`, `validation` | Completo |
| `src/domain/stage4Tools.ts` | Código ejecutable | Parseo/plantilla CSV de productos, normalización de teléfonos argentinos y construcción de enlaces `wa.me` para WhatsApp. | `types`, `validation` | Completo |
| `src/domain/stage5Tools.ts` | Código ejecutable | Codificador de barras Code-128B, cálculo de vuelto, sugerencias de reposición, ranking de productos y parser seguro de backup JSON. | `types`, `validation`, `stage3Analytics` | Completo |
| `src/domain/stage6Analytics.ts` | Código ejecutable | Comparativa entre períodos, rentabilidad por categoría, efectivo vs. digital, liquidez/deuda y segmentación de clientes (VIP/frecuente/activo/inactivo). | `types`, `validation`, `stage2Validation`, `paymentAccounts`, `stage7Plans` | Completo |
| `src/domain/stage6Alerts.ts` | Código ejecutable | Generador de alertas inteligentes (stock, vencimientos, cuentas por cobrar, desvíos de caja, personal) y fusión con estado persistido. | `types`, `stage9Staff`, `validation`, `stage2Validation`, `stage5Tools`, `stage6Analytics` | Completo |
| `src/domain/stage6Copilot.ts` | Código ejecutable | Motor determinístico del **Copiloto Luxy** (2.755 líneas): detección de intenciones en español, respuestas con datos reales del negocio, borradores WhatsApp y aislamiento estricto por rol RBAC. | 16 módulos de `src/domain/` | Completo (100% local, sin LLM externo) |
| `src/domain/stage6HelpCenter.ts` | Datos / Lógica | Base de conocimiento y buscador del Centro de Ayuda en español. | Ninguna | Completo |
| `src/domain/stage65Intelligence.ts` | Código ejecutable | Motor de Inteligencia Comercial: escalas adaptativas, curvas spline SVG, horarios pico, recurrencia y recomendaciones. | `types`, `validation`, `stage3Analytics` | Completo |
| `src/domain/stage65Purchasing.ts` | Código ejecutable | Planificador semanal de compras, calendario de proveedores, recordatorios, consumos y lista inteligente de reposición. | `types`, `validation`, `stage3Analytics`, `stage2Validation` | Completo |
| `src/domain/stage7Communications.ts` | Código ejecutable | 15+ plantillas WhatsApp/Email para clientes, proveedores y personal, renderizado seguro y firma anti-duplicados. | `types`, `validation`, `stage4Tools` | Completo |
| `src/domain/stage7Plans.ts` | Código ejecutable | Catálogo de 5 planes comerciales, cupos de Personal (1/3/7/18/50+), evaluación de uso, diagnóstico de pasarelas y constructor seguro de solicitudes (`pending_payment`). | `types`, `stage2Validation` | Completo *(checkout online pendiente de backend)* |
| `src/domain/stage8Navigation.ts` | Código ejecutable | Definición de pestañas primarias/secundarias, jerarquía de 3 niveles, clasificación de gestos táctiles y exclusión de zonas bloqueadas (`canvas`, inputs, `tablist`, bordes). | Ninguna | Completo |
| `src/domain/stage9Staff.ts` | Código ejecutable | Validadores y reglas de negocio de Personal: cupos por plan, legajos, turnos sin solapamiento, asistencia/tardanzas, correcciones inmutables, tareas, solicitudes, métricas comerciales y pagos privados. | `types`, `validation`, `stage2Validation`, `stage7Plans` | Completo |
| `src/domain/stage9LaborCatalog.ts` | Datos / Normativa | Catálogo orientativo de Convenios Colectivos de Trabajo (CCT) argentinos, escalas, SMVM referencial, disclaimers legales y enlaces oficiales. | `types` | Completo *(datos orientativos actualizables vía overrides)* |
| `src/domain/stage9LaborCalculators.ts` | Código ejecutable | Calculadoras orientativas para Argentina: salario por CCT/categoría, antigüedad, presentismo, horas extras, aguinaldo (SAC), vacaciones y desvinculación/presupuesto empleador. | `validation`, `stage2Validation`, `stage9LaborCatalog`, `types` | Completo |
| `src/domain/offlineContingency.ts` | Código ejecutable | Esquema, validación, serialización y control de conflictos de la cola offline en `localStorage`. | `types`, `stage2Validation`, `validation` | Completo |
| `src/domain/financialIntelligence.ts` | Código ejecutable | Flujo de caja proyectado, punto de equilibrio, calendario fiscal argentino (Monotributo, IIBB, IVA, cargas) y semáforos financieros. | `types`, `stage2Validation`, `validation` | Completo |
| `src/domain/commercialPredictions.ts` | Código ejecutable | Proyección de demanda, riesgo de quiebre de stock, productos lentos y alertas comerciales accionables. | `types`, `stage2Validation`, `validation`, `stage6Copilot`, `stage7Communications` | Completo |
| `src/domain/marketPriceComparator.ts` | Código ejecutable | Comparación de precios propios contra relevamientos manuales de competidores e índice de posicionamiento. | `types`, `validation` | Completo |
| `src/domain/businessHealth.ts` | Código ejecutable | Índice integral orientativo "Salud de mi Negocio" (0–100) combinando inventario, rentabilidad, caja, deudas, vencimientos y equipo. | 9 módulos de `src/domain/` | Completo |

### 1.7 Suites de pruebas unitarias de dominio (`src/domain/*.test.ts`, 16 archivos)

Todos usan `node:test` + `node:assert/strict` y pasan al 100% vía `npm run test:unit` (junto con `firestore.rules.test.ts` totalizan **123 pruebas / 20 suites / 0 fallos**):

- `validation.test.ts` (246L) — Validación de comercio, categorías, productos, stock, márgenes y aumentos masivos.
- `stage2Validation.test.ts` (264L) — Validación de ventas, caja, compras, gastos y pedidos.
- `paymentAccounts.test.ts` (430L) — Cobros divididos, separación físico/digital/crédito, transferencias neutras, continuidad y cierre de turno.
- `stage3Analytics.test.ts` (246L) — Reportes de ventas, rentabilidad, IVA orientativo y CSV.
- `stage4Tools.test.ts` (157L) — Importación CSV y links de WhatsApp.
- `stage5Tools.test.ts` (212L) — Code-128B, vuelto, reposición y restauración anti-prototype-pollution.
- `stage6Engines.test.ts` (393L) — Analítica avanzada, alertas, Copiloto Luxy y centro de ayuda.
- `stage65Engines.test.ts` (401L) — Inteligencia comercial (escalas/curvas) y planificador de compras.
- `stage7Engines.test.ts` (461L) — Planes, bloqueo de auto-activación de pagos, comunicaciones y Luxy.
- `stage8Navigation.test.ts` (217L) — Navegación de 3 niveles y detección/bloqueo de gestos táctiles.
- `stage9Staff.test.ts` (943L) — 18 escenarios completos de gestión de personal, cupos de plan, RBAC y Luxy.
- `stage9Labor.test.ts` (592L) — Convenios CCT, vencimiento de escalas, calculadoras laborales y bloqueo RBAC.
- `offlineContingency.test.ts` (270L) — Cola offline, detección de conflictos y rebase de precios.
- `financialIntelligence.test.ts` (297L) — Flujo de caja proyectado, punto de equilibrio y calendario fiscal.
- `commercialPredictions.test.ts` (220L) — Predicción de demanda, quiebre de stock y comparador de mercado.
- `businessHealth.test.ts` (332L) — Cálculo del índice Salud de mi Negocio y consulta vía Luxy.

### 1.8 Componentes de interfaz (`src/components/`, 39 archivos)

| Archivo | Tipo | Función principal | Dependencias principales | Estado |
| :--- | :--- | :--- | :--- | :--- |
| `AppShell.tsx` | UI / Layout | Marco principal escritorio (sidebar) y móvil (header + barra inferior flotante azul cobalto `#2563EB` con íconos limpios y badges). | `types`, `stage8Navigation`, `BrandLogo`, `PWAInstallButton`, `SwipeNavigationViewport`, `lucide-react` | Completo |
| `SwipeNavigationViewport.tsx` | UI / Gestos | Contenedor de gestos táctiles horizontales (Level 1 tabs y back-swipe en Level 2) respetando gráficos/inputs/tabs. | `stage8Navigation`, `NavigationBackContext` | Completo |
| `useStage8Navigation.ts` | Hook UI | Estado de navegación por pestañas, transiciones y preservación de `scrollY` por pestaña. | `stage8Navigation`, `NavigationBackContext` | Completo |
| `NavigationBackContext.tsx` | Context UI | Pila de manejadores "volver" para modales y subpantallas. | `react` | Completo |
| `BrandLogo.tsx` | UI | Logotipo oficial de ENB con fallback seguro. | `react` | Completo |
| `LuxyAvatar.tsx` | UI | Avatar visual del copiloto Luxy. | `src/assets/images/luxy_assistant_fox_1796656981507.jpg` | Completo |
| `SplashScreen.tsx` | UI | Pantalla de bienvenida animada en azul cobalto institucional. | `BrandLogo`, `motion/react` | Completo |
| `ErrorBoundary.tsx` | UI | Captura de errores fatales de render y parseo amigable de errores Firestore. | `firebase/errors`, `lucide-react` | Completo |
| `AuthView.tsx` | UI / Auth | Login con Google/email, registro con validación de clave, recuperación y cooldown anti-fuerza bruta. | `authService`, `BrandLogo`, `PWAInstallButton`, `config`, `errors` | Completo |
| `BusinessOnboardingView.tsx` | UI / Onboarding | Alta del primer comercio, selección entre múltiples comercios e ingreso por invitación autorizada. | `businessService`, `authService`, `validation`, `BrandLogo` | Completo |
| `DashboardView.tsx` | UI / Vista | Panel principal con KPIs diarios, stock, alertas de reposición, Salud del Negocio y accesos rápidos. | `types`, `validation`, `stage2Validation`, `businessHealth`, `LuxyAvatar`, `AppShell` | Completo |
| `ProductsView.tsx` | UI / Vista | Catálogo buscable/filtrable, alertas de vencimiento/stock y acciones de precio/etiquetas/CSV. | `types`, `validation`, `stage4Tools` | Completo |
| `ProductModals.tsx` | UI / Modales | Modales de alta/edición de producto, categorías, ajuste de stock, historial y aumento porcentual masivo. | `BarcodeScannerModal`, `productService`, `validation`, `stage6Analytics` | Completo |
| `BarcodeScannerModal.tsx` | UI / Modal | Lector de códigos de barras por cámara (`BarcodeDetector` cuando está disponible + entrada manual). | `lucide-react` | Completo |
| `ImportProductsModal.tsx` | UI / Modal | Importación guiada de catálogo desde CSV con previsualización y reporte de errores. | `stage4Tools`, `productService`, `validation` | Completo |
| `PrintLabelsModal.tsx` | UI / Modal | Generador e impresión de etiquetas de góndola con código de barras SVG Code-128B. | `stage5Tools`, `validation` | Completo |
| `SalesPosView.tsx` | UI / Vista | Punto de venta rápido, cobro simple y **Pago dividido**, vuelto, comprobantes, historial y gestión de pedidos. | `salesService`, `paymentAccounts`, `stage2Validation`, `BarcodeScannerModal`, `BrandLogo` | Completo |
| `CashFinanceView.tsx` | UI / Vista | Caja diaria por turnos, continuidad, 3 tarjetas de saldos separados, registro único, cierre automático/arqueo, compras y gastos. | `financeService`, `salesService`, `paymentAccounts`, `stage2Validation`, `stage5Tools` | Completo |
| `ReportsFinanceView.tsx` | UI / Vista | Reportes de ventas, rentabilidad, IVA orientativo, comparativa de períodos y exportación CSV. | `stage3Analytics`, `stage5Tools`, `stage6Analytics`, `stage9LaborCalculators`, `salesService` | Completo |
| `FinancialIntelligenceView.tsx` | UI / Vista | Flujo de caja proyectado, punto de equilibrio, perfil fiscal y calendario de obligaciones tributarias argentinas. | `financialIntelligence`, `financialIntelligenceService`, `stage2Validation` | Completo |
| `BusinessHealthView.tsx` | UI / Vista | Diagnóstico consolidado "Salud de mi Negocio" con desglose por pilares y acciones sugeridas. | `businessHealth`, `AppShell` | Completo |
| `CommercialIntelligenceView.tsx` | UI / Vista | Tablero de Inteligencia Comercial con selector de granularidad, horarios pico y pestañas de predicciones y mercado. | `stage65Intelligence`, `stage65Service`, `IntelligenceCharts`, `CommercialPredictionsPanel`, `MarketPriceComparatorPanel` | Completo |
| `IntelligenceCharts.tsx` | UI / Gráficos | Gráficos SVG nativos responsivos (curvas spline, barras, comparativas) sin librerías pesadas externas. | `stage65Intelligence`, `validation` | Completo |
| `CommercialPredictionsPanel.tsx` | UI / Subvista | Predicciones de demanda, riesgo de quiebre de stock y acciones rápidas a lista de compras/precios. | `commercialPredictions`, `stage65Service`, `productService` | Completo |
| `MarketPriceComparatorPanel.tsx` | UI / Subvista | Carga manual de precios de competidores y análisis de brecha porcentual por producto. | `marketPriceComparator`, `marketComparatorService` | Completo |
| `PurchasingPlannerView.tsx` | UI / Vista | Calendario semanal de proveedores, lista de compras inteligente y conversión directa a orden de compra. | `stage65Purchasing`, `stage65Service`, `financeService`, `salesService` | Completo |
| `PreparedModulesView.tsx` | UI / Vista | Hub "Más": clientes, proveedores, cuenta corriente, equipo/roles, configuración de comercio y respaldos JSON. | `moduleReadinessService`, `businessService`, `stage6Service`, `RestoreBackupModal`, `PWAInstallButton` | Completo |
| `RestoreBackupModal.tsx` | UI / Modal | Asistente de restauración de respaldos JSON con validación de integridad y RBAC. | `stage5Tools`, `moduleReadinessService` | Completo |
| `CopilotView.tsx` | UI / Vista | Interfaz conversacional de **Copiloto Luxy** con preguntas sugeridas, tablas, acciones y borradores WhatsApp. | `stage6Copilot`, `stage6Alerts`, `stage9LaborCatalog`, `LuxyAvatar` | Completo |
| `CommunicationsCenterView.tsx` | UI / Vista | Centro de Comunicaciones con plantillas WhatsApp/Email, detector anti-duplicados e historial con confirmación de envío. | `stage7Communications`, `stage7Service`, `LuxyAvatar` | Completo |
| `AlertsCenterView.tsx` | UI / Vista | Centro de alertas inteligentes con filtros, lectura/resolución y navegación contextual. | `stage6Alerts`, `stage6Service`, `LuxyAvatar` | Completo |
| `SubscriptionsAuditView.tsx` | UI / Vista | Comparador de 5 planes, solicitud de cambio de plan, diagnóstico de Mercado Pago/Naranja X, historial de precios y auditoría. | `stage7Plans`, `stage6Service`, `stage2Validation` | Completo *(checkout online pendiente)* |
| `HelpCenterView.tsx` | UI / Vista | Centro de ayuda interactivo en español con buscador y categorías. | `stage6HelpCenter` | Completo |
| `StaffManagementView.tsx` | UI / Vista | Módulo integral de Personal (4.047 líneas): resumen, legajos, turnos, asistencia, tareas, solicitudes, pagos privados y portal aislado de `employee`. | `stage9Staff`, `staffService`, `StaffProfileModal`, `StaffLaborModuleView` | Completo |
| `StaffProfileModal.tsx` | UI / Modal | Ficha completa y edición de empleado con validación estricta de URL HTTPS para foto. | `stage9Staff`, `stage9LaborCalculators` | Completo |
| `StaffLaborModuleView.tsx` | UI / Subvista | Buscador de convenios CCT argentinos, simuladores salariales/horas extras/SAC/desvinculación y overrides locales. | `stage9LaborCatalog`, `stage9LaborCalculators`, `LaborReportPrintModal` | Completo |
| `LaborReportPrintModal.tsx` | UI / Modal | Vista imprimible/PDF de estimación laboral con leyendas obligatorias de carácter informativo. | `stage9LaborCatalog`, `validation` | Completo |
| `OfflineContingencyModal.tsx` | UI / Modal | Panel de operaciones pendientes offline, resolución de conflictos de precio/stock y sincronización manual. | `useOfflineContingency`, `offlineContingency` | Completo |
| `PWAInstallButton.tsx` | UI | Botón de instalación PWA e instrucciones para iOS/Android/Escritorio. | `usePWAInstall`, `useOnlineStatus` | Completo |

---

## 2. Verificación de integridad del proyecto

| Área solicitada | Estado | Evidencia en el repositorio |
| :--- | :--- | :--- |
| Componentes de interfaz | **Presente y completo** | 39 archivos en `src/components/`, 0 componentes huérfanos, 0 imports rotos. |
| Servicios y lógica de negocio | **Presente y completo** | 24 módulos puros en `src/domain/` + 15 servicios en `src/firebase/` + 3 hooks en `src/hooks/`. |
| Autenticación | **Presente y completo** | `src/firebase/authService.ts` + `src/components/AuthView.tsx` (Google + Email/Password + verificación de correo + reset). |
| Integración Firebase y Firestore | **Presente y completo** | `src/firebase/config.ts`, `firebase.json`, `firebase-blueprint.json` (42 colecciones), base Firestore nombrada. |
| Reglas de seguridad Firestore | **Presente y completo** | `firestore.rules` (2.259 líneas, 0 errores en `npx eslint firestore.rules`, cubre las 42 colecciones). |
| Usuarios, comercios y permisos | **Presente y completo** | Multiempresa, 5 roles RBAC, revocación en vivo (`subscribeBusinessMemberSelf`), matriz en `ROLES_MATRIX.md`. |
| Ventas, productos, inventario y clientes | **Presente y completo** | POS atómico con cobros divididos, pedidos, catálogo/CSV/Code-128B, stock acoplado a `inventoryMovements`, CRM y cuenta corriente. |
| Caja, movimientos financieros y reportes | **Presente y completo** | Turnos con continuidad, saldos separados, registro único, cierre automático, compras, gastos, reportes IVA/CSV e Inteligencia Financiera. |
| Personal y módulos adicionales | **Presente y completo** | Personal completo + calculadoras laborales Argentina (CCT), Inteligencia Comercial, Predicciones, Comparador de Mercado, Planificador de Compras, Salud del Negocio, Contingencia Offline y PWA. |
| Copiloto Luxy | **Presente y completo** | `src/domain/stage6Copilot.ts` + `src/components/CopilotView.tsx` (motor local determinístico con aislamiento RBAC). |
| Gestión de planes y suscripciones | **Presente (parcial en cobro online)** | Modelo de 5 planes, cupos, estados y bloqueo anti-bypass completos; falta pasarela backend real (ver Sección 3). |
| Configuración de dependencias y scripts | **Presente y funcional** | `package.json`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js`, `bun.lock`. |
| Pruebas automatizadas | **Presente y pasando** | 17 suites en `npm run test:unit` (**123/123 pruebas OK**) + `firestore.emulator.test.ts` (requiere emulador local). |

---

## 3. Auditoría de integración con Mercado Pago

### 3.1 Qué SÍ está implementado hoy (código ejecutable real)

1. **Contabilidad y registro operativo en POS y Caja:**
   - `mercadopago` está implementado como `PaymentMethod` y `FinancialAccountType` en `src/domain/types.ts`, `src/domain/paymentAccounts.ts`, `src/domain/stage2Validation.ts`, `src/domain/stage3Analytics.ts`, `src/components/SalesPosView.tsx`, `src/components/CashFinanceView.tsx`, `firestore.rules` y `firebase-blueprint.json`.
   - Permite cobrar ventas completas o divididas marcando el importe cobrado por Mercado Pago, registrar gastos/compras/transferencias internas hacia o desde esa cuenta y visualizar el **saldo digital calculado por ENB** (con aclaración visible de que no existe conexión bancaria/API en vivo).
2. **Flujo seguro de solicitud de suscripción:**
   - En `src/domain/stage7Plans.ts` (`buildSafeSubscriptionChangePayload`) y `src/components/SubscriptionsAuditView.tsx`, el dueño del comercio puede seleccionar un plan pago y elegir `paymentProvider: 'mercadopago'`.
   - Esto persiste la solicitud en `/businesses/{businessId}/subscriptions/current` con `status: 'pending_payment'`, `requestedPlanId` y `paymentProvider: 'mercadopago'`.
3. **Protección de seguridad en Firestore Rules:**
   - `firestore.rules` impide que el navegador auto-active un plan pago (`status: 'active'` o `'trial'`) o modifique `expiresAt` / `trialEndsAt`. Solo un proceso privilegiado con **Firebase Admin SDK** (o cambio manual a plan gratuito) podrá promover una suscripción a `active`.

### 3.2 Qué es SOLAMENTE documentación o especificación

- `PAYMENT_GATEWAY_DIAGNOSTIC` en `src/domain/stage7Plans.ts` (líneas 301–337): describe las causas de no tener checkout en Spark y propone la arquitectura objetivo (`/api/payments/mercadopago/create-preference` + webhook HMAC + Firebase Admin SDK).
- `src/components/PreparedModulesView.tsx` (línea 1554): menciona webhooks de Mercado Pago como integración futura desacoplada.
- `src/domain/stage6HelpCenter.ts`: incluye artículos explicativos sobre planes y pasarelas futuras.

### 3.3 Qué FALTA desarrollar para tener Mercado Pago operativo

1. **Capa de backend seguro (inexistente hoy):**
   - No existe `server.ts`, ni Cloud Functions, ni Cloud Run API, ni ningún endpoint `/api/*`.
   - Instalar SDK oficial `mercadopago` y `firebase-admin` en el backend (nunca en el bundle cliente).
2. **Checkout / Suscripciones de planes ENB:**
   - Endpoint autenticado (verificando Firebase ID Token del `owner` del comercio) para crear preferencia de pago (`Checkout Pro`) o suscripción recurrente (`Preapproval` / `PreapprovalPlan`) enviando `external_reference` con `{ businessId, planId, billingCycle, attemptId }`.
   - Pantalla/estado de retorno seguro (`back_urls`: `success`, `pending`, `failure`) que **nunca** confíe en query params para activar el plan, sino que escuche el estado real desde Firestore (`subscribeBusinessSubscription`).
3. **Webhook verificado e idempotente:**
   - Endpoint `POST /api/payments/mercadopago/webhook` que valide la cabecera `x-signature` (HMAC-SHA256 con `MERCADOPAGO_WEBHOOK_SECRET`), consulte la API oficial de Mercado Pago (`GET /v1/payments/{id}` o `GET /preapproval/{id}`), registre el evento de forma idempotente (evitando reprocesar el mismo `paymentId`) y actualice `/businesses/{businessId}/subscriptions/current` + `auditLogs` usando **Firebase Admin SDK** apuntando a la base Firestore nombrada.
4. **Opcional — Cobros POS del comercio vía Mercado Pago:**
   - Si además se desea cobrar ventas del comercio directamente en la cuenta de Mercado Pago de cada cliente (QR Dinámico, Point o Link de pago), será necesario implementar **OAuth de Mercado Pago por comercio** (almacenando `access_token`/`refresh_token` cifrados exclusivamente en backend), generación de órdenes QR/Point y conciliación automática con `sales` y `cashMovements`.

---

## 4. Listado y auditoría de dependencias (`package.json`)

### Dependencias (`dependencies`)

| Paquete | Versión | Uso real en el proyecto |
| :--- | :--- | :--- |
| `react` / `react-dom` | `^19.0.1` | Core UI SPA. |
| `firebase` | `^13.4.0` | SDK cliente Web v13 (Auth + Firestore). |
| `lucide-react` | `^0.546.0` | Biblioteca principal de íconos. |
| `motion` | `^12.23.24` | Animaciones (`SplashScreen.tsx`). |
| `vite` | `^8.3.0` | Bundler y servidor dev (debería considerarse mover a `devDependencies` en limpieza futura). |
| `@vitejs/plugin-react` | `^6.1.1` | Plugin React para Vite. |
| `@tailwindcss/vite` | `^4.3.3` | Integración Tailwind CSS v4. |
| `eslint` | `^10.16.0` | Linter usado para auditar `firestore.rules`. |
| `@firebase/eslint-plugin-security-rules` | `^0.0.2` | Plugin oficial de linting de reglas de Firestore. |
| `express` | `^4.21.2` | **No importado actualmente** (heredado de plantilla; útil si se agrega `server.ts` para Mercado Pago). |
| `dotenv` | `^17.2.3` | **No importado actualmente** (heredado de plantilla; útil al añadir backend). |
| `@google/genai` | `^2.4.0` | **No importado actualmente** (Copiloto Luxy es 100% determinístico local). |

### Dependencias de desarrollo (`devDependencies`)

| Paquete | Versión | Uso real en el proyecto |
| :--- | :--- | :--- |
| `typescript` | `^7.0.2` | Compilación de verificación (`tsc --noEmit`). |
| `tsx` | `^4.21.0` | Ejecutor TypeScript para `npm run test:unit` y `npm run test:rules`. |
| `tailwindcss` | `^4.3.3` | Estilos utilitarios CSS. |
| `vite-plugin-pwa` | `^2.0.0` | Generación de Service Worker Workbox y manifiesto PWA. |
| `@firebase/rules-unit-testing` | `^6.0.0` | Pruebas funcionales contra el emulador de Firestore (`firestore.emulator.test.ts`). |
| `@types/node`, `@types/react`, `@types/react-dom` | Varios | Definiciones de tipos para TypeScript. |
| `@types/express` | `^4.17.21` | **Sin uso actual** (acompaña a `express`). |
| `autoprefixer` | `^10.4.21` | **Sin uso explícito** (Tailwind v4 gestiona prefijos). |
| `esbuild` | `^0.25.0` | Dependencia auxiliar de tooling/compilación. |

---

## 5. Conexión a Firebase y protección de información

- **Archivo cliente:** `src/firebase/config.ts` carga `firebase-applet-config.json`.
- **Claves presentes en `firebase-applet-config.json` (solo nombres, valores omitidos):** `projectId`, `appId`, `apiKey`, `authDomain`, `firestoreDatabaseId`, `storageBucket`, `messagingSenderId`, `measurementId`, `oAuthClientId`, `recaptchaSiteKey`.
- **Dato arquitectónico crítico:** se utiliza una **base de datos Firestore nombrada** (`firestoreDatabaseId`), no `(default)`. Cualquier integración con `firebase-admin` o CLI deberá especificar ese `databaseId`.
- **42 colecciones activas (`firebase-blueprint.json` + `firestore.rules`):**
  - Raíz y usuarios: `/users/{userId}`, `/users/{userId}/memberships/{businessId}`, `/businesses/{businessId}`.
  - Núcleo comercial: `members`, `categories`, `products`, `inventoryMovements`, `clients`, `clientPayments`, `suppliers`, `sales`, `sales/{saleId}/items`, `cashSessions`, `cashMovements`, `purchases`, `purchases/{purchaseId}/items`, `expenses`, `orders`, `settings`, `priceHistory`.
  - Inteligencia, comunicaciones y gobernanza: `alerts`, `auditLogs`, `subscriptions`, `analyticsPreferences`, `supplierSchedules`, `shoppingList`, `supplyProfiles`, `communications`.
  - Personal y laboral Argentina: `employees`, `workSchedules`, `attendanceRecords`, `staffRequests`, `staffTasks`, `staffTaskTemplates`, `staffPayments`, `staffNotifications`, `staffLaborEstimations`, `laborScaleOverrides`.
  - Finanzas avanzadas y mercado: `fiscalProfile`, `taxObligations`, `marketCompetitors`, `competitorPrices`.
- **Protección de datos en esta entrega:** no se incluyeron contraseñas, tokens privados, claves de servicio, credenciales de Mercado Pago, valores de `apiKey` ni datos personales o reales de usuarios/comercios.

---

## 6. Tareas pendientes para el desarrollador externo

1. **Implementar backend de pagos para Mercado Pago (Prioridad Alta):**
   - Definir infraestructura del backend (Cloud Run / Express / Cloud Functions; requiere habilitar facturación si se despliega en GCP/Firebase Blaze o usar hosting Node externo).
   - Implementar creación de preferencias/suscripciones, webhook firmado con HMAC-SHA256, verificación de pagos contra API de Mercado Pago y escritura server-side en Firestore (`databaseId` nombrada) con Firebase Admin SDK.
   - Conectar el botón de pago en `SubscriptionsAuditView.tsx` al endpoint seguro y manejar estados `pending_payment` → `active` / `payment_rejected` / `expired` / `cancelled`.
2. **Higiene y mantenimiento del repositorio (Prioridad Media):**
   - Archivar o eliminar `DRAFT_firestore.rules` (obsoleto y no referenciado por `firebase.json`).
   - Revisar y eliminar los 2 archivos huérfanos sin extensión en `public/assets/aistudio/` (`Paste_December_05...`).
   - Agregar `dev-dist/` a `.gitignore`.
   - Actualizar `name` y `version` en `package.json`, y evaluar remoción de `@google/genai` si Luxy seguirá siendo 100% local.
   - Sincronizar `ROLES_MATRIX.md` y `walkthrough.md` con las 42 colecciones actuales y ampliar `firestore.emulator.test.ts` (hoy cubre 23 colecciones base) para cubrir las 19 colecciones agregadas en etapas posteriores.
3. **Configuración por ambientes (Prioridad Media):**
   - Parametrizar `src/firebase/config.ts` para soportar ambientes `staging` y `production` (por ejemplo, vía variables `VITE_FIREBASE_*` con fallback a `firebase-applet-config.json`), evitando mezclar pruebas de Mercado Pago Sandbox con comercios reales.
4. **Escalabilidad y mantenibilidad (Prioridad Baja):**
   - Considerar dividir `src/App.tsx` (3.206 líneas), `src/components/StaffManagementView.tsx` (4.047 líneas) y `src/components/StaffLaborModuleView.tsx` (3.102 líneas) en submódulos más pequeños a medida que crezca el equipo.

---

## 7. Informe final de exportabilidad y advertencias técnicas

- **Veredicto:** **EL PROYECTO ESTÁ COMPLETO Y ES 100% EXPORTABLE** como copia fiel para desarrollo externo.
- **Verificación técnica ejecutada:**
  - Referencias locales: **0 imports rotos**, **0 archivos huérfanos dentro de `src/`**.
  - Compilación de producción (`npm run build`): **exitosa**.
  - Chequeo estático TypeScript (`npm run lint` / `tsc --noEmit`): **0 errores**.
  - Pruebas automatizadas (`npm run test:unit`): **123/123 pruebas aprobadas (20 suites)**.
  - Auditoría de reglas (`npx eslint firestore.rules`): **0 errores**.
- **Qué falta antes de operar cobros reales:** únicamente el servidor backend de integración con Mercado Pago y Firebase Admin SDK (no implementado por restricción del plan gratuito Firebase Spark).
- **Problemas / particularidades clave que el desarrollador debe conocer antes de tocar código:**
  1. **Base de datos Firestore nombrada:** no usar `(default)`; pasar siempre `firestoreDatabaseId`.
  2. **Reglas estrictas de suscripción:** las reglas bloquean a propósito que el frontend escriba `status: 'active'` o modifique `expiresAt` en planes pagos; toda activación debe venir del backend con Admin SDK (que omite reglas de cliente tras verificar webhook/pago).
  3. **Verificación de email obligatoria:** `firestore.rules` exige `request.auth.token.email_verified == true` tanto para lecturas como escrituras de comercios.
  4. **Persistencia offline personalizada:** Firestore corre con `memoryLocalCache()` por diseño; la cola sin conexión vive en `localStorage` (`src/domain/offlineContingency.ts`).
  5. **HMR desactivable por entorno:** `vite.config.ts` desactiva HMR/watch solo cuando `DISABLE_HMR=true`; en desarrollo local normal funciona con recarga estándar.
  6. **Dependencias heredadas sin uso:** `express`, `dotenv` y `@google/genai` figuran en `package.json` pero no se ejecutan hoy en el cliente.
