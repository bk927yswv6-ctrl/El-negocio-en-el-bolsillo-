import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { db } from './config';
import { handleFirestoreError, OperationType } from './errors';
import { roundMoney, roundQty } from '../domain/validation';
import { buildAuditLogPayload } from './stage6Service';
import type {
  CashMovement,
  CashMovementKind,
  CashSession,
  CashShiftType,
  Expense,
  ExpenseStatus,
  FinancialAccountType,
  MemberRole,
  PaymentMethod,
  PaymentSettlementStatus,
  Purchase,
  PurchaseItem,
  PurchasePaymentStatus,
  PurchaseStatus,
  ShiftAutoSummarySnapshot,
} from '../domain/types';
import type {
  ValidatedCashMovementInput,
  ValidatedExpenseInput,
  ValidatedPurchaseInput,
} from '../domain/stage2Validation';

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((v) => stripUndefinedDeep(v)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = stripUndefinedDeep(v);
    }
    return out as T;
  }
  return value;
}

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as Timestamp).toDate();
  }
  return null;
}

export function subscribeCashSessions(
  businessId: string,
  onData: (sessions: CashSession[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/cashSessions`;
  const q = query(collection(db, 'businesses', businessId, 'cashSessions'), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: CashSession[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          openedBy: String(data.openedBy || ''),
          openedByName: data.openedByName ? String(data.openedByName) : undefined,
          openedAt: toDate(data.openedAt),
          openingAmount: Number(data.openingAmount ?? 0),
          shiftType: (data.shiftType as CashShiftType | undefined) || undefined,
          shiftLabel: data.shiftLabel ? String(data.shiftLabel) : undefined,
          previousSessionId: data.previousSessionId ? String(data.previousSessionId) : undefined,
          previousClosingAmount:
            typeof data.previousClosingAmount === 'number'
              ? Number(data.previousClosingAmount)
              : undefined,
          closedBy: data.closedBy ? String(data.closedBy) : undefined,
          closedByName: data.closedByName ? String(data.closedByName) : undefined,
          closedAt: toDate(data.closedAt),
          closingAmount:
            typeof data.closingAmount === 'number' ? Number(data.closingAmount) : undefined,
          physicalCountProvided:
            typeof data.physicalCountProvided === 'boolean'
              ? data.physicalCountProvided
              : undefined,
          expectedAmount:
            typeof data.expectedAmount === 'number' ? Number(data.expectedAmount) : undefined,
          closingNotes: data.closingNotes ? String(data.closingNotes) : undefined,
          autoSummarySnapshot:
            data.autoSummarySnapshot && typeof data.autoSummarySnapshot === 'object'
              ? (data.autoSummarySnapshot as ShiftAutoSummarySnapshot)
              : undefined,
          status: data.status === 'closed' ? 'closed' : 'open',
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => (b.openedAt?.getTime() ?? 0) - (a.openedAt?.getTime() ?? 0));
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

export function subscribeCashMovements(
  businessId: string,
  sessionId: string,
  onData: (movements: CashMovement[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/cashMovements`;
  const q = query(
    collection(db, 'businesses', businessId, 'cashMovements'),
    where('sessionId', '==', sessionId),
    limit(150)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: CashMovement[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          sessionId: String(data.sessionId || ''),
          type: data.type === 'expense' ? 'expense' : 'income',
          amount: Number(data.amount ?? 0),
          description: String(data.description || ''),
          referenceType: data.referenceType || 'manual',
          referenceId: data.referenceId ? String(data.referenceId) : undefined,
          accountType: (data.accountType as FinancialAccountType | undefined) || undefined,
          targetAccountType:
            (data.targetAccountType as FinancialAccountType | undefined) || undefined,
          paymentMethod: (data.paymentMethod as PaymentMethod | undefined) || undefined,
          movementKind: (data.movementKind as CashMovementKind | undefined) || undefined,
          settlementStatus:
            (data.settlementStatus as PaymentSettlementStatus | undefined) || undefined,
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
        };
      });
      items.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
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

export async function openCashSession(
  businessId: string,
  userId: string,
  openingAmount: number,
  actorRole?: MemberRole,
  metadata?: {
    openedByName?: string;
    shiftType?: CashShiftType;
    shiftLabel?: string;
    previousSessionId?: string;
    previousClosingAmount?: number;
  }
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'cashSessions'));
  const path = `businesses/${businessId}/cashSessions/${ref.id}`;
  const cleanOpening = roundMoney(Math.max(0, openingAmount));
  const cleanOpenedByName = metadata?.openedByName?.trim().slice(0, 120);
  const cleanShiftLabel = metadata?.shiftLabel?.trim().slice(0, 80);
  const cleanPrevSessionId = metadata?.previousSessionId?.trim().slice(0, 128);
  const payload = {
    openedBy: userId,
    ...(cleanOpenedByName ? { openedByName: cleanOpenedByName } : {}),
    openedAt: serverTimestamp(),
    openingAmount: cleanOpening,
    ...(metadata?.shiftType ? { shiftType: metadata.shiftType } : {}),
    ...(cleanShiftLabel ? { shiftLabel: cleanShiftLabel } : {}),
    ...(cleanPrevSessionId ? { previousSessionId: cleanPrevSessionId } : {}),
    ...(typeof metadata?.previousClosingAmount === 'number'
      ? { previousClosingAmount: roundMoney(Math.max(0, metadata.previousClosingAmount)) }
      : {}),
    status: 'open',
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
          action: 'cash_open',
          entityType: 'cashSession',
          entityId: ref.id,
          summary: `Apertura de turno${cleanShiftLabel ? ` (${cleanShiftLabel})` : ''} con $${cleanOpening}`,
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

export async function closeCashSession(
  businessId: string,
  userId: string,
  sessionId: string,
  expectedAmount: number,
  closingAmount: number | null,
  actorRole?: MemberRole,
  options?: {
    physicalCountProvided?: boolean;
    closedByName?: string;
    closingNotes?: string;
    autoSummarySnapshot?: ShiftAutoSummarySnapshot;
  }
): Promise<void> {
  const path = `businesses/${businessId}/cashSessions/${sessionId}`;
  const cleanExpected = roundMoney(Math.max(0, expectedAmount));
  const physicalCountProvided =
    options?.physicalCountProvided ?? (closingAmount !== null && Number.isFinite(closingAmount));
  const cleanClosing =
    physicalCountProvided && closingAmount !== null
      ? roundMoney(Math.max(0, closingAmount))
      : undefined;
  const diff = cleanClosing !== undefined ? roundMoney(cleanClosing - cleanExpected) : 0;
  const cleanClosedByName = options?.closedByName?.trim().slice(0, 120);
  const cleanClosingNotes = options?.closingNotes?.trim().slice(0, 400);

  const updatePayload: Record<string, unknown> = {
    closedBy: userId,
    ...(cleanClosedByName ? { closedByName: cleanClosedByName } : {}),
    closedAt: serverTimestamp(),
    expectedAmount: cleanExpected,
    physicalCountProvided,
    ...(cleanClosing !== undefined ? { closingAmount: cleanClosing } : {}),
    ...(cleanClosingNotes ? { closingNotes: cleanClosingNotes } : {}),
    ...(options?.autoSummarySnapshot
      ? { autoSummarySnapshot: stripUndefinedDeep(options.autoSummarySnapshot) }
      : {}),
    status: 'closed',
    updatedAt: serverTimestamp(),
  };

  try {
    if (actorRole && physicalCountProvided && cleanClosing !== undefined && Math.abs(diff) >= 0.01) {
      const batch = writeBatch(db);
      batch.update(doc(db, 'businesses', businessId, 'cashSessions', sessionId), updatePayload);
      batch.set(
        doc(collection(db, 'businesses', businessId, 'auditLogs')),
        buildAuditLogPayload({
          action: 'cash_close_diff',
          entityType: 'cashSession',
          entityId: sessionId,
          summary: `Cierre de caja con diferencia de ${diff > 0 ? '+' : ''}$${diff} (esperado $${cleanExpected}, contado $${cleanClosing})`,
          actorId: userId,
          actorRole,
        })
      );
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'businesses', businessId, 'cashSessions', sessionId), updatePayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createCashMovement(
  businessId: string,
  userId: string,
  input: ValidatedCashMovementInput,
  actorRole?: MemberRole,
  options?: { deterministicId?: string }
): Promise<string> {
  const ref = options?.deterministicId
    ? doc(db, 'businesses', businessId, 'cashMovements', options.deterministicId)
    : doc(collection(db, 'businesses', businessId, 'cashMovements'));
  const path = `businesses/${businessId}/cashMovements/${ref.id}`;
  const shouldAudit = Boolean(
    actorRole &&
      (input.referenceType === 'manual' ||
        input.referenceType === 'withdrawal' ||
        input.referenceType === 'transfer' ||
        input.referenceType === 'expense')
  );

  const movementPayload = {
    sessionId: input.sessionId,
    type: input.type,
    amount: input.amount,
    description: input.description,
    referenceType: input.referenceType,
    referenceId: input.referenceId ?? '',
    ...(input.accountType ? { accountType: input.accountType } : {}),
    ...(input.targetAccountType ? { targetAccountType: input.targetAccountType } : {}),
    ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
    ...(input.movementKind ? { movementKind: input.movementKind } : {}),
    ...(input.settlementStatus ? { settlementStatus: input.settlementStatus } : {}),
    createdBy: userId,
    createdAt: serverTimestamp(),
  };

  try {
    if (options?.deterministicId) {
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(ref);
        if (existing.exists()) return;
        const sessionRef = doc(db, 'businesses', businessId, 'cashSessions', input.sessionId);
        const sessionSnap = await tx.get(sessionRef);
        if (!sessionSnap.exists() || sessionSnap.data()?.status !== 'open') {
          throw new Error('La caja seleccionada ya no se encuentra abierta en el servidor.');
        }
        tx.set(ref, movementPayload);
        if (shouldAudit && actorRole) {
          tx.set(
            doc(collection(db, 'businesses', businessId, 'auditLogs')),
            buildAuditLogPayload({
              action: 'cash_manual',
              entityType: 'cashMovement',
              entityId: ref.id,
              summary: `Movimiento de caja (${input.movementKind || input.type} $${input.amount}): ${input.description}`,
              actorId: userId,
              actorRole,
            })
          );
        }
      });
      return ref.id;
    }

    if (shouldAudit && actorRole) {
      const batch = writeBatch(db);
      batch.set(ref, movementPayload);
      batch.set(
        doc(collection(db, 'businesses', businessId, 'auditLogs')),
        buildAuditLogPayload({
          action: 'cash_manual',
          entityType: 'cashMovement',
          entityId: ref.id,
          summary: `Movimiento de caja (${input.movementKind || input.type} $${input.amount}): ${input.description}`,
          actorId: userId,
          actorRole,
        })
      );
      await batch.commit();
    } else {
      await setDoc(ref, movementPayload);
    }
    return ref.id;
  } catch (error) {
    if (error instanceof Error && error.message.includes('caja seleccionada')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribePurchases(
  businessId: string,
  onData: (purchases: Purchase[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/purchases`;
  const q = query(collection(db, 'businesses', businessId, 'purchases'), limit(60));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Purchase[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          supplierId: data.supplierId ? String(data.supplierId) : undefined,
          supplierName: data.supplierName ? String(data.supplierName) : undefined,
          total: Number(data.total ?? 0),
          status: (data.status as PurchaseStatus) || 'registered',
          paymentStatus: (data.paymentStatus as PurchasePaymentStatus) || 'paid',
          paidAmount:
            typeof data.paidAmount === 'number' ? Number(data.paidAmount) : undefined,
          dueDate: data.dueDate ? String(data.dueDate) : undefined,
          notes: data.notes ? String(data.notes) : undefined,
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
        if (onError) {
          onError(err instanceof Error ? err : new Error(String(err)));
        } else {
          throw err;
        }
      }
    }
  );
}

export async function listPurchaseItems(
  businessId: string,
  purchaseId: string
): Promise<PurchaseItem[]> {
  const path = `businesses/${businessId}/purchases/${purchaseId}/items`;
  try {
    const snap = await getDocs(
      query(collection(db, 'businesses', businessId, 'purchases', purchaseId, 'items'), limit(50))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        productId: String(data.productId || ''),
        productName: String(data.productName || ''),
        quantity: Number(data.quantity ?? 0),
        unitCost: Number(data.unitCost ?? 0),
        lineTotal: Number(data.lineTotal ?? 0),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createPurchaseTransaction(
  businessId: string,
  userId: string,
  input: ValidatedPurchaseInput,
  payFromCashSessionId?: string | null,
  options?: { updateProductCost?: boolean }
): Promise<string> {
  const purchaseRef = doc(collection(db, 'businesses', businessId, 'purchases'));
  const path = `businesses/${businessId}/purchases/${purchaseRef.id}`;

  // Aggregate items by productId so each product doc gets at most one atomic update per tx
  const aggregatedItemsMap = new Map<
    string,
    { productId: string; productName: string; quantity: number; unitCost: number }
  >();
  for (const item of input.items) {
    const existing = aggregatedItemsMap.get(item.productId);
    if (existing) {
      existing.quantity = roundQty(existing.quantity + item.quantity);
      existing.unitCost = item.unitCost;
    } else {
      aggregatedItemsMap.set(item.productId, {
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
        unitCost: item.unitCost,
      });
    }
  }
  const uniqueItems = Array.from(aggregatedItemsMap.values());

  try {
    return await runTransaction(db, async (tx) => {
      const shouldRestock = input.status === 'received' && uniqueItems.length > 0;
      const productSnaps = shouldRestock
        ? await Promise.all(
            uniqueItems.map((item) =>
              tx.get(doc(db, 'businesses', businessId, 'products', item.productId))
            )
          )
        : [];

      const shouldCheckCash = Boolean(payFromCashSessionId && input.paymentStatus === 'paid');
      const sessionRef =
        shouldCheckCash && payFromCashSessionId
          ? doc(db, 'businesses', businessId, 'cashSessions', payFromCashSessionId)
          : null;
      const sessionSnap = sessionRef ? await tx.get(sessionRef) : null;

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
        for (let i = 0; i < uniqueItems.length; i += 1) {
          const item = uniqueItems[i];
          const snap = productSnaps[i];
          if (!snap.exists()) {
            throw new Error(`El producto "${item.productName}" ya no existe.`);
          }
          const data = snap.data();
          const liveStock = Number(data?.stock ?? 0);
          const resultingStock = roundQty(liveStock + item.quantity);
          stockOps.push({
            productId: item.productId,
            productName: String(data?.name || item.productName),
            quantity: item.quantity,
            previousStock: liveStock,
            resultingStock,
            previousCost: Number(data?.costPrice ?? 0),
            newCost: roundMoney(item.unitCost),
            salePrice: Number(data?.salePrice ?? 0),
          });
        }
      }

      const canPayCash =
        Boolean(sessionRef && sessionSnap && sessionSnap.exists() && sessionSnap.data()?.status === 'open') &&
        input.paymentStatus === 'paid' &&
        input.total > 0;

      tx.set(purchaseRef, {
        supplierId: input.supplierId ?? '',
        supplierName: input.supplierName ?? '',
        total: input.total,
        status: input.status,
        paymentStatus: input.paymentStatus,
        paidAmount: input.paidAmount,
        ...(input.dueDate ? { dueDate: input.dueDate } : {}),
        notes: input.notes ?? '',
        createdBy: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const item of input.items) {
        const itemRef = doc(collection(db, 'businesses', businessId, 'purchases', purchaseRef.id, 'items'));
        tx.set(itemRef, {
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          unitCost: item.unitCost,
          lineTotal: roundMoney(item.quantity * item.unitCost),
        });
      }

      for (const op of stockOps) {
        const movRef = doc(collection(db, 'businesses', businessId, 'inventoryMovements'));
        const shouldUpdateCost = Boolean(
          options?.updateProductCost && op.newCost >= 0 && op.newCost !== op.previousCost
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
          reason: `Compra${input.supplierName ? ` a ${input.supplierName}` : ''}`.slice(0, 240),
          createdBy: userId,
          createdAt: serverTimestamp(),
        });

        if (shouldUpdateCost) {
          const histRef = doc(collection(db, 'businesses', businessId, 'priceHistory'));
          tx.set(histRef, {
            productId: op.productId,
            productName: op.productName.slice(0, 120),
            previousCost: op.previousCost,
            newCost: op.newCost,
            previousPrice: op.salePrice,
            newPrice: op.salePrice,
            source: 'purchase',
            reason: `Costo actualizado por compra${input.supplierName ? ` a ${input.supplierName}` : ''}`.slice(0, 240),
            createdBy: userId,
            createdAt: serverTimestamp(),
          });
        }
      }

      if (canPayCash && payFromCashSessionId) {
        const cashMovRef = doc(collection(db, 'businesses', businessId, 'cashMovements'));
        tx.set(cashMovRef, {
          sessionId: payFromCashSessionId,
          type: 'expense',
          amount: input.total,
          description: `Compra${input.supplierName ? ` · ${input.supplierName}` : ''}`.slice(0, 240),
          referenceType: 'purchase',
          referenceId: purchaseRef.id,
          accountType: 'cash_drawer',
          paymentMethod: 'cash',
          movementKind: 'expense',
          settlementStatus: 'available',
          createdBy: userId,
          createdAt: serverTimestamp(),
        });
      }

      return purchaseRef.id;
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('ya no existe')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function receivePurchaseTransaction(
  businessId: string,
  userId: string,
  purchaseId: string,
  options?: { updateProductCost?: boolean }
): Promise<number> {
  const purchaseRef = doc(db, 'businesses', businessId, 'purchases', purchaseId);
  const path = `businesses/${businessId}/purchases/${purchaseId}`;

  const items = await listPurchaseItems(businessId, purchaseId);
  const aggregatedMap = new Map<
    string,
    { productId: string; productName: string; quantity: number; unitCost: number }
  >();
  for (const item of items) {
    const prev = aggregatedMap.get(item.productId);
    if (prev) {
      prev.quantity = roundQty(prev.quantity + item.quantity);
      prev.unitCost = item.unitCost;
    } else {
      aggregatedMap.set(item.productId, {
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
        unitCost: item.unitCost,
      });
    }
  }
  const uniqueItems = Array.from(aggregatedMap.values());

  try {
    return await runTransaction(db, async (tx) => {
      const purchaseSnap = await tx.get(purchaseRef);
      if (!purchaseSnap.exists()) {
        throw new Error('La compra ya no existe.');
      }
      const purchaseData = purchaseSnap.data();
      if (purchaseData.status !== 'registered') {
        throw new Error('Solo se pueden recibir compras en estado "Registrada".');
      }

      const productSnaps = await Promise.all(
        uniqueItems.map((item) =>
          tx.get(doc(db, 'businesses', businessId, 'products', item.productId))
        )
      );

      tx.update(purchaseRef, {
        status: 'received',
        updatedAt: serverTimestamp(),
      });

      let restockedCount = 0;
      const supplierName = purchaseData.supplierName ? String(purchaseData.supplierName) : '';

      for (let i = 0; i < uniqueItems.length; i += 1) {
        const item = uniqueItems[i];
        const snap = productSnaps[i];
        if (!snap.exists()) continue;

        const data = snap.data();
        const liveStock = Number(data?.stock ?? 0);
        const resultingStock = roundQty(liveStock + item.quantity);
        const prevCost = Number(data?.costPrice ?? 0);
        const newCost = roundMoney(item.unitCost);
        const salePrice = Number(data?.salePrice ?? 0);
        const shouldUpdateCost = Boolean(
          options?.updateProductCost && newCost >= 0 && newCost !== prevCost
        );

        const movRef = doc(collection(db, 'businesses', businessId, 'inventoryMovements'));
        tx.update(doc(db, 'businesses', businessId, 'products', item.productId), {
          stock: resultingStock,
          lastMovementId: movRef.id,
          ...(shouldUpdateCost ? { costPrice: newCost } : {}),
          updatedAt: serverTimestamp(),
        });

        tx.set(movRef, {
          productId: item.productId,
          productName: String(data?.name || item.productName),
          type: 'purchase',
          quantity: item.quantity,
          previousStock: liveStock,
          resultingStock,
          reason: `Recepción compra${supplierName ? ` de ${supplierName}` : ''}`.slice(0, 240),
          createdBy: userId,
          createdAt: serverTimestamp(),
        });

        if (shouldUpdateCost) {
          const histRef = doc(collection(db, 'businesses', businessId, 'priceHistory'));
          tx.set(histRef, {
            productId: item.productId,
            productName: String(data?.name || item.productName).slice(0, 120),
            previousCost: prevCost,
            newCost,
            previousPrice: salePrice,
            newPrice: salePrice,
            source: 'purchase',
            reason: `Recepción de compra${supplierName ? ` · ${supplierName}` : ''}`.slice(0, 240),
            createdBy: userId,
            createdAt: serverTimestamp(),
          });
        }

        restockedCount += 1;
      }

      return restockedCount;
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('ya no existe') || error.message.includes('Registrada'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markPurchasePaid(
  businessId: string,
  userId: string,
  purchaseId: string,
  openCashSessionId?: string | null
): Promise<boolean> {
  const purchaseRef = doc(db, 'businesses', businessId, 'purchases', purchaseId);
  const path = `businesses/${businessId}/purchases/${purchaseId}`;

  try {
    return await runTransaction(db, async (tx) => {
      const purchaseSnap = await tx.get(purchaseRef);
      if (!purchaseSnap.exists()) {
        throw new Error('La compra ya no existe.');
      }
      const data = purchaseSnap.data();
      if (data.status === 'voided') {
        throw new Error('No podés pagar una compra anulada.');
      }
      if (data.paymentStatus === 'paid') {
        return false;
      }

      const sessionRef = openCashSessionId
        ? doc(db, 'businesses', businessId, 'cashSessions', openCashSessionId)
        : null;
      const sessionSnap = sessionRef ? await tx.get(sessionRef) : null;

      const total = Number(data.total ?? 0);
      const supplierName = data.supplierName ? String(data.supplierName) : '';

      tx.update(purchaseRef, {
        paymentStatus: 'paid',
        paidAmount: total,
        updatedAt: serverTimestamp(),
      });

      const canPayCash =
        Boolean(sessionRef && sessionSnap && sessionSnap.exists() && sessionSnap.data()?.status === 'open') &&
        total > 0;

      if (canPayCash && openCashSessionId) {
        const cashMovRef = doc(collection(db, 'businesses', businessId, 'cashMovements'));
        tx.set(cashMovRef, {
          sessionId: openCashSessionId,
          type: 'expense',
          amount: total,
          description: `Pago compra pendiente${supplierName ? ` · ${supplierName}` : ''}`.slice(0, 240),
          referenceType: 'purchase',
          referenceId: purchaseId,
          accountType: 'cash_drawer',
          paymentMethod: 'cash',
          movementKind: 'expense',
          settlementStatus: 'available',
          createdBy: userId,
          createdAt: serverTimestamp(),
        });
      }

      return canPayCash;
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('no existe') || error.message.includes('anulada'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updatePurchaseStatus(
  businessId: string,
  purchaseId: string,
  status: PurchaseStatus,
  notes?: string,
  audit?: { userId: string; actorRole: MemberRole; supplierName?: string; total?: number }
): Promise<void> {
  const path = `businesses/${businessId}/purchases/${purchaseId}`;
  try {
    const payload: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (notes !== undefined) {
      payload.notes = notes;
    }
    if (status === 'voided' && audit) {
      const batch = writeBatch(db);
      batch.update(doc(db, 'businesses', businessId, 'purchases', purchaseId), payload);
      batch.set(
        doc(collection(db, 'businesses', businessId, 'auditLogs')),
        buildAuditLogPayload({
          action: 'purchase_void',
          entityType: 'purchase',
          entityId: purchaseId,
          summary: `Anulación de compra${audit.supplierName ? ` (${audit.supplierName})` : ''}${audit.total !== undefined ? ` $${audit.total}` : ''}`,
          actorId: audit.userId,
          actorRole: audit.actorRole,
          details: notes,
        })
      );
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'businesses', businessId, 'purchases', purchaseId), payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeExpenses(
  businessId: string,
  onData: (expenses: Expense[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/expenses`;
  const q = query(collection(db, 'businesses', businessId, 'expenses'), limit(80));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Expense[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          description: String(data.description || ''),
          category: String(data.category || ''),
          amount: Number(data.amount ?? 0),
          expenseDate: String(data.expenseDate || ''),
          dueDate: data.dueDate ? String(data.dueDate) : undefined,
          paymentMethod: (data.paymentMethod as PaymentMethod) || 'cash',
          status: (data.status as ExpenseStatus) || 'paid',
          notes: data.notes ? String(data.notes) : undefined,
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));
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

export async function createExpense(
  businessId: string,
  userId: string,
  input: ValidatedExpenseInput,
  payFromCashSessionId?: string | null,
  options?: { deterministicId?: string }
): Promise<string> {
  const expenseRef = options?.deterministicId
    ? doc(db, 'businesses', businessId, 'expenses', options.deterministicId)
    : doc(collection(db, 'businesses', businessId, 'expenses'));
  const path = `businesses/${businessId}/expenses/${expenseRef.id}`;
  const basePayload = {
    description: input.description,
    category: input.category,
    amount: input.amount,
    expenseDate: input.expenseDate,
    ...(input.dueDate ? { dueDate: input.dueDate } : {}),
    ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
    status: input.status,
    notes: input.notes ?? '',
    createdBy: userId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    if (options?.deterministicId) {
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(expenseRef);
        if (existing.exists()) return;
        const shouldCash = Boolean(payFromCashSessionId && input.status === 'paid' && input.amount > 0);
        const sessionRef =
          shouldCash && payFromCashSessionId
            ? doc(db, 'businesses', businessId, 'cashSessions', payFromCashSessionId)
            : null;
        const sessionSnap = sessionRef ? await tx.get(sessionRef) : null;
        if (shouldCash && (!sessionSnap?.exists() || sessionSnap.data()?.status !== 'open')) {
          throw new Error('La caja seleccionada para registrar el egreso del gasto ya fue cerrada.');
        }
        tx.set(expenseRef, basePayload);
        if (shouldCash && payFromCashSessionId) {
          const cashMovRef = doc(collection(db, 'businesses', businessId, 'cashMovements'));
          tx.set(cashMovRef, {
            sessionId: payFromCashSessionId,
            type: 'expense',
            amount: input.amount,
            description: `Gasto: ${input.description}`.slice(0, 240),
            referenceType: 'expense',
            referenceId: expenseRef.id,
            accountType: 'cash_drawer',
            paymentMethod: input.paymentMethod || 'cash',
            movementKind: 'expense',
            settlementStatus: 'available',
            createdBy: userId,
            createdAt: serverTimestamp(),
          });
        }
      });
      return expenseRef.id;
    }

    if (payFromCashSessionId && input.status === 'paid' && input.amount > 0) {
      const batch = writeBatch(db);
      batch.set(expenseRef, basePayload);
      const cashMovRef = doc(collection(db, 'businesses', businessId, 'cashMovements'));
      batch.set(cashMovRef, {
        sessionId: payFromCashSessionId,
        type: 'expense',
        amount: input.amount,
        description: `Gasto: ${input.description}`.slice(0, 240),
        referenceType: 'expense',
        referenceId: expenseRef.id,
        accountType: 'cash_drawer',
        paymentMethod: input.paymentMethod || 'cash',
        movementKind: 'expense',
        settlementStatus: 'available',
        createdBy: userId,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } else {
      await setDoc(expenseRef, basePayload);
    }
    return expenseRef.id;
  } catch (error) {
    if (error instanceof Error && error.message.includes('caja seleccionada')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateExpenseStatus(
  businessId: string,
  expenseId: string,
  status: ExpenseStatus,
  options?: {
    userId?: string;
    actorRole?: MemberRole;
    payFromCashSessionId?: string | null;
    expenseDescription?: string;
    expenseAmount?: number;
  }
): Promise<void> {
  const path = `businesses/${businessId}/expenses/${expenseId}`;
  try {
    const shouldWriteCash = Boolean(
      status === 'paid' &&
        options?.payFromCashSessionId &&
        options?.userId &&
        options?.expenseAmount &&
        options.expenseAmount > 0
    );
    const shouldWriteAudit = Boolean(status === 'voided' && options?.userId && options?.actorRole);

    if (shouldWriteCash || shouldWriteAudit) {
      const batch = writeBatch(db);
      batch.update(doc(db, 'businesses', businessId, 'expenses', expenseId), {
        status,
        updatedAt: serverTimestamp(),
      });
      if (shouldWriteCash && options?.payFromCashSessionId && options.userId && options.expenseAmount) {
        batch.set(doc(collection(db, 'businesses', businessId, 'cashMovements')), {
          sessionId: options.payFromCashSessionId,
          type: 'expense',
          amount: roundMoney(options.expenseAmount),
          description: `Pago gasto pendiente: ${options.expenseDescription || 'Gasto'}`.slice(0, 240),
          referenceType: 'expense',
          referenceId: expenseId,
          accountType: 'cash_drawer',
          paymentMethod: 'cash',
          movementKind: 'expense',
          settlementStatus: 'available',
          createdBy: options.userId,
          createdAt: serverTimestamp(),
        });
      }
      if (shouldWriteAudit && options?.userId && options.actorRole) {
        batch.set(
          doc(collection(db, 'businesses', businessId, 'auditLogs')),
          buildAuditLogPayload({
            action: 'expense_void',
            entityType: 'expense',
            entityId: expenseId,
            summary: `Anulación de gasto: ${options.expenseDescription || expenseId}${options.expenseAmount ? ` ($${options.expenseAmount})` : ''}`,
            actorId: options.userId,
            actorRole: options.actorRole,
          })
        );
      }
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'businesses', businessId, 'expenses', expenseId), {
        status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
