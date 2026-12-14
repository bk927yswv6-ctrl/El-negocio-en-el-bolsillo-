import type {
  AttendanceRecord,
  Business,
  BusinessFiscalProfile,
  CashSession,
  Client,
  ClientPayment,
  CommunicationCategory,
  CommunicationRecord,
  CompetitorPriceEntry,
  Employee,
  Expense,
  MarketCompetitor,
  MemberRole,
  Order,
  PriceHistoryEntry,
  Product,
  Purchase,
  Sale,
  SaleItem,
  ShoppingListItem,
  StaffPayment,
  StaffRequest,
  StaffTask,
  StoreActivityType,
  Supplier,
  SupplierSchedule,
  SupplyConsumptionProfile,
  SupportedCurrency,
  TaxObligationRecord,
  WorkSchedule,
} from './types';
import { canManageOperations, canManageStaff, canViewStaffEconomics } from './types';
import { calculateMarginStats, formatMoney, getStockStatus, roundMoney } from './validation';
import { getTodayIsoDate } from './stage2Validation';
import { computeFinancialReport } from './stage3Analytics';
import { buildRestockSuggestions, computeProductSalesRanking } from './stage5Tools';
import {
  computeCashVsDigitalAndDiscrepancies,
  computeClientCrmMap,
  computeFinancialPeriodComparison,
  computeLiquidityAndDebtIndicators,
} from './stage6Analytics';
import { computeCommercialIntelligence } from './stage65Intelligence';
import type { MergedBusinessAlert } from './stage6Alerts';
import {
  renderCommunicationTemplate,
  type CommunicationTemplateKey,
} from './stage7Communications';
import {
  computeEmployeePerformanceMetrics,
  formatMinutesAsHours,
  getWeekDateIsos,
  resolveEffectiveTaskStatus,
} from './stage9Staff';
import {
  ARGENTINE_CCT_CATALOG,
  getCctById,
  LABOR_DISCLAIMER_TEXT,
  recommendCctByStoreActivity,
  resolveCctScale,
} from './stage9LaborCatalog';
import {
  calculateFinalSettlementAndSeverance,
  calculateGuidedSalaryEstimate,
  calculateOvertimeEstimate,
  calculateSacEstimate,
  compareRolesOrCategories,
  computeStaffPayrollBudgetSummary,
  type GuidedSalaryInput,
} from './stage9LaborCalculators';
import {
  computeBreakEvenAnalysis,
  computeCashflowProjection,
  TAX_DISCLAIMER_NOTICE,
} from './financialIntelligence';
import { computeDemandPredictions } from './commercialPredictions';
import { computeMarketPriceComparison } from './marketPriceComparator';
import { computeBusinessHealthReport, HEALTH_STATUS_LABELS } from './businessHealth';

export interface CopilotContext {
  business: Pick<Business, 'id' | 'name' | 'currency' | 'lowStockThreshold'>;
  products: Product[];
  sales: Sale[];
  salesWithItems?: Array<{ sale: Sale; items: SaleItem[] }>;
  expenses: Expense[];
  purchases: Purchase[];
  clients: Client[];
  orders: Order[];
  cashSessions: CashSession[];
  alerts?: MergedBusinessAlert[];
  suppliers?: Supplier[];
  priceHistory?: PriceHistoryEntry[];
  supplierSchedules?: SupplierSchedule[];
  shoppingList?: ShoppingListItem[];
  communications?: CommunicationRecord[];
  clientPayments?: ClientPayment[];
  employees?: Employee[];
  workSchedules?: WorkSchedule[];
  attendanceRecords?: AttendanceRecord[];
  staffRequests?: StaffRequest[];
  staffTasks?: StaffTask[];
  staffPayments?: StaffPayment[];
  fiscalProfile?: BusinessFiscalProfile | null;
  taxObligations?: TaxObligationRecord[];
  marketCompetitors?: MarketCompetitor[];
  competitorPrices?: CompetitorPriceEntry[];
  supplyProfiles?: SupplyConsumptionProfile[];
  pendingOfflineCount?: number;
  actorRole?: MemberRole;
  actorUserId?: string;
  now?: Date;
}

export type CopilotIntent =
  | 'sales_today'
  | 'profit_7d'
  | 'top_profit_products'
  | 'slow_products'
  | 'receivables_pending'
  | 'payables_upcoming'
  | 'restock_needed'
  | 'best_sales_day'
  | 'payment_split'
  | 'cost_price_increases'
  | 'inactive_clients'
  | 'purchases_plan'
  | 'month_comparison'
  | 'top_expenses'
  | 'sales_comparison'
  | 'improve_profitability'
  | 'cash_differences'
  | 'alerts_overview'
  | 'staff_count'
  | 'staff_tomorrow'
  | 'staff_week_shifts'
  | 'staff_pending_tasks'
  | 'staff_hours_month'
  | 'staff_pending_requests'
  | 'staff_advances_month'
  | 'staff_top_operations'
  | 'labor_hire_cashier'
  | 'labor_cct_scale'
  | 'labor_overtime_cost'
  | 'labor_sac_budget'
  | 'labor_final_settlement'
  | 'labor_part_time_comparison'
  | 'cashflow_projection'
  | 'break_even_analysis'
  | 'tax_obligations_argentina'
  | 'demand_predictions'
  | 'market_price_comparison'
  | 'business_health_overview'
  | 'general_summary';

export interface CopilotTableRow {
  label: string;
  value: string;
  note?: string;
}

export interface CopilotCommunicationDraft {
  recipientType: 'client' | 'supplier' | 'staff';
  recipientId?: string;
  recipientName: string;
  recipientPhone?: string;
  recipientEmail?: string;
  category: CommunicationCategory;
  templateKey?: CommunicationTemplateKey;
  subject: string;
  message: string;
}

export interface CopilotSuggestedAction {
  label: string;
  tab:
    | 'pos'
    | 'catalog'
    | 'finance'
    | 'finances'
    | 'health'
    | 'purchasing'
    | 'reports'
    | 'alerts'
    | 'communications'
    | 'intelligence'
    | 'staff'
    | 'more';
}

export interface CopilotResponse {
  id: string;
  question: string;
  intent: CopilotIntent;
  headline: string;
  facts: string[];
  estimates: string[];
  recommendations: string[];
  sources: string[];
  insufficientDataNote?: string;
  tableRows?: CopilotTableRow[];
  suggestedAction?: CopilotSuggestedAction;
  suggestedCommunicationDraft?: CopilotCommunicationDraft;
}

/**
 * Adapter contract ready for an optional future server-side Gemini endpoint (/api/copilot).
 * Frontend builds strictly invoke LocalGroundedCopilotAdapter without exposing any API key.
 */
export interface CopilotProviderAdapter {
  readonly mode: 'local-grounded' | 'server-gemini';
  ask(question: string, context: CopilotContext): Promise<CopilotResponse>;
}

export const COPILOT_SUGGESTED_QUESTIONS: readonly string[] = [
  '¿Cuánto vendí hoy?',
  '¿Cuál fue mi ganancia real los últimos 7 días?',
  '¿Qué productos me dejan más margen?',
  '¿Qué productos casi no tienen movimiento?',
  '¿Cuánto dinero tengo por cobrar de clientes?',
  '¿Qué proveedores o gastos vencen pronto?',
  '¿Qué necesito reponer urgente?',
  '¿Qué día de la semana vendo más?',
  '¿Cómo se dividen mis cobros entre efectivo y digital?',
  '¿Qué costos o precios aumentaron recientemente?',
  '¿Qué clientes frecuentes dejaron de comprar?',
  '¿Cómo viene este mes respecto al anterior?',
  '¿Qué alertas urgentes tengo hoy?',
  '¿Cuántos empleados tengo registrados?',
  '¿Quién trabaja mañana?',
  '¿Cómo quedaron organizados los turnos de esta semana?',
  '¿Qué tareas están pendientes?',
  '¿Hay solicitudes de permiso pendientes?',
  '¿Cuánto se adelantó a empleados este mes?',
  '¿Qué empleado registró más operaciones este mes?',
  'Voy a contratar un cajero para mi supermercado. ¿Cuánto debería pagarle?',
  '¿Qué escala salarial corresponde para empleados de comercio?',
  '¿Cuánto me cuestan las horas extras registradas esta semana?',
  '¿Cuánto tengo que prever para el próximo aguinaldo?',
  '¿Qué diferencia hay entre contratar jornada completa o media jornada?',
  '¿Cómo viene la salud general de mi negocio?',
  '¿Cómo viene mi flujo de caja proyectado a 15 días?',
  '¿Cuál es mi punto de equilibrio mensual?',
  '¿Qué vencimientos impositivos o Monotributo/IIBB tengo?',
  '¿Qué productos tienen mayor riesgo de quedarse sin stock?',
  '¿Cómo están mis precios frente a la competencia?',
];

