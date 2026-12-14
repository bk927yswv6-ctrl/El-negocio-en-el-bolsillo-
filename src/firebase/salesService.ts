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
  type Timestamp,
} from 'firebase/firestore';
import { db } from './config';
import { handleFirestoreError, OperationType } from './errors';
import { roundMoney, roundQty } from '../domain/validation';
import { buildAuditLogPayload } from './stage6Service';
import { extractSalePaymentEntries } from '../domain/paymentAccounts';
import type { MemberRole, Order, OrderStatus, PaymentSplitEntry, Sale, SaleItem } from '../domain/types';
import type { ValidatedOrderInput, ValidatedSaleInput } from '../domain/stage2Validation';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as Timestamp).toDate();
  }
  return null;
}

export function subscribeRecentSales(
  businessId: string,
  onData: (sales: Sale[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/sales`;
  const q = query(collection(db, 'businesses', businessId, 'sales'), limit(60));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Sale[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          saleNumber: String(data.saleNumber || ''),
          clientId: data.clientId ? String(data.clientId) : undefined,
          clientName: data.clientName ? String(data.clientName) : undefined,
          orderId: data.orderId ? String(data.orderId) : undefined,
          attributedEmployeeId: data.attributedEmployeeId ? String(data.attributedEmployeeId) : undefined,
          attributedEmployeeName: data.attributedEmployeeName ? String(data.attributedEmployeeName) : undefined,
          paymentMethod: data.paymentMethod || 'cash',
          paymentSplits: Array.isArray(data.paymentSplits)
            ? (data.paymentSplits as PaymentSplitEntry[])
            : undefined,
          cashSessionId: data.cashSessionId ? String(data.cashSessionId) : undefined,
          creditPendingAmount:
            typeof data.creditPendingAmount === 'number'
              ? Number(data.creditPendingAmount)
              : undefined,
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

export async function listSaleItems(businessId: string, saleId: string): Promise<SaleItem[]> {
  const path = `businesses/${businessId}/sales/${saleId}/items`;
  try {
    const snap = await getDocs(
      query(collection(db, 'businesses', businessId, 'sales', saleId, 'items'), limit(50))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        productId: String(data.productId || ''),
        productName: String(data.productName || ''),
        quantity: Number(data.quantity ?? 0),
        unitPrice: Number(data.unitPrice ?? 0),
        unitCost: Number(data.unitCost ?? 0),
        lineTotal: Number(data.lineTotal ?? 0),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createSaleTransaction(
  businessId: string,
  userId: string,
  input: ValidatedSaleInput,
  openCashSessionId?: string | null,
  actorRole?: MemberRole,
  options?: { deterministicId?: string }
): Promise<{ saleId: string; cashRecorded: boolean }> {
  const saleRef = options?.deterministicId
    ? doc(db, 'businesses', businessId, 'sales', options.deterministicId)
    : doc(collection(db, 'businesses', businessId, 'sales'));
  const path = `businesses/${businessId}/sales/${saleRef.id}`;

  const sessionIdToUse = input.cashSessionId || openCashSessionId || undefined;
  const paymentEntries = extractSalePaymentEntries({
    paymentMethod: input.paymentMethod,
    total: input.total,
    paymentSplits: input.paymentSplits,
  });
  const cashPortion = roundMoney(
    paymentEntries
      .filter((e) => e.method === 'cash')
      .reduce((acc, e) => acc + e.amount, 0)
  );
  const accountDebtPortion = roundMoney(
    paymentEntries
      .filter((e) => e.method === 'account')
      .reduce((acc, e) => acc + e.amount, 0)
  );

  try {
    return await runTransaction(db, async (tx) => {
      // 1. All reads first (Firestore transaction requirement)
      const existingSaleSnap = options?.deterministicId ? await tx.get(saleRef) : null;
      if (existingSaleSnap?.exists()) {
        return {
          saleId: saleRef.id,
          cashRecorded: cashPortion > 0 && Boolean(sessionIdToUse),
        };
      }

      const productSnaps = await Promise.all(
        input.items.map((item) =>
          tx.get(doc(db, 'businesses', businessId, 'products', item.productId))
        )
      );

      const clientRef = input.clientId
        ? doc(db, 'businesses', businessId, 'clients', input.clientId)
        : null;
      const clientSnap = clientRef ? await tx.get(clientRef) : null;

      const sessionRef =
        cashPortion > 0 && sessionIdToUse
          ? doc(db, 'businesses', businessId, 'cashSessions', sessionIdToUse)
          : null;
      const sessionSnap = sessionRef ? await tx.get(sessionRef) : null;

      const orderRef = input.orderId
        ? doc(db, 'businesses', businessId, 'orders', input.orderId)
        : null;
      const orderSnap = orderRef ? await tx.get(orderRef) : null;

      // 2. Validate stock & references on live server state
      const productUpdates: Array<{
        productId: string;
        productName: string;
        quantity: number;
        previousStock: number;
        resultingStock: number;
      }> = [];

      for (let i = 0; i < input.items.length; i += 1) {
        const item = input.items[i];
        const snap = productSnaps[i];
        if (!snap.exists()) {
          throw new Error(`El producto "${item.productName}" ya no existe en el catálogo.`);
        }
        const data = snap.data();
        const liveStock = Number(data.stock ?? 0);
        if (item.quantity > liveStock) {
          throw new Error(
            `Stock insuficiente para "${String(data.name || item.productName)}": disponible ${liveStock}.`
          );
        }
        const resultingStock = roundQty(liveStock - item.quantity);
        productUpdates.push({
          productId: item.productId,
          productName: String(data.name || item.productName),
          quantity: item.quantity,
          previousStock: liveStock,
          resultingStock,
        });
      }

      if (accountDebtPortion > 0 && (!clientSnap || !clientSnap.exists())) {
        throw new Error('El cliente seleccionado para cuenta corriente ya no existe.');
      }

      if (orderRef) {
        if (!orderSnap || !orderSnap.exists()) {
          throw new Error('El pedido vinculado ya no existe.');
        }
        const orderData = orderSnap.data();
        if (orderData.status === 'delivered' || orderData.status === 'cancelled') {
          throw new Error('El pedido vinculado ya fue entregado o cancelado.');
        }
        if (orderData.linkedSaleId) {
          throw new Error('Este pedido ya fue convertido en una venta registrada.');
        }
      }

      const canCreditCash =
        Boolean(sessionRef && sessionSnap && sessionSnap.exists() && sessionSnap.data()?.status === 'open') &&
        cashPortion > 0;

      // 3. Atomic writes
      tx.set(saleRef, {
        saleNumber: input.saleNumber,
        clientId: input.clientId ?? '',
        clientName: input.clientName ?? '',
        ...(input.orderId ? { orderId: input.orderId } : {}),
        ...(input.attributedEmployeeId ? { attributedEmployeeId: input.attributedEmployeeId } : {}),
        ...(input.attributedEmployeeName ? { attributedEmployeeName: input.attributedEmployeeName } : {}),
        paymentMethod: input.paymentMethod,
        ...(input.paymentSplits && input.paymentSplits.length > 0
          ? { paymentSplits: input.paymentSplits }
          : {}),
        ...(sessionIdToUse ? { cashSessionId: sessionIdToUse } : {}),
        ...(accountDebtPortion > 0 ? { creditPendingAmount: accountDebtPortion } : {}),
        subtotal: input.subtotal,
        discount: input.discount,
        total: input.total,
        ...(input.loyaltyPointsEarned !== undefined
          ? { loyaltyPointsEarned: input.loyaltyPointsEarned }
          : {}),
        ...(input.loyaltyPointsRedeemed !== undefined
          ? { loyaltyPointsRedeemed: input.loyaltyPointsRedeemed }
          : {}),
        status: input.status,
        notes: input.notes ?? '',
        createdBy: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const item of input.items) {
        const itemRef = doc(collection(db, 'businesses', businessId, 'sales', saleRef.id, 'items'));
        tx.set(itemRef, {
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          unitCost: item.unitCost,
          lineTotal: item.lineTotal,
        });
      }

      for (const p of productUpdates) {
        const movRef = doc(collection(db, 'businesses', businessId, 'inventoryMovements'));
        tx.update(doc(db, 'businesses', businessId, 'products', p.productId), {
          stock: p.resultingStock,
          lastMovementId: movRef.id,
          updatedAt: serverTimestamp(),
        });

        tx.set(movRef, {
          productId: p.productId,
          productName: p.productName,
          type: 'sale',
          quantity: p.quantity,
          previousStock: p.previousStock,
          resultingStock: p.resultingStock,
          reason: `Venta ${input.saleNumber}`,
          createdBy: userId,
          createdAt: serverTimestamp(),
        });
      }

      if (clientRef && clientSnap && clientSnap.exists()) {
        const hasBalanceCharge = accountDebtPortion > 0;
        const earned = input.loyaltyPointsEarned ?? 0;
        const redeemed = input.loyaltyPointsRedeemed ?? 0;
        const hasLoyaltyChange = earned > 0 || redeemed > 0;

        if (hasBalanceCharge || hasLoyaltyChange) {
          const clientData = clientSnap.data();
          const patch: Record<string, unknown> = {
            updatedAt: serverTimestamp(),
          };
          if (hasBalanceCharge) {
            const currentBalance = Number(clientData?.balance ?? 0);
            patch.balance = roundMoney(currentBalance + accountDebtPortion);
          }
          if (hasLoyaltyChange) {
            const currentPoints = Number(clientData?.loyaltyPoints ?? 0);
            patch.loyaltyPoints = Math.max(0, Math.round(currentPoints - redeemed + earned));
          }
          tx.update(clientRef, patch);
        }
      }

      if (orderRef && orderSnap && orderSnap.exists()) {
        tx.update(orderRef, {
          status: 'delivered',
          linkedSaleId: saleRef.id,
          updatedAt: serverTimestamp(),
        });
        if (actorRole) {
          const auditRef = doc(collection(db, 'businesses', businessId, 'auditLogs'));
          tx.set(
            auditRef,
            buildAuditLogPayload({
              action: 'order_converted',
              entityType: 'order',
              entityId: orderRef.id,
              summary: `Pedido convertido a venta ${input.saleNumber} ($${input.total})`,
              actorId: userId,
              actorRole,
              details: input.clientName ? `Cliente: ${input.clientName}` : undefined,
            })
          );
        }
      }

      if (canCreditCash && sessionIdToUse) {
        const cashMovRef = doc(collection(db, 'businesses', businessId, 'cashMovements'));
        tx.set(cashMovRef, {
          sessionId: sessionIdToUse,
          type: 'income',
          amount: cashPortion,
          description: `Venta ${input.saleNumber}${cashPortion < input.total ? ' (efectivo)' : ''}${input.clientName ? ` · ${input.clientName}` : ''}`.slice(0, 240),
          referenceType: 'sale',
          referenceId: saleRef.id,
          accountType: 'cash_drawer',
          paymentMethod: input.paymentMethod,
          movementKind: 'sale_income',
          settlementStatus: 'available',
          createdBy: userId,
          createdAt: serverTimestamp(),
        });
      }

      return { saleId: saleRef.id, cashRecorded: canCreditCash };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Stock insuficiente') ||
        error.message.includes('ya no existe') ||
        error.message.includes('pedido') ||
        error.message.includes('convertido'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function voidSaleTransaction(
  businessId: string,
  userId: string,
  saleId: string,
  reason?: string,
  openCashSessionId?: string | null,
  actorRole?: MemberRole
): Promise<void> {
  const saleRef = doc(db, 'businesses', businessId, 'sales', saleId);
  const path = `businesses/${businessId}/sales/${saleId}`;

  // Fetch sale items outside transaction (subcollection query), then verify everything inside tx
  const items = await listSaleItems(businessId, saleId);

  // Aggregate quantities by productId so each product doc is touched at most once per tx
  const aggregatedMap = new Map<string, { productId: string; productName: string; quantity: number }>();
  for (const item of items) {
    const prev = aggregatedMap.get(item.productId);
    if (prev) {
      prev.quantity = roundQty(prev.quantity + item.quantity);
    } else {
      aggregatedMap.set(item.productId, {
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
      });
    }
  }
  const uniqueItems = Array.from(aggregatedMap.values());

  try {
    await runTransaction(db, async (tx) => {
      const saleSnap = await tx.get(saleRef);
      if (!saleSnap.exists()) {
        throw new Error('La venta ya no existe.');
      }
      const saleData = saleSnap.data();
      if (saleData.status === 'voided') {
        throw new Error('Esta venta ya fue anulada.');
      }

      const productSnaps = await Promise.all(
        uniqueItems.map((item) =>
          tx.get(doc(db, 'businesses', businessId, 'products', item.productId))
        )
      );

      const saleNumber = String(saleData.saleNumber || saleId);
      const total = Number(saleData.total ?? 0);
      const entries = extractSalePaymentEntries({
        paymentMethod: saleData.paymentMethod || 'cash',
        total,
        paymentSplits: Array.isArray(saleData.paymentSplits)
          ? (saleData.paymentSplits as PaymentSplitEntry[])
          : undefined,
      });
      const cashPortion = roundMoney(
        entries.filter((e) => e.method === 'cash').reduce((acc, e) => acc + e.amount, 0)
      );
      const accountDebtPortion = roundMoney(
        entries.filter((e) => e.method === 'account').reduce((acc, e) => acc + e.amount, 0)
      );

      const clientId = saleData.clientId ? String(saleData.clientId) : '';
      const earnedPts = Number(saleData.loyaltyPointsEarned ?? 0);
      const redeemedPts = Number(saleData.loyaltyPointsRedeemed ?? 0);
      const shouldReadClient = Boolean(
        clientId && (accountDebtPortion > 0 || earnedPts > 0 || redeemedPts > 0)
      );
      const clientRef = shouldReadClient
        ? doc(db, 'businesses', businessId, 'clients', clientId)
        : null;
      const clientSnap = clientRef ? await tx.get(clientRef) : null;

      const sessionRef =
        cashPortion > 0 && openCashSessionId
          ? doc(db, 'businesses', businessId, 'cashSessions', openCashSessionId)
          : null;
      const sessionSnap = sessionRef ? await tx.get(sessionRef) : null;

      const existingNotes = saleData.notes ? String(saleData.notes) : '';
      const voidNote = reason?.trim()
        ? `${existingNotes ? `${existingNotes} · ` : ''}Anulada: ${reason.trim()}`.slice(0, 500)
        : existingNotes;

      tx.update(saleRef, {
        status: 'voided',
        notes: voidNote,
        updatedAt: serverTimestamp(),
      });

      for (let i = 0; i < uniqueItems.length; i += 1) {
        const item = uniqueItems[i];
        const snap = productSnaps[i];
        if (!snap.exists()) continue;

        const liveStock = Number(snap.data()?.stock ?? 0);
        const resultingStock = roundQty(liveStock + item.quantity);
        const movRef = doc(collection(db, 'businesses', businessId, 'inventoryMovements'));

        tx.update(doc(db, 'businesses', businessId, 'products', item.productId), {
          stock: resultingStock,
          lastMovementId: movRef.id,
          updatedAt: serverTimestamp(),
        });

        tx.set(movRef, {
          productId: item.productId,
          productName: String(snap.data()?.name || item.productName),
          type: 'entry',
          quantity: item.quantity,
          previousStock: liveStock,
          resultingStock,
          reason: `Anulación de venta ${saleNumber}`.slice(0, 240),
          createdBy: userId,
          createdAt: serverTimestamp(),
        });
      }

      if (clientRef && clientSnap && clientSnap.exists()) {
        const clientPatch: Record<string, unknown> = {};
        if (accountDebtPortion > 0) {
          const currentBalance = Number(clientSnap.data()?.balance ?? 0);
          clientPatch.balance = roundMoney(Math.max(0, currentBalance - accountDebtPortion));
        }
        if (earnedPts > 0 || redeemedPts > 0) {
          const curPts = Number(clientSnap.data()?.loyaltyPoints ?? 0);
          clientPatch.loyaltyPoints = Math.max(0, Math.round(curPts - earnedPts + redeemedPts));
        }
        if (Object.keys(clientPatch).length > 0) {
          clientPatch.updatedAt = serverTimestamp();
          tx.update(clientRef, clientPatch);
        }
      }

      if (
        sessionRef &&
        sessionSnap &&
        sessionSnap.exists() &&
        sessionSnap.data()?.status === 'open' &&
        openCashSessionId &&
        cashPortion > 0
      ) {
        const cashMovRef = doc(collection(db, 'businesses', businessId, 'cashMovements'));
        tx.set(cashMovRef, {
          sessionId: openCashSessionId,
          type: 'expense',
          amount: cashPortion,
          description: `Devolución por anulación ${saleNumber}`.slice(0, 240),
          referenceType: 'return',
          referenceId: saleId,
          accountType: 'cash_drawer',
          paymentMethod: 'cash',
          movementKind: 'return',
          settlementStatus: 'available',
          createdBy: userId,
          createdAt: serverTimestamp(),
        });
      }

      if (actorRole) {
        const auditRef = doc(collection(db, 'businesses', businessId, 'auditLogs'));
        tx.set(
          auditRef,
          buildAuditLogPayload({
            action: 'sale_void',
            entityType: 'sale',
            entityId: saleId,
            summary: `Anulación de venta ${saleNumber} ($${total})`,
            actorId: userId,
            actorRole,
            details: reason?.trim() || undefined,
          })
        );
      }
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('ya fue anulada') || error.message.includes('ya no existe'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeOrders(
  businessId: string,
  onData: (orders: Order[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/orders`;
  const q = query(collection(db, 'businesses', businessId, 'orders'), limit(60));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Order[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          clientId: data.clientId ? String(data.clientId) : undefined,
          clientName: String(data.clientName || ''),
          deliveryAddress: data.deliveryAddress ? String(data.deliveryAddress) : undefined,
          status: (data.status as OrderStatus) || 'pending',
          total: Number(data.total ?? 0),
          deliveryDate: data.deliveryDate ? String(data.deliveryDate) : undefined,
          linkedSaleId: data.linkedSaleId ? String(data.linkedSaleId) : undefined,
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

export async function createOrder(
  businessId: string,
  userId: string,
  input: ValidatedOrderInput
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'orders'));
  const path = `businesses/${businessId}/orders/${ref.id}`;
  try {
    await setDoc(ref, {
      clientId: input.clientId ?? '',
      clientName: input.clientName,
      deliveryAddress: input.deliveryAddress ?? '',
      status: input.status,
      total: input.total,
      deliveryDate: input.deliveryDate ?? '',
      notes: input.notes ?? '',
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateOrderStatus(
  businessId: string,
  orderId: string,
  patch: {
    status: OrderStatus;
    deliveryAddress?: string;
    deliveryDate?: string;
    notes?: string;
  }
): Promise<void> {
  const path = `businesses/${businessId}/orders/${orderId}`;
  try {
    const updatePayload: Record<string, unknown> = {
      status: patch.status,
      updatedAt: serverTimestamp(),
    };
    if (patch.deliveryAddress !== undefined) {
      updatePayload.deliveryAddress = patch.deliveryAddress;
    }
    if (patch.deliveryDate !== undefined) {
      updatePayload.deliveryDate = patch.deliveryDate;
    }
    if (patch.notes !== undefined) {
      updatePayload.notes = patch.notes;
    }
    await updateDoc(doc(db, 'businesses', businessId, 'orders', orderId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchProductRankingFromRecentSales(
  businessId: string,
  sales: Sale[],
  maxSales = 20
): Promise<Array<{ sale: Sale; items: SaleItem[] }>> {
  const validSales = sales.filter((s) => s.status !== 'voided').slice(0, maxSales);
  if (validSales.length === 0) return [];

  const itemsBySale = await Promise.all(
    validSales.map(async (sale) => ({
      sale,
      items: await listSaleItems(businessId, sale.id),
    }))
  );

  return itemsBySale;
}

