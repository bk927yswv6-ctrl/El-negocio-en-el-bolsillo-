import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { db } from './config';
import { handleFirestoreError, OperationType } from './errors';
import { buildAuditLogPayload } from './stage6Service';
import type { Category, InventoryMovement, MemberRole, Product } from '../domain/types';
import type {
  SimulatedPriceChange,
  ValidatedCategoryInput,
  ValidatedProductInput,
  ValidatedStockAdjustment,
} from '../domain/validation';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as Timestamp).toDate();
  }
  return null;
}

export function subscribeProducts(
  businessId: string,
  onData: (products: Product[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/products`;
  const q = query(collection(db, 'businesses', businessId, 'products'), limit(200));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Product[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          sku: data.sku ? String(data.sku) : undefined,
          barcode: data.barcode ? String(data.barcode) : undefined,
          categoryId: data.categoryId ? String(data.categoryId) : undefined,
          categoryName: data.categoryName ? String(data.categoryName) : undefined,
          unit: data.unit || 'u',
          costPrice: Number(data.costPrice ?? 0),
          salePrice: Number(data.salePrice ?? 0),
          stock: Number(data.stock ?? 0),
          minStock: Number(data.minStock ?? 0),
          expirationDate: data.expirationDate ? String(data.expirationDate) : undefined,
          lastMovementId: data.lastMovementId ? String(data.lastMovementId) : undefined,
          active: Boolean(data.active),
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => a.name.localeCompare(b.name, 'es-AR'));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) {
          onError(err instanceof Error ? err : new Error(String(err)));
        } else {
          throw err;
        }
      }
    }
  );
}

export function subscribeCategories(
  businessId: string,
  onData: (categories: Category[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/categories`;
  const q = query(collection(db, 'businesses', businessId, 'categories'), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Category[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          description: data.description ? String(data.description) : undefined,
          active: Boolean(data.active),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => a.name.localeCompare(b.name, 'es-AR'));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) {
          onError(err instanceof Error ? err : new Error(String(err)));
        } else {
          throw err;
        }
      }
    }
  );
}

