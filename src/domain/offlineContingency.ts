import type {
  CashSession,
  Client,
  MemberRole,
  Product,
  ProductUnit,
  Sale,
} from './types';
import type {
  ValidatedCashMovementInput,
  ValidatedExpenseInput,
  ValidatedSaleInput,
} from './stage2Validation';
import { roundMoney, roundQty } from './validation';

export const OFFLINE_SCHEMA_VERSION = 1;
export const OFFLINE_MAX_QUEUE_ITEMS = 100;
export const OFFLINE_MAX_SNAPSHOT_PRODUCTS = 500;
export const OFFLINE_MAX_SNAPSHOT_CLIENTS = 500;

export type OfflineOperationType = 'sale' | 'cash_movement' | 'expense';

export type OfflineSyncStatus =
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'conflict'
  | 'error';

export type OfflineConflictCode =
  | 'insufficient_stock'
  | 'product_missing'
  | 'price_changed'
  | 'cash_session_closed'
  | 'client_missing'
  | 'permission_denied'
  | 'invalid_payload';

export type GlobalNetworkStatus =
  | 'online'
  | 'offline'
  | 'syncing'
  | 'pending'
  | 'sync_error';

export const GLOBAL_NETWORK_STATUS_LABELS: Record<GlobalNetworkStatus, string> = {
  online: 'Conectado',
  offline: 'Sin conexión',
  syncing: 'Sincronizando',
  pending: 'Operaciones pendientes',
  sync_error: 'Error de sincronización',
};

export interface OfflineSnapshotProduct {
  id: string;
  name: string;
  sku?: string;
  barcode?: string;
  categoryId?: string;
  categoryName?: string;
  unit: ProductUnit;
  costPrice: number;
  salePrice: number;
  stock: number;
  minStock: number;
  active: boolean;
}

export interface OfflineSnapshotClient {
  id: string;
  name: string;
  balance: number;
  loyaltyPoints?: number;
  discountPct?: number;
  active: boolean;
}

export interface OfflineSnapshotCashSession {
  id: string;
  openingAmount: number;
}

/**
 * Operational read-only snapshot safe for localStorage contingency mode.
 * Explicitly excludes credentials, tokens, user emails, staff salaries, and audit trails.
 */
export interface OfflineOperationalSnapshot {
  schemaVersion: number;
  businessId: string;
  businessName: string;
  currency: string;
  lowStockThreshold: number;
  cachedAtIso: string;
  products: OfflineSnapshotProduct[];
  clients: OfflineSnapshotClient[];
  openCashSession: OfflineSnapshotCashSession | null;
}

export type OfflineOperationPayload =
  | { kind: 'sale'; input: ValidatedSaleInput }
  | { kind: 'cash_movement'; input: ValidatedCashMovementInput }
  | { kind: 'expense'; input: ValidatedExpenseInput };

export interface OfflineQueuedOperation {
  id: string;
  idempotencyKey: string;
  targetDocId: string;
  businessId: string;
  actorId: string;
  actorRole: MemberRole;
  operationType: OfflineOperationType;
  payload: OfflineOperationPayload;
  localCreatedAtIso: string;
  syncStatus: OfflineSyncStatus;
  attempts: number;
  lastAttemptAtIso?: string;
  conflictCode?: OfflineConflictCode;
  conflictReason?: string;
  errorMessage?: string;
  cashSessionIdAtCapture?: string | null;
  snapshotProductPrices?: Record<string, number>;
  serverDocId?: string;
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function sanitizeParsedJson<T>(value: unknown): T {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeParsedJson(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(k)) continue;
      clean[k] = sanitizeParsedJson(v);
    }
    return clean as T;
  }
  return value as T;
}

function sanitizeStorageKeySegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default';
}

export function buildOfflineSnapshotStorageKey(userId: string, businessId: string): string {
  return `enb_offline_snapshot_v1_${sanitizeStorageKeySegment(userId)}_${sanitizeStorageKeySegment(businessId)}`;
}

export function buildOfflineQueueStorageKey(userId: string, businessId: string): string {
  return `enb_offline_queue_v1_${sanitizeStorageKeySegment(userId)}_${sanitizeStorageKeySegment(businessId)}`;
}

