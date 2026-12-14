import type {
  AttendanceRecord,
  Business,
  BusinessFiscalProfile,
  CashSession,
  Client,
  CompetitorPriceEntry,
  Employee,
  Expense,
  MarketCompetitor,
  Product,
  Purchase,
  Sale,
  SaleItem,
  StaffPayment,
  StaffRequest,
  StaffTask,
  SupplierSchedule,
  TaxObligationRecord,
} from './types';
import type { NavTabId } from './stage8Navigation';
import { getTodayIsoDate } from './stage2Validation';
import { computeFinancialPeriodComparison, computeLiquidityAndDebtIndicators } from './stage6Analytics';
import { computeBreakEvenAnalysis, computeCashflowProjection } from './financialIntelligence';
import { computeDemandPredictions } from './commercialPredictions';
import { computeMarketPriceComparison } from './marketPriceComparator';
import { resolveEffectiveTaskStatus } from './stage9Staff';
import { formatMoney, getStockStatus, roundMoney } from './validation';

export type BusinessHealthDimensionId =
  | 'financiera'
  | 'comercial'
  | 'inventario'
  | 'caja'
  | 'cumplimiento'
  | 'personal';

export type BusinessHealthStatus =
  | 'excelente'
  | 'saludable'
  | 'atencion'
  | 'riesgo'
  | 'sin_datos';

export interface BusinessHealthDimension {
  id: BusinessHealthDimensionId;
  label: string;
  weightPct: number;
  score: number | null;
  status: BusinessHealthStatus;
  headline: string;
  facts: string[];
  targetTab: NavTabId;
}

export interface BusinessHealthEvolutionRow {
  label: string;
  currentValue: string;
  previousValue: string;
  deltaText: string;
}

export interface BusinessHealthActionRecommendation {
  id: string;
  title: string;
  detail: string;
  priority: 'high' | 'medium' | 'low';
  targetTab: NavTabId;
  actionLabel: string;
}

export interface BusinessHealthReport {
  generatedAtIso: string;
  globalScore: number | null;
  globalLevel: BusinessHealthStatus;
  loadedDimensionsCount: number;
  totalDimensionsCount: 6;
  missingDimensionsNote: string;
  dimensions: BusinessHealthDimension[];
  aspectosPositivos: string[];
  problemasDetectados: string[];
  riesgos: string[];
  oportunidades: string[];
  comparacionEvolutiva: BusinessHealthEvolutionRow[];
  recomendacionesAccionables: BusinessHealthActionRecommendation[];
}

