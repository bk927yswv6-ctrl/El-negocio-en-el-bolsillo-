import { doc, getDoc } from 'firebase/firestore';
import { db } from './config';
import { createSaleTransaction } from './salesService';
import { createCashMovement, createExpense } from './financeService';
import {
  evaluateQueuedSaleAgainstServerState,
  isOfflineContingencyNetworkError,
  rebaseQueuedSaleToLivePrices,
  type OfflineConflictCode,
  type OfflineQueuedOperation,
} from '../domain/offlineContingency';
import { getFriendlyErrorMessage } from './errors';
import { roundMoney, roundQty } from '../domain/validation';

export interface LiveProductServerSnap {
  name: string;
  stock: number;
  salePrice: number;
  costPrice: number;
  active: boolean;
}

export async function fetchLiveServerProductMap(
  businessId: string,
  productIds: string[]
): Promise<Map<string, LiveProductServerSnap>> {
  const uniqueIds = Array.from(new Set(productIds));
  const map = new Map<string, LiveProductServerSnap>();
  const snaps = await Promise.all(
    uniqueIds.map((pid) => getDoc(doc(db, 'businesses', businessId, 'products', pid)))
  );
  snaps.forEach((snap, idx) => {
    if (!snap.exists()) return;
    const data = snap.data();
    map.set(uniqueIds[idx], {
      name: String(data.name || ''),
      stock: roundQty(Number(data.stock ?? 0)),
      salePrice: roundMoney(Number(data.salePrice ?? 0)),
      costPrice: roundMoney(Number(data.costPrice ?? 0)),
      active: data.active !== false,
    });
  });
  return map;
}

function classifyErrorConflict(err: unknown): {
  isConflict: boolean;
  conflictCode?: OfflineConflictCode;
  message: string;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    return {
      isConflict: true,
      conflictCode: 'permission_denied',
      message: 'Permisos revocados o insuficientes para ejecutar esta operación en el comercio.',
    };
  }
  if (lower.includes('stock insuficiente')) {
    return { isConflict: true, conflictCode: 'insufficient_stock', message: raw };
  }
  if (lower.includes('ya no existe')) {
    return { isConflict: true, conflictCode: 'product_missing', message: raw };
  }
  if (lower.includes('caja')) {
    return { isConflict: true, conflictCode: 'cash_session_closed', message: raw };
  }
  return { isConflict: false, message: getFriendlyErrorMessage(err) };
}

export async function syncSingleQueuedOperation(params: {
  operation: OfflineQueuedOperation;
  userId: string;
}): Promise<OfflineQueuedOperation> {
  const { operation, userId } = params;
  const attemptIso = new Date().toISOString();
  const baseAttempt: OfflineQueuedOperation = {
    ...operation,
    attempts: operation.attempts + 1,
    lastAttemptAtIso: attemptIso,
  };

  try {
    if (operation.operationType === 'sale' && operation.payload.kind === 'sale') {
      const input = operation.payload.input;
      const liveProductsById = await fetchLiveServerProductMap(
        operation.businessId,
        input.items.map((i) => i.productId)
      );

      let liveCashSession: { id: string; status: 'open' | 'closed' } | null = null;
      if (operation.cashSessionIdAtCapture) {
        const cashSnap = await getDoc(
          doc(db, 'businesses', operation.businessId, 'cashSessions', operation.cashSessionIdAtCapture)
        );
        if (cashSnap.exists()) {
          liveCashSession = {
            id: cashSnap.id,
            status: cashSnap.data().status === 'open' ? 'open' : 'closed',
          };
        }
      }

      let liveClientExists = true;
      if (input.clientId) {
        const clientSnap = await getDoc(
          doc(db, 'businesses', operation.businessId, 'clients', input.clientId)
        );
        liveClientExists = clientSnap.exists();
      }

      const conflictCheck = evaluateQueuedSaleAgainstServerState({
        operation,
        liveProductsById,
        liveCashSession,
        liveClientExists,
      });

      if (!conflictCheck.ok) {
        return {
          ...baseAttempt,
          syncStatus: 'conflict',
          conflictCode: conflictCheck.conflictCode,
          conflictReason: conflictCheck.conflictReason,
          errorMessage: conflictCheck.conflictReason,
        };
      }

      const result = await createSaleTransaction(
        operation.businessId,
        userId,
        input,
        operation.cashSessionIdAtCapture ?? null,
        operation.actorRole,
        { deterministicId: operation.targetDocId }
      );

      return {
        ...baseAttempt,
        syncStatus: 'synced',
        serverDocId: result.saleId,
        conflictCode: undefined,
        conflictReason: undefined,
        errorMessage: undefined,
      };
    }

    if (operation.operationType === 'cash_movement' && operation.payload.kind === 'cash_movement') {
      const id = await createCashMovement(
        operation.businessId,
        userId,
        operation.payload.input,
        operation.actorRole,
        { deterministicId: operation.targetDocId }
      );
      return {
        ...baseAttempt,
        syncStatus: 'synced',
        serverDocId: id,
        conflictCode: undefined,
        conflictReason: undefined,
        errorMessage: undefined,
      };
    }

    if (operation.operationType === 'expense' && operation.payload.kind === 'expense') {
      const id = await createExpense(
        operation.businessId,
        userId,
        operation.payload.input,
        operation.cashSessionIdAtCapture ?? null,
        { deterministicId: operation.targetDocId }
      );
      return {
        ...baseAttempt,
        syncStatus: 'synced',
        serverDocId: id,
        conflictCode: undefined,
        conflictReason: undefined,
        errorMessage: undefined,
      };
    }

    return {
      ...baseAttempt,
      syncStatus: 'conflict',
      conflictCode: 'invalid_payload',
      conflictReason: 'Tipo de operación offline no reconocido.',
      errorMessage: 'Tipo de operación offline no reconocido.',
    };
  } catch (err) {
    if (isOfflineContingencyNetworkError(err)) {
      return {
        ...baseAttempt,
        syncStatus: 'error',
        errorMessage: 'Sin conexión estable con el servidor al intentar sincronizar.',
      };
    }
    const classified = classifyErrorConflict(err);
    return {
      ...baseAttempt,
      syncStatus: classified.isConflict ? 'conflict' : 'error',
      conflictCode: classified.conflictCode,
      conflictReason: classified.isConflict ? classified.message : undefined,
      errorMessage: classified.message,
    };
  }
}

export async function rebaseOfflineSaleToServerPrices(
  operation: OfflineQueuedOperation
): Promise<OfflineQueuedOperation> {
  if (operation.operationType !== 'sale' || operation.payload.kind !== 'sale') {
    return operation;
  }
  const liveMap = await fetchLiveServerProductMap(
    operation.businessId,
    operation.payload.input.items.map((i) => i.productId)
  );
  return rebaseQueuedSaleToLivePrices(operation, liveMap);
}
