# El Negocio en el Bolsillo (ENB)

Plataforma web progresiva (PWA) mobile-first de gestión comercial integral para pequeños y medianos comercios de la República Argentina. Desarrollada sobre **React 19 + TypeScript + Vite + Tailwind CSS v4** y conectada a **Firebase Authentication + Cloud Firestore** (compatible con el plan gratuito **Firebase Spark**).

> **Documentación de entrega técnica:** para el inventario exhaustivo archivo por archivo (131 archivos), el análisis de brechas de Mercado Pago, el listado detallado de dependencias y las advertencias técnicas para continuar el desarrollo, consultar [`HANDOFF_AUDIT.md`](./HANDOFF_AUDIT.md).

---

## 1. Requisitos previos

- **Node.js** `>= 20` (recomendado `22.x`, alineado con `@types/node` `^22.14.0`) y **npm** (o **Bun** si se desea reutilizar `bun.lock`).
- **Opcional (solo para pruebas con emulador local de reglas):** Java JRE y `firebase-tools` (Firebase CLI).
- Acceso a un proyecto de Firebase con **Firebase Authentication** (Google + Correo/Contraseña) y **Cloud Firestore** habilitados.

---

## 2. Instalación y ejecución local

```bash
# 1. Instalar dependencias
npm install

# 2. Configurar variables de entorno (copiar plantilla sin secretos)
cp .env.example .env

# 3. Verificar configuración cliente de Firebase
# El cliente lee ./firebase-applet-config.json (ver sección 4)

# 4. Iniciar servidor de desarrollo en http://localhost:3000
npm run dev
```

### Scripts disponibles (`package.json`)

| Script | Comando | Uso |
| :--- | :--- | :--- |
| `npm run dev` | `vite --port=3000 --host=0.0.0.0` | Levanta la aplicación en modo desarrollo en el puerto `3000`. |
| `npm run build` | `vite build` | Compila el bundle de producción en `dist/` y genera el Service Worker PWA. |
| `npm run preview` | `vite preview` | Previsualiza localmente el build compilado de `dist/`. |
| `npm run lint` | `tsc --noEmit` | Verificación estricta de tipos TypeScript en todo el proyecto. |
| `npm run test:unit` | `tsx --test ...` (17 suites) | Ejecuta 123 pruebas unitarias de lógica de negocio y contrato de reglas Firestore. |
| `npm run test:rules` | `firebase emulators:exec ...` | Ejecuta la suite funcional contra el Emulador Local de Firestore (`firestore.emulator.test.ts`). |
| `npx eslint firestore.rules` | ESLint + `@firebase/eslint-plugin-security-rules` | Audita estáticamente `firestore.rules`. |
| `npm run clean` | `rm -rf dist server.js` | Limpia artefactos de compilación. |

### Modo de pruebas aislado en desarrollo (sin tocar Firestore)

En entorno `DEV` (`import.meta.env.DEV`), `src/App.tsx` incluye un entorno demo aislado que no lee ni escribe en Firestore, útil para probar flujos de UI y roles:

- Dueño (`owner`): `http://localhost:3000/?isolated_test_harness=1`
- Empleado (`employee`): `http://localhost:3000/?isolated_test_harness=1&role=employee`
- Vista previa de Splash: `http://localhost:3000/?splash_preview=1`

---

## 3. Arquitectura y módulos principales

La aplicación sigue una arquitectura **SPA 100% cliente** desacoplada en cuatro capas limpias:

```text
src/
├── App.tsx                  # Orquestador principal, sesión, estado global multi-comercio y enrutamiento de vistas
├── components/              # 39 archivos: vistas funcionales, modales, navegación móvil/escritorio y gráficos SVG
├── domain/                  # 24 módulos de lógica pura sin dependencia de React/Firebase + 16 suites *.test.ts
├── firebase/                # 15 servicios de acceso a Auth y Firestore (transacciones atómicas y listeners)
├── hooks/                   # 3 hooks: contingencia offline, conectividad e instalación PWA
└── assets/images/           # Imagen de la mascota/copiloto Luxy
```

### Módulos implementados

1. **Acceso, Seguridad y Multiempresa (`AuthView`, `BusinessOnboardingView`, `authService`, `businessService`):**
   - Inicio de sesión con Google y correo/contraseña, recuperación de contraseña, verificación obligatoria de email para escrituras, cooldown anti-fuerza bruta y selector multiempresa.
   - Control de acceso por 5 roles (`owner`, `admin`, `manager`, `cashier`, `employee`) sincronizado en tiempo real desde `/businesses/{businessId}/members/{uid}`. Ver [`ROLES_MATRIX.md`](./ROLES_MATRIX.md) y [`security_spec.md`](./security_spec.md).
