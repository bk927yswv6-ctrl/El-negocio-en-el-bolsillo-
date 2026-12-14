import type {
  Client,
  Product,
  Sale,
  SaleItem,
  ShoppingListItem,
  Supplier,
  SupplierSchedule,
  SupplyConsumptionProfile,
} from './types';
import { getTodayIsoDate } from './stage2Validation';
import { calculateMarginStats, roundMoney } from './validation';
import type { CopilotCommunicationDraft } from './stage6Copilot';
import { renderCommunicationTemplate } from './stage7Communications';

export type PredictionConfidenceLevel = 'sufficient' | 'limited' | 'insufficient';
export type TrendDirection = 'accelerating' | 'stable' | 'slowing' | 'no_data';

export interface ProductDemandPrediction {
  productId: string;
  productName: string;
  categoryName: string;
  currentStock: number;
  minStock: number;
  unit: Product['unit'];
  salePrice: number;
  costPrice: number;
  marginPct: number | null;
  // Observed facts (never projected)
  observedUnitsRecent14d: number;
  observedUnitsPrev14d: number;
  observedActiveDays28d: number;
  velocitySource: 'sales_items' | 'supply_profile' | 'missing';
  // Orientative projections
  dailyDemandEstimate: number | null;
  weeklyProjectedUnits: number | null;
  inTransitQty: number;
  projectedDaysOfStock: number | null;
  recommendedReorderDateIso: string | null;
  suggestedReorderQty: number;
  preferredSupplierId?: string;
  preferredSupplierName?: string;
  estimatedRestockCost: number;
  trendDirection: TrendDirection;
  confidence: PredictionConfidenceLevel;
  confidenceNote: string;
}

export interface WeekdayDemandPattern {
  weekdayIndex: number; // 0 = Domingo .. 6 = Sábado
  weekdayLabel: string;
  observedDaysCount: number;
  observedSalesCount: number;
  observedRevenueTotal: number;
  avgDailyRevenue: number;
  relativeDemandIndex: number; // 1.0 = promedio diario observado
}

export type SmartCommercialActionKind =
  | 'create_shopping_item'
  | 'promo_communication_draft'
  | 'margin_price_review';

export interface SmartCommercialActionDraft {
  id: string;
  kind: SmartCommercialActionKind;
  priority: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  evidenceSummary: string;
  requiresConfirmationLabel: string;
  // Kind 1: Pre-filled shopping list item
  shoppingItemDraft?: {
    name: string;
    productId: string;
    category: string;
    acquisitionType: 'resale';
    quantity: string;
    unit: Product['unit'];
    supplierId?: string;
    supplierName?: string;
    estimatedCost: string;
    plannedDate?: string;
    notes?: string;
  };
  // Kind 2: Pre-filled WhatsApp / communication draft
  communicationDraft?: CopilotCommunicationDraft;
  // Kind 3: Confirmable margin price adjustment
  priceReviewDraft?: {
    productId: string;
    productName: string;
    currentCost: number;
    currentSalePrice: number;
    currentMarginPct: number | null;
    suggestedSalePrice: number;
    targetMarginPct: number;
  };
}

export interface DemandPredictionSummary {
  generatedAtIso: string;
  historyWindowDays: number;
  validSalesCount: number;
  distinctSaleDaysCount: number;
  hasItemLevelHistory: boolean;
  overallConfidence: PredictionConfidenceLevel;
  dataSufficiencyMessage: string;
  weekdayPatterns: WeekdayDemandPattern[];
  strongestWeekday: WeekdayDemandPattern | null;
  quietestWeekday: WeekdayDemandPattern | null;
  productPredictions: ProductDemandPrediction[];
  urgentRestockCount: number;
  slowMovingCount: number;
  lowMarginCount: number;
  smartActions: SmartCommercialActionDraft[];
}

const WEEKDAY_NAMES_ES = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
];

