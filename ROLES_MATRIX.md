# Matriz de Roles y Permisos RBAC — El Negocio en el Bolsillo

**Versión:** Etapa 9 (36 colecciones Firestore, reglas endurecidas desplegadas)  
**Roles soportados:** `owner` (Dueño), `admin` (Administrador), `manager` (Encargado), `cashier` (Cajero), `employee` (Empleado)  
**Fuente de verdad de acceso:** `/businesses/{businessId}/members/{uid}` (`active == true` y `role`) con verificación obligatoria de correo (`request.auth.token.email_verified == true`) para toda escritura.

---

## 1. Matriz de permisos por módulo comercial y Personal

Leyenda:
- **Sí (Total):** Lectura y escritura completa permitida en Firestore Rules.
- **Limitado:** Permitido solo sobre campos o acciones operativas específicas definidas en reglas.
- **Propio:** Acceso limitado estrictamente a sus propios registros (`linkedUserId == uid` / `assigneeUserIds` / `targetUserId`).
- **Lectura:** Solo `get` / `list` (sin escritura).
- **No:** Denegado explícitamente en Firestore Rules (`PERMISSION_DENIED`) y bloqueado en UI.

| Dominio / Facultad | `owner` (Dueño) | `admin` (Administrador) | `manager` (Encargado) | `cashier` (Cajero) | `employee` (Empleado) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Administración y Planes (`businesses`, `settings`, `subscriptions`)** | | | | | |
| Identidad fiscal/legal (`legalName`, `taxId`/CUIT, `currency`, `timezone`) y `active` | **Sí (Reservado al dueño)** | **No** | No | No | No |
| Parámetros operativos (`name`, `branchName`, `lowStockThreshold`, `whatsappPhone`, `pricesIncludeTax`) | Sí | Sí | No | No | No |
| Suscripción y solicitud de cambio de plan (`subscriptions`) | **Sí (Reservado al dueño)** | Lectura | Lectura (`get`) | Lectura (`get`) | Lectura (`get`) |
| **2. Miembros RBAC (`members`)** | | | | | |
| Ver listado de miembros del comercio | Sí | Sí | Sí | Sí | **No** *(solo su propia membresía `get`)* |
| Alta/edición/desactivación de `admin` | **Sí (Reservado al dueño)** | **No** | No | No | No |
| Alta/edición/desactivación de `manager`, `cashier` y `employee` | Sí | Sí | No | No | No |
| Auto-unirse sin invitación o auto-promover su rol / transferirse `owner` | **No (Bloqueado)** | **No (Bloqueado)** | **No (Bloqueado)** | **No (Bloqueado)** | **No (Bloqueado)** |
| **3. Inventario, Precios y Vencimientos (`products`, `categories`, `inventoryMovements`, `priceHistory`)** | | | | | |
| Leer catálogo, categorías, vencimientos, movimientos e historial de precios | Sí | Sí | Sí | Sí | **No (Bloqueado en Reglas)** |
| Crear/editar productos, precios, costos, vencimientos y cambios masivos | Sí | Sí | Sí | No | No |
| Ajustes manuales y descuento automático por venta (`inventoryMovements`) | Sí | Sí | Sí | Limitado (`type == 'sale'`) | No |
| Alterar `stock` sin generar `inventoryMovements` / editar historial | **No (Inmutable)** | **No (Inmutable)** | **No (Inmutable)** | **No (Inmutable)** | **No (Inmutable)** |
| **4. Ventas, Pedidos, CRM y Cobros (`sales`, `orders`, `clients`, `clientPayments`)** | | | | | |
| Ver ventas, ítems, pedidos, clientes e historial de cobros | Sí | Sí | Sí | Sí | **No (Bloqueado en Reglas)** |
| Registrar venta (`sales` + `items`, con `attributedEmployeeId` opcional) y convertir pedidos | Sí | Sí | Sí | Sí *(sin ventas en `account`)* | No |
| Anular venta (`status: 'voided'`) / cobrar deuda (`clientPayments`) | Sí | Sí | Sí | No | No |
| **5. Caja, Compras, Gastos y Abastecimiento (`cashSessions`, `cashMovements`, `purchases`, `expenses`, `suppliers`, `supplierSchedules`, `shoppingList`, `supplyProfiles`)** | | | | | |
| Abrir/cerrar sesión de caja y movimientos en sesión abierta | Sí | Sí | Sí | Sí | **No (Bloqueado en Reglas)** |
| Alta y recepción de compras, gastos y planificación inteligente | Sí | Sí | Sí | No | **No (Bloqueado en Reglas)** |
| **6. Comunicaciones, Alertas, Copiloto y Auditoría (`communications`, `alerts`, `auditLogs`)** | | | | | |
| Comunicaciones WhatsApp/Email y alertas comerciales | Sí | Sí | Sí | Limitado (`order`/`reminder`/`general`) | **No (Bloqueado en Reglas)** |
| Copiloto Luxy | Sí (total + economía personal) | Sí (total + economía personal) | Sí (sin economía privada del personal) | Sí (sin auditoría ni economía personal) | Limitado *(solo turnos/tareas/solicitudes propias)* |
| Ver historial de auditoría (`auditLogs`) | Sí | Sí | Sí | **No (Bloqueado)** | **No (Bloqueado)** |
| **7. Módulo Personal (`employees`, `workSchedules`, `attendanceRecords`, `staffRequests`, `staffTasks`, `staffTaskTemplates`, `staffPayments`, `staffNotifications`)** | | | | | |
| Legajos de empleados (`employees`, baja lógica sin borrado físico) | Sí | Sí | Sí *(sin campos salariales)* | No | **Propio** *(solo su ficha vinculada)* |
| Horarios y turnos (`workSchedules`, con historial de cambios) | Sí | Sí | Sí | No | **Propio** *(lectura de sus turnos)* |
| Asistencia y correcciones no destructivas (`attendanceRecords`) | Sí | Sí | Sí | **Propio** *(fichaje + corrección)* | **Propio** *(fichaje + corrección)* |
| Solicitudes del personal (`staffRequests`) | Sí (crear/resolver) | Sí (crear/resolver) | Sí (crear/resolver) | **Propio** *(crear/cancelar)* | **Propio** *(crear/cancelar)* |
| Tareas y plantillas de checklist (`staffTasks`, `staffTaskTemplates`) | Sí | Sí | Sí | **Propio** *(completar asignadas)* | **Propio** *(completar asignadas)* |
| **Economía privada del personal: adelantos, préstamos y pagos (`staffPayments`)** | **Sí (Exclusivo)** | **Sí (Exclusivo)** | **No (Bloqueado en Reglas)** | **No (Bloqueado en Reglas)** | **No (Bloqueado en Reglas)** |
| Notificaciones internas de Personal (`staffNotifications`) | Sí | Sí | Sí | **Propio** *(lectura / marcar leída)* | **Propio** *(lectura / marcar leída)* |