export const HEALTH_STATUS_LABELS: Record<BusinessHealthStatus, string> = {
  excelente: 'Excelente',
  saludable: 'Saludable',
  atencion: 'Requiere atención',
  riesgo: 'Riesgo alto',
  sin_datos: 'Sin datos cargados',
};

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function classifyHealthStatus(score: number | null): BusinessHealthStatus {
  if (score === null) return 'sin_datos';
  if (score >= 82) return 'excelente';
  if (score >= 65) return 'saludable';
  if (score >= 45) return 'atencion';
  return 'riesgo';
}

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function toIsoLocal(date: Date): string {
  const yy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function computeBusinessHealthReport(params: {
  business: Pick<Business, 'id' | 'name' | 'currency' | 'lowStockThreshold'>;
  products: Product[];
  sales: Sale[];
  salesWithItems?: Array<{ sale: Sale; items: SaleItem[] }>;
  expenses: Expense[];
  purchases: Purchase[];
  clients: Client[];
  cashSessions: CashSession[];
  supplierSchedules?: SupplierSchedule[];
  taxObligations?: TaxObligationRecord[];
  fiscalProfile?: BusinessFiscalProfile | null;
  employees?: Employee[];
  attendanceRecords?: AttendanceRecord[];
  staffTasks?: StaffTask[];
  staffRequests?: StaffRequest[];
  staffPayments?: StaffPayment[];
  competitors?: MarketCompetitor[];
  competitorPrices?: CompetitorPriceEntry[];
  canViewPayroll?: boolean;
  pendingOfflineCount?: number;
  now?: Date;
}): BusinessHealthReport {
  const now = params.now ?? new Date();
  const todayIso = getTodayIsoDate(now);
  const currency = params.business.currency;
  const canViewPayroll = Boolean(params.canViewPayroll);
  const pendingOfflineCount = Math.max(0, params.pendingOfflineCount ?? 0);

  const validSales = params.sales.filter((s) => s.status !== 'voided');
  const activeProducts = params.products.filter((p) => p.active);
  const activeEmployees = (params.employees ?? []).filter((e) => e.status !== 'inactive');

  const liquidity = computeLiquidityAndDebtIndicators({
    clients: params.clients,
    expenses: params.expenses,
    purchases: params.purchases,
    products: params.products,
  });

  const cashflow15d = computeCashflowProjection({
    horizonDays: 15,
    sales: params.sales,
    cashSessions: params.cashSessions,
    purchases: params.purchases,
    expenses: params.expenses,
    supplierSchedules: params.supplierSchedules ?? [],
    clients: params.clients,
    taxObligations: params.taxObligations ?? [],
    staffPayments: canViewPayroll ? params.staffPayments : [],
    fiscalProfile: params.fiscalProfile ?? null,
    canViewPayroll,
    now,
  });

  const breakEven = computeBreakEvenAnalysis({
    products: params.products,
    sales: params.sales,
    expenses: params.expenses,
    staffPayments: canViewPayroll ? params.staffPayments : [],
    fiscalProfile: params.fiscalProfile ?? null,
    canViewPayroll,
    now,
  });

  const predictions = computeDemandPredictions({
    products: params.products,
    sales: params.sales,
    salesWithItems: params.salesWithItems,
    clients: params.clients,
    schedules: params.supplierSchedules ?? [],
    now,
  });

  const marketComparison = computeMarketPriceComparison({
    products: params.products,
    competitors: params.competitors ?? [],
    priceEntries: params.competitorPrices ?? [],
  });

  const periodComparison = computeFinancialPeriodComparison({
    sales: params.sales,
    expenses: params.expenses,
    salesWithItems: params.salesWithItems,
    windowDays: 30,
    now,
  });

  // ============================================================
  // 1. Dimensión Financiera (25%)
  // ============================================================
  const hasFinancialData =
    validSales.length > 0 ||
    params.cashSessions.length > 0 ||
    params.expenses.some((e) => e.status !== 'voided') ||
    params.purchases.some((p) => p.status !== 'voided');

  let finScore: number | null = null;
  const finFacts: string[] = [];
  let finHeadline = 'Aún no hay movimientos financieros ni ventas cargadas.';

  if (hasFinancialData) {
    let rawFin = 78;
    if (cashflow15d.stressRiskLevel === 'deficit_risk') {
      rawFin -= 34;
    } else if (cashflow15d.stressRiskLevel === 'tight') {
      rawFin -= 14;
    } else {
      rawFin += 8;
    }

    if (breakEven.monthlyBreakEvenRevenue > 0) {
      if (breakEven.progressPct >= 100) rawFin += 10;
      else if (breakEven.progressPct < 55) rawFin -= 14;
    }

    if (liquidity.netReceivableMinusPayable < 0) {
      rawFin -= 10;
    } else if (liquidity.netReceivableMinusPayable > 0) {
      rawFin += 4;
    }

    finScore = clampScore(rawFin);
    finHeadline =
      cashflow15d.stressRiskLevel === 'deficit_risk'
        ? `Proyección de caja a 15 días en riesgo de déficit (${formatMoney(cashflow15d.minimumProjectedBalance, currency)}).`
        : cashflow15d.stressRiskLevel === 'tight'
          ? `Caja proyectada ajustada en los próximos 15 días (mínimo ${formatMoney(cashflow15d.minimumProjectedBalance, currency)}).`
          : `Liquidez proyectada positiva a 15 días (${formatMoney(cashflow15d.projectedEndingBalance, currency)}).`;

    finFacts.push(
      `Saldo líquido base: ${formatMoney(cashflow15d.openingLiquidCash, currency)} · Egresos 15d: ${formatMoney(cashflow15d.totalScheduledOutflows, currency)}.`
    );
    if (breakEven.monthlyBreakEvenRevenue > 0) {
      finFacts.push(
        `Equilibrio mensual: ${breakEven.progressPct.toFixed(0)}% alcanzado (${formatMoney(breakEven.currentMonthRevenue, currency)} / ${formatMoney(breakEven.monthlyBreakEvenRevenue, currency)}).`
      );
    }
    finFacts.push(
      `Por cobrar: ${formatMoney(liquidity.accountsReceivableTotal, currency)} · Por pagar: ${formatMoney(liquidity.totalAccountsPayable, currency)}.`
    );
  }

  // ============================================================
  // 2. Dimensión Comercial (20%)
  // ============================================================
  const startRecent14Iso = addDaysIso(todayIso, -13);
  const startPrev14Iso = addDaysIso(todayIso, -27);
  let revRecent14 = 0;
  let revPrev14 = 0;
  let countRecent14 = 0;
  let countPrev14 = 0;
  const recentBuyers = new Set<string>();

  for (const s of validSales) {
    if (!s.createdAt) continue;
    const dIso = toIsoLocal(s.createdAt);
    if (dIso >= startRecent14Iso && dIso <= todayIso) {
      revRecent14 += s.total;
      countRecent14 += 1;
      if (s.clientId) recentBuyers.add(s.clientId);
    } else if (dIso >= startPrev14Iso && dIso < startRecent14Iso) {
      revPrev14 += s.total;
      countPrev14 += 1;
    }
  }
  revRecent14 = roundMoney(revRecent14);
  revPrev14 = roundMoney(revPrev14);

  const salesDeltaPct14d =
    revPrev14 > 0 ? Math.round(((revRecent14 - revPrev14) / revPrev14) * 1000) / 10 : null;

  let comScore: number | null = null;
  const comFacts: string[] = [];
  let comHeadline = 'Sin ventas válidas registradas para medir tracción comercial.';

  if (validSales.length > 0) {
    let rawCom = 72;
    if (countRecent14 === 0) {
      rawCom -= 35;
    } else {
      rawCom += 6;
    }
    if (salesDeltaPct14d !== null) {
      if (salesDeltaPct14d >= 10) rawCom += 14;
      else if (salesDeltaPct14d >= 0) rawCom += 6;
      else if (salesDeltaPct14d <= -20) rawCom -= 20;
      else rawCom -= 10;
    }
    if (marketComparison.aboveMarketCount > 0) {
      rawCom -= Math.min(12, marketComparison.aboveMarketCount * 4);
    }

    comScore = clampScore(rawCom);
    const avgTicket14 = countRecent14 > 0 ? roundMoney(revRecent14 / countRecent14) : 0;
    comHeadline =
      salesDeltaPct14d === null
        ? `${countRecent14} venta(s) en los últimos 14 días (${formatMoney(revRecent14, currency)}).`
        : salesDeltaPct14d >= 0
          ? `Facturación 14d creció +${salesDeltaPct14d}% frente a la quincena anterior.`
          : `Facturación 14d cayó ${salesDeltaPct14d}% frente a la quincena anterior.`;

    comFacts.push(
      `Últimos 14 días: ${formatMoney(revRecent14, currency)} (${countRecent14} ops · Ticket prom. ${formatMoney(avgTicket14, currency)}).`
    );
    if (revPrev14 > 0) {
      comFacts.push(`14 días previos: ${formatMoney(revPrev14, currency)} (${countPrev14} ops).`);
    }
    if (recentBuyers.size > 0) {
      comFacts.push(`Clientes identificados activos (14d): ${recentBuyers.size}.`);
    }
  }

  // ============================================================
  // 3. Dimensión Inventario (20%)
  // ============================================================
  const outProducts = activeProducts.filter(
    (p) => getStockStatus(p.stock, p.minStock, params.business.lowStockThreshold) === 'out'
  );
  const lowProducts = activeProducts.filter(
    (p) => getStockStatus(p.stock, p.minStock, params.business.lowStockThreshold) === 'low'
  );
  const negativeMarginProducts = activeProducts.filter(
    (p) => p.salePrice > 0 && p.costPrice >= p.salePrice
  );
  const next14Iso = addDaysIso(todayIso, 14);
  const expiringSoonProducts = activeProducts.filter(
    (p) => p.expirationDate && p.expirationDate <= next14Iso
  );

  let invScore: number | null = null;
  const invFacts: string[] = [];
  let invHeadline = 'No hay productos activos en catálogo para evaluar inventario.';

  if (activeProducts.length > 0) {
    const outRatio = outProducts.length / activeProducts.length;
    const lowRatio = lowProducts.length / activeProducts.length;
    let rawInv = 92;
    rawInv -= outRatio * 55;
    rawInv -= lowRatio * 25;
    rawInv -= Math.min(20, negativeMarginProducts.length * 7);
    rawInv -= Math.min(18, expiringSoonProducts.length * 6);
    invScore = clampScore(rawInv);

    invHeadline =
      outProducts.length > 0 || negativeMarginProducts.length > 0
        ? `${outProducts.length} sin stock, ${lowProducts.length} en mínimo y ${negativeMarginProducts.length} con margen crítico.`
        : lowProducts.length > 0
          ? `${lowProducts.length} producto(s) requieren reposición próxima.`
          : 'Catálogo abastecido y con márgenes positivos.';

    invFacts.push(`Productos activos: ${activeProducts.length} · Sin stock: ${outProducts.length} · Stock bajo: ${lowProducts.length}.`);
    invFacts.push(
      negativeMarginProducts.length > 0
        ? `Productos bajo costo o margen nulo: ${negativeMarginProducts.length}.`
        : 'Todos los artículos activos venden por encima de su costo.'
    );
    if (expiringSoonProducts.length > 0) {
      invFacts.push(`Próximos a vencer (<=14 días): ${expiringSoonProducts.length} producto(s).`);
    }
  }

  // ============================================================
  // 4. Dimensión Caja (15%)
  // ============================================================
  let cajaScore: number | null = null;
  const cajaFacts: string[] = [];
  let cajaHeadline = 'Aún no registraste aperturas ni cierres de caja diaria.';
  const openCash = params.cashSessions.find((s) => s.status === 'open') ?? null;
  const closedCash = params.cashSessions.filter((s) => s.status === 'closed');
  const discrepantClosings = closedCash.filter(
    (s) =>
      typeof s.closingAmount === 'number' &&
      typeof s.expectedAmount === 'number' &&
      Math.abs(s.closingAmount - s.expectedAmount) >= 100
  );

  if (params.cashSessions.length > 0) {
    let rawCaja = 84;
    if (!openCash && validSales.some((s) => s.createdAt && toIsoLocal(s.createdAt) === todayIso)) {
      rawCaja -= 14;
    }
    rawCaja -= Math.min(35, discrepantClosings.length * 14);
    if (openCash) rawCaja += 8;
    cajaScore = clampScore(rawCaja);

    cajaHeadline =
      discrepantClosings.length > 0
        ? `${discrepantClosings.length} cierre(s) de caja con diferencia >= $100.`
        : openCash
          ? 'Caja diaria abierta y arqueos históricos consistentes.'
          : 'Arqueos históricos consistentes (caja actualmente cerrada).';

    cajaFacts.push(
      openCash
        ? `Caja abierta actual (fondo ${formatMoney(openCash.openingAmount, currency)}).`
        : 'Sin turno de caja abierto en este momento.'
    );
    cajaFacts.push(
      `Cierres revisados: ${closedCash.length} · Con desvío >= $100: ${discrepantClosings.length}.`
    );
  }

  // ============================================================
  // 5. Dimensión Cumplimiento y Contingencia (10%)
  // ============================================================
  const overdueTaxes = (params.taxObligations ?? []).filter(
    (t) => t.status === 'pending' && t.dueDate < todayIso
  );
  const upcoming7Taxes = (params.taxObligations ?? []).filter(
    (t) => t.status === 'pending' && t.dueDate >= todayIso && t.dueDate <= addDaysIso(todayIso, 7)
  );
  const overdueExpenses = params.expenses.filter(
    (e) => e.status === 'pending' && e.dueDate && e.dueDate < todayIso
  );
  const overduePurchases = params.purchases.filter(
    (p) => p.status !== 'voided' && p.paymentStatus === 'pending' && p.dueDate && p.dueDate < todayIso
  );

  const hasComplianceData =
    (params.taxObligations?.length ?? 0) > 0 ||
    params.expenses.length > 0 ||
    params.purchases.length > 0 ||
    Boolean(params.fiscalProfile) ||
    pendingOfflineCount > 0;

  let compScore: number | null = null;
  const compFacts: string[] = [];
  let compHeadline = 'Sin obligaciones fiscales, gastos ni compras cargadas todavía.';

  if (hasComplianceData) {
    let rawComp = 94;
    rawComp -= Math.min(40, overdueTaxes.length * 18);
    rawComp -= Math.min(25, overdueExpenses.length * 12);
    rawComp -= Math.min(25, overduePurchases.length * 12);
    rawComp -= Math.min(18, pendingOfflineCount * 6);
    if (upcoming7Taxes.length > 0) rawComp -= 6;
    if (!params.fiscalProfile) rawComp -= 8;
    compScore = clampScore(rawComp);

    const overdueTotalCount = overdueTaxes.length + overdueExpenses.length + overduePurchases.length;
    compHeadline =
      overdueTotalCount > 0
        ? `${overdueTotalCount} vencimiento(s) atrasados entre impuestos, gastos o proveedores.`
        : pendingOfflineCount > 0
          ? `${pendingOfflineCount} operación(es) offline pendientes de sincronizar.`
          : 'Vencimientos fiscales y pagos operativos al día.';

    compFacts.push(
      `Impuestos vencidos: ${overdueTaxes.length} · Próximos 7 días: ${upcoming7Taxes.length}.`
    );
    compFacts.push(
      `Gastos vencidos: ${overdueExpenses.length} · Compras vencidas: ${overduePurchases.length}.`
    );
    if (pendingOfflineCount > 0) {
      compFacts.push(`Cola offline pendiente de sincronización: ${pendingOfflineCount}.`);
    }
  }

  // ============================================================
  // 6. Dimensión Personal (10% - 100% libre de nómina si !canViewPayroll)
  // ============================================================
  const pendingStaffRequests = (params.staffRequests ?? []).filter((r) => r.status === 'pending');
  const effectiveOverdueTasks = (params.staffTasks ?? []).filter(
    (t) => resolveEffectiveTaskStatus(t, todayIso) === 'overdue'
  );
  const openAttendanceCount = (params.attendanceRecords ?? []).filter(
    (a) => a.status === 'open'
  ).length;
  const onLeaveCount = activeEmployees.filter((e) => e.status === 'on_leave').length;

  let staffScore: number | null = null;
  const staffFacts: string[] = [];
  let staffHeadline = 'No hay empleados cargados en el módulo Personal.';

  if (activeEmployees.length > 0) {
    let rawStaff = 90;
    rawStaff -= Math.min(30, effectiveOverdueTasks.length * 10);
    rawStaff -= Math.min(20, pendingStaffRequests.length * 6);
    if (onLeaveCount > activeEmployees.length * 0.4) rawStaff -= 10;
    staffScore = clampScore(rawStaff);

    staffHeadline =
      effectiveOverdueTasks.length > 0 || pendingStaffRequests.length > 0
        ? `${effectiveOverdueTasks.length} tarea(s) vencidas y ${pendingStaffRequests.length} solicitud(es) por resolver.`
        : `Equipo activo (${activeEmployees.length}) sin atrasos críticos de tareas.`;

    staffFacts.push(
      `Equipo operativo: ${activeEmployees.length} (${onLeaveCount} con licencia · ${openAttendanceCount} fichada(s) abiertas).`
    );
    staffFacts.push(
      `Tareas vencidas: ${effectiveOverdueTasks.length} · Solicitudes pendientes: ${pendingStaffRequests.length}.`
    );
  }

  const dimensions: BusinessHealthDimension[] = [
    {
      id: 'financiera',
      label: 'Financiera y Liquidez',
      weightPct: 25,
      score: finScore,
      status: classifyHealthStatus(finScore),
      headline: finHeadline,
      facts: finFacts,
      targetTab: 'finances',
    },
    {
      id: 'comercial',
      label: 'Comercial y Demanda',
      weightPct: 20,
      score: comScore,
      status: classifyHealthStatus(comScore),
      headline: comHeadline,
      facts: comFacts,
      targetTab: 'intelligence',
    },
    {
      id: 'inventario',
      label: 'Inventario y Márgenes',
      weightPct: 20,
      score: invScore,
      status: classifyHealthStatus(invScore),
      headline: invHeadline,
      facts: invFacts,
      targetTab: 'products',
    },
    {
      id: 'caja',
      label: 'Caja y Arqueos',
      weightPct: 15,
      score: cajaScore,
      status: classifyHealthStatus(cajaScore),
      headline: cajaHeadline,
      facts: cajaFacts,
      targetTab: 'cash',
    },
    {
      id: 'cumplimiento',
      label: 'Cumplimiento y Sync',
      weightPct: 10,
      score: compScore,
      status: classifyHealthStatus(compScore),
      headline: compHeadline,
      facts: compFacts,
      targetTab: 'finances',
    },
    {
      id: 'personal',
      label: 'Personal y Operación',
      weightPct: 10,
      score: staffScore,
      status: classifyHealthStatus(staffScore),
      headline: staffHeadline,
      facts: staffFacts,
      targetTab: 'staff',
    },
  ];

  const loadedDims = dimensions.filter((d) => d.score !== null);
  const loadedWeightSum = loadedDims.reduce((acc, d) => acc + d.weightPct, 0);
  const globalScore =
    loadedWeightSum > 0
      ? clampScore(
          loadedDims.reduce((acc, d) => acc + (d.score as number) * d.weightPct, 0) /
            loadedWeightSum
        )
      : null;

  const missingDims = dimensions.filter((d) => d.score === null);
  const missingDimensionsNote =
    missingDims.length === 0
      ? 'Puntaje orientativo calculado con las 6 áreas operativas del comercio.'
      : `Puntaje orientativo calculado sobre ${loadedDims.length} de 6 áreas con datos (${missingDims.map((m) => m.label).join(', ')} aún sin registros; los módulos vacíos no inflan ni penalizan el índice).`;

  // ============================================================
  // 6 listas diagnósticas requeridas
  // ============================================================
  const aspectosPositivos: string[] = [];
  const problemasDetectados: string[] = [];
  const riesgos: string[] = [];
  const oportunidades: string[] = [];
  const recomendacionesAccionables: BusinessHealthActionRecommendation[] = [];

  if (hasFinancialData && cashflow15d.stressRiskLevel === 'healthy') {
    aspectosPositivos.push(
      `Proyección de caja a 15 días saludable (saldo estimado ${formatMoney(cashflow15d.projectedEndingBalance, currency)}).`
    );
  }
  if (breakEven.monthlyBreakEvenRevenue > 0 && breakEven.progressPct >= 100) {
    aspectosPositivos.push(
      `Ya superaste el punto de equilibrio mensual (${breakEven.progressPct.toFixed(0)}%).`
    );
  }
  if (salesDeltaPct14d !== null && salesDeltaPct14d > 0) {
    aspectosPositivos.push(
      `Crecimiento comercial de +${salesDeltaPct14d}% en los últimos 14 días frente a la quincena previa.`
    );
  }
  if (activeProducts.length > 0 && outProducts.length === 0 && negativeMarginProducts.length === 0) {
    aspectosPositivos.push('Catálogo sin productos agotados ni precios por debajo del costo.');
  }
  if (closedCash.length > 0 && discrepantClosings.length === 0) {
    aspectosPositivos.push('Cierres de caja consistentes sin desvíos significativos.');
  }
  if (aspectosPositivos.length === 0) {
    aspectosPositivos.push(
      'Tu comercio ya cuenta con la base operativa conectada; a medida que registres movimientos, destacaremos tus fortalezas.'
    );
  }

  if (outProducts.length > 0) {
    problemasDetectados.push(
      `${outProducts.length} producto(s) activo(s) con stock agotado (${outProducts.slice(0, 3).map((p) => p.name).join(', ')}).`
    );
    recomendacionesAccionables.push({
      id: 'rec-stock-out',
      title: 'Reponer mercadería agotada',
      detail: `Tenés ${outProducts.length} artículo(s) sin stock. Cargalos en Plan Compras para evitar ventas perdidas.`,
      priority: 'high',
      targetTab: 'purchasing',
      actionLabel: 'Ir a Plan Compras',
    });
  }
  if (negativeMarginProducts.length > 0) {
    problemasDetectados.push(
      `${negativeMarginProducts.length} producto(s) tienen precio de venta igual o menor al costo.`
    );
    recomendacionesAccionables.push({
      id: 'rec-neg-margin',
      title: 'Corregir precios bajo costo',
      detail: `Revisá inmediatamente los precios de ${negativeMarginProducts.slice(0, 2).map((p) => p.name).join(', ')} en Productos.`,
      priority: 'high',
      targetTab: 'products',
      actionLabel: 'Revisar Productos',
    });
  }
  if (discrepantClosings.length > 0) {
    problemasDetectados.push(
      `Se detectaron ${discrepantClosings.length} cierre(s) de caja con diferencias >= $100 respecto del esperado.`
    );
  }
  if (overdueTaxes.length > 0 || overdueExpenses.length > 0 || overduePurchases.length > 0) {
    problemasDetectados.push(
      `Hay vencimientos atrasados: ${overdueTaxes.length} fiscal(es), ${overdueExpenses.length} gasto(s) y ${overduePurchases.length} compra(s).`
    );
    recomendacionesAccionables.push({
      id: 'rec-overdue-compliance',
      title: 'Regularizar vencimientos atrasados',
      detail: 'Revisá tu calendario impositivo y compromisos pendientes para evitar recargos o cortes con proveedores.',
      priority: 'high',
      targetTab: 'finances',
      actionLabel: 'Abrir Finanzas y Fisco',
    });
  }
  if (effectiveOverdueTasks.length > 0) {
    problemasDetectados.push(`${effectiveOverdueTasks.length} tarea(s) de personal figuran vencidas.`);
  }
  if (pendingOfflineCount > 0) {
    problemasDetectados.push(
      `${pendingOfflineCount} operación(es) en modo contingencia esperan sincronización al servidor.`
    );
  }
  if (problemasDetectados.length === 0) {
    problemasDetectados.push('No se detectan problemas operativos urgentes con los datos cargados hoy.');
  }

  if (hasFinancialData && cashflow15d.stressRiskLevel === 'deficit_risk') {
    riesgos.push(
      `Riesgo de faltante de caja hacia el ${cashflow15d.minimumBalanceDateIso} (mínimo proyectado ${formatMoney(cashflow15d.minimumProjectedBalance, currency)}).`
    );
    recomendacionesAccionables.push({
      id: 'rec-cashflow-risk',
      title: 'Cubrir brecha de flujo de caja (15 días)',
      detail: 'Priorizá cobros de cuenta corriente y reprogramá compras no urgentes desde Finanzas.',
      priority: 'high',
      targetTab: 'finances',
      actionLabel: 'Simular Flujo de Caja',
    });
  }
  if (predictions.urgentRestockCount > 0) {
    riesgos.push(
      `${predictions.urgentRestockCount} producto(s) podrían quedar sin stock antes de 7 días al ritmo de venta actual.`
    );
  }
  if (expiringSoonProducts.length > 0) {
    riesgos.push(`${expiringSoonProducts.length} producto(s) vencen dentro de los próximos 14 días.`);
  }
  if (liquidity.accountsReceivableTotal > 0) {
    riesgos.push(
      `Tenés ${formatMoney(liquidity.accountsReceivableTotal, currency)} pendientes en cuenta corriente de clientes.`
    );
  }
  if (riesgos.length === 0) {
    riesgos.push('Sin riesgos críticos inmediatos detectados sobre caja, stock o vencimientos.');
  }

  if (liquidity.accountsReceivableTotal > 0) {
    oportunidades.push(
      `Recuperar cuentas por cobrar (${formatMoney(liquidity.accountsReceivableTotal, currency)}) inyectaría liquidez inmediata sin endeudamiento.`
    );
    recomendacionesAccionables.push({
      id: 'rec-collect-receivables',
      title: 'Enviar recordatorios de cobro por WhatsApp',
      detail: 'Usá Comunicaciones para recordar saldos pendientes a tus clientes con cuenta corriente.',
      priority: 'medium',
      targetTab: 'communications',
      actionLabel: 'Abrir Comunicaciones',
    });
  }
  if (marketComparison.belowMarketCount > 0) {
    oportunidades.push(
      `${marketComparison.belowMarketCount} producto(s) están por debajo del promedio de tus competidores: hay margen para recomponer rentabilidad.`
    );
    recomendacionesAccionables.push({
      id: 'rec-market-adjust',
      title: 'Evaluar ajuste en productos por debajo del mercado',
      detail: 'Compará tus márgenes en Inteligencia Comercial → Comparador de mercado.',
      priority: 'medium',
      targetTab: 'intelligence',
      actionLabel: 'Ver Comparador',
    });
  }
  if (predictions.slowMovingCount > 0) {
    oportunidades.push(
      `Activar promociones para ${predictions.slowMovingCount} producto(s) de baja rotación y liberar capital inmovilizado.`
    );
  }
  if (predictions.strongestWeekday) {
    oportunidades.push(
      `Aprovechar tu día más fuerte (${predictions.strongestWeekday.weekdayLabel}) para reforzar stock y turnos.`
    );
  }
  if (oportunidades.length === 0) {
    oportunidades.push(
      'Cargá precios de referencia en el Comparador de mercado o registrá ventas con ítems para detectar oportunidades de margen.'
    );
  }

  if (recomendacionesAccionables.length === 0) {
    recomendacionesAccionables.push({
      id: 'rec-maintain',
      title: 'Mantener monitoreo semanal en Copiloto Luxy',
      detail: 'Consultá tus métricas y mantené actualizados el perfil fiscal y la agenda de compras.',
      priority: 'low',
      targetTab: 'copilot',
      actionLabel: 'Consultar a Luxy',
    });
  }

  const comparacionEvolutiva: BusinessHealthEvolutionRow[] = [
    {
      label: 'Ventas 14 días vs 14 días previos',
      currentValue: formatMoney(revRecent14, currency),
      previousValue: formatMoney(revPrev14, currency),
      deltaText:
        salesDeltaPct14d === null
          ? 'Sin base quincena previa'
          : `${salesDeltaPct14d >= 0 ? '+' : ''}${salesDeltaPct14d}%`,
    },
    {
      label: 'Ventas últimos 30 días vs 30 días previos',
      currentValue: formatMoney(periodComparison.currentSalesTotal, currency),
      previousValue: formatMoney(periodComparison.previousSalesTotal, currency),
      deltaText:
        periodComparison.salesDeltaPct === null
          ? 'Sin período previo'
          : `${periodComparison.salesDeltaPct >= 0 ? '+' : ''}${periodComparison.salesDeltaPct.toFixed(1)}%`,
    },
    {
      label: 'Gastos pagados (30d vs 30d previos)',
      currentValue: formatMoney(periodComparison.currentExpensesPaid, currency),
      previousValue: formatMoney(periodComparison.previousExpensesPaid, currency),
      deltaText:
        periodComparison.expensesDeltaPct === null
          ? 'Sin gastos previos'
          : `${periodComparison.expensesDeltaPct >= 0 ? '+' : ''}${periodComparison.expensesDeltaPct.toFixed(1)}%`,
    },
    {
      label: 'Resultado neto estimado (30d)',
      currentValue: formatMoney(periodComparison.estimatedNetResult, currency),
      previousValue: '—',
      deltaText: periodComparison.estimatedGrossProfitFromItems !== null ? 'Con costo de ítems' : 'Sin desglose de ítems',
    },
  ];

  return {
    generatedAtIso: todayIso,
    globalScore,
    globalLevel: classifyHealthStatus(globalScore),
    loadedDimensionsCount: loadedDims.length,
    totalDimensionsCount: 6,
    missingDimensionsNote,
    dimensions,
    aspectosPositivos,
    problemasDetectados,
    riesgos,
    oportunidades,
    comparacionEvolutiva,
    recomendacionesAccionables: recomendacionesAccionables.slice(0, 5),
  };
}
