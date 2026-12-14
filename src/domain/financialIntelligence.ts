import type {
  ArgentinaJurisdiction,
  BusinessFiscalProfile,
  CashSession,
  Client,
  Expense,
  IibbConditionType,
  Product,
  Purchase,
  Sale,
  StaffPayment,
  SupplierSchedule,
  TaxObligationCategory,
  TaxObligationRecord,
  TaxRegimeType,
} from './types';
import { getTodayIsoDate } from './stage2Validation';
import { roundMoney } from './validation';

// ============================================================
// Helpers de fecha local (YYYY-MM-DD) sin dependencias externas
// ============================================================

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function toIsoLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// ============================================================
// 4.1 Proyección de Flujo de Caja (7 / 15 / 30 días)
// ============================================================

export type CashflowHorizonDays = 7 | 15 | 30;
export type CashflowCashSource = 'session_open' | 'last_closed_session' | 'manual_reserve' | 'none';
export type CashflowStressLevel = 'healthy' | 'tight' | 'deficit_risk';

export interface CashflowDayPoint {
  dayIndex: number;
  dateIso: string;
  label: string;
  projectedInflow: number;
  scheduledOutflow: number;
  netDay: number;
  cumulativeBalance: number;
  outflowDetails: string[];
}

export interface CashflowProjectionResult {
  horizonDays: CashflowHorizonDays;
  todayIso: string;
  openingLiquidCash: number;
  cashSource: CashflowCashSource;
  dailySalesAverageUsed: number;
  salesSampleDays: number;
  projectedSalesInflows: number;
  receivablesTotal: number;
  estimatedReceivablesCollectible: number;
  pendingPurchasesDue: number;
  scheduledSupplierOrdersTotal: number;
  pendingExpensesDue: number;
  estimatedRecurringExpenses: number;
  pendingTaxObligationsDue: number;
  pendingStaffPayrollDue: number;
  payrollHiddenByRole: boolean;
  totalProjectedInflows: number;
  totalScheduledOutflows: number;
  projectedEndingBalance: number;
  minimumProjectedBalance: number;
  minimumBalanceDateIso: string;
  stressRiskLevel: CashflowStressLevel;
  timeline: CashflowDayPoint[];
  missingDataWarnings: string[];
}

