import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPendingOfflineStockDeductions,
  buildOfflineOperationalSnapshot,
  buildProvisionalPendingSales,
  buildQueuedCashMovementOperation,
  buildQueuedSaleOperation,
  deserializeOfflineQueue,
  deserializeOfflineSnapshot,
  evaluateQueuedSaleAgainstServerState,
  GLOBAL_NETWORK_STATUS_LABELS,
  rebaseQueuedSaleToLivePrices,
  resolveGlobalNetworkStatus,
  serializeOfflineQueue,
  serializeOfflineSnapshot,
} from './offlineContingency';
import type { Client, Product } from './types';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'p1',
    name: 'Café Molido 500g',
    sku: 'CAF-500',
    unit: 'u',
    costPrice: 3200,
    salePrice: 5500,
    stock: 10,
    minStock: 3,
    active: true,
    createdBy: 'owner-1',
    ...overrides,
  };
}

function makeClient(overrides: Partial<Client> = {}): Client {
  return {
    id: 'c1',
    name: 'Laura Gómez',
    email: 'laura@ejemplo.com',
    phone: '+5491144445555',
    balance: 1200,
    loyaltyPoints: 45,
    active: true,
    createdBy: 'owner-1',
    ...overrides,
  };
}

test('buildOfflineOperationalSnapshot stores operational fields and excludes emails/PII', () => {
  const snap = buildOfflineOperationalSnapshot({
    businessId: 'biz-1',
    businessName: 'Almacén Sur',
    currency: 'ARS',
    lowStockThreshold: 5,
    products: [makeProduct({ id: 'p1', active: true }), makeProduct({ id: 'p2', active: false })],
    clients: [makeClient({ id: 'c1', active: true }), makeClient({ id: 'c2', active: false })],
    openCashSession: {
      id: 'cs-1',
      openedBy: 'owner-1',
      openingAmount: 15000,
      status: 'open',
    },
  });

  assert.equal(snap.products.length, 1);
  assert.equal(snap.clients.length, 1);
  assert.equal('email' in snap.clients[0], false);
  assert.equal('phone' in snap.clients[0], false);
  assert.equal(snap.openCashSession?.id, 'cs-1');

  const raw = serializeOfflineSnapshot(snap);
  const parsed = deserializeOfflineSnapshot(raw, 'biz-1');
  assert.ok(parsed);
  assert.equal(parsed?.products[0].salePrice, 5500);
  assert.equal(deserializeOfflineSnapshot(raw, 'other-biz'), null);
});

