import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './config';
import { handleFirestoreError, OperationType } from './errors';
import { buildAuditLogPayload } from './stage6Service';
import { roundMoney, roundQty } from '../domain/validation';
import { formatIsoDateLocal } from '../domain/stage65Purchasing';
import type {
  AdaptiveScaleMode,
  AnalyticsPreference,
  ChartModality,
  IntelligenceMetric,
  IntelligencePeriod,
  MemberRole,
  Sale,
  ShoppingListItem,
  ShoppingListItemStatus,
  SupplierSchedule,
  SupplierScheduleStatus,
  SupplyConsumptionProfile,
} from '../domain/types';
import type { ValidatedPurchaseInput } from '../domain/stage2Validation';
import type {
  ValidatedShoppingListItemInput,
  ValidatedSupplierScheduleInput,
  ValidatedSupplyProfileInput,
} from '../domain/stage65Purchasing';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as Timestamp).toDate();
  }
  return null;
}

// ============================================================
// 1. Analytics Preferences (Per User + Business)
// ============================================================

export async function fetchAnalyticsPreference(
  businessId: string,
  userId: string
): Promise<AnalyticsPreference | null> {
  const path = `businesses/${businessId}/analyticsPreferences/${userId}`;
  try {
    const snap = await getDoc(
      doc(db, 'businesses', businessId, 'analyticsPreferences', userId)
    );
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      userId: String(data.userId || userId),
      chartMode: (data.chartMode as ChartModality) || 'line',
      period: (data.period as IntelligencePeriod) || 'weekly',
      metric: (data.metric as IntelligenceMetric) || 'buyers',
      scaleMode: (data.scaleMode as AdaptiveScaleMode) || 'auto',
      comparePrevious: Boolean(data.comparePrevious ?? true),
      updatedBy: String(data.updatedBy || userId),
      updatedAt: toDate(data.updatedAt),
    };
  } catch (error) {
    console.warn('No se pudo leer analyticsPreferences:', error);
    return null;
  }
}

export async function saveAnalyticsPreference(
  businessId: string,
  userId: string,
  pref: {
    chartMode: ChartModality;
    period: IntelligencePeriod;
    metric: IntelligenceMetric;
    scaleMode: AdaptiveScaleMode;
    comparePrevious: boolean;
  }
): Promise<void> {
  const ref = doc(db, 'businesses', businessId, 'analyticsPreferences', userId);
  const path = `businesses/${businessId}/analyticsPreferences/${userId}`;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        chartMode: pref.chartMode,
        period: pref.period,
        metric: pref.metric,
        scaleMode: pref.scaleMode,
        comparePrevious: pref.comparePrevious,
        updatedBy: userId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        userId,
        chartMode: pref.chartMode,
        period: pref.period,
        metric: pref.metric,
        scaleMode: pref.scaleMode,
        comparePrevious: pref.comparePrevious,
        updatedBy: userId,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================
// 2. On-Demand Bounded Sales Fetch for Extended Periods (Spark Lean)
// ============================================================

const salesCache = new Map<string, { fetchedAtMs: number; sales: Sale[] }>();

export async function fetchSalesForIntelligence(
  businessId: string,
  daysBack: number,
  forceRefresh = false
): Promise<{ sales: Sale[]; truncated: boolean }> {
  const safeDays = Math.min(370, Math.max(1, Math.round(daysBack)));
  const cacheKey = `${businessId}:${safeDays}`;
  const cached = salesCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAtMs < 60_000) {
    return { sales: cached.sales, truncated: cached.sales.length >= 2000 };
  }

  const sinceDate = new Date();
  sinceDate.setDate(sinceDate.getDate() - safeDays);
  sinceDate.setHours(0, 0, 0, 0);

  const path = `businesses/${businessId}/sales`;
  const MAX_DOCS = 2000;
  try {
    const q = query(
      collection(db, 'businesses', businessId, 'sales'),
      where('createdAt', '>=', Timestamp.fromDate(sinceDate)),
      limit(MAX_DOCS)
    );
    const snap = await getDocs(q);
    const sales: Sale[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        saleNumber: String(data.saleNumber || ''),
        clientId: data.clientId ? String(data.clientId) : undefined,
        clientName: data.clientName ? String(data.clientName) : undefined,
        orderId: data.orderId ? String(data.orderId) : undefined,
        paymentMethod: data.paymentMethod || 'cash',
        subtotal: Number(data.subtotal ?? 0),
        discount: Number(data.discount ?? 0),
        total: Number(data.total ?? 0),
        loyaltyPointsEarned:
          typeof data.loyaltyPointsEarned === 'number'
            ? Number(data.loyaltyPointsEarned)
            : undefined,
        loyaltyPointsRedeemed:
          typeof data.loyaltyPointsRedeemed === 'number'
            ? Number(data.loyaltyPointsRedeemed)
            : undefined,
        status: data.status || 'completed',
        notes: data.notes ? String(data.notes) : undefined,
        createdBy: String(data.createdBy || ''),
        createdAt: toDate(data.createdAt),
        updatedAt: toDate(data.updatedAt),
      };
    });
    sales.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
    salesCache.set(cacheKey, { fetchedAtMs: Date.now(), sales });
    return { sales, truncated: snap.docs.length >= MAX_DOCS };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function invalidateIntelligenceSalesCache(businessId: string): void {
  for (const key of salesCache.keys()) {
    if (key.startsWith(`${businessId}:`)) {
      salesCache.delete(key);
    }
  }
}

