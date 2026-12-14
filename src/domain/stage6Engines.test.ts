import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  BusinessSubscription,
  CashSession,
  Client,
  Expense,
  Order,
  Product,
  Purchase,
  Sale,
  SaleItem,
} from './types';
import {
  checkOrderConvertibleToSale,
  computeCashVsDigitalAndDiscrepancies,
  computeCategoryProfitability,
  computeClientCrmMap,
  computeFinancialPeriodComparison,
  computeLiquidityAndDebtIndicators,
  computeLoyaltyPointsEarned,
  evaluateSubscriptionUsage,
  simulateSuggestedPriceFromCost,
} from './stage6Analytics';
import {
  generateSmartAlertCandidates,
  mergeAlertsWithPersistedState,
} from './stage6Alerts';
import {
  answerBusinessCopilotQuestion,
  LocalGroundedCopilotAdapter,
} from './stage6Copilot';
import { filterHelpTopics, HELP_CENTER_TOPICS } from './stage6HelpCenter';

const NOW = new Date('2026-12-06T12:00:00');

const sampleProducts: Product[] = [
  {
    id: 'p1',
    name: 'Yerba Mate 1kg',
    categoryId: 'cat1',
    categoryName: 'Almacén',
    unit: 'u',
    costPrice: 2500,
    salePrice: 3800,
    stock: 2,
    minStock: 5,
    expirationDate: '2026-12-10',
    active: true,
    createdBy: 'u1',
  },
  {
    id: 'p2',
    name: 'Aceite Girasol 900ml',
    categoryId: 'cat1',
    categoryName: 'Almacén',
    unit: 'u',
    costPrice: 1800,
    salePrice: 1700, // below cost!
    stock: 0,
    minStock: 4,
    active: true,
    createdBy: 'u1',
  },
  {
    id: 'p3',
    name: 'Galletitas Dulces',
    categoryId: 'cat2',
    categoryName: 'Kiosco',
    unit: 'u',
    costPrice: 900,
    salePrice: 1000, // low margin 10%
    stock: 40,
    minStock: 5,
    active: true,
    createdBy: 'u1',
  },
];

const sampleClients: Client[] = [
  {
    id: 'c1',
    name: 'María Pérez',
    balance: 18000,
    loyaltyPoints: 250,
    discountPct: 10,
    active: true,
    createdBy: 'u1',
  },
  {
    id: 'c2',
    name: 'Juan Gómez',
    balance: 0,
    loyaltyPoints: 40,
    active: true,
    createdBy: 'u1',
  },
];

const sampleSales: Sale[] = [
  {
    id: 's1',
    saleNumber: 'V-20261206-01',
    clientId: 'c1',
    clientName: 'María Pérez',
    paymentMethod: 'cash',
    subtotal: 7600,
    discount: 0,
    total: 7600,
    status: 'completed',
    createdBy: 'u1',
    createdAt: new Date('2026-12-06T10:00:00'),
  },
  {
    id: 's2',
    saleNumber: 'V-20261125-01',
    clientId: 'c1',
    clientName: 'María Pérez',
    paymentMethod: 'transfer',
    subtotal: 20000,
    discount: 0,
    total: 20000,
    status: 'completed',
    createdBy: 'u1',
    createdAt: new Date('2026-11-25T15:00:00'), // previous period
  },
];

const sampleSalesWithItems: Array<{ sale: Sale; items: SaleItem[] }> = [
  {
    sale: sampleSales[0],
    items: [
      {
        productId: 'p1',
        productName: 'Yerba Mate 1kg',
        quantity: 2,
        unitPrice: 3800,
        unitCost: 2500,
        lineTotal: 7600,
      },
    ],
  },
];

const sampleExpenses: Expense[] = [
  {
    id: 'e1',
    description: 'Alquiler local',
    category: 'Alquiler',
    amount: 120000,
    expenseDate: '2026-12-05',
    dueDate: '2026-12-01', // overdue
    status: 'pending',
    createdBy: 'u1',
  },
  {
    id: 'e2',
    description: 'Internet fibra',
    category: 'Servicios',
    amount: 22000,
    expenseDate: '2026-12-04',
    status: 'paid',
    createdBy: 'u1',
  },
];

