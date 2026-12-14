import type {
  CashSession,
  Client,
  ClientPayment,
  Expense,
  Order,
  Product,
  Purchase,
  Sale,
  SaleItem,
} from './types';
import { applyPriceRounding, calculateMarginStats, roundMoney, roundQty, type PriceRoundingMode } from './validation';
import { getTodayIsoDate } from './stage2Validation';
import { extractSalePaymentEntries } from './paymentAccounts';

// ============================================================
// 1. Order -> Sale Deduplication Guard
// ============================================================

export function checkOrderConvertibleToSale(order: Order): { ok: true } | { ok: false; reason: string } {
  if (order.linkedSaleId && order.linkedSaleId.trim().length > 0) {
    return {
      ok: false,
      reason: 'Este pedido ya fue cobrado y convertido en una venta registrada.',
    };
  }
  if (order.status === 'delivered') {
    return {
      ok: false,
      reason: 'El pedido ya figura como entregado.',
    };
  }
  if (order.status === 'cancelled') {
    return {
      ok: false,
      reason: 'No se puede cobrar un pedido cancelado.',
    };
  }
  return { ok: true };
}

// ============================================================
// 2. Period-vs-Previous Financial Comparison & Profitability
// ============================================================

export interface PeriodComparisonSummary {
  windowDays: number;
  currentSalesTotal: number;
  previousSalesTotal: number;
  salesDeltaAmount: number;
  salesDeltaPct: number | null;
  currentSalesCount: number;
  previousSalesCount: number;
  currentExpensesPaid: number;
  previousExpensesPaid: number;
  expensesDeltaPct: number | null;
  estimatedGrossProfitFromItems: number | null;
  estimatedNetResult: number;
  clarificationNote: string;
}

function toIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeFinancialPeriodComparison(params: {
  sales: Sale[];
  expenses: Expense[];
  salesWithItems?: Array<{ sale: Sale; items: SaleItem[] }>;
  windowDays?: number;
  now?: Date;
}): PeriodComparisonSummary {
  const now = params.now ?? new Date();
  const windowDays = Math.max(1, Math.min(90, params.windowDays ?? 7));
  const endCurrent = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const startCurrent = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (windowDays - 1), 0, 0, 0, 0);
  const endPrevious = new Date(startCurrent.getTime() - 1);
  const startPrevious = new Date(
    startCurrent.getFullYear(),
    startCurrent.getMonth(),
    startCurrent.getDate() - windowDays,
    0,
    0,
    0,
    0
  );

  const curStartIso = toIso(startCurrent);
  const curEndIso = toIso(endCurrent);
  const prevStartIso = toIso(startPrevious);
  const prevEndIso = toIso(endPrevious);

  let currentSalesTotal = 0;
  let currentSalesCount = 0;
  let previousSalesTotal = 0;
  let previousSalesCount = 0;

  for (const s of params.sales) {
    if (s.status === 'voided' || !s.createdAt) continue;
    const t = s.createdAt.getTime();
    if (t >= startCurrent.getTime() && t <= endCurrent.getTime()) {
      currentSalesTotal += s.total;
      currentSalesCount += 1;
    } else if (t >= startPrevious.getTime() && t <= endPrevious.getTime()) {
      previousSalesTotal += s.total;
      previousSalesCount += 1;
    }
  }

  let currentExpensesPaid = 0;
  let previousExpensesPaid = 0;
  for (const e of params.expenses) {
    if (e.status !== 'paid') continue;
    const iso = e.expenseDate || (e.createdAt ? toIso(e.createdAt) : '');
    if (!iso) continue;
    if (iso >= curStartIso && iso <= curEndIso) {
      currentExpensesPaid += e.amount;
    } else if (iso >= prevStartIso && iso <= prevEndIso) {
      previousExpensesPaid += e.amount;
    }
  }

  currentSalesTotal = roundMoney(currentSalesTotal);
  previousSalesTotal = roundMoney(previousSalesTotal);
  currentExpensesPaid = roundMoney(currentExpensesPaid);
  previousExpensesPaid = roundMoney(previousExpensesPaid);

  const salesDeltaAmount = roundMoney(currentSalesTotal - previousSalesTotal);
  const salesDeltaPct =
    previousSalesTotal > 0 ? roundMoney((salesDeltaAmount / previousSalesTotal) * 100) : null;
  const expensesDeltaPct =
    previousExpensesPaid > 0
      ? roundMoney(((currentExpensesPaid - previousExpensesPaid) / previousExpensesPaid) * 100)
      : null;

  let estimatedGrossProfitFromItems: number | null = null;
  if (params.salesWithItems && params.salesWithItems.length > 0) {
    let rev = 0;
    let cost = 0;
    for (const row of params.salesWithItems) {
      if (row.sale.status === 'voided' || !row.sale.createdAt) continue;
      const t = row.sale.createdAt.getTime();
      if (t >= startCurrent.getTime() && t <= endCurrent.getTime()) {
        for (const item of row.items) {
          rev += item.lineTotal;
          cost += roundMoney(item.quantity * item.unitCost);
        }
      }
    }
    estimatedGrossProfitFromItems = roundMoney(rev - cost);
  }

  const estimatedNetResult = roundMoney(
    (estimatedGrossProfitFromItems !== null ? estimatedGrossProfitFromItems : currentSalesTotal) -
      currentExpensesPaid
  );

  return {
    windowDays,
    currentSalesTotal,
    previousSalesTotal,
    salesDeltaAmount,
    salesDeltaPct,
    currentSalesCount,
    previousSalesCount,
    currentExpensesPaid,
    previousExpensesPaid,
    expensesDeltaPct,
    estimatedGrossProfitFromItems,
    estimatedNetResult,
    clarificationNote:
      'Ingresos por ventas = facturación bruta neta de descuentos. Ganancia bruta estimada = ingresos menos costo de mercadería vendida (cuando hay ítems analizados). Resultado neto estimado = ganancia menos gastos pagados.',
  };
}