// ============================================================
// 3. Weekly Supplier Schedules (§7)
// ============================================================

export function subscribeSupplierSchedules(
  businessId: string,
  onData: (schedules: SupplierSchedule[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/supplierSchedules`;
  const q = query(collection(db, 'businesses', businessId, 'supplierSchedules'), limit(120));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: SupplierSchedule[] = snapshot.docs.map((d) => {
        const data = d.data();
        const rawItems = Array.isArray(data.items) ? data.items : [];
        return {
          id: d.id,
          supplierId: data.supplierId ? String(data.supplierId) : undefined,
          supplierName: String(data.supplierName || ''),
          items: rawItems.map((it: Record<string, unknown>) => ({
            name: String(it.name || ''),
            productId: it.productId ? String(it.productId) : undefined,
            quantity: Number(it.quantity ?? 0),
            unit: (it.unit as SupplierSchedule['items'][number]['unit']) || 'u',
            estimatedUnitCost:
              typeof it.estimatedUnitCost === 'number' ? Number(it.estimatedUnitCost) : undefined,
          })),
          orderDate: String(data.orderDate || ''),
          expectedDeliveryDate: String(data.expectedDeliveryDate || ''),
          receivedDate: data.receivedDate ? String(data.receivedDate) : undefined,
          status: (data.status as SupplierScheduleStatus) || 'pending_prep',
          reminderText: data.reminderText ? String(data.reminderText) : undefined,
          notes: data.notes ? String(data.notes) : undefined,
          linkedPurchaseId: data.linkedPurchaseId ? String(data.linkedPurchaseId) : undefined,
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => a.expectedDeliveryDate.localeCompare(b.expectedDeliveryDate));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export async function createSupplierSchedule(
  businessId: string,
  userId: string,
  input: ValidatedSupplierScheduleInput,
  actorRole?: MemberRole
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'supplierSchedules'));
  const path = `businesses/${businessId}/supplierSchedules/${ref.id}`;
  const payload = {
    ...(input.supplierId ? { supplierId: input.supplierId } : {}),
    supplierName: input.supplierName,
    items: input.items,
    orderDate: input.orderDate,
    expectedDeliveryDate: input.expectedDeliveryDate,
    ...(input.receivedDate ? { receivedDate: input.receivedDate } : {}),
    status: input.status,
    ...(input.reminderText ? { reminderText: input.reminderText } : {}),
    ...(input.notes ? { notes: input.notes } : {}),
    createdBy: userId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    if (actorRole) {
      const batch = writeBatch(db);
      batch.set(ref, payload);
      batch.set(
        doc(collection(db, 'businesses', businessId, 'auditLogs')),
        buildAuditLogPayload({
          action: 'schedule_change',
          entityType: 'supplierSchedule',
          entityId: ref.id,
          summary: `Programación semanal · ${input.supplierName} (entrega ${input.expectedDeliveryDate})`,
          actorId: userId,
          actorRole,
        })
      );
      await batch.commit();
    } else {
      await setDoc(ref, payload);
    }
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSupplierSchedule(
  businessId: string,
  userId: string,
  scheduleId: string,
  patch: Partial<ValidatedSupplierScheduleInput>,
  actorRole?: MemberRole,
  auditSummary?: string
): Promise<void> {
  const ref = doc(db, 'businesses', businessId, 'supplierSchedules', scheduleId);
  const path = `businesses/${businessId}/supplierSchedules/${scheduleId}`;
  const updatePayload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.supplierId !== undefined) updatePayload.supplierId = patch.supplierId;
  if (patch.supplierName !== undefined) updatePayload.supplierName = patch.supplierName;
  if (patch.items !== undefined) updatePayload.items = patch.items;
  if (patch.orderDate !== undefined) updatePayload.orderDate = patch.orderDate;
  if (patch.expectedDeliveryDate !== undefined) updatePayload.expectedDeliveryDate = patch.expectedDeliveryDate;
  if (patch.receivedDate !== undefined) updatePayload.receivedDate = patch.receivedDate;
  if (patch.status !== undefined) updatePayload.status = patch.status;
  if (patch.reminderText !== undefined) updatePayload.reminderText = patch.reminderText;
  if (patch.notes !== undefined) updatePayload.notes = patch.notes;

  try {
    if (actorRole && auditSummary) {
      const batch = writeBatch(db);
      batch.update(ref, updatePayload);
      batch.set(
        doc(collection(db, 'businesses', businessId, 'auditLogs')),
        buildAuditLogPayload({
          action: 'schedule_change',
          entityType: 'supplierSchedule',
          entityId: scheduleId,
          summary: auditSummary,
          actorId: userId,
          actorRole,
        })
      );
      await batch.commit();
    } else {
      await updateDoc(ref, updatePayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSupplierSchedule(
  businessId: string,
  scheduleId: string
): Promise<void> {
  const path = `businesses/${businessId}/supplierSchedules/${scheduleId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'supplierSchedules', scheduleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================
// 4. Smart Shopping List (§8 — Strictly Independent of Purchases)
// ============================================================

export function subscribeShoppingList(
  businessId: string,
  onData: (items: ShoppingListItem[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/shoppingList`;
  const q = query(collection(db, 'businesses', businessId, 'shoppingList'), limit(150));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: ShoppingListItem[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          productId: data.productId ? String(data.productId) : undefined,
          category: String(data.category || 'General'),
          acquisitionType: data.acquisitionType === 'production' ? 'production' : 'resale',
          quantity: Number(data.quantity ?? 0),
          unit: (data.unit as ShoppingListItem['unit']) || 'u',
          supplierId: data.supplierId ? String(data.supplierId) : undefined,
          supplierName: data.supplierName ? String(data.supplierName) : undefined,
          estimatedCost: Number(data.estimatedCost ?? 0),
          plannedDate: data.plannedDate ? String(data.plannedDate) : undefined,
          notes: data.notes ? String(data.notes) : undefined,
          status: (data.status as ShoppingListItemStatus) || 'pending',
          linkedScheduleId: data.linkedScheduleId ? String(data.linkedScheduleId) : undefined,
          linkedPurchaseId: data.linkedPurchaseId ? String(data.linkedPurchaseId) : undefined,
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export async function createShoppingListItem(
  businessId: string,
  userId: string,
  input: ValidatedShoppingListItemInput
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'shoppingList'));
  const path = `businesses/${businessId}/shoppingList/${ref.id}`;
  try {
    await setDoc(ref, {
      name: input.name,
      ...(input.productId ? { productId: input.productId } : {}),
      category: input.category,
      acquisitionType: input.acquisitionType,
      quantity: input.quantity,
      unit: input.unit,
      ...(input.supplierId ? { supplierId: input.supplierId } : {}),
      ...(input.supplierName ? { supplierName: input.supplierName } : {}),
      estimatedCost: input.estimatedCost,
      ...(input.plannedDate ? { plannedDate: input.plannedDate } : {}),
      ...(input.notes ? { notes: input.notes } : {}),
      status: 'pending',
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateShoppingListItem(
  businessId: string,
  itemId: string,
  input: Partial<ValidatedShoppingListItemInput> & { status?: ShoppingListItemStatus }
): Promise<void> {
  const path = `businesses/${businessId}/shoppingList/${itemId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (input.name !== undefined) payload.name = input.name;
  if (input.productId !== undefined) payload.productId = input.productId;
  if (input.category !== undefined) payload.category = input.category;
  if (input.acquisitionType !== undefined) payload.acquisitionType = input.acquisitionType;
  if (input.quantity !== undefined) payload.quantity = input.quantity;
  if (input.unit !== undefined) payload.unit = input.unit;
  if (input.supplierId !== undefined) payload.supplierId = input.supplierId;
  if (input.supplierName !== undefined) payload.supplierName = input.supplierName;
  if (input.estimatedCost !== undefined) payload.estimatedCost = input.estimatedCost;
  if (input.plannedDate !== undefined) payload.plannedDate = input.plannedDate;
  if (input.notes !== undefined) payload.notes = input.notes;
  if (input.status !== undefined) payload.status = input.status;

  try {
    await updateDoc(doc(db, 'businesses', businessId, 'shoppingList', itemId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteShoppingListItem(businessId: string, itemId: string): Promise<void> {
  const path = `businesses/${businessId}/shoppingList/${itemId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'shoppingList', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Schedules a smart shopping item onto the Weekly Supplier Calendar WITHOUT creating a real purchase
 * and WITHOUT touching stock or cash.
 */
export async function scheduleShoppingListItemBatch(
  businessId: string,
  userId: string,
  shoppingItem: ShoppingListItem,
  scheduleInput: ValidatedSupplierScheduleInput,
  actorRole?: MemberRole
): Promise<string> {
  const scheduleRef = doc(collection(db, 'businesses', businessId, 'supplierSchedules'));
  const itemRef = doc(db, 'businesses', businessId, 'shoppingList', shoppingItem.id);
  const path = `businesses/${businessId}/shoppingList/${shoppingItem.id}`;

  try {
    const batch = writeBatch(db);
    batch.set(scheduleRef, {
      ...(scheduleInput.supplierId ? { supplierId: scheduleInput.supplierId } : {}),
      supplierName: scheduleInput.supplierName,
      items: scheduleInput.items,
      orderDate: scheduleInput.orderDate,
      expectedDeliveryDate: scheduleInput.expectedDeliveryDate,
      ...(scheduleInput.receivedDate ? { receivedDate: scheduleInput.receivedDate } : {}),
      status: scheduleInput.status,
      ...(scheduleInput.reminderText ? { reminderText: scheduleInput.reminderText } : {}),
      ...(scheduleInput.notes ? { notes: scheduleInput.notes } : {}),
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(itemRef, {
      status: 'scheduled',
      linkedScheduleId: scheduleRef.id,
      plannedDate: scheduleInput.expectedDeliveryDate,
      updatedAt: serverTimestamp(),
    });
    if (actorRole) {
      batch.set(
        doc(collection(db, 'businesses', businessId, 'auditLogs')),
        buildAuditLogPayload({
          action: 'schedule_change',
          entityType: 'supplierSchedule',
          entityId: scheduleRef.id,
          summary: `Planificado desde lista: ${shoppingItem.name} → ${scheduleInput.supplierName}`,
          actorId: userId,
          actorRole,
        })
      );
    }
    await batch.commit();
    return scheduleRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Explicit confirmed conversion from a Smart Shopping List item into a REAL Purchase
 * (optionally restocking catalog product, updating cost & cash session atomically).
 */
export async function convertShoppingListItemToPurchaseTransaction(
  businessId: string,
  userId: string,
  shoppingItem: ShoppingListItem,
  purchaseInput: ValidatedPurchaseInput,
  options: {
    payFromCashSessionId?: string | null;
    updateProductCost?: boolean;
    actorRole?: MemberRole;
  }
): Promise<string> {
  const itemRef = doc(db, 'businesses', businessId, 'shoppingList', shoppingItem.id);
  const purchaseRef = doc(collection(db, 'businesses', businessId, 'purchases'));
  const path = `businesses/${businessId}/purchases/${purchaseRef.id}`;

  try {
    return await runTransaction(db, async (tx) => {
      const shoppingSnap = await tx.get(itemRef);
      if (!shoppingSnap.exists()) {
        throw new Error('El artículo planificado ya no existe.');
      }
      const sData = shoppingSnap.data();
      if (sData.status === 'purchased' || sData.linkedPurchaseId) {
        throw new Error('Este artículo ya fue convertido en una compra real.');
      }

      const shouldRestock = purchaseInput.status === 'received' && purchaseInput.items.length > 0;
      const productSnaps = shouldRestock
        ? await Promise.all(
            purchaseInput.items.map((it) =>
              tx.get(doc(db, 'businesses', businessId, 'products', it.productId))
            )
          )
        : [];

      const shouldCheckCash = Boolean(
        options.payFromCashSessionId && purchaseInput.paymentStatus === 'paid'
      );
      const sessionRef =
        shouldCheckCash && options.payFromCashSessionId
          ? doc(db, 'businesses', businessId, 'cashSessions', options.payFromCashSessionId)
          : null;
      const sessionSnap = sessionRef ? await tx.get(sessionRef) : null;

      const scheduleRef = shoppingItem.linkedScheduleId
        ? doc(db, 'businesses', businessId, 'supplierSchedules', shoppingItem.linkedScheduleId)
        : null;
      const scheduleSnap = scheduleRef ? await tx.get(scheduleRef) : null;

      // Validate stock targets before writes
      const stockOps: Array<{
        productId: string;
        productName: string;
        quantity: number;
        previousStock: number;
        resultingStock: number;
        previousCost: number;
        newCost: number;
        salePrice: number;
      }> = [];

      if (shouldRestock) {
        for (let i = 0; i < purchaseInput.items.length; i++) {
          const it = purchaseInput.items[i];
          const snap = productSnaps[i];
          if (!snap.exists()) {
            throw new Error(`El producto "${it.productName}" ya no existe en el catálogo.`);
          }
          const data = snap.data();
          const liveStock = Number(data?.stock ?? 0);
          stockOps.push({
            productId: it.productId,
            productName: String(data?.name || it.productName),
            quantity: it.quantity,
            previousStock: liveStock,
            resultingStock: roundQty(liveStock + it.quantity),
            previousCost: Number(data?.costPrice ?? 0),
            newCost: roundMoney(it.unitCost),
            salePrice: Number(data?.salePrice ?? 0),
          });
        }
      }

      const canPayCash =
        Boolean(sessionRef && sessionSnap && sessionSnap.exists() && sessionSnap.data()?.status === 'open') &&
        purchaseInput.paymentStatus === 'paid' &&
        purchaseInput.total > 0;

      // Atomic writes
      tx.set(purchaseRef, {
        supplierId: purchaseInput.supplierId ?? '',
        supplierName: purchaseInput.supplierName ?? '',
        total: purchaseInput.total,
        status: purchaseInput.status,
        paymentStatus: purchaseInput.paymentStatus,
        paidAmount: purchaseInput.paidAmount,
        ...(purchaseInput.dueDate ? { dueDate: purchaseInput.dueDate } : {}),
        notes: purchaseInput.notes ?? '',
        createdBy: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const it of purchaseInput.items) {
        const purItemRef = doc(collection(db, 'businesses', businessId, 'purchases', purchaseRef.id, 'items'));
        tx.set(purItemRef, {
          productId: it.productId,
          productName: it.productName,
          quantity: it.quantity,
          unitCost: it.unitCost,
          lineTotal: roundMoney(it.quantity * it.unitCost),
        });
      }

      for (const op of stockOps) {
        const movRef = doc(collection(db, 'businesses', businessId, 'inventoryMovements'));
        const shouldUpdateCost = Boolean(
          options.updateProductCost && op.newCost >= 0 && op.newCost !== op.previousCost
        );
        tx.update(doc(db, 'businesses', businessId, 'products', op.productId), {
          stock: op.resultingStock,
          lastMovementId: movRef.id,
          ...(shouldUpdateCost ? { costPrice: op.newCost } : {}),
          updatedAt: serverTimestamp(),
        });
        tx.set(movRef, {
          productId: op.productId,
          productName: op.productName,
          type: 'purchase',
          quantity: op.quantity,
          previousStock: op.previousStock,
          resultingStock: op.resultingStock,
          reason: `Compra confirmada desde lista (${shoppingItem.name})`.slice(0, 240),
          createdBy: userId,
          createdAt: serverTimestamp(),
        });

        if (shouldUpdateCost) {
          tx.set(doc(collection(db, 'businesses', businessId, 'priceHistory')), {
            productId: op.productId,
            productName: op.productName.slice(0, 120),
            previousCost: op.previousCost,
            newCost: op.newCost,
            previousPrice: op.salePrice,
            newPrice: op.salePrice,
            source: 'purchase',
            reason: `Costo actualizado al confirmar compra planificada`.slice(0, 240),
            createdBy: userId,
            createdAt: serverTimestamp(),
          });
        }
      }

      if (canPayCash && options.payFromCashSessionId) {
        tx.set(doc(collection(db, 'businesses', businessId, 'cashMovements')), {
          sessionId: options.payFromCashSessionId,
          type: 'expense',
          amount: purchaseInput.total,
          description: `Compra lista: ${shoppingItem.name}`.slice(0, 240),
          referenceType: 'purchase',
          referenceId: purchaseRef.id,
          createdBy: userId,
          createdAt: serverTimestamp(),
        });
      }

      tx.update(itemRef, {
        status: 'purchased',
        linkedPurchaseId: purchaseRef.id,
        updatedAt: serverTimestamp(),
      });

      if (
        scheduleRef &&
        scheduleSnap &&
        scheduleSnap.exists() &&
        !scheduleSnap.data()?.linkedPurchaseId
      ) {
        const schPatch: Record<string, unknown> = {
          linkedPurchaseId: purchaseRef.id,
          updatedAt: serverTimestamp(),
        };
        if (purchaseInput.status === 'received') {
          schPatch.status = 'received';
          schPatch.receivedDate = formatIsoDateLocal(new Date());
        }
        tx.update(scheduleRef, schPatch);
      }

      if (options.actorRole) {
        tx.set(
          doc(collection(db, 'businesses', businessId, 'auditLogs')),
          buildAuditLogPayload({
            action: 'shopping_list_convert',
            entityType: 'shoppingList',
            entityId: shoppingItem.id,
            summary: `Conversión confirmada a compra real: ${shoppingItem.name} ($${purchaseInput.total})`,
            actorId: userId,
            actorRole: options.actorRole,
          })
        );
      }

      return purchaseRef.id;
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('ya no existe') || error.message.includes('convertido'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================
// 5. Progressive Supply Consumption Profiles (§9)
// ============================================================

export function subscribeSupplyProfiles(
  businessId: string,
  onData: (profiles: SupplyConsumptionProfile[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/supplyProfiles`;
  const q = query(collection(db, 'businesses', businessId, 'supplyProfiles'), limit(120));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: SupplyConsumptionProfile[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          itemName: String(data.itemName || ''),
          productId: data.productId ? String(data.productId) : undefined,
          acquisitionType: data.acquisitionType === 'production' ? 'production' : 'resale',
          unit: (data.unit as SupplyConsumptionProfile['unit']) || 'u',
          dailyConsumption: Number(data.dailyConsumption ?? 0),
          preferredSupplierId: data.preferredSupplierId ? String(data.preferredSupplierId) : undefined,
          preferredSupplierName: data.preferredSupplierName ? String(data.preferredSupplierName) : undefined,
          leadTimeDays: typeof data.leadTimeDays === 'number' ? Number(data.leadTimeDays) : undefined,
          updatedBy: String(data.updatedBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => a.itemName.localeCompare(b.itemName, 'es-AR'));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export async function saveSupplyProfile(
  businessId: string,
  userId: string,
  input: ValidatedSupplyProfileInput,
  existingId?: string
): Promise<string> {
  if (existingId) {
    const path = `businesses/${businessId}/supplyProfiles/${existingId}`;
    try {
      await updateDoc(doc(db, 'businesses', businessId, 'supplyProfiles', existingId), {
        itemName: input.itemName,
        ...(input.productId ? { productId: input.productId } : {}),
        acquisitionType: input.acquisitionType,
        unit: input.unit,
        dailyConsumption: input.dailyConsumption,
        preferredSupplierId: input.preferredSupplierId ?? '',
        preferredSupplierName: input.preferredSupplierName ?? '',
        ...(input.leadTimeDays !== undefined ? { leadTimeDays: input.leadTimeDays } : {}),
        updatedBy: userId,
        updatedAt: serverTimestamp(),
      });
      return existingId;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  const ref = doc(collection(db, 'businesses', businessId, 'supplyProfiles'));
  const path = `businesses/${businessId}/supplyProfiles/${ref.id}`;
  try {
    await setDoc(ref, {
      itemName: input.itemName,
      ...(input.productId ? { productId: input.productId } : {}),
      acquisitionType: input.acquisitionType,
      unit: input.unit,
      dailyConsumption: input.dailyConsumption,
      ...(input.preferredSupplierId ? { preferredSupplierId: input.preferredSupplierId } : {}),
      ...(input.preferredSupplierName ? { preferredSupplierName: input.preferredSupplierName } : {}),
      ...(input.leadTimeDays !== undefined ? { leadTimeDays: input.leadTimeDays } : {}),
      updatedBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSupplyProfile(businessId: string, profileId: string): Promise<void> {
  const path = `businesses/${businessId}/supplyProfiles/${profileId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'supplyProfiles', profileId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