const samplePurchases: Purchase[] = [
  {
    id: 'pur1',
    supplierName: 'Distribuidora Norte',
    total: 45000,
    status: 'received',
    paymentStatus: 'pending',
    paidAmount: 0,
    dueDate: '2026-12-08',
    createdBy: 'u1',
    createdAt: new Date('2026-12-04T09:00:00'),
  },
];

const sampleOrders: Order[] = [
  {
    id: 'ord1',
    clientName: 'Lucía Fernández',
    status: 'ready',
    total: 9500,
    deliveryDate: '2026-12-06',
    createdBy: 'u1',
  },
  {
    id: 'ord2',
    clientName: 'Pedro Díaz',
    status: 'delivered',
    total: 5000,
    linkedSaleId: 's1',
    createdBy: 'u1',
  },
];

const sampleSessions: CashSession[] = [
  {
    id: 'cs1',
    openedBy: 'u1',
    openedAt: new Date('2026-12-05T08:00:00'),
    openingAmount: 5000,
    closedBy: 'u1',
    closedAt: new Date('2026-12-05T20:00:00'),
    expectedAmount: 25000,
    closingAmount: 23500, // -$1500 discrepancy
    status: 'closed',
  },
];

const sampleSub: BusinessSubscription = {
  id: 'current',
  planId: 'spark_free',
  status: 'trial',
  billingCycle: 'free',
  startedAt: '2026-12-01',
  trialEndsAt: '2026-12-10',
  updatedBy: 'u1',
};