// ============================================================
// 3. Category Profitability & Cash vs Digital / Liquidity Ratios
// ============================================================

export interface CategoryProfitabilityRow {
  categoryName: string;
  productCount: number;
  stockSaleValue: number;
  stockCostValue: number;
  unitsSold: number;
  revenue: number;
  cost: number;
  profit: number;
  marginPct: number | null;
}

export function computeCategoryProfitability(params: {
  products: Product[];
  salesWithItems?: Array<{ sale: Sale; items: SaleItem[] }>;
}): CategoryProfitabilityRow[] {
  const prodById = new Map<string, Product>();
  const catMap = new Map<string, CategoryProfitabilityRow>();

  for (const p of params.products) {
    prodById.set(p.id, p);
    if (!p.active) continue;
    const catName = p.categoryName?.trim() || 'General';
    const row = catMap.get(catName) ?? {
      categoryName: catName,
      productCount: 0,
      stockSaleValue: 0,
      stockCostValue: 0,
      unitsSold: 0,
      revenue: 0,
      cost: 0,
      profit: 0,
      marginPct: null,
    };
    row.productCount += 1;
    row.stockSaleValue = roundMoney(row.stockSaleValue + p.stock * p.salePrice);
    row.stockCostValue = roundMoney(row.stockCostValue + p.stock * p.costPrice);
    catMap.set(catName, row);
  }

  if (params.salesWithItems) {
    for (const entry of params.salesWithItems) {
      if (entry.sale.status === 'voided') continue;
      for (const item of entry.items) {
        const prod = prodById.get(item.productId);
        const catName = prod?.categoryName?.trim() || 'General';
        const row = catMap.get(catName) ?? {
          categoryName: catName,
          productCount: 0,
          stockSaleValue: 0,
          stockCostValue: 0,
          unitsSold: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
          marginPct: null,
        };
        const itemCost = roundMoney(item.quantity * item.unitCost);
        row.unitsSold = roundQty(row.unitsSold + item.quantity);
        row.revenue = roundMoney(row.revenue + item.lineTotal);
        row.cost = roundMoney(row.cost + itemCost);
        row.profit = roundMoney(row.revenue - row.cost);
        row.marginPct = row.revenue > 0 ? Math.round((row.profit / row.revenue) * 1000) / 10 : null;
        catMap.set(catName, row);
      }
    }
  }

  return Array.from(catMap.values()).sort((a, b) =>
    b.revenue !== a.revenue ? b.revenue - a.revenue : b.stockSaleValue - a.stockSaleValue
  );
}

export interface CashDigitalSplitSummary {
  cashTotal: number;
  digitalTotal: number; // transfer + card + other
  accountTotal: number;
  cashSharePct: number;
  digitalSharePct: number;
  accountSharePct: number;
  closedSessionsCount: number;
  sessionsWithDiscrepancyCount: number;
  netCashDiscrepancy: number;
}

