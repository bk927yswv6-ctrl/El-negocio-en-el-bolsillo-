import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyPendingOfflineStockDeductions,
  buildOfflineOperationalSnapshot,
  buildOfflineQueueStorageKey,
  buildOfflineSnapshotStorageKey,
  buildProvisionalPendingSales,
  buildQueuedCashMovementOperation,
  buildQueuedExpenseOperation,
  buildQueuedSaleOperation,
  deserializeOfflineQueue,
  deserializeOfflineSnapshot,
  evaluateQueuedSaleAgainstServerState,
  OFFLINE_MAX_QUEUE_ITEMS,
  rebaseQueuedSaleToLivePrices,
  resolveGlobalNetworkStatus,
  serializeOfflineQueue,
  serializeOfflineSnapshot,
  type GlobalNetworkStatus,
  type OfflineOperationalSnapshot,
  type OfflineQueuedOperation,
} from '../domain/offlineContingency';
import type {
  CashSession,
  Client,
  MemberRole,
  Product,
  Sale,
} from '../domain/types';
import type {
  ValidatedCashMovementInput,
  ValidatedExpenseInput,
  ValidatedSaleInput,
} from '../domain/stage2Validation';
import {
  rebaseOfflineSaleToServerPrices,
  syncSingleQueuedOperation,
} from '../firebase/offlineSyncService';

export interface UseOfflineContingencyParams {
  businessId: string | null;
  businessName: string;
  currency: string;
  lowStockThreshold: number;
  userId: string | null;
  role: MemberRole | undefined;
  isOnline: boolean;
  products: Product[];
  clients: Client[];
  openCashSession: CashSession | null;
  isolatedMode?: boolean;
  onIsolatedReplaySale?: (op: OfflineQueuedOperation) => void;
  onIsolatedReplayCashMovement?: (op: OfflineQueuedOperation) => void;
  onIsolatedReplayExpense?: (op: OfflineQueuedOperation) => void;
  onSyncCompleted?: () => Promise<void> | void;
}

export interface OfflineContingencyController {
  isOnline: boolean;
  isSyncing: boolean;
  networkStatus: GlobalNetworkStatus;
  networkStatusLabel: string;
  pendingCount: number;
  conflictCount: number;
  errorCount: number;
  snapshot: OfflineOperationalSnapshot | null;
  queue: OfflineQueuedOperation[];
  effectiveProducts: Product[];
  provisionalPendingSales: Array<
    Sale & {
      offlinePending: boolean;
      offlineSyncStatus: OfflineQueuedOperation['syncStatus'];
      offlineConflictReason?: string;
    }
  >;
  queueSaleOffline: (input: ValidatedSaleInput) => OfflineQueuedOperation;
  queueCashMovementOffline: (input: ValidatedCashMovementInput) => OfflineQueuedOperation;
  queueExpenseOffline: (
    input: ValidatedExpenseInput,
    payFromCashSessionId: string | null
  ) => OfflineQueuedOperation;
  syncQueueNow: (targetOpId?: string) => Promise<void>;
  adjustPriceConflictAndRetry: (opId: string) => Promise<void>;
  discardQueuedOperation: (opId: string) => void;
  clearSyncedOperations: () => void;
}