2. **Navegación Institucional y Gestos (`AppShell`, `SwipeNavigationViewport`, `useStage8Navigation`, `stage8Navigation`):**
   - Identidad visual institucional en azul cobalto (`#2563EB`), barra inferior flotante móvil con 5 accesos (`Inicio`, `Productos`, `Ventas`, `Caja`, `Más`) —o 3 accesos aislados para rol `employee`— y gestos horizontales con preservación de scroll.
3. **Catálogo, Stock Atómico y Herramientas (`ProductsView`, `ProductModals`, `ImportProductsModal`, `PrintLabelsModal`, `BarcodeScannerModal`):**
   - ABM de productos y categorías, aumentos masivos porcentuales con historial de precios, importación CSV, escáner por cámara, etiquetas Code-128B y movimientos de stock inmutables acoplados en reglas de seguridad.
4. **POS, Cobros Divididos y Pedidos (`SalesPosView`, `salesService`, `paymentAccounts`):**
   - Venta atómica con descuento de stock, anulación controlada, comprobantes compartibles por texto/WhatsApp/impresión, seguimiento de pedidos y **pago combinado** entre múltiples medios (`Efectivo`, `Mercado Pago`, `Transferencia`, `Débito`, `Crédito`, `Otras billeteras`, `Otros`, `Cuenta corriente`).
5. **Caja por Turnos, Compras y Gastos (`CashFinanceView`, `financeService`, `paymentAccounts`):**
   - Apertura de caja por turno (`mañana`, `tarde`, `personalizado`) con continuidad desde el cierre anterior, saldos separados (`Efectivo físico`, `Saldos digitales calculados en ENB`, `Crédito pendiente / fiado`), registro único de ingresos/gastos/retiros/transferencias internas neutras y cierre automático con arqueo físico opcional.
6. **Clientes, Proveedores y Respaldos (`PreparedModulesView`, `RestoreBackupModal`, `moduleReadinessService`, `stage5Tools`):**
   - Directorio CRM, cuenta corriente, cobros de deuda, exportación e importación de respaldos JSON con validación anti-prototype-pollution.
7. **Reportes, Inteligencia Financiera y Comercial (`ReportsFinanceView`, `FinancialIntelligenceView`, `CommercialIntelligenceView`, `CommercialPredictionsPanel`, `MarketPriceComparatorPanel`, `BusinessHealthView`, `PurchasingPlannerView`):**
   - Rentabilidad, IVA orientativo, flujo de caja proyectado, calendario fiscal argentino, curvas interactivas adaptativas, predicciones comerciales, comparador de precios de competencia, índice de salud del negocio y planificador semanal de compras.
8. **Gestión Integral de Personal y Estimaciones Laborales Argentina (`StaffManagementView`, `StaffProfileModal`, `StaffLaborModuleView`, `LaborReportPrintModal`, `staffService`, `stage9Staff`, `stage9LaborCatalog`, `stage9LaborCalculators`):**
   - Legajos, turnos sin solapamiento, fichaje de asistencia con correcciones no destructivas, tareas, solicitudes, pagos privados de personal (solo `owner`/`admin`), portal aislado para rol `employee` y calculadora orientativa de salarios/CCT/antigüedad/liquidación para Argentina.
9. **Copiloto Luxy, Comunicaciones WhatsApp y Alertas (`CopilotView`, `CommunicationsCenterView`, `AlertsCenterView`, `HelpCenterView`):**
   - Copiloto local determinístico (`stage6Copilot.ts`, 100% offline/sin costo de API) respetando RBAC; centro de comunicaciones con 15+ plantillas, control anti-duplicados y confirmación explícita de envío; alertas automáticas y centro de ayuda.
10. **Planes, Suscripciones y Auditoría (`SubscriptionsAuditView`, `stage7Plans`, `stage6Service`):**
    - 5 planes (`Gratis`, `Premium`, `Profesional`, `Business`, `Corporativo`) con cupos por productos, miembros y personal (1 / 3 / 7 / 18 / 50+), auditoría inmutable y diagnóstico transparente de pasarelas de pago.
11. **Modo Contingencia Offline y PWA (`useOfflineContingency`, `offlineContingency`, `offlineSyncService`, `OfflineContingencyModal`, `PWAInstallButton`):**
    - Cola local persistida en `localStorage` para ventas/movimientos sin conexión y sincronización segura al reconectar.

---

## 4. Cómo se conecta Firebase

La conexión está centralizada en [`src/firebase/config.ts`](./src/firebase/config.ts):