function normalizeSpanish(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function detectCopilotIntent(question: string): CopilotIntent {
  const q = normalizeSpanish(question);
  if (!q) return 'general_summary';

  // Stage 9.5 Labor, CCT & Hiring intents (evaluated before general staff/sales catch-alls)
  if (
    /(liquidacion final|indemnizacion|despido|renuncia|desvincul)/.test(q)
  ) {
    return 'labor_final_settlement';
  }
  if (
    /(aguinaldo|\bsac\b|medio aguinaldo)/.test(q)
  ) {
    return 'labor_sac_budget';
  }
  if (
    /(horas extras|hora extra|banco de horas|nocturn)/.test(q)
  ) {
    return 'labor_overtime_cost';
  }
  if (
    /(jornada completa.*media jornada|media jornada.*jornada completa|part time|tiempo parcial.*completa)/.test(q)
  ) {
    return 'labor_part_time_comparison';
  }
  if (
    /(escala salarial|convenio colectivo|\bcct\b|130\/75|faecys|uthgra|fatfa|paritaria)/.test(q)
  ) {
    return 'labor_cct_scale';
  }
  if (
    /(contratar|cuanto deberia pagarle|cuanto sale pagar|sueldo.*cajero|pagarle a un)/.test(q)
  ) {
    return 'labor_hire_cashier';
  }

  // Staff Management (Stage 9) intents
  if (/(cuantos empleados|empleados.*registrad|personal.*registrad|equipo.*activ)/.test(q)) {
    return 'staff_count';
  }
  if (/(quien trabaja manana|trabaja manana|turnos de manana|empleados.*manana)/.test(q)) {
    return 'staff_tomorrow';
  }
  if (/(turnos.*semana|organizados los turnos|grilla.*semana|horarios.*semana)/.test(q)) {
    return 'staff_week_shifts';
  }
  if (/(tareas.*pendientes|pendientes.*tareas|responsabilidades pendientes|que tareas)/.test(q)) {
    return 'staff_pending_tasks';
  }
  if (/(cuantas horas trabajo|horas trabajo|horas.*mes|asistencia.*mes)/.test(q)) {
    return 'staff_hours_month';
  }
  if (/(solicitudes.*permiso|permisos pendientes|solicitudes.*pendientes|licencias pendientes)/.test(q)) {
    return 'staff_pending_requests';
  }
  if (/(adelant.*(emplead|personal|equipo)|anticipos.*(emplead|personal)|sueldos.*(emplead|personal)|pagos.*(emplead|personal)|cuanto se adelanto)/.test(q)) {
    return 'staff_advances_month';
  }
  if (/(empleado.*mas operaciones|mas ventas.*empleado|desempeno.*empleado|mejor vendedor|quien vendio.*mas|quien.*opero mas)/.test(q)) {
    return 'staff_top_operations';
  }

  // Phase 4-6 Financial, Predictions, Market Comparator & Business Health intents
  if (/(salud.*negocio|como esta.*negocio|diagnostico general|puntaje.*negocio|estado general)/.test(q)) {
    return 'business_health_overview';
  }
  if (/(flujo de caja|proyeccion de caja|cashflow|liquidez.*dias|proximos 15 dias|proximos 30 dias|deficit de caja)/.test(q)) {
    return 'cashflow_projection';
  }
  if (/(punto de equilibrio|cuanto necesito vender|cubrir gastos|margen de contribucion|what if)/.test(q)) {
    return 'break_even_analysis';
  }
  if (/(monotributo|\biibb\b|ingresos brutos|\biva\b|f\.?931|arca|afip|impositiv|impuesto|fiscal|vencimientos fisc)/.test(q)) {
    return 'tax_obligations_argentina';
  }
  if (/(competencia|competidor|comparador de mercado|precio.*mercado|precios.*mercado|contra el mercado)/.test(q)) {
    return 'market_price_comparison';
  }
  if (/(prediccion|pronostico|quedar.*sin stock|riesgo.*stock|demanda.*proxim|reponer antes|cuando pedir)/.test(q)) {
    return 'demand_predictions';
  }

  // Specific commercial intents evaluated before general financial catch-alls
  if (/(ganancia real|ganancia neta|resultado real|ultimos 7 dias|7 dias|cuanto gane)/.test(q)) {
    return 'profit_7d';
  }
  if (/(que dia|dia de la semana|mejor dia|peor dia|horario pico|cuando vendo)/.test(q)) {
    return 'best_sales_day';
  }
  if (/(efectivo.*digital|digital.*efectivo|medios de pago|transferencia|tarjeta|dividen mis cobros|caja.*banco)/.test(q)) {
    return 'payment_split';
  }
  if (/(aument|subieron|costo.*precio|precio.*costo|inflac|remar|historial de precios)/.test(q)) {
    return 'cost_price_increases';
  }
  if (/(dejaron de comprar|clientes inactivos|clientes frecuentes.*dejaron|recuperar cliente|hace mucho no compran)/.test(q)) {
    return 'inactive_clients';
  }
  if (/(lista de compras|compras planificadas|agenda de proveedores|programad|que debo comprar|planificacion)/.test(q)) {
    return 'purchases_plan';
  }
  if (/(este mes.*anterior|mes pasado|mes respecto al anterior|comparacion mensual)/.test(q)) {
    return 'month_comparison';
  }
  if (/(vencen pronto|proveedores.*venc|gastos.*venc|cuentas por pagar|por pagar|debo pagar)/.test(q)) {
    return 'payables_upcoming';
  }
  if (/(reponer|reposicion|falta|bajo stock|agotado|sin stock|comprar mercaderia|necesito reponer)/.test(q)) {
    return 'restock_needed';
  }
  if (/(cobrar|deuda|deben|deudores|fiado|cuenta corriente)/.test(q)) {
    return 'receivables_pending';
  }
  if (/(gasto|egreso|luz|alquiler|servicio)/.test(q)) {
    return 'top_expenses';
  }
  if (/(poco|lento|no se vende|no tienen movimiento|sin movimiento|rotacion|clavo|inmovilizado|menos vend)/.test(q)) {
    return 'slow_products';
  }
  if (/(semana pasada|compar|respecto|tendencia|subi|bajo|crec)/.test(q)) {
    return 'sales_comparison';
  }
  if (/(rentab|mejorar|ganar mas|consej|optimiz)/.test(q)) {
    return 'improve_profitability';
  }
  if (/(mas ganan|mas me dejan|mas margen|ganancia|top producto|rentables|estrella)/.test(q)) {
    return 'top_profit_products';
  }
  if (/(caja|arqueo|diferencia|cierre|faltante|sobrante)/.test(q)) {
    return 'cash_differences';
  }
  if (/(alerta|vencim|urgente|riesgo|problema)/.test(q)) {
    return 'alerts_overview';
  }
  if (/(cuanto vendi|ventas de hoy|vendi hoy|factur|venta)/.test(q)) {
    return 'sales_today';
  }
  return 'general_summary';
}

function fmt(amount: number, currency: SupportedCurrency): string {
  return formatMoney(amount, currency);
}

export function answerBusinessCopilotQuestion(
  rawQuestion: string,
  ctx: CopilotContext
): CopilotResponse {
  const question = rawQuestion.trim() || 'Resumen del negocio';
  const now = ctx.now ?? new Date();
  const currency = ctx.business.currency;
  const intent = detectCopilotIntent(question);
  const id = `luxy_${now.getTime()}_${Math.random().toString(36).slice(2, 6)}`;
  const role: MemberRole = ctx.actorRole ?? 'owner';
  const isEmployeeOnly = role === 'employee';
  const isStaffManager = canManageStaff(role);
  const isStaffEconomicsAllowed = canViewStaffEconomics(role);

  if (
    isEmployeeOnly &&
    ![
      'staff_tomorrow',
      'staff_week_shifts',
      'staff_pending_tasks',
      'staff_hours_month',
      'staff_pending_requests',
    ].includes(intent)
  ) {
    return {
      id,
      question,
      intent,
      headline: 'Acceso restringido según tu rol (Empleado)',
      facts: [
        'Por seguridad y privacidad del comercio, el perfil Empleado solo puede consultar sus propios turnos, horarios, tareas asignadas, horas trabajadas y solicitudes.',
      ],
      estimates: [],
      recommendations: [
        'Podés preguntar por ejemplo: "¿Quién trabaja mañana?", "¿Qué tareas están pendientes?" o "¿Cuántas horas trabajé este mes?".',
      ],
      sources: ['Control de acceso por rol (RBAC)'],
      suggestedAction: { label: 'Ir a Mi Portal en Personal', tab: 'staff' },
    };
  }

  const canManageBusinessOps = canManageOperations(role);
  if (
    !canManageBusinessOps &&
    [
      'cashflow_projection',
      'break_even_analysis',
      'tax_obligations_argentina',
      'market_price_comparison',
    ].includes(intent)
  ) {
    return {
      id,
      question,
      intent,
      headline: 'Análisis financiero y competitivo reservado a Encargados, Administradores y Dueño',
      facts: [
        `Tu rol actual (${role}) opera Caja y Ventas pero no incluye acceso al flujo proyectado, punto de equilibrio, agenda impositiva ni comparador estratégico.`,
      ],
      estimates: [],
      recommendations: [
        'Podés consultar sobre ventas de hoy, stock a reponer o turnos operativos.',
      ],
      sources: ['Control de acceso por rol (RBAC)'],
      suggestedAction: { label: 'Ir a Ventas / Caja', tab: 'pos' },
    };
  }

  const todayReport = computeFinancialReport({
    sales: ctx.sales,
    expenses: ctx.expenses,
    purchases: ctx.purchases,
    clients: ctx.clients,
    products: ctx.products,
    pricesIncludeTax: true,
    vatRatePct: 21,
    period: 'today',
    now,
  });

  const activeProducts = ctx.products.filter((p) => p.active);
  const ranking = ctx.salesWithItems ? computeProductSalesRanking(ctx.salesWithItems) : [];

  const baseSources = [
    `Catálogo (${activeProducts.length} productos activos)`,
    `Ventas (${ctx.sales.length} comprobantes)`,
    `Gastos (${ctx.expenses.length}) · Clientes (${ctx.clients.length})`,
  ];

  switch (intent) {
    case 'sales_today': {
      const split = computeCashVsDigitalAndDiscrepancies(
        ctx.sales.filter((s) => {
          if (!s.createdAt) return false;
          const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
          return s.createdAt.getTime() >= start;
        }),
        ctx.cashSessions
      );
      return {
        id,
        question,
        intent,
        headline:
          todayReport.salesCount > 0
            ? `Hoy llevás ${fmt(todayReport.netSales, currency)} facturados (${todayReport.salesCount} ventas)`
            : 'Aún no registraste ventas en el día de hoy',
        facts: [
          `Facturación (ingresos por ventas de hoy): ${fmt(todayReport.netSales, currency)} en ${todayReport.salesCount} operación(es).`,
          todayReport.salesCount > 0
            ? `Ticket promedio de hoy: ${fmt(todayReport.averageTicket, currency)}.`
            : 'Todavía no hay ventas completadas registradas en el día de hoy.',
          `Cobrado hoy: Efectivo ${fmt(split.cashTotal, currency)} · Digital ${fmt(split.digitalTotal, currency)} · Cta. Cte. ${fmt(split.accountTotal, currency)}.`,
        ],
        estimates: [
          'Distinción financiera: la facturación bruta no equivale a ganancia neta ni a efectivo disponible hasta descontar costos de mercadería, gastos pagados y ventas fiadas.',
        ],
        recommendations:
          todayReport.salesCount === 0
            ? ['Verificá que la caja del turno esté abierta para empezar a cobrar desde Punto de Venta.']
            : ['Controlá el arqueo al cierre del turno para validar efectivo real vs. esperado.'],
        sources: baseSources,
        tableRows: [
          { label: 'Facturación hoy', value: fmt(todayReport.netSales, currency) },
          { label: 'Efectivo en ventas', value: fmt(split.cashTotal, currency) },
          { label: 'Medios digitales', value: fmt(split.digitalTotal, currency) },
          { label: 'Fiado / Cta. Cte.', value: fmt(split.accountTotal, currency) },
        ],
        suggestedAction: { label: 'Ir al Punto de Venta', tab: 'pos' },
        ...(ctx.sales.length === 0
          ? { insufficientDataNote: 'Todavía no hay ventas registradas en este comercio.' }
          : {}),
      };
    }

    case 'profit_7d': {
      const comp = computeFinancialPeriodComparison({
        sales: ctx.sales,
        expenses: ctx.expenses,
        salesWithItems: ctx.salesWithItems,
        windowDays: 7,
        now,
      });
      const liq = computeLiquidityAndDebtIndicators({
        clients: ctx.clients,
        expenses: ctx.expenses,
        purchases: ctx.purchases,
        products: ctx.products,
      });

      const hasItemsProfit = comp.estimatedGrossProfitFromItems !== null;
      return {
        id,
        question,
        intent,
        headline: hasItemsProfit
          ? `Resultado neto estimado (7 días): ${fmt(comp.estimatedNetResult, currency)}`
          : `Facturación 7 días: ${fmt(comp.currentSalesTotal, currency)} (faltan ítems vendidos para costo exacto)`,
        facts: [
          `Facturación por ventas (últimos 7 días): ${fmt(comp.currentSalesTotal, currency)} en ${comp.currentSalesCount} operación(es).`,
          hasItemsProfit
            ? `Ganancia bruta sobre ítems vendidos: ${fmt(comp.estimatedGrossProfitFromItems!, currency)} (ingresos menos costo unitario).`
            : 'Ganancia bruta exacta pendiente: presioná "Enriquecer con ítems" para descontar el costo de cada producto vendido.',
          `Gastos operativos pagados en los últimos 7 días: ${fmt(comp.currentExpensesPaid, currency)}.`,
          `Cuentas por cobrar vigentes: ${fmt(liq.accountsReceivableTotal, currency)} · Cuentas por pagar: ${fmt(liq.totalAccountsPayable, currency)}.`,
        ],
        estimates: [
          comp.clarificationNote,
          hasItemsProfit
            ? `Resultado neto estimado (Ganancia bruta menos gastos pagados): ${fmt(comp.estimatedNetResult, currency)}.`
            : 'Sin detalle de ítems, descontar gastos directamente sobre facturación sobreestimaría la utilidad real.',
        ],
        recommendations: [
          hasItemsProfit
            ? 'Compará el resultado neto con tus vencimientos de compras y gastos de los próximos 7 días.'
            : 'Cargá el detalle de ítems vendidos arriba para calcular la ganancia bruta real de los últimos 7 días.',
        ],
        sources: [
          ...baseSources,
          `Detalle ítems cargados (${ctx.salesWithItems?.length ?? 0})`,
        ],
        tableRows: [
          { label: 'Facturación 7 días', value: fmt(comp.currentSalesTotal, currency) },
          {
            label: 'Ganancia bruta ítems',
            value: hasItemsProfit ? fmt(comp.estimatedGrossProfitFromItems!, currency) : 'Sin detalle',
          },
          { label: 'Gastos pagados 7 días', value: fmt(comp.currentExpensesPaid, currency) },
          { label: 'Resultado neto est.', value: fmt(comp.estimatedNetResult, currency) },
        ],
        suggestedAction: { label: 'Abrir Inteligencia Comercial', tab: 'intelligence' },
        ...(!hasItemsProfit
          ? {
              insufficientDataNote:
                'Falta cargar el detalle histórico de ítems vendidos para calcular el costo exacto de mercadería vendida.',
            }
          : {}),
      };
    }

    case 'top_profit_products': {
      const sortedByProfit = [...ranking].sort((a, b) => b.profit - a.profit);
      const topCatalog = [...activeProducts]
        .filter((p) => p.salePrice > 0)
        .map((p) => ({ p, stats: calculateMarginStats(p.costPrice, p.salePrice) }))
        .sort((a, b) => b.stats.unitProfit - a.stats.unitProfit);

      if (sortedByProfit.length > 0) {
        const top3 = sortedByProfit.slice(0, 3);
        return {
          id,
          question,
          intent,
          headline: `Líder en ganancia bruta: ${top3[0].productName} (${fmt(top3[0].profit, currency)})`,
          facts: top3.map(
            (r, idx) =>
              `${idx + 1}. ${r.productName}: ganancia bruta ${fmt(r.profit, currency)} (${r.unitsSold} u. vendidas, margen ${r.marginPct ?? 0}%).`
          ),
          estimates: [
            `Cálculo basado en ${ctx.salesWithItems?.length ?? 0} ventas recientes con detalle de ítems y costo cargado.`,
          ],
          recommendations: [
            'Asegurá stock permanente de estos 3 líderes para no cortar tu principal fuente de margen.',
            'Promocioná combos junto con artículos de menor rotación para subir el ticket promedio.',
          ],
          sources: [...baseSources, `Ítems analizados (${ctx.salesWithItems?.length ?? 0} ventas)`],
          tableRows: sortedByProfit.slice(0, 5).map((r) => ({
            label: r.productName,
            value: fmt(r.profit, currency),
            note: `${r.marginPct ?? 0}% margen · ${r.unitsSold} u.`,
          })),
          suggestedAction: { label: 'Ver Reportes y Márgenes', tab: 'reports' },
        };
      }

      if (topCatalog.length === 0) {
        return {
          id,
          question,
          intent,
          headline: 'Faltan productos con precios y costos cargados',
          facts: ['No hay productos activos con precio de venta mayor a 0 en el catálogo.'],
          estimates: [],
          recommendations: ['Cargá al menos costo y precio de venta en tus productos para analizar rentabilidad.'],
          sources: baseSources,
          insufficientDataNote: 'No hay datos suficientes de catálogo ni ventas detalladas.',
          suggestedAction: { label: 'Ir al Catálogo', tab: 'catalog' },
        };
      }

      return {
        id,
        question,
        intent,
        headline: 'Ranking estimado según margen unitario del catálogo',
        facts: topCatalog
          .slice(0, 3)
          .map(
            (row, idx) =>
              `${idx + 1}. ${row.p.name}: ganancia unitaria ${fmt(row.stats.unitProfit, currency)} (margen bruto ${row.stats.grossMarginPct ?? 0}%).`
          ),
        estimates: [
          'Aún no se cargó el detalle histórico de ítems vendidos en sesión; el cálculo usa costos y precios vigentes.',
        ],
        recommendations: [
          'Presioná "Enriquecer con ítems vendidos" en este chat o registrá ventas en POS para medir ganancia real acumulada.',
        ],
        sources: baseSources,
        tableRows: topCatalog.slice(0, 5).map((row) => ({
          label: row.p.name,
          value: fmt(row.stats.unitProfit, currency),
          note: `${row.stats.grossMarginPct ?? 0}% margen unitario`,
        })),
        insufficientDataNote:
          'Sin ítems de ventas cargados todavía; el resultado refleja margen unitario potencial.',
        suggestedAction: { label: 'Ver Catálogo', tab: 'catalog' },
      };
    }

    case 'restock_needed': {
      const suggestions = buildRestockSuggestions(ctx.products, ctx.business.lowStockThreshold);
      if (suggestions.length === 0) {
        return {
          id,
          question,
          intent,
          headline: 'Tu stock actual está saludable: no hay faltantes críticos',
          facts: [`Ninguno de tus ${activeProducts.length} productos activos está por debajo del stock mínimo.`],
          estimates: [],
          recommendations: ['Mantené definidos los stocks mínimos de tus productos clave.'],
          sources: baseSources,
          suggestedAction: { label: 'Abrir Planificación de Compras', tab: 'intelligence' },
        };
      }

      const totalEstCost = roundMoney(suggestions.reduce((acc, s) => acc + s.estimatedCost, 0));
      const criticalOut = suggestions.filter((s) => s.currentStock <= 0);
      const topSupplier = (ctx.suppliers ?? []).find((s) => s.active && Boolean(s.phone));
      const itemsText = suggestions
        .slice(0, 6)
        .map((s) => `• ${s.productName}: ${s.suggestedQty} ${s.unit}`)
        .join('\n');

      const draft = topSupplier
        ? (() => {
            const rendered = renderCommunicationTemplate('merchandise_order', {
              businessName: ctx.business.name,
              currency,
              supplier: topSupplier,
              customProductList: itemsText,
            });
            return {
              recipientType: 'supplier' as const,
              recipientId: topSupplier.id,
              recipientName: topSupplier.name,
              recipientPhone: topSupplier.phone,
              recipientEmail: topSupplier.email,
              category: rendered.category,
              templateKey: 'merchandise_order' as const,
              subject: rendered.subject,
              message: rendered.message,
            };
          })()
        : undefined;

      return {
        id,
        question,
        intent,
        headline: `${suggestions.length} producto(s) requieren reposición (inversión est. ${fmt(totalEstCost, currency)})`,
        facts: suggestions.slice(0, 5).map(
          (s) =>
            `• ${s.productName}: stock ${s.currentStock} ${s.unit} (mín. ${s.minStock}) → reponer ${s.suggestedQty} ${s.unit} (~${fmt(s.estimatedCost, currency)}).`
        ),
        estimates: [
          `${criticalOut.length} artículo(s) ya están en stock 0 y pueden frenar ventas inmediatas.`,
          `La inversión estimada de ${fmt(totalEstCost, currency)} toma el último costo cargado en catálogo.`,
        ],
        recommendations: [
          'Convertí esta lista en orden planificada desde Inteligencia / Lista de Compras o enviá pedido al proveedor por WhatsApp.',
        ],
        sources: baseSources,
        tableRows: suggestions.slice(0, 5).map((s) => ({
          label: s.productName,
          value: `Reponer ${s.suggestedQty} ${s.unit}`,
          note: `Actual ${s.currentStock} · Est. ${fmt(s.estimatedCost, currency)}`,
        })),
        suggestedAction: { label: 'Abrir Planificación / Stock', tab: 'intelligence' },
        ...(draft ? { suggestedCommunicationDraft: draft } : {}),
      };
    }

    case 'receivables_pending': {
      const debtors = ctx.clients
        .filter((c) => c.balance > 0)
        .sort((a, b) => b.balance - a.balance);
      const total = roundMoney(debtors.reduce((acc, c) => acc + c.balance, 0));
      const liq = computeLiquidityAndDebtIndicators({
        clients: ctx.clients,
        expenses: ctx.expenses,
        purchases: ctx.purchases,
        products: ctx.products,
      });

      const topDebtor = debtors[0];
      const draft = topDebtor
        ? (() => {
            const rendered = renderCommunicationTemplate('debt_reminder', {
              businessName: ctx.business.name,
              currency,
              client: topDebtor,
            });
            return {
              recipientType: 'client' as const,
              recipientId: topDebtor.id,
              recipientName: topDebtor.name,
              recipientPhone: topDebtor.phone,
              recipientEmail: topDebtor.email,
              category: rendered.category,
              templateKey: 'debt_reminder' as const,
              subject: rendered.subject,
              message: rendered.message,
            };
          })()
        : undefined;

      return {
        id,
        question,
        intent,
        headline:
          debtors.length > 0
            ? `Tenés ${fmt(total, currency)} por cobrar entre ${debtors.length} cliente(s)`
            : 'No tenés saldos pendientes de cobro en cuentas corrientes',
        facts: [
          ...debtors
            .slice(0, 5)
            .map((c) => `• ${c.name}: debe ${fmt(c.balance, currency)}${c.phone ? ` · Tel: ${c.phone}` : ''}.`),
          `Tus cuentas por pagar (gastos y compras pendientes) suman ${fmt(liq.totalAccountsPayable, currency)}.`,
        ],
        estimates: [
          `Balance neto (por cobrar menos por pagar): ${fmt(liq.netReceivableMinusPayable, currency)}.`,
        ],
        recommendations:
          debtors.length > 0
            ? ['Enviá recordatorios desde Comunicaciones y registrá cobros parciales para emitir recibo automático.']
            : ['Todas las cuentas corrientes de clientes están saldadas.'],
        sources: baseSources,
        tableRows: debtors.slice(0, 5).map((c) => ({
          label: c.name,
          value: fmt(c.balance, currency),
          note: c.phone || 'Sin teléfono cargado',
        })),
        suggestedAction: { label: 'Abrir Centro de Comunicaciones', tab: 'communications' },
        ...(draft ? { suggestedCommunicationDraft: draft } : {}),
      };
    }

    case 'payables_upcoming': {
      const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const pendingExpenses = ctx.expenses
        .filter((e) => e.status === 'pending')
        .sort((a, b) => (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31'));
      const pendingPurchases = ctx.purchases
        .filter((p) => p.status !== 'voided' && p.paymentStatus === 'pending')
        .map((p) => ({
          purchase: p,
          remaining: roundMoney(Math.max(0, p.total - (p.paidAmount ?? 0))),
        }))
        .filter((x) => x.remaining > 0)
        .sort((a, b) =>
          (a.purchase.dueDate || '9999-12-31').localeCompare(b.purchase.dueDate || '9999-12-31')
        );

      const liq = computeLiquidityAndDebtIndicators({
        clients: ctx.clients,
        expenses: ctx.expenses,
        purchases: ctx.purchases,
        products: ctx.products,
        todayIso,
      });

      const facts: string[] = [
        `Total cuentas por pagar: ${fmt(liq.totalAccountsPayable, currency)} (${fmt(liq.pendingPurchasesPayableTotal, currency)} a proveedores + ${fmt(liq.pendingExpensesTotal, currency)} en gastos).`,
        ...pendingPurchases
          .slice(0, 3)
          .map(
            (x) =>
              `• Proveedor ${x.purchase.supplierName || 'General'}: ${fmt(x.remaining, currency)}${x.purchase.dueDate ? ` (vence ${x.purchase.dueDate})` : ' (sin fecha)'}.`
          ),
        ...pendingExpenses
          .slice(0, 3)
          .map(
            (e) =>
              `• Gasto ${e.description}: ${fmt(e.amount, currency)}${e.dueDate ? ` (vence ${e.dueDate})` : ' (sin fecha)'}.`
          ),
      ];

      return {
        id,
        question,
        intent,
        headline:
          liq.totalAccountsPayable > 0
            ? `Cuentas por pagar pendientes: ${fmt(liq.totalAccountsPayable, currency)} (${liq.overdueExpensesCount + liq.overduePurchasesCount} vencidas)`
            : 'No tenés deudas pendientes con proveedores ni gastos impagos',
        facts,
        estimates: [
          liq.accountsReceivableTotal > 0
            ? `Contás con ${fmt(liq.accountsReceivableTotal, currency)} en cuentas por cobrar para cubrir parte de estas obligaciones.`
            : 'No hay cuentas por cobrar pendientes cargadas como respaldo adicional.',
        ],
        recommendations: [
          liq.overdueExpensesCount + liq.overduePurchasesCount > 0
            ? 'Priorizá las obligaciones con fecha de vencimiento ya cumplida desde Caja y Finanzas.'
            : 'Registrá siempre fecha de vencimiento en compras y gastos para anticipar necesidades de efectivo.',
        ],
        sources: [...baseSources, `Compras (${ctx.purchases.length})`],
        suggestedAction: { label: 'Ir a Caja y Finanzas', tab: 'finance' },
      };
    }

    case 'best_sales_day': {
      const intel = computeCommercialIntelligence({
        sales: ctx.sales,
        salesWithItems: ctx.salesWithItems,
        products: ctx.products,
        clients: ctx.clients,
        period: 'monthly',
        modality: 'bar',
        metric: 'revenue',
        now,
      });

      const busiest = intel.behavior.busiestWeekday;
      const quietest = intel.behavior.quietestWeekday;
      const peakHour = intel.behavior.peakHourSlot;

      if (!busiest) {
        return {
          id,
          question,
          intent,
          headline: 'Todavía no hay suficientes ventas en el mes para detectar tu mejor día',
          facts: ['No se registraron operaciones válidas dentro del mes analizado.'],
          estimates: [],
          recommendations: ['Registrá ventas reales en POS y consultá nuevamente para ver días y franjas pico.'],
          sources: baseSources,
          insufficientDataNote: 'Sin ventas en el mes en curso para calcular patrón por día de la semana.',
          suggestedAction: { label: 'Abrir Inteligencia Comercial', tab: 'intelligence' },
        };
      }

      return {
        id,
        question,
        intent,
        headline: `Mejor día: ${busiest.label} (${busiest.operations} ops. · ${fmt(busiest.revenue, currency)})`,
        facts: [
          `Día más fuerte del período: ${busiest.label} con ${busiest.operations} operación(es) y ${fmt(busiest.revenue, currency)}.`,
          quietest
            ? `Día más tranquilo: ${quietest.label} con ${quietest.operations} operación(es) (${fmt(quietest.revenue, currency)}).`
            : 'Todavía hay un único día activo registrado en el mes.',
          peakHour
            ? `Franja horaria pico: ${peakHour.label} (${peakHour.sharePct}% de las operaciones).`
            : 'Sin concentración horaria marcada.',
        ],
        estimates: [
          'Refleja el historial de tickets confirmados en el POS durante el mes en curso.',
        ],
        recommendations: [
          quietest && quietest.label !== busiest.label
            ? `Lanzá promociones por WhatsApp para los días ${quietest.label} y abastecé antes de los ${busiest.label}.`
            : `Prepará stock y cambio en caja antes de la franja pico.`,
        ],
        sources: baseSources,
        tableRows: intel.behavior.weekdayActivity
          .filter((d) => d.operations > 0)
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, 5)
          .map((d) => ({
            label: d.day,
            value: fmt(d.revenue, currency),
            note: `${d.operations} ventas`,
          })),
        suggestedAction: { label: 'Ver Patrones en Inteligencia', tab: 'intelligence' },
      };
    }

    case 'payment_split': {
      const split = computeCashVsDigitalAndDiscrepancies(ctx.sales, ctx.cashSessions);
      const total = roundMoney(split.cashTotal + split.digitalTotal + split.accountTotal);
      if (total <= 0) {
        return {
          id,
          question,
          intent,
          headline: 'Aún no hay cobros de ventas registrados para comparar medios de pago',
          facts: ['No hay ventas activas con montos positivos en el historial actual.'],
          estimates: [],
          recommendations: ['Registrá ventas en Punto de Venta seleccionando Efectivo, Transferencia, Tarjeta o Cta. Cte.'],
          sources: baseSources,
          insufficientDataNote: 'Sin ventas registradas para desglosar efectivo vs. medios digitales.',
        };
      }

      return {
        id,
        question,
        intent,
        headline: `Efectivo ${split.cashSharePct}% (${fmt(split.cashTotal, currency)}) · Digital ${split.digitalSharePct}% (${fmt(split.digitalTotal, currency)})`,
        facts: [
          `Efectivo: ${fmt(split.cashTotal, currency)} (${split.cashSharePct}%).`,
          `Digital (Transferencia / Tarjeta / Otros): ${fmt(split.digitalTotal, currency)} (${split.digitalSharePct}%).`,
          `Cuenta corriente (fiado a cobrar): ${fmt(split.accountTotal, currency)} (${split.accountSharePct}%).`,
        ],
        estimates: [
          'Recordá que las ventas a cuenta corriente suman facturación pero no ingresan dinero hasta cobrar el saldo.',
        ],
        recommendations: [
          split.accountSharePct >= 25
            ? 'El porcentaje fiado es alto: enviá recordatorios periódicos de cobro para cuidar la liquidez.'
            : 'Controlá en cada cierre de turno que las acreditaciones digitales coincidan con tus resúmenes bancarios.',
        ],
        sources: baseSources,
        tableRows: [
          { label: 'Efectivo', value: fmt(split.cashTotal, currency), note: `${split.cashSharePct}%` },
          { label: 'Digital (transf./tarjeta)', value: fmt(split.digitalTotal, currency), note: `${split.digitalSharePct}%` },
          { label: 'Cuenta corriente', value: fmt(split.accountTotal, currency), note: `${split.accountSharePct}%` },
        ],
        suggestedAction: { label: 'Abrir Caja y Finanzas', tab: 'finance' },
      };
    }

    case 'cost_price_increases': {
      const history = (ctx.priceHistory ?? []).filter(
        (h) => h.newCost > h.previousCost || h.newPrice > h.previousPrice
      );
      if (history.length === 0) {
        return {
          id,
          question,
          intent,
          headline: 'No hay aumentos recientes registrados en el historial de precios',
          facts: [
            'Todavía no se registraron subas en "Historial de precios y costos" (o no se cargaron en la sesión actual).',
          ],
          estimates: [],
          recommendations: [
            'Cuando actualices costos de compra o precios de venta en Catálogo o Suscripciones → Historial de precios, quedarán auditados acá.',
          ],
          sources: [`Historial de precios (${ctx.priceHistory?.length ?? 0} registros)`],
          insufficientDataNote: 'No se registran cambios de costo/precio al alza en el historial disponible.',
          suggestedAction: { label: 'Revisar Catálogo y Márgenes', tab: 'catalog' },
        };
      }

      const sorted = [...history].sort((a, b) => {
        const aCostPct = a.previousCost > 0 ? (a.newCost - a.previousCost) / a.previousCost : 0;
        const bCostPct = b.previousCost > 0 ? (b.newCost - b.previousCost) / b.previousCost : 0;
        return bCostPct - aCostPct;
      });

      return {
        id,
        question,
        intent,
        headline: `${history.length} aumento(s) detectado(s) en costos o precios`,
        facts: sorted.slice(0, 5).map((h) => {
          const costDeltaPct =
            h.previousCost > 0 ? Math.round(((h.newCost - h.previousCost) / h.previousCost) * 100) : null;
          const priceDeltaPct =
            h.previousPrice > 0 ? Math.round(((h.newPrice - h.previousPrice) / h.previousPrice) * 100) : null;
          return `• ${h.productName}: costo ${fmt(h.previousCost, currency)} → ${fmt(h.newCost, currency)}${costDeltaPct !== null ? ` (${costDeltaPct > 0 ? '+' : ''}${costDeltaPct}%)` : ''} · venta ${fmt(h.previousPrice, currency)} → ${fmt(h.newPrice, currency)}${priceDeltaPct !== null ? ` (${priceDeltaPct > 0 ? '+' : ''}${priceDeltaPct}%)` : ''}.`;
        }),
        estimates: [
          'Si subió el costo pero no actualizaste proporcionalmente el precio de venta, el margen unitario se comprime.',
        ],
        recommendations: [
          'Verificá que todos los productos con suba de costo reciente mantengan tu margen objetivo usando el simulador.',
        ],
        sources: [`Historial de precios (${ctx.priceHistory?.length ?? 0} registros)`],
        suggestedAction: { label: 'Abrir Catálogo y Precios', tab: 'catalog' },
      };
    }

    case 'inactive_clients': {
      const crm = computeClientCrmMap({
        clients: ctx.clients,
        sales: ctx.sales,
        payments: ctx.clientPayments,
        now,
      });
      const inactiveDaysThreshold = 21;
      const thresholdMs = inactiveDaysThreshold * 24 * 60 * 60 * 1000;

      const lapsedClients = ctx.clients
        .filter((c) => c.active)
        .map((c) => ({ client: c, stats: crm.get(c.id)! }))
        .filter(({ stats }) => {
          if (!stats.lastPurchaseAt) return stats.purchasesCount === 0 && (stats.totalPaid > 0 || (crm.get(stats.clientId)?.segment === 'vip'));
          return now.getTime() - stats.lastPurchaseAt.getTime() >= thresholdMs;
        })
        .sort((a, b) => b.stats.totalSpent - a.stats.totalSpent || b.stats.purchasesCount - a.stats.purchasesCount);

      if (lapsedClients.length === 0) {
        return {
          id,
          question,
          intent,
          headline: 'Tus clientes identificados mantienen compras recientes o no hay bajas detectadas',
          facts: [
            `Clientes registrados activos: ${ctx.clients.filter((c) => c.active).length}.`,
            'No hay clientes con compras previas cuya última operación supere los 21 días.',
          ],
          estimates: [],
          recommendations: ['Asociá siempre el cliente en el Punto de Venta para detectar pérdidas de frecuencia a tiempo.'],
          sources: baseSources,
          suggestedAction: { label: 'Ver Clientes en Más', tab: 'more' },
        };
      }

      const target = lapsedClients[0].client;
      const rendered = renderCommunicationTemplate('promotion', {
        businessName: ctx.business.name,
        currency,
        client: target,
        products: activeProducts.slice(0, 3),
        customNote: '¡Te extrañamos! Respondé este mensaje si querés reservar tu pedido.',
      });

      return {
        id,
        question,
        intent,
        headline: `${lapsedClients.length} cliente(s) sin compras en los últimos ${inactiveDaysThreshold} días`,
        facts: lapsedClients.slice(0, 5).map(({ client, stats }) => {
          const daysAgo = stats.lastPurchaseAt
            ? Math.round((now.getTime() - stats.lastPurchaseAt.getTime()) / (24 * 60 * 60 * 1000))
            : null;
          return `• ${client.name}: ${stats.purchasesCount} compra(s) (${fmt(stats.totalSpent, currency)})${daysAgo !== null ? ` · última hace ${daysAgo} días` : ' · sin compras registradas'}.`;
        }),
        estimates: [
          'Contactar clientes conocidos con una promoción concreta suele recuperar ventas más rápido que captar clientes nuevos.',
        ],
        recommendations: [
          'Enviá una promo o descuento personalizado por WhatsApp desde el Centro de Comunicaciones.',
        ],
        sources: baseSources,
        suggestedAction: { label: 'Contactar por WhatsApp', tab: 'communications' },
        suggestedCommunicationDraft: {
          recipientType: 'client',
          recipientId: target.id,
          recipientName: target.name,
          recipientPhone: target.phone,
          recipientEmail: target.email,
          category: rendered.category,
          templateKey: 'promotion',
          subject: rendered.subject,
          message: rendered.message,
        },
      };
    }

    case 'purchases_plan': {
      const pendingList = (ctx.shoppingList ?? []).filter((i) => i.status !== 'purchased');
      const activeSchedules = (ctx.supplierSchedules ?? []).filter(
        (s) => s.status !== 'received' && s.status !== 'cancelled'
      );
      const estTotal = roundMoney(pendingList.reduce((acc, i) => acc + i.estimatedCost, 0));

      if (pendingList.length === 0 && activeSchedules.length === 0) {
        return {
          id,
          question,
          intent,
          headline: 'No tenés artículos pendientes en tu Lista de Compras ni entregas programadas',
          facts: [
            `Lista de compras activa: 0 ítems · Agenda de proveedores activa: 0 pedidos.`,
          ],
          estimates: [],
          recommendations: [
            'Planificá insumos y reposiciones en Inteligencia → Lista de Compras y Calendario de Proveedores.',
          ],
          sources: [
            `Lista de compras (${ctx.shoppingList?.length ?? 0})`,
            `Agenda proveedores (${ctx.supplierSchedules?.length ?? 0})`,
          ],
          suggestedAction: { label: 'Abrir Planificación de Compras', tab: 'intelligence' },
        };
      }

      return {
        id,
        question,
        intent,
        headline: `${pendingList.length} artículo(s) planificados (~${fmt(estTotal, currency)}) y ${activeSchedules.length} pedido(s) en agenda`,
        facts: [
          ...pendingList
            .slice(0, 4)
            .map(
              (it) =>
                `• ${it.name}: ${it.quantity} ${it.unit} (${fmt(it.estimatedCost, currency)})${it.supplierName ? ` · Prov: ${it.supplierName}` : ''}.`
            ),
          ...activeSchedules
            .slice(0, 3)
            .map(
              (s) =>
                `• Agenda ${s.supplierName}: entrega est. ${s.expectedDeliveryDate} (${s.items.length} ítem/s).`
            ),
        ],
        estimates: [
          'Recordá que la lista de compras es planificación: solo impacta en caja y stock cuando confirmás la compra real.',
        ],
        recommendations: [
          'Revisá los vencimientos próximos y enviá recordatorios a proveedores desde Comunicaciones si hace falta.',
        ],
        sources: [
          `Lista de compras (${ctx.shoppingList?.length ?? 0})`,
          `Agenda proveedores (${ctx.supplierSchedules?.length ?? 0})`,
        ],
        suggestedAction: { label: 'Ver Lista y Agenda', tab: 'intelligence' },
      };
    }

    case 'month_comparison': {
      const intel = computeCommercialIntelligence({
        sales: ctx.sales,
        salesWithItems: ctx.salesWithItems,
        products: ctx.products,
        clients: ctx.clients,
        period: 'monthly',
        modality: 'line',
        metric: 'revenue',
        now,
      });

      const deltaTxt =
        intel.revenueDeltaPct === null
          ? 'sin mes anterior comparable'
          : `${intel.revenueDeltaPct > 0 ? '+' : ''}${intel.revenueDeltaPct}% (${intel.revenueDeltaAmount >= 0 ? '+' : ''}${fmt(intel.revenueDeltaAmount, currency)})`;

      return {
        id,
        question,
        intent,
        headline: `${intel.rangeLabel}: ${fmt(intel.currentRevenue, currency)} (${deltaTxt})`,
        facts: [
          `Mes actual (${intel.rangeLabel}): ${fmt(intel.currentRevenue, currency)} en ${intel.operationsCount} operación(es).`,
          `Mes anterior (${intel.previousRangeLabel}): ${fmt(intel.previousRevenue, currency)} en ${intel.previousOperationsCount} operación(es).`,
          intel.estimatedProfit !== null
            ? `Ganancia bruta estimada del mes (ítems cargados): ${fmt(intel.estimatedProfit, currency)}.`
            : 'Ganancia bruta exacta pendiente de análisis de ítems vendidos.',
        ],
        estimates: [
          intel.insufficientComparisonNote ||
            'Comparación calculada entre los meses calendario completos registrados en Ventas.',
        ],
        recommendations: [
          intel.revenueDeltaPct !== null && intel.revenueDeltaPct < 0
            ? 'Identificá qué categoría cayó más en Inteligencia Comercial y reactivá clientes frecuentes.'
            : 'Acompañá el crecimiento protegiendo el stock mínimo de tus productos líderes.',
        ],
        sources: baseSources,
        suggestedAction: { label: 'Abrir Inteligencia Comercial', tab: 'intelligence' },
        ...(intel.insufficientComparisonNote
          ? { insufficientDataNote: intel.insufficientComparisonNote }
          : {}),
      };
    }

    case 'top_expenses': {
      const monthReport = computeFinancialReport({
        sales: ctx.sales,
        expenses: ctx.expenses,
        purchases: ctx.purchases,
        clients: ctx.clients,
        products: ctx.products,
        pricesIncludeTax: true,
        vatRatePct: 21,
        period: '30d',
        now,
      });

      const liq = computeLiquidityAndDebtIndicators({
        clients: ctx.clients,
        expenses: ctx.expenses,
        purchases: ctx.purchases,
        products: ctx.products,
      });

      if (monthReport.expensesByCategory.length === 0 && monthReport.pendingExpenses === 0) {
        return {
          id,
          question,
          intent,
          headline: 'No registraste gastos operativos en los últimos 30 días',
          facts: ['No hay gastos pagados ni pendientes dentro del período analizado.'],
          estimates: [],
          recommendations: ['Cargá alquiler, servicios, fletes o impuestos en Caja y Finanzas para medir tu resultado real.'],
          sources: baseSources,
          insufficientDataNote: 'Sin registros de gastos en los últimos 30 días.',
          suggestedAction: { label: 'Ir a Caja y Finanzas', tab: 'finance' },
        };
      }

      return {
        id,
        question,
        intent,
        headline: `Gastos pagados (30 días): ${fmt(monthReport.paidExpenses, currency)} · Pendientes: ${fmt(liq.pendingExpensesTotal, currency)}`,
        facts: monthReport.expensesByCategory
          .slice(0, 4)
          .map(
            (cat) =>
              `• ${cat.category}: ${fmt(cat.amount, currency)} (${cat.sharePct}% del gasto del mes, ${cat.count} mov.).`
          ),
        estimates: [
          monthReport.netSales > 0
            ? `Los gastos pagados absorben el ${roundMoney((monthReport.paidExpenses / monthReport.netSales) * 100)}% de las ventas de los últimos 30 días.`
            : 'Sin ventas en los últimos 30 días para calcular relación gasto/venta.',
        ],
        recommendations: [
          liq.overdueExpensesCount > 0
            ? `Priorizá ${liq.overdueExpensesCount} gasto(s) pendiente(s) con vencimiento cumplido.`
            : 'Registrá fechas de vencimiento en tus gastos pendientes para recibir avisos anticipados.',
        ],
        sources: baseSources,
        suggestedAction: { label: 'Ir a Caja y Finanzas', tab: 'finance' },
      };
    }

    case 'slow_products': {
      if (!ctx.salesWithItems || ctx.salesWithItems.length === 0) {
        const highStockProducts = [...activeProducts]
          .filter((p) => p.stock > 0)
          .sort((a, b) => b.stock * b.costPrice - a.stock * a.costPrice)
          .slice(0, 4);
        return {
          id,
          question,
          intent,
          headline: 'Todavía no hay historial detallado de ítems vendidos para medir rotación',
          facts:
            highStockProducts.length > 0
              ? highStockProducts.map(
                  (p) =>
                    `• Capital inmovilizado en ${p.name}: ${fmt(p.stock * p.costPrice, currency)} (${p.stock} ${p.unit} en stock).`
                )
              : ['No hay productos con stock valorizado registrado.'],
          estimates: [
            'Al analizar ítems de ventas reales se podrá distinguir exactamente qué productos no rotan.',
          ],
          recommendations: [
            'Presioná "Enriquecer con ítems vendidos" o registrá ventas desde POS para medir rotación exacta.',
          ],
          sources: baseSources,
          insufficientDataNote: 'Faltan ítems de venta analizados para determinar baja rotación con certeza.',
          suggestedAction: { label: 'Ver Catálogo', tab: 'catalog' },
        };
      }

      const soldMap = new Map<string, number>();
      for (const r of ranking) {
        soldMap.set(r.productId, r.unitsSold);
      }

      const slowRows = activeProducts
        .filter((p) => p.stock > 0)
        .map((p) => ({
          product: p,
          unitsSold: soldMap.get(p.id) ?? 0,
          immobilizedCost: roundMoney(p.stock * p.costPrice),
        }))
        .sort((a, b) =>
          a.unitsSold !== b.unitsSold
            ? a.unitsSold - b.unitsSold
            : b.immobilizedCost - a.immobilizedCost
        )
        .slice(0, 5);

      return {
        id,
        question,
        intent,
        headline: `${slowRows.filter((r) => r.unitsSold === 0).length} producto(s) con stock sin ventas en las últimas operaciones`,
        facts: slowRows.map(
          (r) =>
            `• ${r.product.name}: ${r.unitsSold} u. vendidas · stock ${r.product.stock} ${r.product.unit} (${fmt(r.immobilizedCost, currency)} inmovilizados).`
        ),
        estimates: [
          'Evaluado sobre las ventas recientes con detalle de ítems y existencias vigentes.',
        ],
        recommendations: [
          'Armá combos, promociones por WhatsApp o descuentos puntuales para liberar capital inmovilizado.',
          'Verificá si alguno de estos artículos tiene fecha de vencimiento próxima.',
        ],
        sources: [...baseSources, `Detalle de ítems (${ctx.salesWithItems.length} ventas)`],
        tableRows: slowRows.map((r) => ({
          label: r.product.name,
          value: `${r.unitsSold} u. vendidas`,
          note: `${fmt(r.immobilizedCost, currency)} en stock`,
        })),
        suggestedAction: { label: 'Promocionar en Comunicaciones', tab: 'communications' },
      };
    }

    case 'sales_comparison': {
      const comp = computeFinancialPeriodComparison({
        sales: ctx.sales,
        expenses: ctx.expenses,
        salesWithItems: ctx.salesWithItems,
        windowDays: 7,
        now,
      });

      const deltaText =
        comp.salesDeltaPct === null
          ? 'sin semana previa comparable'
          : `${comp.salesDeltaPct > 0 ? '+' : ''}${comp.salesDeltaPct}% (${comp.salesDeltaAmount >= 0 ? '+' : ''}${fmt(comp.salesDeltaAmount, currency)})`;

      return {
        id,
        question,
        intent,
        headline: `Últimos 7 días: ${fmt(comp.currentSalesTotal, currency)} (${deltaText})`,
        facts: [
          `Semana actual (últimos 7 días): ${fmt(comp.currentSalesTotal, currency)} en ${comp.currentSalesCount} venta(s).`,
          `Semana anterior (7 días previos): ${fmt(comp.previousSalesTotal, currency)} en ${comp.previousSalesCount} venta(s).`,
          `Gastos pagados semana actual: ${fmt(comp.currentExpensesPaid, currency)} vs. ${fmt(comp.previousExpensesPaid, currency)} la semana previa.`,
        ],
        estimates: [comp.clarificationNote],
        recommendations:
          comp.salesDeltaPct !== null && comp.salesDeltaPct < 0
            ? ['Revisá si hubo quiebres de stock en artículos líderes o días sin apertura de caja.']
            : ['Sostené el ritmo verificando stock de productos con mayor salida en Reposición.'],
        sources: baseSources,
        suggestedAction: { label: 'Ver Inteligencia Comercial', tab: 'intelligence' },
        ...(comp.previousSalesCount === 0
          ? { insufficientDataNote: 'Aún no hay suficientes ventas en los 7 días anteriores para comparar variación porcentual.' }
          : {}),
      };
    }

    case 'improve_profitability': {
      const belowCost = activeProducts.filter((p) => p.salePrice < p.costPrice);
      const lowMargin = activeProducts.filter(
        (p) => p.salePrice >= p.costPrice && calculateMarginStats(p.costPrice, p.salePrice).isLowMargin
      );
      const outCount = activeProducts.filter(
        (p) => getStockStatus(p.stock, p.minStock, ctx.business.lowStockThreshold) === 'out'
      ).length;
      const monthReport = computeFinancialReport({
        sales: ctx.sales,
        expenses: ctx.expenses,
        purchases: ctx.purchases,
        clients: ctx.clients,
        products: ctx.products,
        pricesIncludeTax: true,
        vatRatePct: 21,
        period: '30d',
        now,
      });

      return {
        id,
        question,
        intent,
        headline: 'Diagnóstico concreto para proteger y mejorar tu rentabilidad',
        facts: [
          `Productos con precio debajo del costo: ${belowCost.length}. Con margen menor al 15%: ${lowMargin.length}.`,
          `Productos sin stock (ventas perdidas potenciales): ${outCount}.`,
          `Cuentas por cobrar en la calle: ${fmt(monthReport.accountsReceivableTotal, currency)} (${monthReport.debtorsCount} clientes).`,
        ],
        estimates: [
          'Corregir márgenes negativos y reponer quiebres suele tener mayor impacto inmediato que ajustar gastos menores.',
        ],
        recommendations: [
          belowCost.length > 0
            ? `Actualizá urgente el precio de: ${belowCost.slice(0, 3).map((p) => p.name).join(', ')}.`
            : 'Usá el simulador de precio sugerido desde costo al recibir nuevas compras.',
          lowMargin.length > 0
            ? 'Revisá aumentos de costos en tus categorías de mayor rotación y simulá ajustes masivos.'
            : 'Mantené actualizados los costos cada vez que recibís mercadería de proveedores.',
          monthReport.accountsReceivableTotal > 0
            ? 'Enviá recordatorios de cobro con recibo por WhatsApp para acelerar liquidez.'
            : 'Seguí priorizando ventas al contado o acreditación inmediata.',
        ],
        sources: baseSources,
        suggestedAction: { label: 'Abrir Catálogo y Márgenes', tab: 'catalog' },
      };
    }

    case 'cash_differences': {
      const split = computeCashVsDigitalAndDiscrepancies(ctx.sales, ctx.cashSessions);
      const diffSessions = ctx.cashSessions.filter(
        (s) =>
          s.status === 'closed' &&
          typeof s.closingAmount === 'number' &&
          typeof s.expectedAmount === 'number' &&
          Math.abs(s.closingAmount - s.expectedAmount) >= 1
      );

      return {
        id,
        question,
        intent,
        headline:
          diffSessions.length > 0
            ? `Se detectaron ${diffSessions.length} cierre(s) de caja con diferencia`
            : 'No hay diferencias registradas en los cierres de caja recientes',
        facts: [
          `Cierres revisados: ${split.closedSessionsCount}. Con diferencia: ${split.sessionsWithDiscrepancyCount}.`,
          `Desvío acumulado neto: ${fmt(split.netCashDiscrepancy, currency)}.`,
          ...diffSessions.slice(0, 3).map(
            (s) =>
              `• Turno cerrado: esperado ${fmt(s.expectedAmount ?? 0, currency)} vs. contado ${fmt(s.closingAmount ?? 0, currency)} (dif. ${fmt(roundMoney((s.closingAmount ?? 0) - (s.expectedAmount ?? 0)), currency)}).`
          ),
        ],
        estimates: [
          'Las diferencias suelen originarse en retiros manuales sin registrar o vueltos mal contados.',
        ],
        recommendations: [
          'Registrá siempre todo retiro o ingreso manual en Caja y Finanzas antes de cerrar el turno.',
        ],
        sources: [...baseSources, `Sesiones de caja (${ctx.cashSessions.length})`],
        suggestedAction: { label: 'Revisar Cierres de Caja', tab: 'finance' },
      };
    }

    case 'alerts_overview': {
      const activeAlerts = (ctx.alerts ?? []).filter((a) => a.status !== 'dismissed');
      const critical = activeAlerts.filter((a) => a.severity === 'critical');
      return {
        id,
        question,
        intent,
        headline: `${activeAlerts.length} alerta(s) activa(s) · ${critical.length} crítica(s)`,
        facts:
          activeAlerts.length > 0
            ? activeAlerts.slice(0, 5).map((a) => `• [${a.severity.toUpperCase()}] ${a.title}: ${a.message}`)
            : ['No tenés alertas pendientes en el centro de notificaciones.'],
        estimates: [],
        recommendations: [
          'Abrí "Alertas" para filtrar por categoría, marcar como leídas o resolver cada punto.',
        ],
        sources: [...baseSources, `Centro de Alertas (${activeAlerts.length} activas)`],
        suggestedAction: { label: 'Abrir Centro de Alertas', tab: 'alerts' },
      };
    }

    case 'staff_count': {
      if (!isStaffManager) {
        return {
          id,
          question,
          intent,
          headline: 'Nómina completa disponible solo para Dueño, Administrador o Encargado',
          facts: ['Por privacidad del equipo, no se expone el listado total de legajos a este rol.'],
          estimates: [],
          recommendations: ['Consultá únicamente tus propios turnos o tareas en el módulo Personal.'],
          sources: ['Control de acceso Personal (RBAC)'],
          suggestedAction: { label: 'Abrir Personal', tab: 'staff' },
        };
      }
      const emps = ctx.employees ?? [];
      const active = emps.filter((e) => e.status === 'active');
      const onLeave = emps.filter((e) => e.status === 'on_leave');
      const suspended = emps.filter((e) => e.status === 'suspended');
      const inactive = emps.filter((e) => e.status === 'inactive');
      const linked = emps.filter((e) => e.status !== 'inactive' && Boolean(e.linkedUserId));
      return {
        id,
        question,
        intent,
        headline: `${emps.length - inactive.length} empleado(s) vigentes registrados (${active.length} activos)`,
        facts: [
          `Activos: ${active.length} · Con licencia: ${onLeave.length} · Suspendidos: ${suspended.length} · Bajas históricas: ${inactive.length}.`,
          `Con cuenta ENB vinculada para autogestión: ${linked.length} de ${emps.length - inactive.length} vigentes.`,
        ],
        estimates: [
          'Los empleados dados de baja lógica se conservan fuera del cupo activo para proteger el historial comercial.',
        ],
        recommendations: [
          emps.length === 0
            ? 'Registrá a tus primeros integrantes desde Más → Personal.'
            : 'Revisá puestos y horarios habituales desde cada ficha individual.',
        ],
        sources: [`Módulo Personal (${emps.length} legajos)`],
        tableRows: active.slice(0, 6).map((e) => ({
          label: e.fullName,
          value: e.jobRole,
          note: e.linkedUserId ? 'Cuenta vinculada' : 'Sin login',
        })),
        suggestedAction: { label: 'Ir a Personal', tab: 'staff' },
      };
    }

    case 'staff_tomorrow': {
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const tomorrowIso = getTodayIsoDate(tomorrow);
      const allTomorrow = (ctx.workSchedules ?? []).filter((s) => s.dateIso === tomorrowIso);
      const scoped = isStaffManager
        ? allTomorrow
        : allTomorrow.filter((s) => ctx.actorUserId && s.linkedUserId === ctx.actorUserId);
      const sorted = [...scoped].sort((a, b) => a.startTime.localeCompare(b.startTime));

      return {
        id,
        question,
        intent,
        headline:
          sorted.length > 0
            ? `${sorted.length} turno(s) programado(s) para mañana (${tomorrowIso})`
            : `No hay turnos programados para mañana (${tomorrowIso})`,
        facts:
          sorted.length > 0
            ? sorted.map(
                (s) =>
                  `• ${s.employeeName}: ${s.startTime} a ${s.endTime}${s.shiftRole ? ` (${s.shiftRole})` : ''}${s.replacementEmployeeName ? ` · Reemplaza: ${s.replacementEmployeeName}` : ''}.`
              )
            : [`No se encontraron turnos asignados en la grilla para el ${tomorrowIso}.`],
        estimates: [],
        recommendations: [
          'Confirmá o editá horarios en Personal → Horarios y Turnos (todo cambio queda auditado).',
        ],
        sources: [`Grilla de Horarios (${ctx.workSchedules?.length ?? 0} turnos)`],
        suggestedAction: { label: 'Ver Horarios', tab: 'staff' },
      };
    }

    case 'staff_week_shifts': {
      const todayIso = getTodayIsoDate(now);
      const weekDates = new Set(getWeekDateIsos(todayIso));
      const allWeek = (ctx.workSchedules ?? []).filter((s) => weekDates.has(s.dateIso));
      const scoped = isStaffManager
        ? allWeek
        : allWeek.filter((s) => ctx.actorUserId && s.linkedUserId === ctx.actorUserId);
      const sorted = [...scoped].sort((a, b) =>
        a.dateIso !== b.dateIso
          ? a.dateIso.localeCompare(b.dateIso)
          : a.startTime.localeCompare(b.startTime)
      );

      return {
        id,
        question,
        intent,
        headline: `Esta semana hay ${sorted.length} turno(s) organizado(s)`,
        facts:
          sorted.length > 0
            ? sorted.slice(0, 8).map(
                (s) =>
                  `• ${s.dateIso} · ${s.employeeName}: ${s.startTime}-${s.endTime}${s.shiftRole ? ` (${s.shiftRole})` : ''}.`
              )
            : ['Todavía no cargaste turnos para la semana actual en Personal.'],
        estimates: [],
        recommendations: [
          'El sistema valida automáticamente que no existan superposiciones horarias para un mismo empleado.',
        ],
        sources: [`Horarios de la semana (${sorted.length} turnos)`],
        tableRows: sorted.slice(0, 6).map((s) => ({
          label: `${s.dateIso} · ${s.employeeName}`,
          value: `${s.startTime}–${s.endTime}`,
          note: s.shiftRole || 'Turno regular',
        })),
        suggestedAction: { label: 'Abrir Calendario Semanal', tab: 'staff' },
      };
    }

    case 'staff_pending_tasks': {
      const todayIso = getTodayIsoDate(now);
      const activeTasks = (ctx.staffTasks ?? []).filter(
        (t) => t.status !== 'completed' && t.status !== 'cancelled'
      );
      const scoped = isStaffManager
        ? activeTasks
        : activeTasks.filter((t) => ctx.actorUserId && t.assigneeUserIds.includes(ctx.actorUserId));
      const overdueCount = scoped.filter(
        (t) => resolveEffectiveTaskStatus(t, todayIso) === 'overdue'
      ).length;

      return {
        id,
        question,
        intent,
        headline:
          scoped.length > 0
            ? `${scoped.length} tarea(s) operativa(s) pendiente(s) (${overdueCount} vencida(s))`
            : 'No hay tareas operativas pendientes en este momento',
        facts:
          scoped.length > 0
            ? scoped.slice(0, 6).map((t) => {
                const eff = resolveEffectiveTaskStatus(t, todayIso);
                return `• [${eff === 'overdue' ? 'VENCIDA' : t.priority.toUpperCase()}] ${t.title} — ${t.assigneeNames.join(', ')} (vence ${t.dueDateIso}).`;
              })
            : ['Todas las tareas registradas figuran completadas o canceladas.'],
        estimates: [],
        recommendations: [
          'Las tareas solo pasan a completadas mediante confirmación explícita de un usuario.',
        ],
        sources: [`Tareas de Personal (${ctx.staffTasks?.length ?? 0})`],
        suggestedAction: { label: 'Ver Tareas', tab: 'staff' },
      };
    }

    case 'staff_hours_month': {
      const monthPrefix = getTodayIsoDate(now).slice(0, 7);
      const qNorm = normalizeSpanish(question);
      const allAtt = (ctx.attendanceRecords ?? []).filter((a) =>
        a.workDateIso.startsWith(monthPrefix)
      );
      const scopedAtt = isStaffManager
        ? allAtt
        : allAtt.filter((a) => ctx.actorUserId && a.linkedUserId === ctx.actorUserId);

      const emps = isStaffManager
        ? ctx.employees ?? []
        : (ctx.employees ?? []).filter((e) => ctx.actorUserId && e.linkedUserId === ctx.actorUserId);

      const matchedEmp = emps.find((e) => {
        const first = normalizeSpanish(e.fullName.split(' ')[0] || '');
        const full = normalizeSpanish(e.fullName);
        return (full && qNorm.includes(full)) || (first.length >= 3 && qNorm.includes(first));
      });

      const targetRecords = matchedEmp
        ? scopedAtt.filter((a) => a.employeeId === matchedEmp.id)
        : scopedAtt;

      const byEmp = new Map<string, { name: string; minutes: number; shifts: number; lates: number }>();
      for (const a of targetRecords) {
        const cur = byEmp.get(a.employeeId) ?? {
          name: a.employeeName,
          minutes: 0,
          shifts: 0,
          lates: 0,
        };
        cur.minutes += a.workedMinutes ?? 0;
        if (a.status === 'completed' || a.status === 'open') cur.shifts += 1;
        if ((a.lateMinutes ?? 0) > 0) cur.lates += 1;
        byEmp.set(a.employeeId, cur);
      }
      const rows = Array.from(byEmp.values()).sort((a, b) => b.minutes - a.minutes);
      const totalMinutes = rows.reduce((acc, r) => acc + r.minutes, 0);

      return {
        id,
        question,
        intent,
        headline: matchedEmp
          ? `${matchedEmp.fullName}: ${formatMinutesAsHours(totalMinutes)} registradas en ${monthPrefix}`
          : `Horas registradas en ${monthPrefix}: ${formatMinutesAsHours(totalMinutes)}`,
        facts:
          rows.length > 0
            ? rows.slice(0, 6).map(
                (r) =>
                  `• ${r.name}: ${formatMinutesAsHours(r.minutes)} en ${r.shifts} jornada(s)${r.lates > 0 ? ` (${r.lates} llegada/s tarde)` : ''}.`
              )
            : [`No hay jornadas registradas con horas computadas en ${monthPrefix}.`],
        estimates: [
          'Cálculo basado en marcas de entrada/salida cerradas dentro de ENB (registro operativo, no reloj homologado legalmente).',
        ],
        recommendations: [
          'Revisá fichajes abiertos o solicitudes de corrección en Personal → Asistencia.',
        ],
        sources: [`Asistencias del mes ${monthPrefix} (${targetRecords.length} registros)`],
        suggestedAction: { label: 'Abrir Asistencia', tab: 'staff' },
      };
    }

    case 'staff_pending_requests': {
      const pending = (ctx.staffRequests ?? []).filter((r) => r.status === 'pending');
      const scoped = isStaffManager
        ? pending
        : pending.filter((r) => ctx.actorUserId && r.linkedUserId === ctx.actorUserId);
      return {
        id,
        question,
        intent,
        headline:
          scoped.length > 0
            ? `${scoped.length} solicitud(es) de permiso/licencia pendiente(s)`
            : 'No hay solicitudes de permiso pendientes de revisión',
        facts:
          scoped.length > 0
            ? scoped.slice(0, 5).map(
                (r) =>
                  `• ${r.employeeName}: ${r.startDateIso}${r.endDateIso ? ` al ${r.endDateIso}` : ''} — ${r.reason}`
              )
            : ['Todas las solicitudes presentadas fueron resueltas.'],
        estimates: [],
        recommendations: [
          isStaffManager
            ? 'Aprobá o rechazá las solicitudes dejando nota de resolución desde Personal → Solicitudes.'
            : 'Podés consultar el estado de tus solicitudes o enviar una nueva desde Mi Portal.',
        ],
        sources: [`Solicitudes (${ctx.staffRequests?.length ?? 0})`],
        suggestedAction: { label: 'Ir a Solicitudes', tab: 'staff' },
      };
    }

    case 'staff_advances_month': {
      if (!isStaffEconomicsAllowed) {
        return {
          id,
          question,
          intent,
          headline: 'Información económica de personal restringida',
          facts: [
            'Los sueldos, anticipos, adelantos y movimientos económicos privados del personal solo pueden ser consultados por Dueño o Administrador.',
          ],
          estimates: [],
          recommendations: [
            'Por privacidad interna, esta consulta está bloqueada para el rol actual.',
          ],
          sources: ['Regla de privacidad económica de Personal'],
          suggestedAction: { label: 'Volver a Personal', tab: 'staff' },
        };
      }
      const monthPrefix = getTodayIsoDate(now).slice(0, 7);
      const monthPayments = (ctx.staffPayments ?? []).filter(
        (p) => p.status !== 'voided' && p.paymentDate.startsWith(monthPrefix)
      );
      const advances = monthPayments.filter(
        (p) => p.conceptType === 'advance' || p.conceptType === 'loan'
      );
      const advancesTotal = roundMoney(advances.reduce((acc, p) => acc + p.amount, 0));
      const allPaidTotal = roundMoney(
        monthPayments.filter((p) => p.status === 'paid').reduce((acc, p) => acc + p.amount, 0)
      );

      return {
        id,
        question,
        intent,
        headline: `Anticipos y adelantos en ${monthPrefix}: ${fmt(advancesTotal, currency)} (${advances.length} mov.)`,
        facts: [
          `Total en anticipos/adelantos registrados este mes: ${fmt(advancesTotal, currency)}.`,
          `Total general pagado al equipo en ${monthPrefix} (incluye sueldos/bonos): ${fmt(allPaidTotal, currency)}.`,
          ...advances.slice(0, 4).map(
            (p) => `• ${p.employeeName}: ${fmt(p.amount, currency)} (${p.paymentDate}) — ${p.description}`
          ),
        ],
        estimates: [
          'Recordatorio: el registro económico interno de ENB no reemplaza liquidación legal ni recibos oficiales de sueldo.',
        ],
        recommendations: [
          'Revisá los movimientos vinculados a Caja/Gastos desde Personal → Economía (solo Dueño/Admin).',
        ],
        sources: [`Movimientos económicos de Personal (${monthPayments.length})`],
        suggestedAction: { label: 'Abrir Economía de Personal', tab: 'staff' },
      };
    }

    case 'staff_top_operations': {
      if (!isStaffManager) {
        return {
          id,
          question,
          intent,
          headline: 'Ranking comercial del equipo disponible solo para Dueño, Admin o Encargado',
          facts: ['No se muestran comparativas comerciales entre integrantes para tu rol actual.'],
          estimates: [],
          recommendations: [],
          sources: ['Control de acceso Personal (RBAC)'],
          suggestedAction: { label: 'Ir a Personal', tab: 'staff' },
        };
      }
      const perf = computeEmployeePerformanceMetrics({
        employees: (ctx.employees ?? []).filter((e) => e.status !== 'inactive'),
        sales: ctx.sales,
        salesWithItems: ctx.salesWithItems,
        tasks: ctx.staffTasks ?? [],
        attendanceRecords: ctx.attendanceRecords ?? [],
        periodDays: 30,
        now,
      })
        .filter((m) => m.attributedSalesCount > 0 || m.registeredSalesCount > 0)
        .sort((a, b) => b.attributedSalesCount - a.attributedSalesCount || b.revenueAttributed - a.revenueAttributed);

      if (perf.length === 0) {
        return {
          id,
          question,
          intent,
          headline: 'Sin operaciones atribuibles a empleados en los últimos 30 días',
          facts: [
            'No hay ventas con vendedor atribuido en POS ni registradas por cuentas de empleados vinculadas en este período.',
          ],
          estimates: [],
          recommendations: [
            'En Punto de Venta podés seleccionar el vendedor atribuido o vincular la cuenta ENB de cada empleado.',
          ],
          sources: [`Ventas (${ctx.sales.length}) · Empleados (${ctx.employees?.length ?? 0})`],
          suggestedAction: { label: 'Ver Desempeño', tab: 'staff' },
        };
      }

      const top = perf[0];
      return {
        id,
        question,
        intent,
        headline: `${top.employeeName}: ${top.attributedSalesCount} operación(es) atribuida(s) (${fmt(top.revenueAttributed, currency)})`,
        facts: perf.slice(0, 5).map(
          (m, idx) =>
            `${idx + 1}. ${m.employeeName}: ${m.attributedSalesCount} venta(s) · ${fmt(m.revenueAttributed, currency)} (ticket prom. ${fmt(m.averageTicket, currency)}) · Fuente: ${m.attributionSourceNote}.`
        ),
        estimates: [
          'Cálculo verificable: excluye ventas anuladas, no duplica ventas multi-ítem y separa facturación de ganancia.',
        ],
        recommendations: [
          'Consultá el detalle completo de tareas cumplidas, puntualidad y ventas en Personal → Desempeño.',
        ],
        sources: [`Ventas válidas (${ctx.sales.filter((s) => s.status !== 'voided').length}) · Personal`],
        tableRows: perf.slice(0, 5).map((m) => ({
          label: m.employeeName,
          value: `${m.attributedSalesCount} ops.`,
          note: fmt(m.revenueAttributed, currency),
        })),
        suggestedAction: { label: 'Ver Desempeño', tab: 'staff' },
      };
    }

    case 'labor_hire_cashier': {
      if (!isStaffEconomicsAllowed) {
        return {
          id,
          question,
          intent,
          headline: 'Consulta salarial y de contratación restringida',
          facts: [
            'Las escalas salariales, simulaciones de contratación y presupuestos de nómina solo pueden ser consultados por Dueño o Administrador.',
          ],
          estimates: [],
          recommendations: ['Solicitá esta simulación desde una cuenta con rol Dueño o Administrador.'],
          sources: ['Control de privacidad económica Personal (RBAC)'],
          suggestedAction: { label: 'Volver a Personal', tab: 'staff' },
        };
      }

      const qNorm = normalizeSpanish(question);
      const detectedActivity: StoreActivityType | null =
        /supermercado|mercado/.test(qNorm)
          ? 'supermercado'
          : /almacen|despensa/.test(qNorm)
            ? 'almacen'
            : /kiosco|drugstore/.test(qNorm)
              ? 'kiosco'
              : /autoservicio|minimercado/.test(qNorm)
                ? 'autoservicio'
                : /indumentaria|ropa|calzado/.test(qNorm)
                  ? 'indumentaria'
                  : /farmacia/.test(qNorm)
                    ? 'farmacia'
                    : /gastron|bar|cafe|restaurante/.test(qNorm)
                      ? 'gastronomia'
                      : /panader|confiter/.test(qNorm)
                        ? 'panaderia'
                        : /helader|pizz/.test(qNorm)
                          ? 'heladeria'
                          : null;

      if (!detectedActivity) {
        return {
          id,
          question,
          intent,
          headline: 'Guía progresiva para estimar salario de contratación',
          facts: [
            'No asumimos el convenio solo por el nombre del puesto: en Argentina depende de la actividad principal del comercio, la jurisdicción y las tareas reales.',
            'Para darte una estimación precisa necesito confirmar: 1) Actividad del comercio (supermercado, almacén, gastronomía, farmacia, etc.), 2) Jornada (completa 48h o parcial <32h), 3) Antigüedad y adicionales (presentismo, fallo de caja).',
          ],
          estimates: [
            'Como referencia inicial, si el comercio encuadra en CCT 130/75 (Empleados de Comercio), podés usar el simulador guiado paso a paso aquí mismo o en Personal → Convenios y sueldos.',
            LABOR_DISCLAIMER_TEXT,
          ],
          recommendations: [
            'Usá el Simulador guiado de 8 pasos en este chat o en Personal → Convenios y sueldos para ver Bruto, Retenciones, Neto y Costo Total Empleador separados.',
          ],
          sources: ['Catálogo CCT Argentina (LCT + CCT 130/75 / 389/04 / 659/13 / 272/96)'],
          suggestedAction: { label: 'Abrir Convenios y Sueldos', tab: 'staff' },
        };
      }

      const isPartTime = /media jornada|part time|tiempo parcial|24\s*h|30\s*h/.test(qNorm);
      const rec = recommendCctByStoreActivity({
        activity: detectedActivity,
        jobTitleHint: question,
      });
      const sim = calculateGuidedSalaryEstimate({
        storeActivity: detectedActivity,
        cctId: rec.primaryCctId,
        categoryId: rec.suggestedCategoryId,
        workdayMode: isPartTime ? 'part_time' : 'full_time',
        weeklyHours: isPartTime ? 24 : 48,
        seniorityYears: 0,
        includePresentismo: true,
        includeFalloDeCaja: /caj/.test(qNorm),
        isPymeEmployer: true,
        referenceDateIso: getTodayIsoDate(now),
      });

      if (!sim.ok) {
        return {
          id,
          question,
          intent,
          headline: 'No se pudo calcular la estimación orientativa',
          facts: [sim.error],
          estimates: [LABOR_DISCLAIMER_TEXT],
          recommendations: ['Revisá los parámetros en Personal → Convenios y sueldos.'],
          sources: ['Motor laboral Argentina'],
          suggestedAction: { label: 'Ir a Convenios', tab: 'staff' },
        };
      }

      return {
        id,
        question,
        intent,
        headline: `Estimación orientativa (${sim.cct.number} · ${sim.category.code} · ${isPartTime ? '24h parcial' : 'Jornada completa'})`,
        facts: [
          `Actividad detectada: ${detectedActivity} → ${rec.explanation}`,
          `Sueldo Bruto Estimado: ${fmt(sim.grossTotal, currency)} (Remunerativo ${fmt(sim.remunerativeSubtotal, currency)} + No Remunerativo ${fmt(sim.nonRemunerativeSubtotal, currency)}).`,
          `Retenciones estimadas al trabajador: -${fmt(sim.deductions.totalDeductions, currency)} → Sueldo Neto Estimado: ${fmt(sim.estimatedNetSalary, currency)}.`,
          `Costo Total Estimado para el Empleador (PyME): ${fmt(sim.estimatedEmployerTotalCost, currency)}/mes (incluye contribuciones patronales est. ${fmt(sim.employerContributions.totalEmployerContributions, currency)}).`,
        ],
        estimates: [
          `Paso siguiente para afinar: confirmá categoría exacta (${sim.category.name} — no puede rebajarse si realiza tareas de mayor jerarquía), horas semanales, fallo de caja y provincia.`,
          ...sim.audit.warnings,
          LABOR_DISCLAIMER_TEXT,
        ],
        recommendations: [
          'Abrí el Asistente de 8 pasos arriba en este chat o en Personal → Convenios y sueldos para ajustar horas, antigüedad, zona y guardar/imprimir el presupuesto.',
        ],
        sources: [sim.audit.sourceUsed, `Vigencia: ${sim.audit.validPeriod}`],
        tableRows: [
          { label: 'Básico proporcional', value: fmt(sim.basicProportional, currency) },
          { label: 'Presentismo / Adicionales rem.', value: fmt(sim.presentismoAmount + sim.falloDeCajaAmount, currency) },
          { label: 'Sumas No Remunerativas', value: fmt(sim.nonRemunerativeSubtotal, currency) },
          { label: 'Sueldo Bruto Estimado', value: fmt(sim.grossTotal, currency), note: 'Base antes de retenciones' },
          { label: 'Sueldo Neto Estimado', value: fmt(sim.estimatedNetSalary, currency), note: 'De bolsillo aprox.' },
          { label: 'Costo Total Empleador (PyME)', value: fmt(sim.estimatedEmployerTotalCost, currency), note: 'Incluye cargas patronales' },
        ],
        suggestedAction: { label: 'Ajustar en Convenios y sueldos', tab: 'staff' },
      };
    }

    case 'labor_cct_scale': {
      if (!isStaffEconomicsAllowed) {
        return {
          id,
          question,
          intent,
          headline: 'Consulta de escalas salariales restringida',
          facts: ['Las escalas salariales internas están habilitadas únicamente para Dueño y Administrador.'],
          estimates: [],
          recommendations: [],
          sources: ['Control de acceso Personal (RBAC)'],
          suggestedAction: { label: 'Volver a Personal', tab: 'staff' },
        };
      }
      const qNorm = normalizeSpanish(question);
      const matchedCct =
        ARGENTINE_CCT_CATALOG.find(
          (c) =>
            (qNorm.includes('farmacia') && c.id === 'cct-659-13') ||
            ((qNorm.includes('gastronom') || qNorm.includes('uthgra')) && c.id === 'cct-389-04') ||
            ((qNorm.includes('pasteler') || qNorm.includes('panad') || qNorm.includes('helad')) && c.id === 'cct-272-96')
        ) ?? getCctById('cct-130-75')!;

      const refIso = getTodayIsoDate(now);
      const { scale, isExpired } = resolveCctScale(matchedCct, { referenceDateIso: refIso });

      return {
        id,
        question,
        intent,
        headline: `${matchedCct.number} — ${matchedCct.name} (${scale.agreementName})`,
        facts: [
          `Vigencia de la escala cargada: ${scale.effectiveFrom} al ${scale.effectiveTo} (${isExpired ? 'ESCALA VENCIDA — verificar actualización' : 'Vigente según fecha de referencia'}).`,
          `Ámbito: ${matchedCct.territorialScope}.`,
          ...scale.categories.slice(0, 5).map(
            (cat) =>
              `• ${cat.code}: Básico ${fmt(cat.basicSalary, currency)}${cat.nonRemunerativeFixed > 0 ? ` + NR ${fmt(cat.nonRemunerativeFixed, currency)}` : ''}.`
          ),
        ],
        estimates: [
          `Adicionales clave: ${matchedCct.additionals.map((a) => a.name).join(' · ')}.`,
          LABOR_DISCLAIMER_TEXT,
        ],
        recommendations: [
          'Consultá todas las categorías, acuerdos posteriores y descargá escalas en Personal → Convenios y sueldos.',
        ],
        sources: [scale.resolutionOrHomologationNote, matchedCct.officialReferenceUrl],
        tableRows: scale.categories.slice(0, 6).map((cat) => ({
          label: cat.code,
          value: fmt(cat.basicSalary + cat.nonRemunerativeFixed, currency),
          note: `Básico ${fmt(cat.basicSalary, currency)}`,
        })),
        suggestedAction: { label: 'Abrir Buscador de Convenios', tab: 'staff' },
      };
    }

    case 'labor_overtime_cost': {
      if (!isStaffEconomicsAllowed) {
        return {
          id,
          question,
          intent,
          headline: 'Costo de horas extras restringido a Dueño y Administrador',
          facts: ['El costo monetario de horas extras es información salarial privada del negocio.'],
          estimates: [],
          recommendations: [],
          sources: ['Control de acceso Personal (RBAC)'],
          suggestedAction: { label: 'Volver a Personal', tab: 'staff' },
        };
      }
      const todayIso = getTodayIsoDate(now);
      const weekDates = new Set(getWeekDateIsos(todayIso));
      const weekRecords = (ctx.attendanceRecords ?? []).filter((a) =>
        weekDates.has(a.workDateIso)
      );
      const activeEmps = (ctx.employees ?? []).filter((e) => e.status !== 'inactive');

      let totalExtraHours = 0;
      let totalEstimatedExtraCost = 0;
      const empSummaries: string[] = [];

      for (const emp of activeEmps) {
        const empAtt = weekRecords.filter((a) => a.employeeId === emp.id && (a.workedMinutes ?? 0) > 0);
        const totalMin = empAtt.reduce((acc, a) => acc + (a.workedMinutes ?? 0), 0);
        const standardWeeklyMin = (emp.weeklyHours ?? (emp.workdayType === 'part_time' ? 24 : 48)) * 60;
        const extraHours = Math.max(0, roundMoney((totalMin - standardWeeklyMin) / 60));
        if (extraHours > 0) {
          totalExtraHours += extraHours;
          const baseMonthly = emp.agreedBaseRemuneration ?? 1396165;
          const ot = calculateOvertimeEstimate({
            monthlyComputableRemunerative: baseMonthly,
            overtime50Hours: extraHours,
            overtime100Hours: 0,
            referenceDateIso: todayIso,
          });
          totalEstimatedExtraCost += ot.totalExtraMonetaryPay;
          empSummaries.push(
            `• ${emp.fullName}: ${extraHours} h extra aprox. (${fmt(ot.totalExtraMonetaryPay, currency)} al 50% ref.).`
          );
        }
      }

      return {
        id,
        question,
        intent,
        headline:
          totalExtraHours > 0
            ? `Horas extras estimadas esta semana: ${roundMoney(totalExtraHours)} h (${fmt(roundMoney(totalEstimatedExtraCost), currency)} ref.)`
            : 'No se registran excedentes semanales en fichajes de esta semana',
        facts:
          empSummaries.length > 0
            ? empSummaries
            : [
                `Se analizaron ${weekRecords.length} registro(s) de asistencia de la semana actual sin superar la jornada semanal configurada.`,
              ],
        estimates: [
          'Referencia calculada al +50% sobre remuneración base cargada (o escala Cajero A si el legajo no tiene remuneración cargada). Sábados post 13h, domingos y feriados llevan +100%.',
          'Ley 27.802: si existe banco de horas / francos compensatorios pactado por CCT, pueden compensarse con descanso en lugar de pago extra.',
          LABOR_DISCLAIMER_TEXT,
        ],
        recommendations: [
          'Simulá horas al 50%, 100%, nocturnidad y banco de horas en Personal → Convenios y sueldos → Horas extras.',
        ],
        sources: [`Asistencia semanal (${weekRecords.length} registros) · LCT / Ley 27.802`],
        suggestedAction: { label: 'Abrir Calculadora Horas Extras', tab: 'staff' },
      };
    }

    case 'labor_sac_budget': {
      if (!isStaffEconomicsAllowed) {
        return {
          id,
          question,
          intent,
          headline: 'Presupuesto de aguinaldo (SAC) restringido a Dueño y Administrador',
          facts: ['La previsión económica de aguinaldo y sueldos es visible únicamente para Dueño y Administrador.'],
          estimates: [],
          recommendations: [],
          sources: ['Control de acceso Personal (RBAC)'],
          suggestedAction: { label: 'Volver a Personal', tab: 'staff' },
        };
      }
      const todayIso = getTodayIsoDate(now);
      const year = now.getFullYear();
      const semester: 1 | 2 = now.getMonth() < 6 ? 1 : 2;
      const activeEmps = (ctx.employees ?? []).filter((e) => e.status !== 'inactive');
      let totalSacGross = 0;
      const rows: CopilotTableRow[] = [];

      for (const emp of activeEmps) {
        if (typeof emp.agreedBaseRemuneration === 'number' && emp.agreedBaseRemuneration > 0) {
          const monthlyMult =
            emp.agreedPayFrequency === 'biweekly'
              ? 2
              : emp.agreedPayFrequency === 'weekly'
                ? 4.33
                : 1;
          const monthlyRem = roundMoney(emp.agreedBaseRemuneration * monthlyMult);
          const sac = calculateSacEstimate({
            year,
            semester,
            hireDateIso: emp.hireDate || `${year}-01-01`,
            highestMonthlyRemunerative: monthlyRem,
            referenceDateIso: todayIso,
          });
          totalSacGross += sac.sacGrossAmount;
          rows.push({
            label: emp.fullName,
            value: fmt(sac.sacGrossAmount, currency),
            note: sac.isProportional
              ? `Proporcional ${sac.daysWorkedInSemester}/${sac.totalDaysInSemester}d`
              : 'Semestre completo',
          });
        }
      }

      const totalWithContribRef = roundMoney(totalSacGross * 1.26);
      const budget = computeStaffPayrollBudgetSummary(ctx.employees ?? []);

      return {
        id,
        question,
        intent,
        headline:
          rows.length > 0
            ? `Previsión orientativa próximo SAC (${semester}° sem. ${year}): ${fmt(roundMoney(totalSacGross), currency)} bruto`
            : 'Cargá remuneraciones base en los legajos para estimar el aguinaldo del equipo',
        facts:
          rows.length > 0
            ? [
                `Empleados activos con remuneración cargada: ${budget.employeesWithSalaryCount} de ${budget.activeEmployeesCount}.`,
                `SAC bruto estimado total: ${fmt(roundMoney(totalSacGross), currency)} | Con cargas patronales PyME est. (~26%): ${fmt(totalWithContribRef, currency)}.`,
                `Fecha legal de pago (${semester === 1 ? '1° cuota' : '2° cuota'}): ${semester === 1 ? `30/06/${year}` : `18/12/${year}`} (Ley 27.073).`,
              ]
            : ['Ningún legajo activo tiene remuneración base cargada todavía.'],
        estimates: [
          'El SAC real depende de la mayor remuneración mensual devengada en todo el semestre (incluyendo horas extras, comisiones y presentismo), no solo del sueldo base actual.',
          LABOR_DISCLAIMER_TEXT,
        ],
        recommendations: [
          'Simulá caso por caso incluyendo mejores haberes del semestre en Personal → Convenios y sueldos → Aguinaldo (SAC).',
        ],
        sources: [`Legajos activos (${activeEmps.length}) · Ley 27.073`],
        tableRows: rows.slice(0, 6),
        suggestedAction: { label: 'Abrir Calculadora SAC', tab: 'staff' },
      };
    }

    case 'labor_part_time_comparison': {
      if (!isStaffEconomicsAllowed) {
        return {
          id,
          question,
          intent,
          headline: 'Comparativa salarial restringida a Dueño y Administrador',
          facts: ['Las comparativas de costos salariales son exclusivas de Dueño y Administrador.'],
          estimates: [],
          recommendations: [],
          sources: ['Control de acceso Personal (RBAC)'],
          suggestedAction: { label: 'Volver a Personal', tab: 'staff' },
        };
      }
      const refIso = getTodayIsoDate(now);
      const cmp = compareRolesOrCategories({
        optionA: {
          storeActivity: 'supermercado',
          cctId: 'cct-130-75',
          categoryId: '130-cajero-a',
          workdayMode: 'full_time',
          weeklyHours: 48,
          seniorityYears: 0,
          includePresentismo: true,
          includeFalloDeCaja: true,
          isPymeEmployer: true,
          referenceDateIso: refIso,
        },
        optionB: {
          storeActivity: 'supermercado',
          cctId: 'cct-130-75',
          categoryId: '130-cajero-a',
          workdayMode: 'part_time',
          weeklyHours: 24,
          seniorityYears: 0,
          includePresentismo: true,
          includeFalloDeCaja: true,
          isPymeEmployer: true,
          referenceDateIso: refIso,
        },
      });

      if (!cmp.ok) {
        return {
          id,
          question,
          intent,
          headline: 'No se pudo generar la comparativa',
          facts: [cmp.error],
          estimates: [],
          recommendations: [],
          sources: ['Motor laboral ENB'],
        };
      }

      const { optionA, optionB, employerCostDiff } = cmp.value;
      return {
        id,
        question,
        intent,
        headline: `Comparativa orientativa: Jornada completa (48h) vs. Parcial (24h) — ${optionA.cct.number}`,
        facts: [
          `48h (Completa): Bruto ${fmt(optionA.grossTotal, currency)} · Neto ${fmt(optionA.estimatedNetSalary, currency)} · Costo empleador ${fmt(optionA.estimatedEmployerTotalCost, currency)}.`,
          `24h (Parcial 50%): Bruto ${fmt(optionB.grossTotal, currency)} · Neto ${fmt(optionB.estimatedNetSalary, currency)} · Costo empleador ${fmt(optionB.estimatedEmployerTotalCost, currency)}.`,
          `Diferencia mensual en costo empleador: ${fmt(Math.abs(employerCostDiff), currency)}/mes.`,
        ],
        estimates: [
          'Regla crítica LCT Art. 92 ter: el contrato a tiempo parcial debe ser INFERIOR a 2/3 de la jornada habitual (< 32 h en semana de 48 h). Si alcanza o supera 32 h, debe abonarse salario completo.',
          'En tiempo parcial, los aportes de Obra Social del trabajador y empleador suelen requerir integración al mínimo legal de jornada completa según régimen vigente.',
          LABOR_DISCLAIMER_TEXT,
        ],
        recommendations: [
          'Compará otras cargas horarias o categorías (ej. Cajero vs Vendedor) en Personal → Convenios y sueldos.',
        ],
        sources: ['LCT Art. 92 ter · CCT 130/75 Cajero A'],
        tableRows: [
          { label: 'Jornada completa (48h) — Costo emp.', value: fmt(optionA.estimatedEmployerTotalCost, currency), note: `Neto ${fmt(optionA.estimatedNetSalary, currency)}` },
          { label: 'Media jornada (24h) — Costo emp.', value: fmt(optionB.estimatedEmployerTotalCost, currency), note: `Neto ${fmt(optionB.estimatedNetSalary, currency)}` },
        ],
        suggestedAction: { label: 'Comparar en Convenios y sueldos', tab: 'staff' },
      };
    }

    case 'labor_final_settlement': {
      if (!isStaffEconomicsAllowed) {
        return {
          id,
          question,
          intent,
          headline: 'Estimación de liquidación final restringida a Dueño y Administrador',
          facts: ['Los cálculos de egreso e indemnización son confidenciales y exclusivos para Dueño y Administrador.'],
          estimates: [],
          recommendations: [],
          sources: ['Control de acceso Personal (RBAC)'],
          suggestedAction: { label: 'Volver a Personal', tab: 'staff' },
        };
      }
      const todayIso = getTodayIsoDate(now);
      const qNorm = normalizeSpanish(question);
      const matchedEmp = (ctx.employees ?? []).find((e) => {
        const first = normalizeSpanish(e.fullName.split(' ')[0] || '');
        const full = normalizeSpanish(e.fullName);
        return (full && qNorm.includes(full)) || (first.length >= 3 && qNorm.includes(first));
      });
      const reason = /renuncia/.test(qNorm)
        ? 'renuncia'
        : /con causa/.test(qNorm)
          ? 'despido_con_causa'
          : /prueba/.test(qNorm)
            ? 'periodo_prueba'
            : 'despido_sin_causa';

      const sampleCalc = matchedEmp && matchedEmp.agreedBaseRemuneration
        ? calculateFinalSettlementAndSeverance({
            reason,
            hireDateIso: matchedEmp.hireDate,
            exitDateIso: todayIso,
            monthlyComputableMrmnhd: matchedEmp.agreedBaseRemuneration,
            cctId: matchedEmp.cctId || 'cct-130-75',
            referenceDateIso: todayIso,
          })
        : null;

      return {
        id,
        question,
        intent,
        headline: matchedEmp
          ? `Liquidación final orientativa requiere confirmación de causal y revisión profesional (${matchedEmp.fullName})`
          : 'Calculadora orientativa de Liquidación Final e Indemnización (LCT + Ley 27.802)',
        facts:
          sampleCalc && sampleCalc.ok
            ? [
                `Ejemplo preliminar para ${matchedEmp!.fullName} (causal "${reason}" · antigüedad ${sampleCalc.seniority.completedYears}a ${sampleCalc.seniority.remainingMonths}m):`,
                `Días trabajados + SAC prop. + Vacaciones no gozadas + rubros eventuales = ${fmt(sampleCalc.totalEstimatedSettlement, currency)} (orientativo).`,
                'No afirma procedencia jurídica ni reemplaza liquidación contable o asesoramiento laboral.',
              ]
            : [
                'Los conceptos incluidos varían totalmente según la causal: renuncia, despido sin causa, despido con causa, período de prueba, mutuo acuerdo (Art. 241) o fin de contrato.',
                'La Ley 27.802 precisa la base MRMNHD (excluye SAC, vacaciones y bonos extraordinarios), mantiene tope Art. 245 con piso Vizzoti (67%) y contempla Fondo de Cese si el CCT adhirió.',
              ],
        estimates: [LABOR_DISCLAIMER_TEXT],
        recommendations: [
          'Para simular e imprimir el desglose completo con confirmación obligatoria de advertencia, abrí Personal → Convenios y sueldos → Liquidación final.',
        ],
        sources: ['LCT Arts. 156, 231–233, 240–245 · Ley 27.802'],
        suggestedAction: { label: 'Abrir Liquidación Final', tab: 'staff' },
      };
    }

    case 'cashflow_projection': {
      const qNorm = normalizeSpanish(question);
      const horizon: 7 | 15 | 30 = /\b30\b/.test(qNorm) ? 30 : /\b7\b/.test(qNorm) ? 7 : 15;
      const cf = computeCashflowProjection({
        horizonDays: horizon,
        sales: ctx.sales,
        cashSessions: ctx.cashSessions,
        purchases: ctx.purchases,
        expenses: ctx.expenses,
        supplierSchedules: ctx.supplierSchedules ?? [],
        clients: ctx.clients,
        taxObligations: ctx.taxObligations ?? [],
        staffPayments: isStaffEconomicsAllowed ? ctx.staffPayments : [],
        fiscalProfile: ctx.fiscalProfile ?? null,
        canViewPayroll: isStaffEconomicsAllowed,
        now,
      });
      return {
        id,
        question,
        intent,
        headline:
          cf.stressRiskLevel === 'deficit_risk'
            ? `Alerta de flujo a ${horizon} días: mínimo proyectado de ${fmt(cf.minimumProjectedBalance, currency)} (${cf.minimumBalanceDateIso})`
            : cf.stressRiskLevel === 'tight'
              ? `Flujo a ${horizon} días ajustado: cierre proyectado en ${fmt(cf.projectedEndingBalance, currency)}`
              : `Flujo de caja a ${horizon} días saludable: cierre estimado en ${fmt(cf.projectedEndingBalance, currency)}`,
        facts: [
          `Saldo base inicial: ${fmt(cf.openingLiquidCash, currency)} · Ventas proyectadas: ${fmt(cf.projectedSalesInflows, currency)}.`,
          `Egresos programados (compras, gastos, pedidos e impuestos): ${fmt(cf.totalScheduledOutflows, currency)}.`,
          isStaffEconomicsAllowed && cf.pendingStaffPayrollDue > 0
            ? `Compromisos de personal incluidos: ${fmt(cf.pendingStaffPayrollDue, currency)}.`
            : cf.payrollHiddenByRole
              ? 'Los montos privados de nómina están ocultos por permisos de rol.'
              : 'Sin pagos de nómina pendientes en el período.',
        ],
        estimates:
          cf.missingDataWarnings.length > 0
            ? cf.missingDataWarnings
            : [`Promedio diario utilizado: ${fmt(cf.dailySalesAverageUsed, currency)} (${cf.salesSampleDays} días con ventas).`],
        recommendations: [
          cf.stressRiskLevel === 'deficit_risk'
            ? 'Priorizá cobros de clientes con saldo pendiente y revisá los próximos pedidos a proveedores.'
            : 'Revisá la curva diaria y ajustá reservas desde Finanzas y Fisco.',
        ],
        sources: ['Finanzas y Fisco (Módulo 4.1)', 'Caja diaria y vencimientos'],
        tableRows: [
          { label: 'Saldo base', value: fmt(cf.openingLiquidCash, currency) },
          { label: `Ingresos proyectados (${horizon}d)`, value: fmt(cf.totalProjectedInflows, currency) },
          { label: `Egresos programados (${horizon}d)`, value: fmt(cf.totalScheduledOutflows, currency) },
          { label: 'Saldo mínimo en período', value: fmt(cf.minimumProjectedBalance, currency), note: cf.minimumBalanceDateIso },
        ],
        suggestedAction: { label: 'Abrir Finanzas y Fisco', tab: 'finances' },
      };
    }

    case 'break_even_analysis': {
      const be = computeBreakEvenAnalysis({
        products: ctx.products,
        sales: ctx.sales,
        expenses: ctx.expenses,
        staffPayments: isStaffEconomicsAllowed ? ctx.staffPayments : [],
        fiscalProfile: ctx.fiscalProfile ?? null,
        canViewPayroll: isStaffEconomicsAllowed,
        now,
      });
      return {
        id,
        question,
        intent,
        headline:
          be.monthlyBreakEvenRevenue > 0
            ? `Tu punto de equilibrio mensual estimado es ${fmt(be.monthlyBreakEvenRevenue, currency)} (${be.progressPct.toFixed(0)}% cubierto)`
            : 'Cargá gastos fijos para calcular tu punto de equilibrio mensual',
        facts: [
          `Gastos fijos considerados: ${fmt(be.fixedCostsMonthly, currency)} · Margen de contribución estimado: ${be.contributionMarginPct}%.`,
          `Facturación acumulada del mes (${be.currentMonthIso}): ${fmt(be.currentMonthRevenue, currency)} · Equivalente diario (${be.openDaysPerMonth} días): ${fmt(be.dailyBreakEvenRevenue, currency)}/día.`,
          be.gapToBreakEven > 0
            ? `Faltan ${fmt(be.gapToBreakEven, currency)} para cubrir todos los costos del mes.`
            : 'Ya superaste el umbral mensual de cobertura de costos.',
        ],
        estimates: be.warnings.length > 0 ? be.warnings : ['Simulación orientativa sobre estructura fija y margen de catálogo.'],
        recommendations: [
          'Usá el simulador What-If en Finanzas y Fisco para probar aumentos de precio o reducción de costos.',
        ],
        sources: ['Finanzas y Fisco (Módulo 4.2)', 'Catálogo y gastos'],
        tableRows: [
          { label: 'Equilibrio mensual', value: fmt(be.monthlyBreakEvenRevenue, currency) },
          { label: 'Equilibrio diario', value: fmt(be.dailyBreakEvenRevenue, currency) },
          { label: 'Avance mes actual', value: `${be.progressPct.toFixed(1)}%`, note: fmt(be.currentMonthRevenue, currency) },
        ],
        suggestedAction: { label: 'Simular en Finanzas', tab: 'finances' },
      };
    }

    case 'tax_obligations_argentina': {
      const todayIso = getTodayIsoDate(now);
      const pendingTaxes = (ctx.taxObligations ?? [])
        .filter((t) => t.status === 'pending')
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      const overdue = pendingTaxes.filter((t) => t.dueDate < todayIso);
      const totalEstimated = pendingTaxes.reduce((acc, t) => acc + t.estimatedAmount, 0);
      return {
        id,
        question,
        intent,
        headline:
          pendingTaxes.length > 0
            ? `${pendingTaxes.length} vencimiento(s) impositivo(s) pendiente(s) por ${fmt(totalEstimated, currency)}`
            : 'No tenés vencimientos impositivos pendientes registrados',
        facts: [
          ctx.fiscalProfile
            ? `Régimen configurado: ${ctx.fiscalProfile.taxRegime}${ctx.fiscalProfile.monotributoCategory ? ` (Cat. ${ctx.fiscalProfile.monotributoCategory})` : ''} · Jurisdicción: ${ctx.fiscalProfile.jurisdiction}.`
            : 'Todavía no configuraste tu Perfil Fiscal argentino (Monotributo / Responsable Inscripto / IIBB).',
          overdue.length > 0
            ? `Atención: ${overdue.length} vencimiento(s) superaron la fecha límite (${overdue[0].title} el ${overdue[0].dueDate}).`
            : 'Sin vencimientos fiscales atrasados al día de hoy.',
        ],
        estimates: [TAX_DISCLAIMER_NOTICE],
        recommendations: [
          'Generá o actualizá tus recordatorios mensuales en Finanzas y Fisco → Agenda Impositiva AR.',
        ],
        sources: ['Agenda Impositiva Argentina (ARCA / IIBB / F.931)'],
        tableRows: pendingTaxes.slice(0, 5).map((t) => ({
          label: `${t.title} (${t.periodLabel})`,
          value: fmt(t.estimatedAmount, currency),
          note: t.dueDate < todayIso ? `Vencido ${t.dueDate}` : `Vence ${t.dueDate}`,
        })),
        suggestedAction: { label: 'Ir a Calendario Impositivo', tab: 'finances' },
      };
    }

    case 'demand_predictions': {
      const pred = computeDemandPredictions({
        products: ctx.products,
        sales: ctx.sales,
        salesWithItems: ctx.salesWithItems,
        clients: ctx.clients,
        schedules: ctx.supplierSchedules ?? [],
        supplyProfiles: ctx.supplyProfiles ?? [],
        now,
      });
      const urgent = pred.productPredictions.filter(
        (p) => p.projectedDaysOfStock !== null && p.projectedDaysOfStock <= 7
      );
      return {
        id,
        question,
        intent,
        headline:
          urgent.length > 0
            ? `${urgent.length} producto(s) podrían agotar su stock en 7 días o menos`
            : 'Proyección orientativa de demanda y reposición actualizada',
        facts: [
          pred.dataSufficiencyMessage,
          pred.strongestWeekday
            ? `Día más fuerte (28d): ${pred.strongestWeekday.weekdayLabel} (índice ${pred.strongestWeekday.relativeDemandIndex.toFixed(2)}x).`
            : 'Aún no hay suficientes días con ventas para detectar patrón semanal.',
          `${pred.slowMovingCount} producto(s) con baja rotación y ${pred.lowMarginCount} con margen reducido.`,
        ],
        estimates: [
          'Las fechas sugeridas de pedido son orientativas y contemplan mercadería en tránsito cargada en Plan Compras.',
        ],
        recommendations: [
          'Revisá y confirmá las acciones sugeridas (compras, promociones o márgenes) desde Inteligencia → Predicción y acciones.',
        ],
        sources: ['Motor de Demanda (Módulo 5.1)', 'Catálogo y Agenda de Proveedores'],
        tableRows: urgent.slice(0, 5).map((p) => ({
          label: p.productName,
          value: `${p.projectedDaysOfStock ?? 0} días restantes`,
          note: `Pedir ${p.suggestedReorderQty} ${p.unit}`,
        })),
        suggestedAction: { label: 'Abrir Predicción y Acciones', tab: 'intelligence' },
      };
    }

    case 'market_price_comparison': {
      const cmp = computeMarketPriceComparison({
        products: ctx.products,
        competitors: ctx.marketCompetitors ?? [],
        priceEntries: ctx.competitorPrices ?? [],
      });
      return {
        id,
        question,
        intent,
        headline:
          cmp.comparedProductsCount > 0
            ? `${cmp.comparedProductsCount} producto(s) comparados contra ${cmp.totalCompetitorsActive} competidor(es)`
            : 'Aún no registraste precios de competidores para comparar',
        facts:
          cmp.comparedProductsCount > 0
            ? [
                `${cmp.aboveMarketCount} producto(s) están por encima del promedio (>5%), ${cmp.competitiveCount} en rango competitivo y ${cmp.belowMarketCount} por debajo.`,
                `Total de relevamientos trazables cargados: ${cmp.totalObservationsCount}.`,
              ]
            : [
                'Podés registrar relevamientos manuales, presupuestos o enlaces HTTPS verificados en el Comparador de mercado.',
              ],
        estimates: [
          'Antes de igualar el precio más bajo del mercado, verificá el margen resultante frente a tu costo real.',
        ],
        recommendations: [
          'Abrí Inteligencia Comercial → Comparador de mercado para revisar márgenes simulados.',
        ],
        sources: ['Comparador de Precios (Módulo 5.2)'],
        tableRows: cmp.rows.slice(0, 5).map((r) => ({
          label: r.productName,
          value: `Propio ${fmt(r.ownSalePrice, currency)} vs Prom. ${fmt(r.marketAvgPrice, currency)}`,
          note: `${r.gapVsMarketAvgPct >= 0 ? '+' : ''}${r.gapVsMarketAvgPct}%`,
        })),
        suggestedAction: { label: 'Ir al Comparador', tab: 'intelligence' },
      };
    }

    case 'business_health_overview': {
      const health = computeBusinessHealthReport({
        business: ctx.business,
        products: ctx.products,
        sales: ctx.sales,
        salesWithItems: ctx.salesWithItems,
        expenses: ctx.expenses,
        purchases: ctx.purchases,
        clients: ctx.clients,
        cashSessions: ctx.cashSessions,
        supplierSchedules: ctx.supplierSchedules,
        taxObligations: canManageBusinessOps ? ctx.taxObligations : [],
        fiscalProfile: canManageBusinessOps ? ctx.fiscalProfile : null,
        employees: ctx.employees,
        attendanceRecords: ctx.attendanceRecords,
        staffTasks: ctx.staffTasks,
        staffRequests: ctx.staffRequests,
        staffPayments: isStaffEconomicsAllowed ? ctx.staffPayments : [],
        competitors: canManageBusinessOps ? ctx.marketCompetitors : [],
        competitorPrices: canManageBusinessOps ? ctx.competitorPrices : [],
        canViewPayroll: isStaffEconomicsAllowed,
        pendingOfflineCount: ctx.pendingOfflineCount,
        now,
      });
      return {
        id,
        question,
        intent,
        headline:
          health.globalScore !== null
            ? `Salud del negocio: ${health.globalScore}/100 (${HEALTH_STATUS_LABELS[health.globalLevel]})`
            : 'Salud del negocio aún sin suficientes datos cargados',
        facts: [
          health.missingDimensionsNote,
          `Positivo: ${health.aspectosPositivos[0]}`,
          `Principal foco: ${health.problemasDetectados[0]}`,
        ],
        estimates: [
          `Riesgo destacado: ${health.riesgos[0]}`,
          `Oportunidad: ${health.oportunidades[0]}`,
        ],
        recommendations: health.recomendacionesAccionables.slice(0, 3).map((r) => `${r.title}: ${r.detail}`),
        sources: [`Diagnóstico Integral (${health.loadedDimensionsCount}/6 áreas)`],
        tableRows: health.dimensions.map((d) => ({
          label: `${d.label} (${d.weightPct}%)`,
          value: d.score !== null ? `${d.score}/100` : 'Sin datos',
          note: HEALTH_STATUS_LABELS[d.status],
        })),
        suggestedAction: { label: 'Abrir Salud de mi Negocio', tab: 'health' },
      };
    }

    case 'general_summary':
    default: {
      const monthReport = computeFinancialReport({
        sales: ctx.sales,
        expenses: ctx.expenses,
        purchases: ctx.purchases,
        clients: ctx.clients,
        products: ctx.products,
        pricesIncludeTax: true,
        vatRatePct: 21,
        period: 'month',
        now,
      });
      const liq = computeLiquidityAndDebtIndicators({
        clients: ctx.clients,
        expenses: ctx.expenses,
        purchases: ctx.purchases,
        products: ctx.products,
      });
      const restockCount = buildRestockSuggestions(ctx.products, ctx.business.lowStockThreshold).length;
      return {
        id,
        question,
        intent: 'general_summary',
        headline: `Resumen general de ${ctx.business.name}`,
        facts: [
          `Hoy: ${fmt(todayReport.netSales, currency)} (${todayReport.salesCount} ventas) · Mes en curso: ${fmt(monthReport.netSales, currency)}.`,
          `Gastos pagados del mes: ${fmt(monthReport.paidExpenses, currency)} · Por cobrar: ${fmt(liq.accountsReceivableTotal, currency)} · Por pagar: ${fmt(liq.totalAccountsPayable, currency)}.`,
          `Catálogo activo: ${activeProducts.length} productos · Productos a reponer: ${restockCount}.`,
        ],
        estimates: [
          'Recordá distinguir facturación de ganancia neta y saldo en efectivo disponible.',
        ],
        recommendations: [
          restockCount > 0
            ? `Revisá la reposición de ${restockCount} producto(s) con stock bajo.`
            : 'Tu inventario operativo no registra faltantes críticos hoy.',
        ],
        sources: baseSources,
        suggestedAction: { label: 'Abrir Reportes Completos', tab: 'reports' },
      };
    }
  }
}

export class LocalGroundedCopilotAdapter implements CopilotProviderAdapter {
  readonly mode = 'local-grounded' as const;

  async ask(question: string, context: CopilotContext): Promise<CopilotResponse> {
    return answerBusinessCopilotQuestion(question, context);
  }
}

export function buildGuidedHiringCopilotResponse(
  input: GuidedSalaryInput,
  ctx: Pick<CopilotContext, 'business' | 'actorRole' | 'now'>
): CopilotResponse {
  const now = ctx.now ?? new Date();
  const id = `luxy_guide_${now.getTime()}`;
  const question = `Simulación guiada de contratación (${input.storeActivity} · ${input.workdayMode === 'full_time' ? 'Completa' : `${input.weeklyHours}h/sem`})`;

  if (!canViewStaffEconomics(ctx.actorRole)) {
    return {
      id,
      question,
      intent: 'labor_hire_cashier',
      headline: 'Simulación salarial restringida a Dueño y Administrador',
      facts: ['Por privacidad del comercio, solo Dueño o Administrador pueden ejecutar simulaciones salariales.'],
      estimates: [],
      recommendations: [],
      sources: ['Control de acceso Personal (RBAC)'],
    };
  }

  const res = calculateGuidedSalaryEstimate({
    ...input,
    referenceDateIso: input.referenceDateIso || getTodayIsoDate(now),
  });
  const currency = ctx.business.currency;

  if (!res.ok) {
    return {
      id,
      question,
      intent: 'labor_hire_cashier',
      headline: 'Configuración salarial por debajo del mínimo legal/convencional',
      facts: [res.error],
      estimates: [LABOR_DISCLAIMER_TEXT],
      recommendations: ['Ajustá el básico o la jornada para cumplir el mínimo vigente del convenio.'],
      sources: ['Control de mínimo legal LCT / CCT'],
    };
  }

  return {
    id,
    question,
    intent: 'labor_hire_cashier',
    headline: `Resultado guía salarial: ${res.cct.number} · ${res.category.code}`,
    facts: [
      `Básico proporcional: ${fmt(res.basicProportional, currency)} · Antigüedad: ${fmt(res.seniorityAmount, currency)} · Presentismo: ${fmt(res.presentismoAmount, currency)}.`,
      `Sumas No Remunerativas: ${fmt(res.nonRemunerativeSubtotal, currency)} · Fallo de caja/Otros: ${fmt(res.falloDeCajaAmount + res.vidrieraAmount + res.customRemunerativeExtra, currency)}.`,
      `Sueldo Bruto Estimado: ${fmt(res.grossTotal, currency)} | Retenciones trabajador: -${fmt(res.deductions.totalDeductions, currency)} | Neto Estimado: ${fmt(res.estimatedNetSalary, currency)}.`,
      `Costo Laboral Total Empleador: ${fmt(res.estimatedEmployerTotalCost, currency)}/mes (Contribuciones patronales est.: ${fmt(res.employerContributions.totalEmployerContributions, currency)}).`,
    ],
    estimates: [...res.audit.warnings, LABOR_DISCLAIMER_TEXT],
    recommendations: [
      'Podés guardar esta estimación y exportar un comprobante orientativo en PDF desde Personal → Convenios y sueldos.',
    ],
    sources: [res.audit.sourceUsed, `Vigencia: ${res.audit.validPeriod}`],
    tableRows: res.lineItems.slice(0, 8).map((item) => ({
      label: item.label,
      value: fmt(Math.abs(item.amount), currency),
      note: item.amount < 0 ? 'Retención' : item.kind === 'employer_cost' ? 'Empleador' : undefined,
    })),
    suggestedAction: { label: 'Abrir en Convenios y sueldos', tab: 'staff' },
  };
}