export function useOfflineContingency(
  params: UseOfflineContingencyParams
): OfflineContingencyController {
  const {
    businessId,
    businessName,
    currency,
    lowStockThreshold,
    userId,
    role,
    isOnline,
    products,
    clients,
    openCashSession,
    isolatedMode = false,
    onIsolatedReplaySale,
    onIsolatedReplayCashMovement,
    onIsolatedReplayExpense,
    onSyncCompleted,
  } = params;

  const [queue, setQueue] = useState<OfflineQueuedOperation[]>([]);
  const [snapshot, setSnapshot] = useState<OfflineOperationalSnapshot | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const syncingRef = useRef(false);
  const queueRef = useRef<OfflineQueuedOperation[]>(queue);
  queueRef.current = queue;

  const queueStorageKey = useMemo(
    () => (userId && businessId ? buildOfflineQueueStorageKey(userId, businessId) : null),
    [userId, businessId]
  );

  const snapshotStorageKey = useMemo(
    () => (userId && businessId ? buildOfflineSnapshotStorageKey(userId, businessId) : null),
    [userId, businessId]
  );

  // Hydrate queue and local operational snapshot when switching business or user
  useEffect(() => {
    if (typeof window === 'undefined' || !queueStorageKey || !snapshotStorageKey || !businessId) {
      setQueue([]);
      setSnapshot(null);
      return;
    }
    try {
      const savedQueue = deserializeOfflineQueue(
        window.localStorage.getItem(queueStorageKey),
        businessId
      );
      setQueue(savedQueue);
      const savedSnapshot = deserializeOfflineSnapshot(
        window.localStorage.getItem(snapshotStorageKey),
        businessId
      );
      setSnapshot(savedSnapshot);
    } catch {
      setQueue([]);
      setSnapshot(null);
    }
  }, [queueStorageKey, snapshotStorageKey, businessId]);

  // Persist queue updates safely
  const persistQueue = useCallback(
    (updater: (prev: OfflineQueuedOperation[]) => OfflineQueuedOperation[]) => {
      setQueue((prev) => {
        const next = updater(prev).slice(-OFFLINE_MAX_QUEUE_ITEMS);
        if (typeof window !== 'undefined' && queueStorageKey) {
          try {
            window.localStorage.setItem(queueStorageKey, serializeOfflineQueue(next));
          } catch {
            // Quota exceeded or private storage mode — keep in memory
          }
        }
        return next;
      });
    },
    [queueStorageKey]
  );

  // Refresh safe local read-only snapshot whenever live products/clients/cash update online
  useEffect(() => {
    if (
      !isOnline ||
      !businessId ||
      !snapshotStorageKey ||
      typeof window === 'undefined' ||
      (products.length === 0 && clients.length === 0 && !openCashSession)
    ) {
      return;
    }
    const nextSnap = buildOfflineOperationalSnapshot({
      businessId,
      businessName,
      currency,
      lowStockThreshold,
      products,
      clients,
      openCashSession,
    });
    setSnapshot(nextSnap);
    try {
      window.localStorage.setItem(snapshotStorageKey, serializeOfflineSnapshot(nextSnap));
    } catch {
      // Ignore storage quota overflow gracefully
    }
  }, [
    isOnline,
    businessId,
    businessName,
    currency,
    lowStockThreshold,
    products,
    clients,
    openCashSession,
    snapshotStorageKey,
  ]);

  const queueSaleOffline = useCallback(
    (input: ValidatedSaleInput): OfflineQueuedOperation => {
      if (!businessId || !userId || !role) {
        throw new Error('No hay sesión activa para guardar la venta offline.');
      }
      const op = buildQueuedSaleOperation({
        businessId,
        actorId: userId,
        actorRole: role,
        input,
        openCashSessionId: openCashSession?.id ?? snapshot?.openCashSession?.id ?? null,
      });
      persistQueue((prev) => [...prev, op]);
      return op;
    },
    [businessId, userId, role, openCashSession?.id, snapshot?.openCashSession?.id, persistQueue]
  );

  const queueCashMovementOffline = useCallback(
    (input: ValidatedCashMovementInput): OfflineQueuedOperation => {
      if (!businessId || !userId || !role) {
        throw new Error('No hay sesión activa para guardar el movimiento offline.');
      }
      const op = buildQueuedCashMovementOperation({
        businessId,
        actorId: userId,
        actorRole: role,
        input,
      });
      persistQueue((prev) => [...prev, op]);
      return op;
    },
    [businessId, userId, role, persistQueue]
  );

  const queueExpenseOffline = useCallback(
    (input: ValidatedExpenseInput, payFromCashSessionId: string | null): OfflineQueuedOperation => {
      if (!businessId || !userId || !role) {
        throw new Error('No hay sesión activa para guardar el gasto offline.');
      }
      const op = buildQueuedExpenseOperation({
        businessId,
        actorId: userId,
        actorRole: role,
        input,
        payFromCashSessionId,
      });
      persistQueue((prev) => [...prev, op]);
      return op;
    },
    [businessId, userId, role, persistQueue]
  );

  const syncSingleIsolated = useCallback(
    (op: OfflineQueuedOperation): OfflineQueuedOperation => {
      const base: OfflineQueuedOperation = {
        ...op,
        attempts: op.attempts + 1,
        lastAttemptAtIso: new Date().toISOString(),
      };
      if (op.operationType === 'sale' && op.payload.kind === 'sale') {
        const saleInput = op.payload.input;
        const liveMap = new Map(
          products.map((p) => [
            p.id,
            { name: p.name, stock: p.stock, salePrice: p.salePrice, active: p.active },
          ])
        );
        const check = evaluateQueuedSaleAgainstServerState({
          operation: op,
          liveProductsById: liveMap,
          liveCashSession: openCashSession
            ? { id: openCashSession.id, status: openCashSession.status }
            : null,
          liveClientExists: saleInput.clientId
            ? clients.some((c) => c.id === saleInput.clientId)
            : true,
        });
        if (!check.ok) {
          return {
            ...base,
            syncStatus: 'conflict',
            conflictCode: check.conflictCode,
            conflictReason: check.conflictReason,
            errorMessage: check.conflictReason,
          };
        }
        onIsolatedReplaySale?.(op);
        return {
          ...base,
          syncStatus: 'synced',
          serverDocId: op.targetDocId,
          conflictCode: undefined,
          conflictReason: undefined,
          errorMessage: undefined,
        };
      }
      if (op.operationType === 'cash_movement') {
        onIsolatedReplayCashMovement?.(op);
        return { ...base, syncStatus: 'synced', serverDocId: op.targetDocId };
      }
      if (op.operationType === 'expense') {
        onIsolatedReplayExpense?.(op);
        return { ...base, syncStatus: 'synced', serverDocId: op.targetDocId };
      }
      return base;
    },
    [
      products,
      clients,
      openCashSession,
      onIsolatedReplaySale,
      onIsolatedReplayCashMovement,
      onIsolatedReplayExpense,
    ]
  );

  const syncQueueNow = useCallback(
    async (targetOpId?: string) => {
      if (!isOnline || !userId || syncingRef.current) return;
      const current = queueRef.current;
      const candidates = current
        .filter((op) =>
          targetOpId
            ? op.id === targetOpId && op.syncStatus !== 'synced'
            : op.syncStatus === 'pending' || op.syncStatus === 'error'
        )
        .sort((a, b) => a.localCreatedAtIso.localeCompare(b.localCreatedAtIso));

      if (candidates.length === 0) return;

      syncingRef.current = true;
      setIsSyncing(true);
      let anySynced = false;

      try {
        for (const candidate of candidates) {
          persistQueue((prev) =>
            prev.map((item) =>
              item.id === candidate.id ? { ...item, syncStatus: 'syncing' } : item
            )
          );

          const updated = isolatedMode
            ? syncSingleIsolated(candidate)
            : await syncSingleQueuedOperation({ operation: candidate, userId });

          if (updated.syncStatus === 'synced') {
            anySynced = true;
          }
          persistQueue((prev) =>
            prev.map((item) => (item.id === candidate.id ? updated : item))
          );
        }

        if (anySynced && onSyncCompleted) {
          await onSyncCompleted();
        }
      } finally {
        syncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [isOnline, userId, isolatedMode, persistQueue, syncSingleIsolated, onSyncCompleted]
  );

  // Automatic FIFO replay when regaining connectivity
  const prevOnlineRef = useRef(isOnline);
  useEffect(() => {
    const justReconnected = !prevOnlineRef.current && isOnline;
    prevOnlineRef.current = isOnline;
    if (justReconnected) {
      void syncQueueNow();
    }
  }, [isOnline, syncQueueNow]);

  const adjustPriceConflictAndRetry = useCallback(
    async (opId: string) => {
      const target = queueRef.current.find((q) => q.id === opId);
      if (!target) return;
      let rebased: OfflineQueuedOperation;
      if (isolatedMode) {
        const liveMap = new Map(
          products.map((p) => [p.id, { salePrice: p.salePrice, costPrice: p.costPrice }])
        );
        rebased = rebaseQueuedSaleToLivePrices(target, liveMap);
      } else {
        rebased = await rebaseOfflineSaleToServerPrices(target);
      }
      persistQueue((prev) => prev.map((item) => (item.id === opId ? rebased : item)));
      if (isOnline) {
        // Defer microtask so queueRef sees updated payload
        await Promise.resolve();
        queueRef.current = queueRef.current.map((item) => (item.id === opId ? rebased : item));
        await syncQueueNow(opId);
      }
    },
    [isolatedMode, products, persistQueue, isOnline, syncQueueNow]
  );

  const discardQueuedOperation = useCallback(
    (opId: string) => {
      persistQueue((prev) => prev.filter((item) => item.id !== opId));
    },
    [persistQueue]
  );

  const clearSyncedOperations = useCallback(() => {
    persistQueue((prev) => prev.filter((item) => item.syncStatus !== 'synced'));
  }, [persistQueue]);

  // Fallback to snapshot products if offline & live memory array is empty
  const sourceProducts = useMemo<Product[]>(() => {
    if (products.length > 0 || !snapshot) return products;
    return snapshot.products.map((sp) => ({
      ...sp,
      createdBy: '',
    }));
  }, [products, snapshot]);

  const effectiveProducts = useMemo(
    () => applyPendingOfflineStockDeductions(sourceProducts, queue),
    [sourceProducts, queue]
  );

  const provisionalPendingSales = useMemo(
    () => buildProvisionalPendingSales(queue),
    [queue]
  );

  const statusMeta = useMemo(
    () =>
      resolveGlobalNetworkStatus({
        isOnline,
        isSyncing,
        queue,
      }),
    [isOnline, isSyncing, queue]
  );

  return {
    isOnline,
    isSyncing,
    networkStatus: statusMeta.status,
    networkStatusLabel: statusMeta.label,
    pendingCount: statusMeta.pendingCount,
    conflictCount: statusMeta.conflictCount,
    errorCount: statusMeta.errorCount,
    snapshot,
    queue,
    effectiveProducts,
    provisionalPendingSales,
    queueSaleOffline,
    queueCashMovementOffline,
    queueExpenseOffline,
    syncQueueNow,
    adjustPriceConflictAndRetry,
    discardQueuedOperation,
    clearSyncedOperations,
  };
}