export function computeCashflowProjection(params: {
  horizonDays: CashflowHorizonDays;
  sales: Sale[];
  cashSessions: CashSession[];
  purchases: Purchase[];
  expenses: Expense[];
  supplierSchedules: SupplierSchedule[];
  clients: Client[];
  taxObligations?: TaxObligationRecord[];
  staffPayments?: StaffPayment[];
  fiscalProfile?: BusinessFiscalProfile | null;
  canViewPayroll: boolean;
  manualOpeningCashOverride?: number | null;
  includeReceivablesEstimate?: boolean;
  includeRecurringExpenses?: boolean;
  now?: Date;
}): CashflowProjectionResult {
  const now = params.now ?? new Date();
  const todayIso = getTodayIsoDate(now);
  const horizonEndIso = addDaysIso(todayIso, params.horizonDays - 1);
  const missingDataWarnings: string[] = [];

  // 1. Saldo líquido base (prioriza caja abierta; luego reserva manual o última caja cerrada)
  const openSession = params.cashSessions.find((s) => s.status === 'open') ?? null;
  const closedSessions = params.cashSessions
    .filter((s) => s.status === 'closed' && typeof s.closingAmount === 'number')
    .sort((a, b) => (b.closedAt?.getTime() ?? 0) - (a.closedAt?.getTime() ?? 0));

  let openingLiquidCash = 0;
  let cashSource: CashflowCashSource = 'none';

  if (
    params.manualOpeningCashOverride !== undefined &&
    params.manualOpeningCashOverride !== null &&
    Number.isFinite(params.manualOpeningCashOverride) &&
    params.manualOpeningCashOverride >= 0
  ) {
    openingLiquidCash = roundMoney(params.manualOpeningCashOverride);
    cashSource = 'manual_reserve';
  } else if (openSession) {
    openingLiquidCash = roundMoney(
      Math.max(0, openSession.expectedAmount ?? openSession.openingAmount ?? 0)
    );
    cashSource = 'session_open';
  } else if (
    params.fiscalProfile?.initialCashReserve !== undefined &&
    params.fiscalProfile.initialCashReserve > 0
  ) {
    openingLiquidCash = roundMoney(params.fiscalProfile.initialCashReserve);
    cashSource = 'manual_reserve';
    missingDataWarnings.push(
      'No hay caja diaria abierta: se toma como base la reserva inicial cargada en el perfil fiscal.'
    );
  } else if (closedSessions.length > 0) {
    openingLiquidCash = roundMoney(Math.max(0, closedSessions[0].closingAmount ?? 0));
    cashSource = 'last_closed_session';
    missingDataWarnings.push(
      'No hay caja abierta: se usa el último cierre de caja registrado como saldo inicial.'
    );
  } else {
    missingDataWarnings.push(
      'Sin caja abierta ni cierres previos: el saldo inicial arranca en $0 (podés definir un saldo base manual).'
    );
  }

  // 2. Promedio diario de ventas no anuladas en los últimos 30 días (ponderado 60% últimos 14 días / 40% últimos 30 días)
  const validSales = params.sales.filter((s) => s.status !== 'voided' && s.createdAt);
  const lookback30StartIso = addDaysIso(todayIso, -29);
  const lookback14StartIso = addDaysIso(todayIso, -13);

  const dailyTotals30 = new Map<string, number>();
  let totalLast30 = 0;
  let totalLast14 = 0;

  for (const s of validSales) {
    if (!s.createdAt) continue;
    const iso = toIsoLocal(s.createdAt);
    if (iso < lookback30StartIso || iso > todayIso) continue;
    totalLast30 += s.total;
    dailyTotals30.set(iso, (dailyTotals30.get(iso) ?? 0) + s.total);
    if (iso >= lookback14StartIso) {
      totalLast14 += s.total;
    }
  }

  const salesSampleDays = dailyTotals30.size;
  const avg30 = totalLast30 / 30;
  const avg14 = totalLast14 / 14;
  const dailySalesAverageUsed =
    salesSampleDays === 0
      ? 0
      : roundMoney(totalLast14 > 0 ? avg14 * 0.6 + avg30 * 0.4 : avg30);

  if (salesSampleDays < 7) {
    missingDataWarnings.push(
      salesSampleDays === 0
        ? 'Sin historial reciente de ventas en los últimos 30 días: los ingresos proyectados figuran en $0.'
        : `Historial acotado (${salesSampleDays} día(s) con ventas en 30d): la proyección de ingresos es meramente orientativa.`
    );
  }

  const projectedSalesInflows = roundMoney(dailySalesAverageUsed * params.horizonDays);

  // 3. Cuentas por cobrar de clientes (separadas, estimación conservadora si el usuario la incluye)
  const receivablesTotal = roundMoney(
    params.clients.reduce((acc, c) => acc + Math.max(0, c.balance || 0), 0)
  );
  const includeReceivables = params.includeReceivablesEstimate ?? true;
  const collectibleFactor = params.horizonDays >= 30 ? 0.55 : params.horizonDays >= 15 ? 0.35 : 0.2;
  const estimatedReceivablesCollectible =
    includeReceivables && receivablesTotal > 0
      ? roundMoney(receivablesTotal * collectibleFactor)
      : 0;

  // 4. Egresos pendientes y comprometidos agrupados por fecha ISO dentro del horizonte
  // Todo lo vencido antes de hoy se consolida en el día 1 (todayIso) para reflejar presión inmediata.
  const outflowsByDate = new Map<string, Array<{ label: string; amount: number }>>();
  const pushOutflow = (targetIso: string, label: string, amount: number) => {
    if (amount <= 0) return;
    const clampedIso = targetIso < todayIso ? todayIso : targetIso;
    if (clampedIso > horizonEndIso) return;
    const list = outflowsByDate.get(clampedIso) ?? [];
    list.push({ label, amount: roundMoney(amount) });
    outflowsByDate.set(clampedIso, list);
  };

  // 4a. Compras impagas / con saldo pendiente
  let pendingPurchasesDue = 0;
  for (const p of params.purchases) {
    if (p.status === 'voided' || p.paymentStatus === 'paid') continue;
    const remaining = Math.max(0, roundMoney(p.total - (p.paidAmount ?? 0)));
    if (remaining <= 0) continue;
    const targetIso = p.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(p.dueDate) ? p.dueDate : todayIso;
    if (targetIso <= horizonEndIso) {
      pendingPurchasesDue += remaining;
      pushOutflow(
        targetIso,
        `Compra ${p.supplierName || 'proveedor'}${targetIso < todayIso ? ' (vencida)' : ''}`,
        remaining
      );
    }
  }
  pendingPurchasesDue = roundMoney(pendingPurchasesDue);

  // 4b. Pedidos planificados a proveedores (Planificador Etapa 6.5) no convertidos aún en compra
  let scheduledSupplierOrdersTotal = 0;
  for (const sch of params.supplierSchedules) {
    if (
      sch.status === 'cancelled' ||
      sch.status === 'received' ||
      sch.linkedPurchaseId
    ) {
      continue;
    }
    const targetIso = sch.expectedDeliveryDate || sch.orderDate;
    if (!targetIso || targetIso > horizonEndIso) continue;
    const est = sch.items.reduce(
      (acc, it) => acc + (it.estimatedUnitCost ?? 0) * it.quantity,
      0
    );
    if (est > 0) {
      scheduledSupplierOrdersTotal += est;
      pushOutflow(targetIso, `Pedido agenda: ${sch.supplierName}`, est);
    }
  }
  scheduledSupplierOrdersTotal = roundMoney(scheduledSupplierOrdersTotal);

  // 4c. Gastos pendientes con vencimiento
  let pendingExpensesDue = 0;
  for (const e of params.expenses) {
    if (e.status !== 'pending' || e.amount <= 0) continue;
    const targetIso = e.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(e.dueDate) ? e.dueDate : e.expenseDate;
    if (targetIso <= horizonEndIso) {
      pendingExpensesDue += e.amount;
      pushOutflow(targetIso, `Gasto pendiente: ${e.description}`, e.amount);
    }
  }
  pendingExpensesDue = roundMoney(pendingExpensesDue);

  // 4d. Gastos recurrentes estimados (prorrateo de perfil fiscal o historial de los últimos 30 días pagados)
  const includeRecurring = params.includeRecurringExpenses ?? true;
  let monthlyRecurringBase = params.fiscalProfile?.monthlyRecurringFixedEstimate ?? 0;
  if (monthlyRecurringBase <= 0) {
    monthlyRecurringBase = params.expenses
      .filter(
        (e) =>
          e.status === 'paid' &&
          e.expenseDate >= lookback30StartIso &&
          e.expenseDate <= todayIso
      )
      .reduce((acc, e) => acc + e.amount, 0);
  }
  if (monthlyRecurringBase <= 0 && pendingExpensesDue === 0) {
    missingDataWarnings.push(
      'No hay gastos operativos recientes ni estructura fija cargada: el flujo de egresos puede subestimar costos fijos reales.'
    );
  }
  const estimatedRecurringExpenses =
    includeRecurring && monthlyRecurringBase > 0
      ? roundMoney((monthlyRecurringBase / 30) * params.horizonDays)
      : 0;

  // 4e. Vencimientos fiscales pendientes (Módulo 4.3)
  let pendingTaxObligationsDue = 0;
  for (const tax of params.taxObligations ?? []) {
    if (tax.status !== 'pending' || tax.estimatedAmount <= 0) continue;
    if (tax.dueDate <= horizonEndIso) {
      pendingTaxObligationsDue += tax.estimatedAmount;
      pushOutflow(
        tax.dueDate,
        `Impuesto / carga: ${tax.title}${tax.dueDate < todayIso ? ' (vencido)' : ''}`,
        tax.estimatedAmount
      );
    }
  }
  pendingTaxObligationsDue = roundMoney(pendingTaxObligationsDue);

  // 4f. Nómina / pagos pendientes de personal (estrictamente protegido por RBAC)
  let pendingStaffPayrollDue = 0;
  const payrollHiddenByRole = !params.canViewPayroll;
  if (params.canViewPayroll) {
    for (const sp of params.staffPayments ?? []) {
      if (sp.status !== 'pending' || sp.amount <= 0) continue;
      if (sp.paymentDate <= horizonEndIso) {
        pendingStaffPayrollDue += sp.amount;
        pushOutflow(sp.paymentDate, `Personal pendiente: ${sp.employeeName}`, sp.amount);
      }
    }
    pendingStaffPayrollDue = roundMoney(pendingStaffPayrollDue);
  } else {
    missingDataWarnings.push(
      'Los pagos privados del personal están protegidos por permisos de rol y no se incluyen en tu vista.'
    );
  }

  // 5. Construcción de curva diaria acumulada
  const timeline: CashflowDayPoint[] = [];
  let running = openingLiquidCash;
  let minimumProjectedBalance = openingLiquidCash;
  let minimumBalanceDateIso = todayIso;

  const dailyReceivableInflow =
    estimatedReceivablesCollectible > 0
      ? roundMoney(estimatedReceivablesCollectible / params.horizonDays)
      : 0;
  const dailyRecurringOutflow =
    estimatedRecurringExpenses > 0
      ? roundMoney(estimatedRecurringExpenses / params.horizonDays)
      : 0;

  for (let i = 0; i < params.horizonDays; i++) {
    const dateIso = addDaysIso(todayIso, i);
    const dayItems = outflowsByDate.get(dateIso) ?? [];
    const scheduledExactOutflow = dayItems.reduce((acc, it) => acc + it.amount, 0);
    const scheduledOutflow = roundMoney(scheduledExactOutflow + dailyRecurringOutflow);
    const projectedInflow = roundMoney(dailySalesAverageUsed + dailyReceivableInflow);
    const netDay = roundMoney(projectedInflow - scheduledOutflow);
    running = roundMoney(running + netDay);

    if (running < minimumProjectedBalance) {
      minimumProjectedBalance = running;
      minimumBalanceDateIso = dateIso;
    }

    const details = dayItems.map((it) => it.label);
    if (dailyRecurringOutflow > 0 && i === 0) {
      details.push('Prorrateo diario de gastos operativos');
    }

    const [, mm, dd] = dateIso.split('-');
    timeline.push({
      dayIndex: i + 1,
      dateIso,
      label: `${dd}/${mm}`,
      projectedInflow,
      scheduledOutflow,
      netDay,
      cumulativeBalance: running,
      outflowDetails: details,
    });
  }

  const totalProjectedInflows = roundMoney(
    projectedSalesInflows + estimatedReceivablesCollectible
  );
  const totalScheduledOutflows = roundMoney(
    pendingPurchasesDue +
      scheduledSupplierOrdersTotal +
      pendingExpensesDue +
      estimatedRecurringExpenses +
      pendingTaxObligationsDue +
      pendingStaffPayrollDue
  );
  const projectedEndingBalance = timeline[timeline.length - 1]?.cumulativeBalance ?? openingLiquidCash;

  const stressRiskLevel: CashflowStressLevel =
    minimumProjectedBalance < 0
      ? 'deficit_risk'
      : minimumProjectedBalance < Math.max(25000, totalScheduledOutflows * 0.15)
        ? 'tight'
        : 'healthy';

  return {
    horizonDays: params.horizonDays,
    todayIso,
    openingLiquidCash,
    cashSource,
    dailySalesAverageUsed,
    salesSampleDays,
    projectedSalesInflows,
    receivablesTotal,
    estimatedReceivablesCollectible,
    pendingPurchasesDue,
    scheduledSupplierOrdersTotal,
    pendingExpensesDue,
    estimatedRecurringExpenses,
    pendingTaxObligationsDue,
    pendingStaffPayrollDue,
    payrollHiddenByRole,
    totalProjectedInflows,
    totalScheduledOutflows,
    projectedEndingBalance,
    minimumProjectedBalance,
    minimumBalanceDateIso,
    stressRiskLevel,
    timeline,
    missingDataWarnings,
  };
}