export function computeCashVsDigitalAndDiscrepancies(
  sales: Sale[],
  cashSessions: CashSession[]
): CashDigitalSplitSummary {
  let cashTotal = 0;
  let digitalTotal = 0;
  let accountTotal = 0;

  for (const s of sales) {
    if (s.status === 'voided') continue;
    for (const sp of extractSalePaymentEntries(s)) {
      if (sp.method === 'cash') cashTotal += sp.amount;
      else if (sp.method === 'account') accountTotal += sp.amount;
      else digitalTotal += sp.amount;
    }
  }

  cashTotal = roundMoney(cashTotal);
  digitalTotal = roundMoney(digitalTotal);
  accountTotal = roundMoney(accountTotal);
  const grandTotal = roundMoney(cashTotal + digitalTotal + accountTotal);

  let closedSessionsCount = 0;
  let sessionsWithDiscrepancyCount = 0;
  let netCashDiscrepancy = 0;

  for (const sess of cashSessions) {
    if (sess.status !== 'closed') continue;
    closedSessionsCount += 1;
    if (
      sess.physicalCountProvided !== false &&
      typeof sess.closingAmount === 'number' &&
      typeof sess.expectedAmount === 'number'
    ) {
      const diff = roundMoney(sess.closingAmount - sess.expectedAmount);
      if (Math.abs(diff) >= 1) {
        sessionsWithDiscrepancyCount += 1;
      }
      netCashDiscrepancy = roundMoney(netCashDiscrepancy + diff);
    }
  }

  return {
    cashTotal,
    digitalTotal,
    accountTotal,
    cashSharePct: grandTotal > 0 ? roundMoney((cashTotal / grandTotal) * 100) : 0,
    digitalSharePct: grandTotal > 0 ? roundMoney((digitalTotal / grandTotal) * 100) : 0,
    accountSharePct: grandTotal > 0 ? roundMoney((accountTotal / grandTotal) * 100) : 0,
    closedSessionsCount,
    sessionsWithDiscrepancyCount,
    netCashDiscrepancy,
  };
}

export interface LiquidityAndDebtIndicators {
  accountsReceivableTotal: number;
  debtorsCount: number;
  pendingExpensesTotal: number;
  overdueExpensesCount: number;
  pendingPurchasesPayableTotal: number;
  overduePurchasesCount: number;
  totalAccountsPayable: number;
  netReceivableMinusPayable: number;
  inventoryCostValue: number;
  shortTermCoverageRatio: number | null;
}

export function computeLiquidityAndDebtIndicators(params: {
  clients: Client[];
  expenses: Expense[];
  purchases: Purchase[];
  products: Product[];
  todayIso?: string;
}): LiquidityAndDebtIndicators {
  const todayIso = params.todayIso ?? getTodayIsoDate();

  let accountsReceivableTotal = 0;
  let debtorsCount = 0;
  for (const c of params.clients) {
    if (c.balance > 0) {
      accountsReceivableTotal += c.balance;
      debtorsCount += 1;
    }
  }

  let pendingExpensesTotal = 0;
  let overdueExpensesCount = 0;
  for (const e of params.expenses) {
    if (e.status === 'pending') {
      pendingExpensesTotal += e.amount;
      if (e.dueDate && e.dueDate < todayIso) {
        overdueExpensesCount += 1;
      }
    }
  }

  let pendingPurchasesPayableTotal = 0;
  let overduePurchasesCount = 0;
  for (const p of params.purchases) {
    if (p.status === 'voided') continue;
    if (p.paymentStatus === 'pending') {
      const remaining = Math.max(0, roundMoney(p.total - (p.paidAmount ?? 0)));
      pendingPurchasesPayableTotal += remaining;
      if (p.dueDate && p.dueDate < todayIso) {
        overduePurchasesCount += 1;
      }
    }
  }

  let inventoryCostValue = 0;
  for (const prod of params.products) {
    if (!prod.active) continue;
    inventoryCostValue += prod.stock * prod.costPrice;
  }

  accountsReceivableTotal = roundMoney(accountsReceivableTotal);
  pendingExpensesTotal = roundMoney(pendingExpensesTotal);
  pendingPurchasesPayableTotal = roundMoney(pendingPurchasesPayableTotal);
  inventoryCostValue = roundMoney(inventoryCostValue);
  const totalAccountsPayable = roundMoney(pendingExpensesTotal + pendingPurchasesPayableTotal);
  const netReceivableMinusPayable = roundMoney(accountsReceivableTotal - totalAccountsPayable);
  const shortTermCoverageRatio =
    totalAccountsPayable > 0
      ? roundMoney((accountsReceivableTotal + inventoryCostValue) / totalAccountsPayable)
      : null;

  return {
    accountsReceivableTotal,
    debtorsCount,
    pendingExpensesTotal,
    overdueExpensesCount,
    pendingPurchasesPayableTotal,
    overduePurchasesCount,
    totalAccountsPayable,
    netReceivableMinusPayable,
    inventoryCostValue,
    shortTermCoverageRatio,
  };
}