1. Importa la configuración web pública desde `./firebase-applet-config.json` (`projectId`, `appId`, `apiKey`, `authDomain`, `firestoreDatabaseId`, `storageBucket`, `messagingSenderId`, etc.).
2. Inicializa la app cliente con `initializeApp(firebaseConfig)`.
3. **Base de datos Firestore nombrada (CRÍTICO):** ENB **no** utiliza la base `(default)`, sino una base con ID explícito definido en `firebaseConfig.firestoreDatabaseId`. Por eso `config.ts` llama a:
   ```ts
   initializeFirestore(app, { localCache: memoryLocalCache(), experimentalAutoDetectLongPolling: true }, firebaseConfig.firestoreDatabaseId);
   ```
   Cualquier futuro backend con **Firebase Admin SDK** deberá inicializar Firestore apuntando al mismo `databaseId` (`getFirestore(adminApp, process.env.FIREBASE_DATABASE_ID)`).
4. **Caché en memoria:** se usa `memoryLocalCache()` intencionalmente (en lugar de IndexedDB persistente de Firestore) para evitar conflictos de *primary lease* entre pestañas; la contingencia sin conexión se gestiona con la cola controlada de `src/domain/offlineContingency.ts`.
5. **Autenticación:** `getAuth(app)` con idioma `es` y `GoogleAuthProvider` (`prompt: 'select_account'`).
6. **Esquema y Reglas:** el modelo completo de **42 colecciones** está documentado en [`firebase-blueprint.json`](./firebase-blueprint.json) y protegido por [`firestore.rules`](./firestore.rules) (referenciado desde [`firebase.json`](./firebase.json)).

> **Seguridad:** nunca guardar credenciales de Service Account de Firebase Admin, Access Tokens de Mercado Pago ni claves privadas dentro de `firebase-applet-config.json` ni en variables con prefijo `VITE_`.

---

## 5. Estado de la integración de Mercado Pago

Actualmente **no existe conexión real a la API ni a los webhooks de Mercado Pago** porque el proyecto opera 100% del lado del cliente sobre Firebase Spark sin backend.

- **Implementado (solo contabilidad interna + flujo seguro de solicitud):**
  - `mercadopago` como medio de pago en POS (simple y dividido) y cuenta digital calculada en caja/reportes (explicitado en UI como saldo estimado interno, no sincronizado con cuentas bancarias ni billeteras).
  - Selección de `mercadopago` al solicitar un cambio de plan en `SubscriptionsAuditView`, registrando el documento en `status: 'pending_payment'`.
  - Bloqueo en `firestore.rules` que impide que el cliente auto-active planes pagos (`active`/`trial`) o altere fechas de vencimiento (`expiresAt`/`trialEndsAt`).
- **Solo documentación / especificación:**
  - `PAYMENT_GATEWAY_DIAGNOSTIC` en `src/domain/stage7Plans.ts` describe los endpoints esperados (`/api/payments/mercadopago/create-preference` + webhook HMAC + Firebase Admin SDK).
- **Pendiente de desarrollar por el programador externo:**
  - Backend seguro (Express / Cloud Run / Cloud Functions) con SDK oficial de Mercado Pago (`mercadopago`) y `firebase-admin`.
  - Creación de preferencias (`Checkout Pro`) y/o planes recurrentes (`Preapproval`), recepción de webhooks con validación de firma `x-signature` (HMAC-SHA256), verificación server-to-server del pago e impacto idempotente en `/businesses/{businessId}/subscriptions/current`.
  - Opcional: integración POS por comercio (QR Dinámico / Point / OAuth por vendedor).

Ver el detalle completo y el plan técnico de implementación en [`HANDOFF_AUDIT.md`](./HANDOFF_AUDIT.md#3-auditoría-de-integración-con-mercado-pago).

---

## 6. Dependencias y tareas pendientes

- El listado completo de dependencias de producción y desarrollo (incluyendo paquetes heredados de plantilla que hoy no están en uso, como `express`, `dotenv` y `@google/genai`) se detalla en [`HANDOFF_AUDIT.md`](./HANDOFF_AUDIT.md#4-listado-y-auditoría-de-dependencias).
- Las tareas pendientes priorizadas y advertencias de higiene antes de pasar a producción externa se encuentran en [`HANDOFF_AUDIT.md`](./HANDOFF_AUDIT.md#6-tareas-pendientes-para-el-desarrollador-externo) y [`HANDOFF_AUDIT.md`](./HANDOFF_AUDIT.md#7-informe-final-de-exportabilidad-y-advertencias-técnicas).