export function buildOfflineOperationalSnapshot(params: {
  businessId: string;
  businessName: string;
  currency: string;
  lowStockThreshold: number;
  products: Product[];
  clients: Client[];
  openCashSession: CashSession | null;
  now?: Date;
}): OfflineOperationalSnapshot {
  const activeProducts = params.products
    .filter((p) => p.active)
    .slice(0, OFFLINE_MAX_SNAPSHOT_PRODUCTS)
    .map((p) => ({
      id: p.id,
      name: p.name,
      ...(p.sku ? { sku: p.sku } : {}),
      ...(p.barcode ? { barcode: p.barcode } : {}),
      ...(p.categoryId ? { categoryId: p.categoryId } : {}),
      ...(p.categoryName ? { categoryName: p.categoryName } : {}),
      unit: p.unit,
      costPrice: roundMoney(p.costPrice),
      salePrice: roundMoney(p.salePrice),
      stock: roundQty(p.stock),
      minStock: roundQty(p.minStock),
      active: true,
    }));

  const activeClients = params.clients
    .filter((c) => c.active)
    .slice(0, OFFLINE_MAX_SNAPSHOT_CLIENTS)
    .map((c) => ({
      id: c.id,
      name: c.name,
      balance: roundMoney(c.balance),
      ...(typeof c.loyaltyPoints === 'number' ? { loyaltyPoints: c.loyaltyPoints } : {}),
      ...(typeof c.discountPct === 'number' ? { discountPct: c.discountPct } : {}),
      active: true,
    }));

  return {
    schemaVersion: OFFLINE_SCHEMA_VERSION,
    businessId: params.businessId,
    businessName: params.businessName,
    currency: params.currency,
    lowStockThreshold: params.lowStockThreshold,
    cachedAtIso: (params.now ?? new Date()).toISOString(),
    products: activeProducts,
    clients: activeClients,
    openCashSession: params.openCashSession
      ? {
          id: params.openCashSession.id,
          openingAmount: roundMoney(params.openCashSession.openingAmount),
        }
      : null,
  };
}

export function serializeOfflineSnapshot(snapshot: OfflineOperationalSnapshot): string {
  return JSON.stringify(snapshot);
}