// ============================================================
// 4.2 Punto de Equilibrio y Simulador What-If
// ============================================================

export interface BreakEvenMetrics {
  fixedCostsMonthly: number;
  estimatedVariableCostPct: number;
  contributionMarginPct: number;
  monthlyBreakEvenRevenue: number;
  dailyBreakEvenRevenue: number;
  averageTicket: number;
  estimatedBreakEvenTransactionsPerMonth: number;
  currentMonthRevenue: number;
  progressPct: number;
  gapToBreakEven: number;
  safetyMarginPct: number | null;
}

export interface BreakEvenAnalysisResult extends BreakEvenMetrics {
  openDaysPerMonth: number;
  payrollIncludedMonthly: number;
  operatingExpensesMonthly: number;
  currentMonthIso: string;
  payrollHiddenByRole: boolean;
  warnings: string[];
  simulated: BreakEvenMetrics;
}

export function computeBreakEvenAnalysis(params: {
  products: Product[];
  sales: Sale[];
  expenses: Expense[];
  staffPayments?: StaffPayment[];
  fiscalProfile?: BusinessFiscalProfile | null;
  canViewPayroll: boolean;
  openDaysPerMonth?: number;
  manualFixedCostMonthly?: number | null;
  manualVariableCostPct?: number | null;
  whatIfPriceDeltaPct?: number;
  whatIfFixedCostDeltaPct?: number;
  whatIfUnitCostDeltaPct?: number;
  now?: Date;
}): BreakEvenAnalysisResult {
  const now = params.now ?? new Date();
  const todayIso = getTodayIsoDate(now);
  const currentMonthPrefix = todayIso.slice(0, 7);
  const openDaysPerMonth = Math.max(1, Math.min(31, Math.round(params.openDaysPerMonth ?? 26)));
  const warnings: string[] = [];

  // 1. Gastos operativos del mes en curso (o promedio de últimos 30 días) + estructura fija fiscal
  const monthExpenses = params.expenses
    .filter((e) => e.status !== 'voided' && e.expenseDate.startsWith(currentMonthPrefix))
    .reduce((acc, e) => acc + e.amount, 0);

  const lookback30Iso = addDaysIso(todayIso, -29);
  const last30Expenses = params.expenses
    .filter((e) => e.status !== 'voided' && e.expenseDate >= lookback30Iso && e.expenseDate <= todayIso)
    .reduce((acc, e) => acc + e.amount, 0);

  const operatingExpensesMonthly = roundMoney(
    Math.max(monthExpenses, last30Expenses, params.fiscalProfile?.monthlyRecurringFixedEstimate ?? 0)
  );

  let payrollIncludedMonthly = 0;
  const payrollHiddenByRole = !params.canViewPayroll;
  if (params.canViewPayroll) {
    payrollIncludedMonthly = roundMoney(
      (params.staffPayments ?? [])
        .filter((p) => p.status !== 'voided' && p.paymentDate.startsWith(currentMonthPrefix))
        .reduce((acc, p) => acc + p.amount, 0)
    );
  } else {
    warnings.push(
      'Costos salariales privados excluidos de tu vista por permisos de rol: podés ingresar un costo fijo manual para simular.'
    );
  }

  const derivedFixedCostsMonthly = roundMoney(operatingExpensesMonthly + payrollIncludedMonthly);
  const fixedCostsMonthly =
    params.manualFixedCostMonthly !== undefined &&
    params.manualFixedCostMonthly !== null &&
    Number.isFinite(params.manualFixedCostMonthly) &&
    params.manualFixedCostMonthly >= 0
      ? roundMoney(params.manualFixedCostMonthly)
      : derivedFixedCostsMonthly;

  if (fixedCostsMonthly === 0) {
    warnings.push(
      'No hay gastos fijos mensuales cargados: ingresá un costo fijo estimado o registrá gastos en Caja para calcular un punto de equilibrio realista.'
    );
  }

  // 2. Costo variable promedio (% del precio de venta) desde catálogo activo con costo > 0
  const activeCosted = params.products.filter(
    (p) => p.active && p.salePrice > 0 && p.costPrice > 0
  );
  let derivedVariableCostPct = 62; // referencia prudente de comercio minorista si faltan costos
  if (activeCosted.length > 0) {
    const sumCost = activeCosted.reduce((acc, p) => acc + p.costPrice, 0);
    const sumSale = activeCosted.reduce((acc, p) => acc + p.salePrice, 0);
    if (sumSale > 0) {
      derivedVariableCostPct = Math.min(95, Math.max(5, Math.round((sumCost / sumSale) * 1000) / 10));
    }
  } else {
    warnings.push(
      'Tu catálogo aún no tiene suficientes productos con precio de costo cargado; se usa 62% como costo variable de referencia (ajustable manualmente).'
    );
  }

  const estimatedVariableCostPct =
    params.manualVariableCostPct !== undefined &&
    params.manualVariableCostPct !== null &&
    Number.isFinite(params.manualVariableCostPct)
      ? Math.min(95, Math.max(1, params.manualVariableCostPct))
      : derivedVariableCostPct;

  // 3. Ventas del mes y ticket promedio
  const validSales = params.sales.filter((s) => s.status !== 'voided');
  const monthSales = validSales.filter(
    (s) => s.createdAt && toIsoLocal(s.createdAt).startsWith(currentMonthPrefix)
  );
  const currentMonthRevenue = roundMoney(monthSales.reduce((acc, s) => acc + s.total, 0));

  const recentSalesForTicket = monthSales.length > 0 ? monthSales : validSales.slice(0, 60);
  const averageTicket =
    recentSalesForTicket.length > 0
      ? roundMoney(
          recentSalesForTicket.reduce((acc, s) => acc + s.total, 0) / recentSalesForTicket.length
        )
      : 0;

  const computeCore = (
    fixed: number,
    varCostPct: number,
    priceFactor: number
  ): BreakEvenMetrics => {
    const adjustedVarPct = Math.min(96, Math.max(1, varCostPct / Math.max(0.2, priceFactor)));
    const contributionMarginPct = Math.round((100 - adjustedVarPct) * 10) / 10;
    const ratio = contributionMarginPct / 100;
    const monthlyBreakEvenRevenue = ratio > 0 ? roundMoney(fixed / ratio) : 0;
    const dailyBreakEvenRevenue = roundMoney(monthlyBreakEvenRevenue / openDaysPerMonth);
    const adjTicket = roundMoney(averageTicket * priceFactor);
    const estimatedBreakEvenTransactionsPerMonth =
      adjTicket > 0 && monthlyBreakEvenRevenue > 0
        ? Math.ceil(monthlyBreakEvenRevenue / adjTicket)
        : 0;
    const progressPct =
      monthlyBreakEvenRevenue > 0
        ? Math.min(200, Math.round((currentMonthRevenue / monthlyBreakEvenRevenue) * 1000) / 10)
        : currentMonthRevenue > 0
          ? 100
          : 0;
    const gapToBreakEven = roundMoney(Math.max(0, monthlyBreakEvenRevenue - currentMonthRevenue));
    const safetyMarginPct =
      currentMonthRevenue > 0 && monthlyBreakEvenRevenue > 0
        ? Math.round(((currentMonthRevenue - monthlyBreakEvenRevenue) / currentMonthRevenue) * 1000) / 10
        : null;

    return {
      fixedCostsMonthly: roundMoney(fixed),
      estimatedVariableCostPct: Math.round(adjustedVarPct * 10) / 10,
      contributionMarginPct,
      monthlyBreakEvenRevenue,
      dailyBreakEvenRevenue,
      averageTicket: adjTicket,
      estimatedBreakEvenTransactionsPerMonth,
      currentMonthRevenue,
      progressPct,
      gapToBreakEven,
      safetyMarginPct,
    };
  };

  const base = computeCore(fixedCostsMonthly, estimatedVariableCostPct, 1);

  const priceFactor = 1 + (params.whatIfPriceDeltaPct ?? 0) / 100;
  const simFixed = Math.max(0, fixedCostsMonthly * (1 + (params.whatIfFixedCostDeltaPct ?? 0) / 100));
  const simVarPct = Math.max(
    1,
    estimatedVariableCostPct * (1 + (params.whatIfUnitCostDeltaPct ?? 0) / 100)
  );
  const simulated = computeCore(simFixed, simVarPct, priceFactor);

  return {
    ...base,
    openDaysPerMonth,
    payrollIncludedMonthly,
    operatingExpensesMonthly,
    currentMonthIso: currentMonthPrefix,
    payrollHiddenByRole,
    warnings,
    simulated,
  };
}