describe('Stage 6 Domain Engines — Analytics, Copilot, Alerts, CRM, Subscriptions & Help', () => {
  it('prevents duplicate sale conversion on orders already linked or delivered/cancelled', () => {
    assert.deepEqual(checkOrderConvertibleToSale(sampleOrders[0]), { ok: true });
    const dupCheck = checkOrderConvertibleToSale(sampleOrders[1]);
    assert.equal(dupCheck.ok, false);
  });

  it('computes period-vs-previous financial comparison, category profitability, cash/digital split & liquidity', () => {
    const comp = computeFinancialPeriodComparison({
      sales: sampleSales,
      expenses: sampleExpenses,
      salesWithItems: sampleSalesWithItems,
      windowDays: 7,
      now: NOW,
    });
    assert.equal(comp.currentSalesTotal, 7600);
    assert.equal(comp.previousSalesTotal, 20000);
    assert.equal(comp.salesDeltaPct, -62);
    assert.equal(comp.estimatedGrossProfitFromItems, 2600);

    const catRows = computeCategoryProfitability({
      products: sampleProducts,
      salesWithItems: sampleSalesWithItems,
    });
    const almacen = catRows.find((r) => r.categoryName === 'Almacén');
    assert.ok(almacen);
    assert.equal(almacen.revenue, 7600);
    assert.equal(almacen.profit, 2600);

    const split = computeCashVsDigitalAndDiscrepancies(sampleSales, sampleSessions);
    assert.equal(split.cashTotal, 7600);
    assert.equal(split.digitalTotal, 20000);
    assert.equal(split.sessionsWithDiscrepancyCount, 1);
    assert.equal(split.netCashDiscrepancy, -1500);

    const liq = computeLiquidityAndDebtIndicators({
      clients: sampleClients,
      expenses: sampleExpenses,
      purchases: samplePurchases,
      products: sampleProducts,
      todayIso: '2026-12-06',
    });
    assert.equal(liq.accountsReceivableTotal, 18000);
    assert.equal(liq.pendingExpensesTotal, 120000);
    assert.equal(liq.overdueExpensesCount, 1);
    assert.equal(liq.pendingPurchasesPayableTotal, 45000);
    assert.equal(liq.totalAccountsPayable, 165000);
  });

  it('segments CRM clients, calculates loyalty points, and simulates cost-based prices', () => {
    const crm = computeClientCrmMap({
      clients: sampleClients,
      sales: sampleSales,
      now: NOW,
    });
    assert.equal(crm.get('c1')?.segment, 'vip');
    assert.equal(crm.get('c1')?.purchasesCount, 2);
    assert.equal(crm.get('c2')?.segment, 'inactivo');
    assert.equal(computeLoyaltyPointsEarned(7650), 76);

    const sim = simulateSuggestedPriceFromCost(2500, 30, 'nearest50');
    assert.ok(sim.suggestedSalePrice >= 3550);
    assert.ok((sim.resultingGrossMarginPct ?? 0) >= 29);
  });

  it('generates alerts across all 10 categories and preserves read/dismissed states', () => {
    const candidates = generateSmartAlertCandidates({
      products: sampleProducts,
      clients: sampleClients,
      expenses: sampleExpenses,
      purchases: samplePurchases,
      orders: sampleOrders,
      cashSessions: sampleSessions,
      sales: sampleSales,
      subscription: sampleSub,
      memberCount: 2,
      lowStockThreshold: 5,
      currency: 'ARS',
      now: NOW,
    });

    const categories = new Set(candidates.map((c) => c.category));
    for (const expected of [
      'stock',
      'restock',
      'expiration',
      'receivable',
      'payable',
      'order',
      'cash_diff',
      'margin',
      'sales_shift',
      'subscription',
    ]) {
      assert.ok(categories.has(expected as never), `Missing alert category: ${expected}`);
    }

    const firstKey = candidates[0].dedupKey;
    const merged = mergeAlertsWithPersistedState(candidates, [
      {
        id: 'al_1',
        dedupKey: firstKey,
        category: candidates[0].category,
        severity: candidates[0].severity,
        title: candidates[0].title,
        message: candidates[0].message,
        status: 'dismissed',
      },
    ]);
    assert.equal(merged.find((m) => m.dedupKey === firstKey)?.status, 'dismissed');
  });

  it('answers natural-language copilot questions strictly from business data & flags missing data', async () => {
    const ctx = {
      business: { id: 'b1', name: 'Almacén Prueba', currency: 'ARS' as const, lowStockThreshold: 5 },
      products: sampleProducts,
      sales: sampleSales,
      salesWithItems: sampleSalesWithItems,
      expenses: sampleExpenses,
      purchases: samplePurchases,
      clients: sampleClients,
      orders: sampleOrders,
      cashSessions: sampleSessions,
      now: NOW,
    };

    const todayAns = answerBusinessCopilotQuestion('¿Cuánto vendí hoy?', ctx);
    assert.equal(todayAns.intent, 'sales_today');
    assert.match(todayAns.headline, /7\.600/);

    const profitAns = answerBusinessCopilotQuestion('¿Qué productos me dejan más ganancias?', ctx);
    assert.equal(profitAns.intent, 'top_profit_products');
    assert.match(profitAns.headline, /Yerba Mate 1kg/);

    const debtAns = answerBusinessCopilotQuestion('¿Cuánto dinero tengo pendiente de cobrar?', ctx);
    assert.equal(debtAns.intent, 'receivables_pending');
    assert.match(debtAns.headline, /18\.000/);

    const emptyAdapter = new LocalGroundedCopilotAdapter();
    const emptyAns = await emptyAdapter.ask('¿Qué productos se venden poco?', {
      ...ctx,
      sales: [],
      salesWithItems: [],
    });
    assert.ok(emptyAns.insufficientDataNote);
  });

  it('evaluates subscription limits & filters all 19 help topics cleanly', () => {
    const subEval = evaluateSubscriptionUsage({
      subscription: sampleSub,
      productCount: 170,
      memberCount: 2,
      todayIso: '2026-12-06',
    });
    assert.equal(subEval.productUsagePct, 85);
    assert.equal(subEval.nearProductLimit, true);
    assert.equal(subEval.daysUntilExpiration, 4);

    assert.ok(HELP_CENTER_TOPICS.length >= 19);
    const backupMatches = filterHelpTopics('respaldo json');
    assert.ok(backupMatches.some((t) => t.id === 'backups-restore'));
    const afipMatches = filterHelpTopics('afip');
    assert.ok(
      afipMatches.some(
        (t) => t.id === 'future-capabilities' && t.availability === 'En preparación'
      )
    );
  });
});