function addDaysIso(baseIso: string, daysToAdd: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
  dt.setDate(dt.getDate() + daysToAdd);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function toLocalDateIso(dt: Date): string {
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function computeDemandPredictions(params: {
  businessName?: string;
  currency?: 'ARS' | 'USD' | 'UYU' | 'CLP';
  products: Product[];
  sales: Sale[];
  salesWithItems?: Array<{ sale: Sale; items: SaleItem[] }>;
  schedules?: SupplierSchedule[];
  supplyProfiles?: SupplyConsumptionProfile[];
  shoppingList?: ShoppingListItem[];
  suppliers?: Supplier[];
  clients?: Client[];
  lowStockThreshold?: number;
  now?: Date;
}): DemandPredictionSummary {
  const now = params.now ?? new Date();
  const todayIso = getTodayIsoDate(now);
  const businessName = params.businessName || 'Tu comercio';
  const currency = params.currency || 'ARS';
  const defaultMinStock = params.lowStockThreshold ?? 5;

  const validSales = params.sales.filter((s) => s.status !== 'voided' && s.createdAt);
  const recent28StartMs = now.getTime() - 28 * 86400000;
  const recent14StartMs = now.getTime() - 14 * 86400000;

  const distinctDays = new Set<string>();
  const weekdayAgg = Array.from({ length: 7 }, (_, idx) => ({
    weekdayIndex: idx,
    weekdayLabel: WEEKDAY_NAMES_ES[idx],
    dayKeys: new Set<string>(),
    salesCount: 0,
    revenueTotal: 0,
  }));

  for (const s of validSales) {
    const dt = s.createdAt!;
    const iso = toLocalDateIso(dt);
    distinctDays.add(iso);
    if (dt.getTime() >= recent28StartMs) {
      const wd = dt.getDay();
      weekdayAgg[wd].dayKeys.add(iso);
      weekdayAgg[wd].salesCount += 1;
      weekdayAgg[wd].revenueTotal = roundMoney(weekdayAgg[wd].revenueTotal + Number(s.total || 0));
    }
  }

  const totalAvgDailyRev =
    weekdayAgg.reduce((acc, d) => acc + d.revenueTotal, 0) /
    Math.max(1, weekdayAgg.reduce((acc, d) => acc + d.dayKeys.size, 0));

  const weekdayPatterns: WeekdayDemandPattern[] = weekdayAgg.map((d) => {
    const daysCount = d.dayKeys.size;
    const avgDaily = daysCount > 0 ? roundMoney(d.revenueTotal / daysCount) : 0;
    const relative =
      totalAvgDailyRev > 0 && daysCount > 0 ? Math.round((avgDaily / totalAvgDailyRev) * 100) / 100 : 0;
    return {
      weekdayIndex: d.weekdayIndex,
      weekdayLabel: d.weekdayLabel,
      observedDaysCount: daysCount,
      observedSalesCount: d.salesCount,
      observedRevenueTotal: d.revenueTotal,
      avgDailyRevenue: avgDaily,
      relativeDemandIndex: relative,
    };
  });

  const activeWeekdays = weekdayPatterns
    .filter((d) => d.observedSalesCount > 0)
    .sort((a, b) => b.avgDailyRevenue - a.avgDailyRevenue);
  const strongestWeekday = activeWeekdays[0] ?? null;
  const quietestWeekday =
    activeWeekdays.length > 1 ? activeWeekdays[activeWeekdays.length - 1] : null;

  const validSalesWithItems = (params.salesWithItems ?? []).filter(
    (entry) => entry.sale.status !== 'voided' && entry.sale.createdAt
  );
  const hasItemLevelHistory = validSalesWithItems.length > 0;

  let overallConfidence: PredictionConfidenceLevel = 'sufficient';
  let dataSufficiencyMessage = `Proyección calibrada con ${validSales.length} venta(s) en ${distinctDays.size} día(s) distintos.`;
  if (validSales.length < 5 || distinctDays.size < 7) {
    overallConfidence = 'insufficient';
    dataSufficiencyMessage = `Historial insuficiente (${validSales.length} ventas / ${distinctDays.size} días distintos). Se requieren al menos 5 ventas y 7 días de operación para estimar tendencia sólida.`;
  } else if (!hasItemLevelHistory) {
    overallConfidence = 'limited';
    dataSufficiencyMessage = `Hay ${validSales.length} comprobantes, pero falta cargar el detalle de ítems vendidos ("Analizar ítems vendidos") para calcular la velocidad exacta por producto.`;
  }

  // Build item velocity maps from recent 28 days
  const itemRecent14 = new Map<string, number>();
  const itemPrev14 = new Map<string, number>();
  const itemActiveDays = new Map<string, Set<string>>();

  for (const entry of validSalesWithItems) {
    const ts = entry.sale.createdAt!.getTime();
    if (ts < recent28StartMs) continue;
    const dayIso = toLocalDateIso(entry.sale.createdAt!);
    for (const item of entry.items) {
      if (!item.productId) continue;
      if (!itemActiveDays.has(item.productId)) {
        itemActiveDays.set(item.productId, new Set<string>());
      }
      itemActiveDays.get(item.productId)!.add(dayIso);
      if (ts >= recent14StartMs) {
        itemRecent14.set(item.productId, (itemRecent14.get(item.productId) ?? 0) + item.quantity);
      } else {
        itemPrev14.set(item.productId, (itemPrev14.get(item.productId) ?? 0) + item.quantity);
      }
    }
  }

  const inTransitMap = new Map<string, number>();
  for (const sched of params.schedules ?? []) {
    if (sched.status === 'received' || sched.status === 'cancelled') continue;
    for (const item of sched.items) {
      if (item.productId) {
        inTransitMap.set(item.productId, (inTransitMap.get(item.productId) ?? 0) + item.quantity);
      }
    }
  }

  const profileByProductId = new Map<string, SupplyConsumptionProfile>();
  for (const prof of params.supplyProfiles ?? []) {
    if (prof.productId) {
      profileByProductId.set(prof.productId, prof);
    }
  }

  const supplierById = new Map((params.suppliers ?? []).map((s) => [s.id, s]));
  const existingShoppingIds = new Set(
    (params.shoppingList ?? [])
      .filter((s) => s.status !== 'purchased' && Boolean(s.productId))
      .map((s) => s.productId!)
  );

  const productPredictions: ProductDemandPrediction[] = params.products
    .filter((p) => p.active)
    .map((p) => {
      const recent14 = Math.round((itemRecent14.get(p.id) ?? 0) * 100) / 100;
      const prev14 = Math.round((itemPrev14.get(p.id) ?? 0) * 100) / 100;
      const activeDaysCount = itemActiveDays.get(p.id)?.size ?? 0;
      const profile = profileByProductId.get(p.id);
      const prefSupplier = profile?.preferredSupplierId
        ? supplierById.get(profile.preferredSupplierId)
        : (params.suppliers ?? []).find((s) => s.active);
      const leadTimeDays = profile?.leadTimeDays ?? prefSupplier?.leadTimeDays ?? 3;
      const inTransitQty = Math.round((inTransitMap.get(p.id) ?? 0) * 100) / 100;
      const margin = calculateMarginStats(p.costPrice, p.salePrice);

      let velocitySource: ProductDemandPrediction['velocitySource'] = 'missing';
      let dailyDemandEstimate: number | null = null;
      let confidence: PredictionConfidenceLevel = 'insufficient';
      let confidenceNote = 'Sin ventas detalladas ni consumo diario cargado.';

      if (hasItemLevelHistory && (recent14 > 0 || prev14 > 0)) {
        velocitySource = 'sales_items';
        // Weighted average giving 65% weight to last 14 days and 35% to prior 14 days when prior exists
        const dailyRecent = recent14 / 14;
        const dailyPrev = prev14 / 14;
        dailyDemandEstimate =
          prev14 > 0
            ? Math.round((dailyRecent * 0.65 + dailyPrev * 0.35) * 100) / 100
            : Math.round(dailyRecent * 100) / 100;
        if (distinctDays.size >= 7 && validSales.length >= 5) {
          confidence = activeDaysCount >= 3 ? 'sufficient' : 'limited';
          confidenceNote =
            activeDaysCount >= 3
              ? `Basado en ${recent14} u. (14d recientes) y ${prev14} u. (14d previos).`
              : `Pocas jornadas con salida (${activeDaysCount} días); monitorear evolución.`;
        } else {
          confidence = 'insufficient';
          confidenceNote = 'Historial menor a 7 días o 5 ventas totales; referencia orientativa.';
        }
      } else if (profile && profile.dailyConsumption > 0) {
        velocitySource = 'supply_profile';
        dailyDemandEstimate = Math.round(profile.dailyConsumption * 100) / 100;
        confidence = 'limited';
        confidenceNote = 'Basado en perfil de consumo manual (sin detalle de ítems POS).';
      } else if (hasItemLevelHistory) {
        velocitySource = 'sales_items';
        dailyDemandEstimate = 0;
        confidence = distinctDays.size >= 7 ? 'sufficient' : 'limited';
        confidenceNote = 'Sin unidades vendidas en las ventas detalladas de los últimos 28 días.';
      }

      const effectiveMin = Math.max(0, p.minStock || defaultMinStock);
      const effectiveAvailable = Math.max(0, p.stock + inTransitQty);
      const projectedDaysOfStock =
        dailyDemandEstimate && dailyDemandEstimate > 0
          ? Math.round((effectiveAvailable / dailyDemandEstimate) * 10) / 10
          : null;

      let recommendedReorderDateIso: string | null = null;
      if (projectedDaysOfStock !== null) {
        const bufferDays = Math.max(0, Math.floor(projectedDaysOfStock - leadTimeDays));
        recommendedReorderDateIso = addDaysIso(todayIso, bufferDays);
      } else if (p.stock <= effectiveMin) {
        recommendedReorderDateIso = todayIso;
      }

      const target14dQty =
        dailyDemandEstimate && dailyDemandEstimate > 0
          ? Math.ceil(dailyDemandEstimate * (14 + leadTimeDays))
          : Math.max(effectiveMin * 2, 5);
      const suggestedReorderQty = Math.max(
        0,
        Math.ceil(target14dQty - (p.stock + inTransitQty))
      );

      let trendDirection: TrendDirection = 'no_data';
      if (recent14 > 0 || prev14 > 0) {
        if (prev14 === 0 && recent14 > 0) {
          trendDirection = 'accelerating';
        } else if (recent14 >= prev14 * 1.15) {
          trendDirection = 'accelerating';
        } else if (recent14 <= prev14 * 0.75) {
          trendDirection = 'slowing';
        } else {
          trendDirection = 'stable';
        }
      }

      return {
        productId: p.id,
        productName: p.name,
        categoryName: p.categoryName || 'General',
        currentStock: p.stock,
        minStock: effectiveMin,
        unit: p.unit,
        salePrice: p.salePrice,
        costPrice: p.costPrice,
        marginPct: margin.grossMarginPct,
        observedUnitsRecent14d: recent14,
        observedUnitsPrev14d: prev14,
        observedActiveDays28d: activeDaysCount,
        velocitySource,
        dailyDemandEstimate,
        weeklyProjectedUnits:
          dailyDemandEstimate !== null ? Math.round(dailyDemandEstimate * 7 * 10) / 10 : null,
        inTransitQty,
        projectedDaysOfStock,
        recommendedReorderDateIso,
        suggestedReorderQty,
        preferredSupplierId: prefSupplier?.id,
        preferredSupplierName: prefSupplier?.name,
        estimatedRestockCost: roundMoney(suggestedReorderQty * p.costPrice),
        trendDirection,
        confidence,
        confidenceNote,
      };
    });

  // Sort: urgent stockout risk first, then accelerating demand, then rest
  productPredictions.sort((a, b) => {
    const aDays = a.projectedDaysOfStock ?? (a.currentStock <= a.minStock ? 0 : 999);
    const bDays = b.projectedDaysOfStock ?? (b.currentStock <= b.minStock ? 0 : 999);
    if (aDays !== bDays) return aDays - bDays;
    return b.observedUnitsRecent14d - a.observedUnitsRecent14d;
  });

  const urgentRestockList = productPredictions.filter(
    (p) =>
      (p.projectedDaysOfStock !== null && p.projectedDaysOfStock <= 7) ||
      p.currentStock <= p.minStock
  );
  const slowMovingList = productPredictions.filter(
    (p) =>
      p.currentStock > Math.max(p.minStock * 2, 10) &&
      (p.trendDirection === 'slowing' ||
        (p.velocitySource === 'sales_items' && p.observedUnitsRecent14d === 0))
  );
  const lowMarginList = productPredictions.filter(
    (p) => p.salePrice > 0 && p.costPrice > 0 && (p.marginPct === null || p.marginPct < 18)
  );

  // Confirmable Smart Action Drafts (NEVER auto-executed!)
  const smartActions: SmartCommercialActionDraft[] = [];

  for (const item of urgentRestockList.slice(0, 3)) {
    if (item.suggestedReorderQty <= 0 || existingShoppingIds.has(item.productId)) continue;
    smartActions.push({
      id: `act-shop-${item.productId}`,
      kind: 'create_shopping_item',
      priority: item.currentStock <= 0 || (item.projectedDaysOfStock ?? 99) <= 3 ? 'high' : 'medium',
      title: `Agregar "${item.productName}" a Lista de Compras`,
      description: `Reponer ${item.suggestedReorderQty} ${item.unit} para cubrir ~14 días de venta y entrega del proveedor.`,
      evidenceSummary:
        item.projectedDaysOfStock !== null
          ? `Stock actual ${item.currentStock} ${item.unit} · Cobertura est. ${item.projectedDaysOfStock} días.`
          : `Stock actual ${item.currentStock} ${item.unit} por debajo o cerca del mínimo (${item.minStock}).`,
      requiresConfirmationLabel: 'Agregar a Lista de Compras',
      shoppingItemDraft: {
        name: item.productName,
        productId: item.productId,
        category: item.categoryName,
        acquisitionType: 'resale',
        quantity: String(item.suggestedReorderQty),
        unit: item.unit,
        supplierId: item.preferredSupplierId,
        supplierName: item.preferredSupplierName,
        estimatedCost: String(item.estimatedRestockCost),
        plannedDate: item.recommendedReorderDateIso || todayIso,
        notes: `Sugerido por predicción de demanda (${item.confidenceNote})`,
      },
    });
  }

  for (const row of lowMarginList.slice(0, 2)) {
    const targetMarginPct = 28;
    const rawSuggested = row.costPrice / (1 - targetMarginPct / 100);
    const suggestedSalePrice = Math.max(row.salePrice + 10, Math.ceil(rawSuggested / 10) * 10);
    smartActions.push({
      id: `act-margin-${row.productId}`,
      kind: 'margin_price_review',
      priority: (row.marginPct ?? 0) <= 5 ? 'high' : 'medium',
      title: `Revisar precio y margen de "${row.productName}"`,
      description: `El margen bruto actual es ${row.marginPct ?? 0}% (por debajo del 18% saludable). Podés evaluar ajustar a $${suggestedSalePrice.toLocaleString('es-AR')} (~${targetMarginPct}% margen).`,
      evidenceSummary: `Costo actual $${row.costPrice.toLocaleString('es-AR')} · Precio actual $${row.salePrice.toLocaleString('es-AR')}.`,
      requiresConfirmationLabel: 'Aplicar precio sugerido (requiere confirmación)',
      priceReviewDraft: {
        productId: row.productId,
        productName: row.productName,
        currentCost: row.costPrice,
        currentSalePrice: row.salePrice,
        currentMarginPct: row.marginPct,
        suggestedSalePrice,
        targetMarginPct,
      },
    });
  }

  const promoTargets = slowMovingList.slice(0, 2);
  const clientWithPhone = (params.clients ?? []).find((c) => c.active && Boolean(c.phone));
  if (promoTargets.length > 0 || quietestWeekday) {
    const firstSlow = promoTargets[0];
    const targetProducts = promoTargets
      .map((t) => params.products.find((p) => p.id === t.productId))
      .filter((p): p is Product => Boolean(p));
    const note = quietestWeekday
      ? `Promo especial para ${quietestWeekday.weekdayLabel} y productos seleccionados con stock disponible.`
      : 'Promo especial por tiempo limitado en artículos seleccionados.';
    const rendered = renderCommunicationTemplate('promotion', {
      businessName,
      currency,
      client: clientWithPhone,
      products: targetProducts,
      customNote: note,
    });
    smartActions.push({
      id: `act-promo-${firstSlow?.productId ?? quietestWeekday?.weekdayLabel ?? 'general'}`,
      kind: 'promo_communication_draft',
      priority: 'low',
      title: firstSlow
        ? `Preparar promo WhatsApp para rotar "${firstSlow.productName}"`
        : `Preparar promo para impulsar los ${quietestWeekday?.weekdayLabel}`,
      description: firstSlow
        ? `Stock disponible (${firstSlow.currentStock} ${firstSlow.unit}) con baja rotación reciente. Se abrirá un borrador editable en Comunicaciones.`
        : `${quietestWeekday?.weekdayLabel} es tu día con menor facturación promedio. Abrí un borrador de difusión para clientes.`,
      evidenceSummary: firstSlow
        ? `${firstSlow.observedUnitsRecent14d} u. vendidas en 14 días vs ${firstSlow.currentStock} u. en stock.`
        : `Promedio ${quietestWeekday?.weekdayLabel}: $${quietestWeekday?.avgDailyRevenue.toLocaleString('es-AR')}.`,
      requiresConfirmationLabel: 'Preparar borrador en Comunicaciones',
      communicationDraft: {
        recipientType: 'client',
        recipientId: clientWithPhone?.id,
        recipientName: clientWithPhone?.name || 'Clientes frecuentes',
        recipientPhone: clientWithPhone?.phone,
        recipientEmail: clientWithPhone?.email,
        category: rendered.category,
        templateKey: 'promotion',
        subject: rendered.subject,
        message: rendered.message,
      },
    });
  }

  return {
    generatedAtIso: todayIso,
    historyWindowDays: 28,
    validSalesCount: validSales.length,
    distinctSaleDaysCount: distinctDays.size,
    hasItemLevelHistory,
    overallConfidence,
    dataSufficiencyMessage,
    weekdayPatterns,
    strongestWeekday,
    quietestWeekday,
    productPredictions,
    urgentRestockCount: urgentRestockList.length,
    slowMovingCount: slowMovingList.length,
    lowMarginCount: lowMarginList.length,
    smartActions,
  };
}