// ============================================================
// 4.3 Base de Conocimiento Tributario Argentino + Agenda Orientativa
// ============================================================

export interface ArgentinaTaxGuideItem {
  id: string;
  regimeScope: TaxRegimeType | 'iibb' | 'employer';
  title: string;
  frequency: string;
  typicalDueWindow: string;
  summary: string;
  checklist: string[];
  officialPortalLabel: string;
  officialPortalUrl: string;
  lastReviewedIso: string;
}

export const TAX_DISCLAIMER_NOTICE =
  'Calendario y guía tributaria orientativa para comercios de Argentina. No constituye asesoramiento impositivo profesional, liquidación certificada de tributos ni reemplaza la intervención de un Contador Público matriculado.';

export const ARGENTINA_TAX_REGIME_GUIDES: readonly ArgentinaTaxGuideItem[] = [
  {
    id: 'guide-monotributo',
    regimeScope: 'monotributo',
    title: 'Monotributo (Régimen Simplificado ARCA)',
    frequency: 'Mensual + recategorización semestral (enero y julio)',
    typicalDueWindow: 'Aprox. día 20 de cada mes (o hábil posterior)',
    summary:
      'Cuota fija unificada que integra componente impositivo, aporte previsional (SIPA) y obra social según categoría de ingresos brutos anuales, superficie, energía eléctrica y alquileres devengados.',
    checklist: [
      'Controlar facturación acumulada de los últimos 12 meses móviles antes de cada recategorización (Enero / Julio).',
      'Verificar si corresponde Monotributo Unificado (IIBB integrado según provincia adherida como Córdoba, Buenos Aires o Mendoza).',
      'Evitar exclusión automática por superar topes de facturación o compras/gastos incompatibles.',
    ],
    officialPortalLabel: 'ARCA · Portal Monotributo',
    officialPortalUrl: 'https://monotributo.afip.gob.ar',
    lastReviewedIso: '2026-12-01',
  },
  {
    id: 'guide-ri-iva',
    regimeScope: 'responsable_inscripto',
    title: 'Responsable Inscripto · IVA y Ganancias',
    frequency: 'IVA mensual (F.2002 + Libro IVA Digital) · Ganancias anual + anticipos',
    typicalDueWindow: 'Aprox. días 18 al 22 del mes siguiente (según terminación CUIT)',
    summary:
      'Liquidación mensual por diferencia entre Débito Fiscal (ventas) y Crédito Fiscal (compras con factura A). Requiere llevar Libro IVA Digital, facturación electrónica CAE y resguardo de percepciones/retenciones.',
    checklist: [
      'Cargar todas las compras con factura discriminada para computar el Crédito Fiscal real.',
      'Controlar retenciones y percepciones sufridas en bancos, tarjetas y billeteras virtuales antes del vencimiento.',
      'Reservar mensualmente el saldo neto de IVA estimado en tu flujo de caja para evitar descalces.',
    ],
    officialPortalLabel: 'ARCA · Portal Oficial',
    officialPortalUrl: 'https://www.afip.gob.ar',
    lastReviewedIso: '2026-12-01',
  },
  {
    id: 'guide-iibb',
    regimeScope: 'iibb',
    title: 'Ingresos Brutos (Local / Convenio Multilateral)',
    frequency: 'Mensual (o bimestral según jurisdicción/categoría)',
    typicalDueWindow: 'Aprox. días 13 al 20 del mes siguiente según dígito verificador de CUIT',
    summary:
      'Impuesto provincial sobre facturación neta de IVA (para RI) o cuota fija (Régimen Simplificado). Aplica ARBA en Provincia de Buenos Aires, AGIP en CABA o SIFERE Web en Convenio Multilateral.',
    checklist: [
      'Revisar padrón de alícuotas SIRCREB / SIRTAC por retenciones sobre acreditaciones bancarias o cobros con tarjeta/QR.',
      'Mantener declarado el domicilio fiscal electrónico provincial para evitar multas automáticas por falta de presentación.',
    ],
    officialPortalLabel: 'ARBA / AGIP / COMARB',
    officialPortalUrl: 'https://www.ca.gob.ar',
    lastReviewedIso: '2026-12-01',
  },
  {
    id: 'guide-employer',
    regimeScope: 'employer',
    title: 'Empleador · Cargas Sociales (F.931) y SAC',
    frequency: 'Mensual (F.931) + SAC Junio / Diciembre',
    typicalDueWindow: 'Aprox. días 9 al 11 de cada mes siguiente (según terminación CUIT)',
    summary:
      'Cuando el comercio tiene personal registrado, corresponde presentar el Formulario 931 (Libro de Sueldos Digital / Declaración en Línea), abonar ART vigente, seguro de vida obligatorio y aportes sindicales según CCT.',
    checklist: [
      'Previsionar mensualmente 1/12 de cada remuneración para cubrir el Aguinaldo (SAC) en Junio y Diciembre.',
      'Cruzar las liquidaciones orientativas del módulo Personal con tu contador antes de generar el VEP F.931.',
    ],
    officialPortalLabel: 'ARCA · Declaración en Línea / LSD',
    officialPortalUrl: 'https://www.afip.gob.ar/declaracionenlinea/',
    lastReviewedIso: '2026-12-01',
  },
];

