# Especificación de Seguridad Firestore — El Negocio en el Bolsillo

## 1. Invariantes de datos (Master Gate & Zero-Trust)
1. **Aislamiento multiempresa:** Ningún usuario puede leer ni escribir documentos dentro de `/businesses/{businessId}/...` salvo que exista `/businesses/{businessId}/members/{request.auth.uid}` con `active == true`.
2. **Identidad verificada:** Toda escritura requiere usuario autenticado con `request.auth.token.email_verified == true`.
3. **PII aislada:** `/users/{userId}` y `/users/{userId}/memberships/{businessId}` solo son legibles por `request.auth.uid == userId`.
4. **Bootstrap atómico de negocio:** Crear `/businesses/{businessId}` exige `ownerId == request.auth.uid` y creación simultánea (`existsAfter` / `getAfter`) de `/businesses/{businessId}/members/{request.auth.uid}` con `role == 'owner'`.
5. **Anti-escalada de privilegios:** Ningún usuario puede auto-asignarse un rol en un negocio existente ni cambiar su propio `role` en `/businesses/{businessId}/members/{uid}`.
6. **Integridad de stock e historial:** Los documentos en `inventoryMovements`, `cashMovements` y `sales/{saleId}/items` son append-only (prohibido `update` y `delete`). La creación de un `inventoryMovement` exige que el producto referenciado exista y que su `stock` posterior (`getAfter`) coincida exactamente con `resultingStock`.
7. **Inmutabilidad de campos semilla:** `createdAt`, `createdBy` y `ownerId` no pueden modificarse tras la creación; `createdAt` y `updatedAt` deben coincidir con `request.time`.

## 2. "Dirty Dozen" — Cargas maliciosas que deben devolver PERMISSION_DENIED
1. **Sin sesión:** Lectura o escritura sin `request.auth`.
2. **Email no verificado:** Escritura con `email_verified: false`.
3. **Cross-tenant read:** Usuario del comercio A intentando leer productos del comercio B.
4. **Cross-tenant write:** Usuario del comercio A intentando crear un producto en el comercio B.
5. **Self-promotion RBAC:** Usuario `cashier` intentando actualizar su rol a `owner` o `admin` en `members`.
6. **Self-join:** Usuario externo intentando crearse a sí mismo en `/businesses/{B}/members/{uid}`.
7. **Shadow Field Injection:** Crear producto agregando un campo fantasma no permitido (`{ ..., isAdmin: true }`).
8. **ID Poisoning:** Usar un ID con caracteres inválidos o mayor a 128 chars (ej. `../admin` o 1.5KB de texto).
9. **Timestamp Spoofing:** Enviar `createdAt` o `updatedAt` falsificado distinto de `request.time`.
10. **Negative / Invalid Pricing & Stock:** Crear producto con `salePrice: -100` o `stock: -5` o nombre > 120 chars.
11. **Cashier Privilege Abuse:** Usuario con rol `cashier` intentando crear/eliminar un producto o cambiar `businesses/{id}`.
12. **History Tampering:** Usuario incluso `owner` intentando editar o borrar un registro en `inventoryMovements` o `cashMovements`, o modificar `total` de una venta ya cerrada (`status == 'completed'`).