export async function createCategory(
  businessId: string,
  input: ValidatedCategoryInput
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'categories'));
  const path = `businesses/${businessId}/categories/${ref.id}`;
  try {
    await setDoc(ref, {
      name: input.name,
      description: input.description ?? '',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCategory(businessId: string, categoryId: string): Promise<void> {
  const path = `businesses/${businessId}/categories/${categoryId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'categories', categoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createProduct(
  businessId: string,
  userId: string,
  input: ValidatedProductInput
): Promise<string> {
  const productRef = doc(collection(db, 'businesses', businessId, 'products'));
  const path = `businesses/${businessId}/products/${productRef.id}`;
  const batch = writeBatch(db);
  const movRef =
    input.stock > 0
      ? doc(collection(db, 'businesses', businessId, 'inventoryMovements'))
      : null;

  batch.set(productRef, {
    name: input.name,
    sku: input.sku ?? '',
    barcode: input.barcode ?? '',
    categoryId: input.categoryId ?? '',
    categoryName: input.categoryName ?? '',
    unit: input.unit,
    costPrice: input.costPrice,
    salePrice: input.salePrice,
    stock: input.stock,
    minStock: input.minStock,
    ...(input.expirationDate ? { expirationDate: input.expirationDate } : {}),
    ...(movRef ? { lastMovementId: movRef.id } : {}),
    active: input.active,
    createdBy: userId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (movRef && input.stock > 0) {
    batch.set(movRef, {
      productId: productRef.id,
      productName: input.name,
      type: 'entry',
      quantity: input.stock,
      previousStock: 0,
      resultingStock: input.stock,
      reason: 'Stock inicial al dar de alta el producto',
      createdBy: userId,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return productRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProduct(
  businessId: string,
  productId: string,
  input: ValidatedProductInput,
  audit?: {
    userId: string;
    actorRole: MemberRole;
    previousProduct?: Product;
    reason?: string;
  }
): Promise<void> {
  const path = `businesses/${businessId}/products/${productId}`;
  const batch = writeBatch(db);

  batch.update(doc(db, 'businesses', businessId, 'products', productId), {
    name: input.name,
    sku: input.sku ?? '',
    barcode: input.barcode ?? '',
    categoryId: input.categoryId ?? '',
    categoryName: input.categoryName ?? '',
    unit: input.unit,
    costPrice: input.costPrice,
    salePrice: input.salePrice,
    minStock: input.minStock,
    expirationDate: input.expirationDate ?? '',
    active: input.active,
    updatedAt: serverTimestamp(),
  });

  if (audit?.previousProduct) {
    const prevCost = Number(audit.previousProduct.costPrice ?? 0);
    const prevPrice = Number(audit.previousProduct.salePrice ?? 0);
    if (prevCost !== input.costPrice || prevPrice !== input.salePrice) {
      const histRef = doc(collection(db, 'businesses', businessId, 'priceHistory'));
      batch.set(histRef, {
        productId,
        productName: input.name.slice(0, 120),
        previousCost: prevCost,
        newCost: input.costPrice,
        previousPrice: prevPrice,
        newPrice: input.salePrice,
        source: 'manual',
        ...(audit.reason ? { reason: audit.reason.slice(0, 240) } : {}),
        createdBy: audit.userId,
        createdAt: serverTimestamp(),
      });

      const auditRef = doc(collection(db, 'businesses', businessId, 'auditLogs'));
      batch.set(
        auditRef,
        buildAuditLogPayload({
          action: 'price_change',
          entityType: 'product',
          entityId: productId,
          summary: `${input.name}: precio $${prevPrice} → $${input.salePrice} (costo $${prevCost} → $${input.costPrice})`,
          actorId: audit.userId,
          actorRole: audit.actorRole,
          details: audit.reason,
        })
      );
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProduct(businessId: string, productId: string): Promise<void> {
  const path = `businesses/${businessId}/products/${productId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adjustProductStock(
  businessId: string,
  userId: string,
  productId: string,
  adjustment: ValidatedStockAdjustment,
  actorRole?: MemberRole
): Promise<number> {
  const productRef = doc(db, 'businesses', businessId, 'products', productId);
  const movRef = doc(collection(db, 'businesses', businessId, 'inventoryMovements'));
  const path = `businesses/${businessId}/products/${productId}`;

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(productRef);
      if (!snap.exists()) {
        throw new Error('El producto ya no existe.');
      }
      const data = snap.data();
      const liveStock = Number(data.stock ?? 0);
      const productName = String(data.name || 'Producto');

      let nextStock = liveStock;
      let moveQty = adjustment.quantity;

      if (adjustment.type === 'entry') {
        nextStock = Math.round((liveStock + moveQty + Number.EPSILON) * 1000) / 1000;
      } else if (adjustment.type === 'exit') {
        if (moveQty > liveStock) {
          throw new Error(
            `El stock actual cambió a ${liveStock}. No podés descontar ${moveQty}.`
          );
        }
        nextStock = Math.round((liveStock - moveQty + Number.EPSILON) * 1000) / 1000;
      } else {
        nextStock = adjustment.resultingStock;
        moveQty = Math.round((Math.abs(nextStock - liveStock) + Number.EPSILON) * 1000) / 1000;
        if (moveQty === 0) {
          throw new Error('El stock ingresado ya coincide con el stock actual.');
        }
      }

      tx.update(productRef, {
        stock: nextStock,
        lastMovementId: movRef.id,
        updatedAt: serverTimestamp(),
      });

      tx.set(movRef, {
        productId,
        productName,
        type: adjustment.type,
        quantity: moveQty,
        previousStock: liveStock,
        resultingStock: nextStock,
        reason: adjustment.reason ?? '',
        createdBy: userId,
        createdAt: serverTimestamp(),
      });

      if (actorRole) {
        const auditRef = doc(collection(db, 'businesses', businessId, 'auditLogs'));
        tx.set(
          auditRef,
          buildAuditLogPayload({
            action: 'stock_adjustment',
            entityType: 'product',
            entityId: productId,
            summary: `${productName}: ${liveStock} → ${nextStock} (${adjustment.type})`,
            actorId: userId,
            actorRole,
            details: adjustment.reason || undefined,
          })
        );
      }

      return nextStock;
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('El stock') || error.message.includes('El producto ya no existe'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listRecentInventoryMovements(
  businessId: string,
  productId?: string
): Promise<InventoryMovement[]> {
  const path = `businesses/${businessId}/inventoryMovements`;
  try {
    const colRef = collection(db, 'businesses', businessId, 'inventoryMovements');
    const q = productId
      ? query(colRef, where('productId', '==', productId), limit(40))
      : query(colRef, limit(40));

    const snap = await getDocs(q);
    const list: InventoryMovement[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        productId: String(data.productId || ''),
        productName: String(data.productName || ''),
        type: data.type || 'adjustment',
        quantity: Number(data.quantity ?? 0),
        previousStock: Number(data.previousStock ?? 0),
        resultingStock: Number(data.resultingStock ?? 0),
        reason: data.reason ? String(data.reason) : undefined,
        createdBy: String(data.createdBy || ''),
        createdAt: toDate(data.createdAt),
      };
    });

    list.sort(
      (a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)
    );
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function applyBulkPriceChanges(
  businessId: string,
  changes: SimulatedPriceChange[],
  audit?: {
    userId: string;
    actorRole: MemberRole;
    reason?: string;
    productsById?: Map<string, Product>;
  }
): Promise<number> {
  const changedOnly = changes.filter((c) => c.diffAmount !== 0);
  if (changedOnly.length === 0) return 0;

  const path = `businesses/${businessId}/products`;
  const chunkSize = 180;
  try {
    for (let i = 0; i < changedOnly.length; i += chunkSize) {
      const slice = changedOnly.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const item of slice) {
        batch.update(doc(db, 'businesses', businessId, 'products', item.productId), {
          salePrice: item.newSalePrice,
          updatedAt: serverTimestamp(),
        });
        if (audit) {
          const prevProd = audit.productsById?.get(item.productId);
          const costPrice = prevProd?.costPrice ?? 0;
          const histRef = doc(collection(db, 'businesses', businessId, 'priceHistory'));
          batch.set(histRef, {
            productId: item.productId,
            productName: item.productName.slice(0, 120),
            previousCost: costPrice,
            newCost: costPrice,
            previousPrice: item.currentSalePrice,
            newPrice: item.newSalePrice,
            source: 'bulk',
            ...(audit.reason ? { reason: audit.reason.slice(0, 240) } : {}),
            createdBy: audit.userId,
            createdAt: serverTimestamp(),
          });
        }
      }
      if (i === 0 && audit) {
        const auditRef = doc(collection(db, 'businesses', businessId, 'auditLogs'));
        batch.set(
          auditRef,
          buildAuditLogPayload({
            action: 'bulk_price_change',
            entityType: 'products',
            entityId: businessId,
            summary: `Actualización masiva de precios (${changedOnly.length} productos)`,
            actorId: audit.userId,
            actorRole: audit.actorRole,
            details: audit.reason,
          })
        );
      }
      await batch.commit();
    }
    return changedOnly.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function importProductsBatch(
  businessId: string,
  userId: string,
  items: ValidatedProductInput[]
): Promise<number> {
  if (items.length === 0) return 0;
  const path = `businesses/${businessId}/products`;
  const chunkSize = 100;

  try {
    for (let i = 0; i < items.length; i += chunkSize) {
      const slice = items.slice(i, i + chunkSize);
      const batch = writeBatch(db);

      for (const input of slice) {
        const productRef = doc(collection(db, 'businesses', businessId, 'products'));
        const movRef =
          input.stock > 0
            ? doc(collection(db, 'businesses', businessId, 'inventoryMovements'))
            : null;
        batch.set(productRef, {
          name: input.name,
          sku: input.sku ?? '',
          barcode: input.barcode ?? '',
          categoryId: input.categoryId ?? '',
          categoryName: input.categoryName ?? '',
          unit: input.unit,
          costPrice: input.costPrice,
          salePrice: input.salePrice,
          stock: input.stock,
          minStock: input.minStock,
          ...(input.expirationDate ? { expirationDate: input.expirationDate } : {}),
          ...(movRef ? { lastMovementId: movRef.id } : {}),
          active: input.active,
          createdBy: userId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (movRef && input.stock > 0) {
          batch.set(movRef, {
            productId: productRef.id,
            productName: input.name,
            type: 'entry',
            quantity: input.stock,
            previousStock: 0,
            resultingStock: input.stock,
            reason: 'Importación masiva CSV',
            createdBy: userId,
            createdAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
    }

    return items.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