function computeDueDateForMonth(year: number, monthIndex0: number, baseDay: number, cuitDigit = 0): string {
  const offset = cuitDigit >= 7 ? 2 : cuitDigit >= 4 ? 1 : 0;
  const maxDaysInMonth = new Date(year, monthIndex0 + 1, 0).getDate();
  const targetDay = Math.min(maxDaysInMonth, Math.max(1, baseDay + offset));
  const mm = String(monthIndex0 + 1).padStart(2, '0');
  const dd = String(targetDay).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

function getJurisdictionPortalUrl(jurisdiction: ArgentinaJurisdiction, condition: IibbConditionType): string {
  if (condition === 'convenio_multilateral' || jurisdiction === 'convenio_multilateral') {
    return 'https://www.ca.gob.ar';
  }
  switch (jurisdiction) {
    case 'buenos_aires_arba':
      return 'https://www.arba.gov.ar';
    case 'caba_agip':
      return 'https://www.agip.gob.ar';
    case 'cordoba':
      return 'https://www.rentascordoba.gob.ar';
    case 'santa_fe':
      return 'https://www.santafe.gov.ar/api';
    case 'mendoza':
      return 'https://www.atm.mendoza.gov.ar';
    default:
      return 'https://www.afip.gob.ar';
  }
}

export interface TaxObligationSeedDraft {
  id: string;
  title: string;
  category: TaxObligationCategory;
  periodLabel: string;
  dueDate: string;
  estimatedAmount: number;
  status: 'pending';
  officialPortalUrl: string;
  notes: string;
}

export function generateArgentineTaxObligationsSchedule(params: {
  profile: Pick<
    BusinessFiscalProfile,
    'taxRegime' | 'monotributoCategory' | 'jurisdiction' | 'iibbCondition' | 'hasEmployees' | 'cuitLastDigit'
  >;
  baseDate?: Date;
  monthsAhead?: number;
  existingObligations?: TaxObligationRecord[];
}): TaxObligationSeedDraft[] {
  const baseDate = params.baseDate ?? new Date();
  const monthsAhead = Math.max(1, Math.min(6, params.monthsAhead ?? 3));
  const existingIds = new Set((params.existingObligations ?? []).map((o) => o.id));
  const cuitDigit = params.profile.cuitLastDigit ?? 0;
  const drafts: TaxObligationSeedDraft[] = [];

  for (let offset = 0; offset < monthsAhead; offset++) {
    const dt = new Date(baseDate.getFullYear(), baseDate.getMonth() + offset, 1);
    const y = dt.getFullYear();
    const m0 = dt.getMonth();
    const periodLabel = `${y}-${String(m0 + 1).padStart(2, '0')}`;

    const pushIfMissing = (item: TaxObligationSeedDraft) => {
      if (!existingIds.has(item.id)) {
        drafts.push(item);
      }
    };

    if (params.profile.taxRegime === 'monotributo') {
      pushIfMissing({
        id: `tax_monotributo_${y}_${String(m0 + 1).padStart(2, '0')}`,
        title: `Cuota Monotributo${params.profile.monotributoCategory ? ` Cat. ${params.profile.monotributoCategory}` : ''}`,
        category: 'monotributo',
        periodLabel,
        dueDate: computeDueDateForMonth(y, m0, 20, 0),
        estimatedAmount: 0,
        status: 'pending',
        officialPortalUrl: 'https://monotributo.afip.gob.ar',
        notes: 'Confirmar importe vigente en credencial de pago / CCMA antes de abonar.',
      });
    } else if (params.profile.taxRegime === 'responsable_inscripto') {
      pushIfMissing({
        id: `tax_iva_${y}_${String(m0 + 1).padStart(2, '0')}`,
        title: 'IVA Mensual (F.2002 / Libro IVA Digital)',
        category: 'iva',
        periodLabel,
        dueDate: computeDueDateForMonth(y, m0, 18, cuitDigit),
        estimatedAmount: 0,
        status: 'pending',
        officialPortalUrl: 'https://www.afip.gob.ar',
        notes: 'Vencimiento estimado según terminación CUIT. Validar saldo con tu contador.',
      });
      pushIfMissing({
        id: `tax_autonomos_${y}_${String(m0 + 1).padStart(2, '0')}`,
        title: 'Aporte Mensual Autónomos ARCA',
        category: 'autonomos',
        periodLabel,
        dueDate: computeDueDateForMonth(y, m0, 5, cuitDigit),
        estimatedAmount: 0,
        status: 'pending',
        officialPortalUrl: 'https://www.afip.gob.ar',
        notes: 'Aporte previsional del titular / socio gerente.',
      });
    }

    if (params.profile.iibbCondition !== 'exento') {
      const iibbBaseDay = params.profile.iibbCondition === 'convenio_multilateral' ? 15 : 18;
      pushIfMissing({
        id: `tax_iibb_${y}_${String(m0 + 1).padStart(2, '0')}`,
        title:
          params.profile.iibbCondition === 'convenio_multilateral'
            ? 'Ingresos Brutos · Convenio Multilateral (SIFERE)'
            : 'Ingresos Brutos (IIBB Provincial / Local)',
        category: 'iibb',
        periodLabel,
        dueDate: computeDueDateForMonth(y, m0, iibbBaseDay, cuitDigit),
        estimatedAmount: 0,
        status: 'pending',
        officialPortalUrl: getJurisdictionPortalUrl(
          params.profile.jurisdiction,
          params.profile.iibbCondition
        ),
        notes: 'Verificar retenciones/percepciones SIRCREB/SIRTAC antes de emitir VEP.',
      });
    }

    if (params.profile.hasEmployees) {
      pushIfMissing({
        id: `tax_f931_${y}_${String(m0 + 1).padStart(2, '0')}`,
        title: 'Cargas Sociales Empleador (F.931 + ART)',
        category: 'cargas_sociales_f931',
        periodLabel,
        dueDate: computeDueDateForMonth(y, m0, 9, cuitDigit),
        estimatedAmount: 0,
        status: 'pending',
        officialPortalUrl: 'https://www.afip.gob.ar/declaracionenlinea/',
        notes: 'Presentación mensual ARCA para empleados en relación de dependencia.',
      });
    }
  }

  return drafts.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