// ============================================================
// 4. Customer CRM, Segmentation & Loyalty Points
// ============================================================

export type ClientSegment = 'vip' | 'frecuente' | 'activo' | 'inactivo';

export const CLIENT_SEGMENT_LABELS: Record<ClientSegment, string> = {
  vip: 'VIP',
  frecuente: 'Frecuente',
  activo: 'Activo',
  inactivo: 'Sin compras recientes',
};

export interface ClientCrmSummary {
  clientId: string;
  purchasesCount: number;
  totalSpent: number;
  paymentsCount: number;
  totalPaid: number;
  lastPurchaseAt: Date | null;
  segment: ClientSegment;
}

export function computeLoyaltyPointsEarned(saleTotal: number): number {
  if (!Number.isFinite(saleTotal) || saleTotal <= 0) return 0;
  // 1 punto cada $100 de compra (o equivalente en moneda local)
  return Math.floor(saleTotal / 100);
}

export function computeClientCrmMap(params: {
  clients: Client[];
  sales: Sale[];
  payments?: ClientPayment[];
  now?: Date;
}): Map<string, ClientCrmSummary> {
  const now = params.now ?? new Date();
  const map = new Map<string, ClientCrmSummary>();

  for (const c of params.clients) {
    map.set(c.id, {
      clientId: c.id,
      purchasesCount: 0,
      totalSpent: 0,
      paymentsCount: 0,
      totalPaid: 0,
      lastPurchaseAt: null,
      segment: 'inactivo',
    });
  }

  for (const s of params.sales) {
    if (s.status === 'voided' || !s.clientId) continue;
    const row = map.get(s.clientId);
    if (!row) continue;
    row.purchasesCount += 1;
    row.totalSpent = roundMoney(row.totalSpent + s.total);
    if (s.createdAt && (!row.lastPurchaseAt || s.createdAt.getTime() > row.lastPurchaseAt.getTime())) {
      row.lastPurchaseAt = s.createdAt;
    }
  }

  for (const pay of params.payments ?? []) {
    const row = map.get(pay.clientId);
    if (!row) continue;
    row.paymentsCount += 1;
    row.totalPaid = roundMoney(row.totalPaid + pay.amount);
  }

  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  for (const c of params.clients) {
    const row = map.get(c.id)!;
    const isRecent = row.lastPurchaseAt ? now.getTime() - row.lastPurchaseAt.getTime() <= thirtyDaysMs : false;
    const points = c.loyaltyPoints ?? 0;

    if (row.purchasesCount >= 5 || points >= 200 || (c.discountPct ?? 0) >= 10) {
      row.segment = 'vip';
    } else if (row.purchasesCount >= 2) {
      row.segment = 'frecuente';
    } else if (isRecent || row.purchasesCount === 1 || c.balance > 0) {
      row.segment = 'activo';
    } else {
      row.segment = 'inactivo';
    }
  }

  return map;
}

// ============================================================
// 5. Cost-Based Suggested Price Simulator
// ============================================================

export interface SuggestedPriceSimulation {
  costPrice: number;
  suggestedSalePrice: number;
  targetGrossMarginPct: number;
  resultingGrossMarginPct: number | null;
  resultingMarkupPct: number | null;
  unitProfit: number;
}

export function simulateSuggestedPriceFromCost(
  costPrice: number,
  targetGrossMarginPct: number,
  rounding: PriceRoundingMode = 'integer'
): SuggestedPriceSimulation {
  const safeCost = roundMoney(Math.max(0, costPrice));
  const safeMargin = Math.max(1, Math.min(90, Number.isFinite(targetGrossMarginPct) ? targetGrossMarginPct : 30));
  const rawPrice = safeCost > 0 ? safeCost / (1 - safeMargin / 100) : 0;
  const suggestedSalePrice = applyPriceRounding(rawPrice, rounding);
  const stats = calculateMarginStats(safeCost, suggestedSalePrice);

  return {
    costPrice: safeCost,
    suggestedSalePrice,
    targetGrossMarginPct: safeMargin,
    resultingGrossMarginPct: stats.grossMarginPct,
    resultingMarkupPct: stats.markupPct,
    unitProfit: stats.unitProfit,
  };
}

// ============================================================
// 6. Subscriptions, Commercial Plans & Spark Limits (Single source: stage7Plans.ts)
// ============================================================

export {
  SUBSCRIPTION_PLANS,
  evaluateSubscriptionUsage,
  type OfficialSubscriptionPlanSpec as SubscriptionPlanSpec,
  type SubscriptionUsageEvaluation,
} from './stage7Plans';