export function deserializeOfflineSnapshot(
  raw: string | null | undefined,
  expectedBusinessId?: string
): OfflineOperationalSnapshot | null {
  if (!raw || typeof raw !== 'string') return null;
  if (raw.length > 2 * 1024 * 1024) return null;
  try {
    const parsed = sanitizeParsedJson<OfflineOperationalSnapshot>(JSON.parse(raw));
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.schemaVersion !== OFFLINE_SCHEMA_VERSION ||
      typeof parsed.businessId !== 'string' ||
      !Array.isArray(parsed.products) ||
      !Array.isArray(parsed.clients)
    ) {
      return null;
    }
    if (expectedBusinessId && parsed.businessId !== expectedBusinessId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function serializeOfflineQueue(queue: OfflineQueuedOperation[]): string {
  return JSON.stringify(queue.slice(-OFFLINE_MAX_QUEUE_ITEMS));
}

export function deserializeOfflineQueue(
  raw: string | null | undefined,
  expectedBusinessId?: string
): OfflineQueuedOperation[] {
  if (!raw || typeof raw !== 'string') return [];
  if (raw.length > 2 * 1024 * 1024) return [];
  try {
    const parsed = sanitizeParsedJson<unknown>(JSON.parse(raw));
    if (!Array.isArray(parsed)) return [];
    const valid: OfflineQueuedOperation[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Partial<OfflineQueuedOperation>;
      if (
        typeof item.id !== 'string' ||
        typeof item.idempotencyKey !== 'string' ||
        typeof item.targetDocId !== 'string' ||
        typeof item.businessId !== 'string' ||
        typeof item.actorId !== 'string' ||
        typeof item.operationType !== 'string' ||
        !item.payload ||
        typeof item.localCreatedAtIso !== 'string' ||
        typeof item.syncStatus !== 'string'
      ) {
        continue;
      }
      if (expectedBusinessId && item.businessId !== expectedBusinessId) {
        continue;
      }
      valid.push({
        ...(item as OfflineQueuedOperation),
        // Recover interrupted syncing flags on app restart cleanly back to pending
        syncStatus: item.syncStatus === 'syncing' ? 'pending' : item.syncStatus,
      });
    }
    return valid.slice(-OFFLINE_MAX_QUEUE_ITEMS);
  } catch {
    return [];
  }
}

export function createOfflineDeterministicId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'off';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${cleanPrefix}_${rand}`;
}

export function buildQueuedSaleOperation(params: {
  businessId: string;
  actorId: string;
  actorRole: MemberRole;
  input: ValidatedSaleInput;
  openCashSessionId: string | null;
  now?: Date;
}): OfflineQueuedOperation {
  const targetDocId = createOfflineDeterministicId('saleoff');
  const snapshotProductPrices: Record<string, number> = {};
  for (const line of params.input.items) {
    snapshotProductPrices[line.productId] = roundMoney(line.unitPrice);
  }
  return {
    id: targetDocId,
    idempotencyKey: `sale:${params.businessId}:${targetDocId}`,
    targetDocId,
    businessId: params.businessId,
    actorId: params.actorId,
    actorRole: params.actorRole,
    operationType: 'sale',
    payload: { kind: 'sale', input: params.input },
    localCreatedAtIso: (params.now ?? new Date()).toISOString(),
    syncStatus: 'pending',
    attempts: 0,
    cashSessionIdAtCapture: params.openCashSessionId,
    snapshotProductPrices,
  };
}

export function buildQueuedCashMovementOperation(params: {
  businessId: string;
  actorId: string;
  actorRole: MemberRole;
  input: ValidatedCashMovementInput;
  now?: Date;
}): OfflineQueuedOperation {
  const targetDocId = createOfflineDeterministicId('cashoff');
  return {
    id: targetDocId,
    idempotencyKey: `cash_movement:${params.businessId}:${targetDocId}`,
    targetDocId,
    businessId: params.businessId,
    actorId: params.actorId,
    actorRole: params.actorRole,
    operationType: 'cash_movement',
    payload: { kind: 'cash_movement', input: params.input },
    localCreatedAtIso: (params.now ?? new Date()).toISOString(),
    syncStatus: 'pending',
    attempts: 0,
    cashSessionIdAtCapture: params.input.sessionId,
  };
}

export function buildQueuedExpenseOperation(params: {
  businessId: string;
  actorId: string;
  actorRole: MemberRole;
  input: ValidatedExpenseInput;
  payFromCashSessionId: string | null;
  now?: Date;
}): OfflineQueuedOperation {
  const targetDocId = createOfflineDeterministicId('expoff');
  return {
    id: targetDocId,
    idempotencyKey: `expense:${params.businessId}:${targetDocId}`,
    targetDocId,
    businessId: params.businessId,
    actorId: params.actorId,
    actorRole: params.actorRole,
    operationType: 'expense',
    payload: { kind: 'expense', input: params.input },
    localCreatedAtIso: (params.now ?? new Date()).toISOString(),
    syncStatus: 'pending',
    attempts: 0,
    cashSessionIdAtCapture: params.payFromCashSessionId,
  };
}

export function resolveGlobalNetworkStatus(params: {
  isOnline: boolean;
  isSyncing: boolean;
  queue: OfflineQueuedOperation[];
}): {
  status: GlobalNetworkStatus;
  label: string;
  pendingCount: number;
  conflictCount: number;
  errorCount: number;
} {
  const pendingCount = params.queue.filter(
    (q) => q.syncStatus === 'pending' || q.syncStatus === 'syncing'
  ).length;
  const conflictCount = params.queue.filter((q) => q.syncStatus === 'conflict').length;
  const errorCount = params.queue.filter((q) => q.syncStatus === 'error').length;

  let status: GlobalNetworkStatus = 'online';
  if (!params.isOnline) {
    status = 'offline';
  } else if (params.isSyncing) {
    status = 'syncing';
  } else if (conflictCount > 0 || errorCount > 0) {
    status = 'sync_error';
  } else if (pendingCount > 0) {
    status = 'pending';
  }

  return {
    status,
    label: GLOBAL_NETWORK_STATUS_LABELS[status],
    pendingCount,
    conflictCount,
    errorCount,
  };
}

/**
 * Computes provisional local product stock after subtracting quantities from queued
 * pending/error/conflict offline sales so cashiers avoid overselling while offline.
 */
export function applyPendingOfflineStockDeductions(
  products: Product[],
  queue: OfflineQueuedOperation[]
): Product[] {
  const pendingQtyByProduct = new Map<string, number>();
  for (const op of queue) {
    if (op.operationType !== 'sale' || op.payload.kind !== 'sale') continue;
    if (op.syncStatus === 'synced') continue;
    for (const item of op.payload.input.items) {
      pendingQtyByProduct.set(
        item.productId,
        roundQty((pendingQtyByProduct.get(item.productId) ?? 0) + item.quantity)
      );
    }
  }

  if (pendingQtyByProduct.size === 0) return products;

  return products.map((product) => {
    const deducted = pendingQtyByProduct.get(product.id);
    if (!deducted) return product;
    return {
      ...product,
      stock: Math.max(0, roundQty(product.stock - deducted)),
    };
  });
}

/**
 * Projects pending offline sales at the top of the local history view clearly tagged as pending.
 */
export function buildProvisionalPendingSales(queue: OfflineQueuedOperation[]): Array<
  Sale & {
    offlinePending: boolean;
    offlineSyncStatus: OfflineSyncStatus;
    offlineConflictReason?: string;
  }
> {
  return queue
    .filter(
      (op): op is OfflineQueuedOperation & { payload: { kind: 'sale'; input: ValidatedSaleInput } } =>
        op.operationType === 'sale' && op.payload.kind === 'sale' && op.syncStatus !== 'synced'
    )
    .map((op) => {
      const created = new Date(op.localCreatedAtIso);
      const input = op.payload.input;
      return {
        id: op.targetDocId,
        saleNumber: `${input.saleNumber} (Pendiente)`,
        clientId: input.clientId,
        clientName: input.clientName,
        orderId: input.orderId,
        attributedEmployeeId: input.attributedEmployeeId,
        attributedEmployeeName: input.attributedEmployeeName,
        paymentMethod: input.paymentMethod,
        ...(input.paymentSplits ? { paymentSplits: input.paymentSplits } : {}),
        ...(input.cashSessionId || op.cashSessionIdAtCapture
          ? { cashSessionId: input.cashSessionId || op.cashSessionIdAtCapture || undefined }
          : {}),
        ...(input.creditPendingAmount !== undefined
          ? { creditPendingAmount: input.creditPendingAmount }
          : {}),
        subtotal: input.subtotal,
        discount: input.discount,
        total: input.total,
        status: 'pending' as const,
        notes: input.notes,
        createdBy: op.actorId,
        createdAt: Number.isNaN(created.getTime()) ? new Date() : created,
        updatedAt: Number.isNaN(created.getTime()) ? new Date() : created,
        offlinePending: true,
        offlineSyncStatus: op.syncStatus,
        offlineConflictReason: op.conflictReason || op.errorMessage,
      };
    });
}

export interface ServerSaleConflictCheckResult {
  ok: boolean;
  conflictCode?: OfflineConflictCode;
  conflictReason?: string;
}

/**
 * Pure server-side conflict verification for queued sales before committing writes.
 */
export function evaluateQueuedSaleAgainstServerState(params: {
  operation: OfflineQueuedOperation;
  liveProductsById: Map<string, { name: string; stock: number; salePrice: number; active: boolean }>;
  liveCashSession: { id: string; status: 'open' | 'closed' } | null;
  liveClientExists?: boolean;
}): ServerSaleConflictCheckResult {
  const { operation, liveProductsById, liveCashSession, liveClientExists = true } = params;
  if (operation.payload.kind !== 'sale') {
    return {
      ok: false,
      conflictCode: 'invalid_payload',
      conflictReason: 'Operación de venta inválida.',
    };
  }

  const input = operation.payload.input;
  const usesAccount =
    input.paymentMethod === 'account' ||
    Boolean(input.paymentSplits?.some((sp) => sp.method === 'account'));

  if (usesAccount && !liveClientExists) {
    return {
      ok: false,
      conflictCode: 'client_missing',
      conflictReason: 'El cliente de cuenta corriente ya no existe en el servidor.',
    };
  }

  if (
    operation.cashSessionIdAtCapture &&
    (!liveCashSession ||
      liveCashSession.id !== operation.cashSessionIdAtCapture ||
      liveCashSession.status !== 'open')
  ) {
    return {
      ok: false,
      conflictCode: 'cash_session_closed',
      conflictReason:
        'La caja abierta cuando se registró la venta offline ya fue cerrada o no coincide en el servidor.',
    };
  }

  for (const item of input.items) {
    const live = liveProductsById.get(item.productId);
    if (!live || !live.active) {
      return {
        ok: false,
        conflictCode: 'product_missing',
        conflictReason: `El producto "${item.productName}" fue dado de baja o ya no existe en catálogo.`,
      };
    }
    if (item.quantity > live.stock) {
      return {
        ok: false,
        conflictCode: 'insufficient_stock',
        conflictReason: `Stock insuficiente en servidor para "${live.name}": pedido ${item.quantity}, disponible ${live.stock}.`,
      };
    }
    const capturedPrice = operation.snapshotProductPrices?.[item.productId] ?? item.unitPrice;
    if (Math.abs(roundMoney(live.salePrice) - roundMoney(capturedPrice)) >= 0.01) {
      return {
        ok: false,
        conflictCode: 'price_changed',
        conflictReason: `El precio vigente de "${live.name}" cambió de $${capturedPrice} a $${live.salePrice}.`,
      };
    }
  }

  return { ok: true };
}

/**
 * Re-prices a conflicted queued sale using current server prices so the user can explicitly confirm & retry.
 */
export function rebaseQueuedSaleToLivePrices(
  operation: OfflineQueuedOperation,
  liveProductsById: Map<string, { salePrice: number; costPrice?: number }>
): OfflineQueuedOperation {
  if (operation.payload.kind !== 'sale') return operation;
  const input = operation.payload.input;
  const nextSnapshotPrices: Record<string, number> = { ...(operation.snapshotProductPrices ?? {}) };

  const updatedItems = input.items.map((item) => {
    const live = liveProductsById.get(item.productId);
    const nextPrice = live ? roundMoney(live.salePrice) : item.unitPrice;
    const nextCost = live && typeof live.costPrice === 'number' ? roundMoney(live.costPrice) : item.unitCost;
    nextSnapshotPrices[item.productId] = nextPrice;
    return {
      ...item,
      unitPrice: nextPrice,
      unitCost: nextCost,
      lineTotal: roundMoney(item.quantity * nextPrice),
    };
  });

  const subtotal = roundMoney(updatedItems.reduce((acc, l) => acc + l.lineTotal, 0));
  const discount = Math.min(subtotal, roundMoney(input.discount));
  const total = roundMoney(Math.max(0, subtotal - discount));

  let nextSplits = input.paymentSplits;
  if (nextSplits && nextSplits.length === 1) {
    nextSplits = [{ ...nextSplits[0], amount: total }];
  } else if (nextSplits && nextSplits.length > 1) {
    const prevSum = nextSplits.reduce((acc, s) => acc + s.amount, 0);
    if (prevSum > 0) {
      const scaled = nextSplits.map((s) => ({
        ...s,
        amount: roundMoney((s.amount / prevSum) * total),
      }));
      const scaledSum = roundMoney(scaled.reduce((acc, s) => acc + s.amount, 0));
      const diff = roundMoney(total - scaledSum);
      if (scaled.length > 0 && Math.abs(diff) > 0) {
        scaled[scaled.length - 1] = {
          ...scaled[scaled.length - 1],
          amount: roundMoney(Math.max(0, scaled[scaled.length - 1].amount + diff)),
        };
      }
      nextSplits = scaled;
    }
  }

  return {
    ...operation,
    payload: {
      kind: 'sale',
      input: {
        ...input,
        items: updatedItems,
        subtotal,
        discount,
        total,
        ...(nextSplits ? { paymentSplits: nextSplits } : {}),
      },
    },
    snapshotProductPrices: nextSnapshotPrices,
    syncStatus: 'pending',
    conflictCode: undefined,
    conflictReason: undefined,
    errorMessage: undefined,
  };
}

export function isOfflineContingencyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return true;
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('failed to fetch') ||
    msg.includes('network-request-failed') ||
    msg.includes('networkerror')
  );
}