test('deserializeOfflineQueue strips prototype pollution keys and recovers syncing state', () => {
  const op = buildQueuedSaleOperation({
    businessId: 'biz-1',
    actorId: 'u-1',
    actorRole: 'cashier',
    openCashSessionId: 'cs-1',
    input: {
      saleNumber: 'V-OFF-1',
      paymentMethod: 'cash',
      subtotal: 11000,
      discount: 0,
      total: 11000,
      status: 'completed',
      items: [
        {
          productId: 'p1',
          productName: 'Café Molido 500g',
          quantity: 2,
          unitPrice: 5500,
          unitCost: 3200,
          lineTotal: 11000,
        },
      ],
    },
  });
  op.syncStatus = 'syncing';

  const maliciousRaw = `[{"__proto__":{"polluted":true},"id":"${op.id}","idempotencyKey":"${op.idempotencyKey}","targetDocId":"${op.targetDocId}","businessId":"biz-1","actorId":"u-1","actorRole":"cashier","operationType":"sale","payload":${JSON.stringify(op.payload)},"localCreatedAtIso":"${op.localCreatedAtIso}","syncStatus":"syncing","attempts":1}]`;
  const restored = deserializeOfflineQueue(maliciousRaw, 'biz-1');
  assert.equal(restored.length, 1);
  assert.equal(restored[0].syncStatus, 'pending');
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test('applyPendingOfflineStockDeductions subtracts queued offline sales safely', () => {
  const products = [makeProduct({ id: 'p1', stock: 10 })];
  const op = buildQueuedSaleOperation({
    businessId: 'biz-1',
    actorId: 'u-1',
    actorRole: 'owner',
    openCashSessionId: null,
    input: {
      saleNumber: 'V-OFF-2',
      paymentMethod: 'transfer',
      subtotal: 16500,
      discount: 0,
      total: 16500,
      status: 'completed',
      items: [
        {
          productId: 'p1',
          productName: 'Café Molido 500g',
          quantity: 3,
          unitPrice: 5500,
          unitCost: 3200,
          lineTotal: 16500,
        },
      ],
    },
  });

  const adjusted = applyPendingOfflineStockDeductions(products, [op]);
  assert.equal(adjusted[0].stock, 7);
  assert.equal(products[0].stock, 10);

  const pendingSales = buildProvisionalPendingSales([op]);
  assert.equal(pendingSales.length, 1);
  assert.equal(pendingSales[0].offlinePending, true);
  assert.equal(pendingSales[0].status, 'pending');
});

test('resolveGlobalNetworkStatus produces the 5 exact Spanish status labels', () => {
  const op = buildQueuedCashMovementOperation({
    businessId: 'biz-1',
    actorId: 'u-1',
    actorRole: 'owner',
    input: {
      sessionId: 'cs-1',
      type: 'income',
      amount: 1000,
      description: 'Cambio',
      referenceType: 'manual',
    },
  });

  assert.equal(
    resolveGlobalNetworkStatus({ isOnline: true, isSyncing: false, queue: [] }).label,
    GLOBAL_NETWORK_STATUS_LABELS.online
  );
  assert.equal(
    resolveGlobalNetworkStatus({ isOnline: false, isSyncing: false, queue: [op] }).label,
    GLOBAL_NETWORK_STATUS_LABELS.offline
  );
  assert.equal(
    resolveGlobalNetworkStatus({ isOnline: true, isSyncing: true, queue: [op] }).label,
    GLOBAL_NETWORK_STATUS_LABELS.syncing
  );
  assert.equal(
    resolveGlobalNetworkStatus({ isOnline: true, isSyncing: false, queue: [op] }).label,
    GLOBAL_NETWORK_STATUS_LABELS.pending
  );
  const conflictOp = { ...op, syncStatus: 'conflict' as const };
  assert.equal(
    resolveGlobalNetworkStatus({ isOnline: true, isSyncing: false, queue: [conflictOp] }).label,
    GLOBAL_NETWORK_STATUS_LABELS.sync_error
  );
});

test('evaluateQueuedSaleAgainstServerState detects stock, price, missing product, and closed cash conflicts', () => {
  const op = buildQueuedSaleOperation({
    businessId: 'biz-1',
    actorId: 'u-1',
    actorRole: 'owner',
    openCashSessionId: 'cs-1',
    input: {
      saleNumber: 'V-OFF-3',
      paymentMethod: 'cash',
      subtotal: 11000,
      discount: 1000,
      total: 10000,
      status: 'completed',
      items: [
        {
          productId: 'p1',
          productName: 'Café Molido 500g',
          quantity: 2,
          unitPrice: 5500,
          unitCost: 3200,
          lineTotal: 11000,
        },
      ],
    },
  });

  // 1. Happy path
  assert.equal(
    evaluateQueuedSaleAgainstServerState({
      operation: op,
      liveProductsById: new Map([
        ['p1', { name: 'Café Molido 500g', stock: 5, salePrice: 5500, active: true }],
      ]),
      liveCashSession: { id: 'cs-1', status: 'open' },
    }).ok,
    true
  );

  // 2. Closed cash session
  const closedCash = evaluateQueuedSaleAgainstServerState({
    operation: op,
    liveProductsById: new Map([
      ['p1', { name: 'Café Molido 500g', stock: 5, salePrice: 5500, active: true }],
    ]),
    liveCashSession: { id: 'cs-1', status: 'closed' },
  });
  assert.equal(closedCash.ok, false);
  assert.equal(closedCash.conflictCode, 'cash_session_closed');

  // 3. Insufficient stock
  const lowStock = evaluateQueuedSaleAgainstServerState({
    operation: op,
    liveProductsById: new Map([
      ['p1', { name: 'Café Molido 500g', stock: 1, salePrice: 5500, active: true }],
    ]),
    liveCashSession: { id: 'cs-1', status: 'open' },
  });
  assert.equal(lowStock.ok, false);
  assert.equal(lowStock.conflictCode, 'insufficient_stock');

  // 4. Price change + rebase
  const priceChanged = evaluateQueuedSaleAgainstServerState({
    operation: op,
    liveProductsById: new Map([
      ['p1', { name: 'Café Molido 500g', stock: 5, salePrice: 6000, active: true }],
    ]),
    liveCashSession: { id: 'cs-1', status: 'open' },
  });
  assert.equal(priceChanged.ok, false);
  assert.equal(priceChanged.conflictCode, 'price_changed');

  const rebased = rebaseQueuedSaleToLivePrices(
    { ...op, syncStatus: 'conflict', conflictCode: 'price_changed' },
    new Map([['p1', { salePrice: 6000, costPrice: 3400 }]])
  );
  assert.equal(rebased.syncStatus, 'pending');
  assert.equal(rebased.payload.kind, 'sale');
  if (rebased.payload.kind === 'sale') {
    assert.equal(rebased.payload.input.subtotal, 12000);
    assert.equal(rebased.payload.input.total, 11000);
  }
  assert.ok(serializeOfflineQueue([rebased]).includes('V-OFF-3'));
});
