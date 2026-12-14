import type {
  AdaptiveScaleMode,
  ChartModality,
  Client,
  IntelligenceMetric,
  IntelligencePeriod,
  Product,
  Sale,
  SaleItem,
} from './types';
import { roundMoney, roundQty } from './validation';
import { sanitizeCsvCell } from './stage3Analytics';

// ============================================================
// 1. Adaptive Scale Calculation (Never Clips Real Values)
// ============================================================

export interface AdaptiveScaleResult {
  scaleMode: AdaptiveScaleMode;
  referenceFloor: number | null;
  dataMax: number;
  effectiveMax: number;
  exceededReference: boolean;
  ticks: number[];
}

export function computeNiceCeiling(rawMax: number): number {
  if (!Number.isFinite(rawMax) || rawMax <= 0) return 10;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const fraction = rawMax / magnitude;
  let niceFraction: number;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 1.2) niceFraction = 1.2;
  else if (fraction <= 1.5) niceFraction = 1.5;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 2.5) niceFraction = 2.5;
  else if (fraction <= 3) niceFraction = 3;
  else if (fraction <= 4) niceFraction = 4;
  else if (fraction <= 5) niceFraction = 5;
  else if (fraction <= 6) niceFraction = 6;
  else if (fraction <= 8) niceFraction = 8;
  else niceFraction = 10;
  return Math.max(4, Math.ceil(niceFraction * magnitude));
}

export function computeAdaptiveScaleMax(
  values: number[],
  scaleMode: AdaptiveScaleMode
): AdaptiveScaleResult {
  const cleanValues = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const dataMax = cleanValues.length > 0 ? Math.max(...cleanValues) : 0;
  const referenceFloor = scaleMode === 'auto' ? null : Number(scaleMode);
  const niceDataMax = computeNiceCeiling(dataMax);

  // CRITICAL: Scale acts as visual reference floor, NEVER caps or clips data exceeding it.
  const effectiveMax =
    referenceFloor !== null
      ? dataMax > referenceFloor
        ? Math.max(niceDataMax, Math.ceil(dataMax * 1.1))
        : referenceFloor
      : niceDataMax;

  const exceededReference = referenceFloor !== null && dataMax > referenceFloor;
  const step = effectiveMax / 4;
  const ticks = [0, step, step * 2, step * 3, effectiveMax].map((t) =>
    effectiveMax >= 100 ? Math.round(t) : Math.round(t * 10) / 10
  );

  return {
    scaleMode,
    referenceFloor,
    dataMax: Math.round(dataMax * 100) / 100,
    effectiveMax,
    exceededReference,
    ticks,
  };
}

// ============================================================
// 2. Smooth Organic Spline Path Generator (Preserves Fluctuations)
// ============================================================

export interface ChartCoord {
  x: number;
  y: number;
}

/**
 * Generates a monotone-clamped cubic Bezier SVG path through exact data coordinates.
 * Guarantees intermediate rises and dips are rendered faithfully without overshoot below baseline.
 */
export function computeSmoothSplinePath(
  points: ChartCoord[],
  minY = 0,
  maxY = Infinity
): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)} L ${points[1].x.toFixed(2)} ${points[1].y.toFixed(2)}`;
  }

  const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  const tension = 0.22;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const rawCp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const rawCp2y = p2.y - (p3.y - p1.y) * tension;

    const segMinY = Math.min(p1.y, p2.y);
    const segMaxY = Math.max(p1.y, p2.y);
    const cp1y = clampY(Math.max(segMinY - 12, Math.min(segMaxY + 12, rawCp1y)));
    const cp2y = clampY(Math.max(segMinY - 12, Math.min(segMaxY + 12, rawCp2y)));

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  return d;
}

// ============================================================
// 3. Period Ranges, Bucketing & Real Commercial Intelligence Engine
// ============================================================

export interface IntelligenceBucketPoint {
  key: string;
  label: string;
  shortLabel: string;
  periodLabel: string;
  buyersCount: number;
  identifiedBuyersCount: number;
  anonymousOperationsCount: number;
  operationsCount: number;
  revenue: number;
  estimatedProfit: number | null;
  previousBuyersCount: number;
  previousOperationsCount: number;
  previousRevenue: number;
  previousEstimatedProfit: number | null;
  deltaAmount: number;
  deltaPct: number | null;
}

export interface CustomerBehaviorSummary {
  totalIdentifiedBuyers: number;
  returningBuyersCount: number;
  newBuyersCount: number;
  anonymousOperationsCount: number;
  avgPurchaseFrequency: number | null;
  avgDaysBetweenPurchases: number | null;
  peakHourSlot: { label: string; operations: number; sharePct: number } | null;
  busiestWeekday: { label: string; operations: number; revenue: number } | null;
  quietestWeekday: { label: string; operations: number; revenue: number } | null;
  hourlyActivity: Array<{ slot: string; operations: number; buyers: number; revenue: number }>;
  weekdayActivity: Array<{ day: string; operations: number; buyers: number; revenue: number }>;
  topCustomers: Array<{
    clientId: string;
    clientName: string;
    purchasesCount: number;
    totalSpent: number;
    lastPurchaseIso: string;
    avgDaysInterval: number | null;
  }>;
}

export interface IntelligenceRecommendation {
  id: string;
  category: 'horario' | 'promocion' | 'demanda' | 'fidelizacion';
  title: string;
  actionText: string;
  evidenceText: string;
}

export interface TopSoldProductStat {
  productId: string;
  productName: string;
  unitsSold: number;
  revenue: number;
  profit: number | null;
  previousUnitsSold: number;
  unitsDeltaPct: number | null;
}

export interface CommercialIntelligenceReport {
  period: IntelligencePeriod;
  modality: ChartModality;
  rangeLabel: string;
  previousRangeLabel: string;
  currentRevenue: number;
  previousRevenue: number;
  revenueDeltaAmount: number;
  revenueDeltaPct: number | null;
  estimatedProfit: number | null;
  previousEstimatedProfit: number | null;
  profitDataCoveragePct: number;
  operationsCount: number;
  previousOperationsCount: number;
  operationsDeltaPct: number | null;
  uniqueBuyersTotal: number;
  previousUniqueBuyersTotal: number;
  buyersDeltaPct: number | null;
  hasSufficientComparison: boolean;
  insufficientComparisonNote?: string;
  posLimitationNote: string;
  trendDirection: 'up' | 'down' | 'flat';
  points: IntelligenceBucketPoint[];
  behavior: CustomerBehaviorSummary;
  topProducts: TopSoldProductStat[];
  recommendations: IntelligenceRecommendation[];
}

const WEEKDAY_NAMES_ES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const WEEKDAY_SHORT_ES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MONTH_SHORT_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const DAILY_HOUR_SLOTS = [
  { label: '00-06h', short: '00-06', startHour: 0, endHour: 6 },
  { label: '06-09h', short: '06-09', startHour: 6, endHour: 9 },
  { label: '09-12h', short: '09-12', startHour: 9, endHour: 12 },
  { label: '12-15h', short: '12-15', startHour: 12, endHour: 15 },
  { label: '15-18h', short: '15-18', startHour: 15, endHour: 18 },
  { label: '18-21h', short: '18-21', startHour: 18, endHour: 21 },
  { label: '21-24h', short: '21-24', startHour: 21, endHour: 24 },
];

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function endOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

function addDays(d: Date, delta: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + delta);
  return next;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getMondayOfWeek(d: Date): Date {
  const base = startOfDay(d);
  const jsDay = base.getDay(); // 0=Sun..6=Sat
  const diffToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  return addDays(base, diffToMonday);
}

export function getPeriodDaysSpan(period: IntelligencePeriod): number {
  switch (period) {
    case 'daily':
      return 1;
    case 'weekly':
      return 7;
    case 'monthly':
      return 30;
    case 'bimonthly':
      return 60;
    case 'quarterly':
      return 90;
    case 'semiannual':
      return 180;
  }
}

interface InternalBucketDef {
  key: string;
  label: string;
  shortLabel: string;
  periodLabel: string;
  curStart: number;
  curEnd: number;
  prevStart: number;
  prevEnd: number;
}

function buildBucketDefs(period: IntelligencePeriod, modality: ChartModality, now: Date): {
  curRangeStart: Date;
  curRangeEnd: Date;
  prevRangeStart: Date;
  prevRangeEnd: Date;
  rangeLabel: string;
  previousRangeLabel: string;
  buckets: InternalBucketDef[];
} {
  const todayStart = startOfDay(now);
  const todayEnd = endOfDay(now);

  if (period === 'daily') {
    const prevStart = addDays(todayStart, -1);
    const prevEnd = endOfDay(prevStart);

    if (modality === 'bar') {
      // Bar daily: 7 franjas horarias
      const buckets: InternalBucketDef[] = DAILY_HOUR_SLOTS.map((slot) => {
        const curStart = new Date(todayStart);
        curStart.setHours(slot.startHour, 0, 0, 0);
        const curEnd = new Date(todayStart);
        curEnd.setHours(slot.endHour - 1, 59, 59, 999);

        const pStart = new Date(prevStart);
        pStart.setHours(slot.startHour, 0, 0, 0);
        const pEnd = new Date(prevStart);
        pEnd.setHours(slot.endHour - 1, 59, 59, 999);

        return {
          key: slot.label,
          label: slot.label,
          shortLabel: slot.short,
          periodLabel: `Hoy ${slot.label}`,
          curStart: curStart.getTime(),
          curEnd: curEnd.getTime(),
          prevStart: pStart.getTime(),
          prevEnd: pEnd.getTime(),
        };
      });
      return {
        curRangeStart: todayStart,
        curRangeEnd: todayEnd,
        prevRangeStart: prevStart,
        prevRangeEnd: prevEnd,
        rangeLabel: `Hoy (${formatShortDate(todayStart)})`,
        previousRangeLabel: `Ayer (${formatShortDate(prevStart)})`,
        buckets,
      };
    }

    // Line daily: 12 blocks of 2h across the day (smooth diurnal curve)
    const buckets: InternalBucketDef[] = [];
    for (let h = 0; h < 24; h += 2) {
      const cS = new Date(todayStart);
      cS.setHours(h, 0, 0, 0);
      const cE = new Date(todayStart);
      cE.setHours(h + 1, 59, 59, 999);
      const pS = new Date(prevStart);
      pS.setHours(h, 0, 0, 0);
      const pE = new Date(prevStart);
      pE.setHours(h + 1, 59, 59, 999);
      const label = `${String(h).padStart(2, '0')}h-${String(h + 2).padStart(2, '0')}h`;
      buckets.push({
        key: label,
        label,
        shortLabel: `${String(h).padStart(2, '0')}h`,
        periodLabel: `Hoy ${label}`,
        curStart: cS.getTime(),
        curEnd: cE.getTime(),
        prevStart: pS.getTime(),
        prevEnd: pE.getTime(),
      });
    }
    return {
      curRangeStart: todayStart,
      curRangeEnd: todayEnd,
      prevRangeStart: prevStart,
      prevRangeEnd: prevEnd,
      rangeLabel: `Hoy (${formatShortDate(todayStart)})`,
      previousRangeLabel: `Ayer (${formatShortDate(prevStart)})`,
      buckets,
    };
  }

  if (period === 'weekly') {
    const monday = getMondayOfWeek(now);
    const sunday = endOfDay(addDays(monday, 6));
    const prevMonday = addDays(monday, -7);
    const prevSunday = endOfDay(addDays(prevMonday, 6));
    const buckets: InternalBucketDef[] = WEEKDAY_NAMES_ES.map((dayName, idx) => {
      const curD = addDays(monday, idx);
      const prevD = addDays(prevMonday, idx);
      return {
        key: toIsoDate(curD),
        label: `${dayName} ${formatShortDate(curD)}`,
        shortLabel: WEEKDAY_SHORT_ES[idx],
        periodLabel: `${dayName} ${formatShortDate(curD)}`,
        curStart: startOfDay(curD).getTime(),
        curEnd: endOfDay(curD).getTime(),
        prevStart: startOfDay(prevD).getTime(),
        prevEnd: endOfDay(prevD).getTime(),
      };
    });
    return {
      curRangeStart: monday,
      curRangeEnd: sunday,
      prevRangeStart: prevMonday,
      prevRangeEnd: prevSunday,
      rangeLabel: `Semana actual (${formatShortDate(monday)} - ${formatShortDate(sunday)})`,
      previousRangeLabel: `Semana anterior (${formatShortDate(prevMonday)} - ${formatShortDate(prevSunday)})`,
      buckets,
    };
  }

  if (period === 'monthly') {
    const curStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const curEnd = new Date(now.getFullYear(), now.getMonth(), daysInMonth, 23, 59, 59, 999);
    const prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const prevDaysInMonth = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    const prevEnd = new Date(now.getFullYear(), now.getMonth() - 1, prevDaysInMonth, 23, 59, 59, 999);

    if (modality === 'bar') {
      // Monthly bar: 4-5 weeks of month
      const buckets: InternalBucketDef[] = [];
      let dayCursor = 1;
      let weekIdx = 1;
      while (dayCursor <= daysInMonth) {
        const wStartDay = dayCursor;
        const wEndDay = Math.min(daysInMonth, dayCursor + 6);
        const pwStartDay = Math.min(prevDaysInMonth, wStartDay);
        const pwEndDay = Math.min(prevDaysInMonth, wEndDay);
        buckets.push({
          key: `sem-${weekIdx}`,
          label: `Sem ${weekIdx} (${wStartDay}-${wEndDay})`,
          shortLabel: `Sem ${weekIdx}`,
          periodLabel: `Semana ${weekIdx} (${wStartDay}/${now.getMonth() + 1} - ${wEndDay}/${now.getMonth() + 1})`,
          curStart: new Date(now.getFullYear(), now.getMonth(), wStartDay, 0, 0, 0, 0).getTime(),
          curEnd: new Date(now.getFullYear(), now.getMonth(), wEndDay, 23, 59, 59, 999).getTime(),
          prevStart: new Date(prevStart.getFullYear(), prevStart.getMonth(), pwStartDay, 0, 0, 0, 0).getTime(),
          prevEnd: new Date(prevStart.getFullYear(), prevStart.getMonth(), pwEndDay, 23, 59, 59, 999).getTime(),
        });
        dayCursor += 7;
        weekIdx += 1;
      }
      return {
        curRangeStart: curStart,
        curRangeEnd: curEnd,
        prevRangeStart: prevStart,
        prevRangeEnd: prevEnd,
        rangeLabel: `${MONTH_SHORT_ES[now.getMonth()]} ${now.getFullYear()}`,
        previousRangeLabel: `${MONTH_SHORT_ES[prevStart.getMonth()]} ${prevStart.getFullYear()}`,
        buckets,
      };
    }

    // Monthly line: daily points across the month
    const buckets: InternalBucketDef[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const cD = new Date(now.getFullYear(), now.getMonth(), day);
      const pDay = Math.min(prevDaysInMonth, day);
      const pD = new Date(prevStart.getFullYear(), prevStart.getMonth(), pDay);
      buckets.push({
        key: toIsoDate(cD),
        label: formatShortDate(cD),
        shortLabel: day === 1 || day % 5 === 0 || day === daysInMonth ? String(day) : '',
        periodLabel: formatShortDate(cD),
        curStart: startOfDay(cD).getTime(),
        curEnd: endOfDay(cD).getTime(),
        prevStart: startOfDay(pD).getTime(),
        prevEnd: endOfDay(pD).getTime(),
      });
    }
    return {
      curRangeStart: curStart,
      curRangeEnd: curEnd,
      prevRangeStart: prevStart,
      prevRangeEnd: prevEnd,
      rangeLabel: `${MONTH_SHORT_ES[now.getMonth()]} ${now.getFullYear()}`,
      previousRangeLabel: `${MONTH_SHORT_ES[prevStart.getMonth()]} ${prevStart.getFullYear()}`,
      buckets,
    };
  }

  // Bimonthly (60d -> 8 weeks), Quarterly (90d -> 12 weeks), Semiannual (180d -> 6 months)
  if (period === 'semiannual') {
    const buckets: InternalBucketDef[] = [];
    for (let offset = 5; offset >= 0; offset--) {
      const mStart = new Date(now.getFullYear(), now.getMonth() - offset, 1, 0, 0, 0, 0);
      const mLastDay = new Date(mStart.getFullYear(), mStart.getMonth() + 1, 0).getDate();
      const mEnd = new Date(mStart.getFullYear(), mStart.getMonth(), mLastDay, 23, 59, 59, 999);

      const pStart = new Date(mStart.getFullYear(), mStart.getMonth() - 6, 1, 0, 0, 0, 0);
      const pLastDay = new Date(pStart.getFullYear(), pStart.getMonth() + 1, 0).getDate();
      const pEnd = new Date(pStart.getFullYear(), pStart.getMonth(), pLastDay, 23, 59, 59, 999);

      const label = `${MONTH_SHORT_ES[mStart.getMonth()]} ${String(mStart.getFullYear()).slice(-2)}`;
      buckets.push({
        key: `${mStart.getFullYear()}-${String(mStart.getMonth() + 1).padStart(2, '0')}`,
        label,
        shortLabel: MONTH_SHORT_ES[mStart.getMonth()],
        periodLabel: `${MONTH_SHORT_ES[mStart.getMonth()]} ${mStart.getFullYear()}`,
        curStart: mStart.getTime(),
        curEnd: mEnd.getTime(),
        prevStart: pStart.getTime(),
        prevEnd: pEnd.getTime(),
      });
    }
    const curStart = new Date(buckets[0].curStart);
    const curEnd = new Date(buckets[buckets.length - 1].curEnd);
    const prevStart = new Date(buckets[0].prevStart);
    const prevEnd = new Date(buckets[buckets.length - 1].prevEnd);

    return {
      curRangeStart: curStart,
      curRangeEnd: curEnd,
      prevRangeStart: prevStart,
      prevRangeEnd: prevEnd,
      rangeLabel: `Últimos 6 meses`,
      previousRangeLabel: `Semestre anterior`,
      buckets,
    };
  }

  // Bimonthly (8 weeks) or Quarterly (12 weeks)
  const weeksCount = period === 'bimonthly' ? 8 : 12;
  const currentWeekMonday = getMondayOfWeek(now);
  const curStart = addDays(currentWeekMonday, -(weeksCount - 1) * 7);
  const curEnd = endOfDay(addDays(currentWeekMonday, 6));
  const prevStart = addDays(curStart, -weeksCount * 7);
  const prevEnd = endOfDay(addDays(curStart, -1));

  const buckets: InternalBucketDef[] = [];
  for (let w = 0; w < weeksCount; w++) {
    const wStart = addDays(curStart, w * 7);
    const wEnd = endOfDay(addDays(wStart, 6));
    const pwStart = addDays(prevStart, w * 7);
    const pwEnd = endOfDay(addDays(pwStart, 6));
    const label = `Sem ${w + 1} (${formatShortDate(wStart)})`;
    buckets.push({
      key: toIsoDate(wStart),
      label,
      shortLabel: formatShortDate(wStart),
      periodLabel: `Semana del ${formatShortDate(wStart)} al ${formatShortDate(wEnd)}`,
      curStart: wStart.getTime(),
      curEnd: wEnd.getTime(),
      prevStart: pwStart.getTime(),
      prevEnd: pwEnd.getTime(),
    });
  }

  return {
    curRangeStart: curStart,
    curRangeEnd: curEnd,
    prevRangeStart: prevStart,
    prevRangeEnd: prevEnd,
    rangeLabel: period === 'bimonthly' ? 'Últimos 2 meses (8 sem.)' : 'Último trimestre (12 sem.)',
    previousRangeLabel: period === 'bimonthly' ? 'Bimestre anterior' : 'Trimestre anterior',
    buckets,
  };
}

function getBuyersMetricKey(sale: Sale): { key: string; isIdentified: boolean } {
  if (sale.clientId && sale.clientId.trim().length > 0) {
    return { key: `client:${sale.clientId}`, isIdentified: true };
  }
  return { key: `anon:${sale.id}`, isIdentified: false };
}

function getMetricValueForDelta(
  metric: IntelligenceMetric,
  revenue: number,
  buyers: number,
  ops: number,
  profit: number | null
): { cur: number } {
  if (metric === 'buyers') return { cur: buyers };
  if (metric === 'operations') return { cur: ops };
  if (metric === 'profit') return { cur: profit ?? 0 };
  return { cur: revenue };
}

export function computeCommercialIntelligence(params: {
  sales: Sale[];
  salesWithItems?: Array<{ sale: Sale; items: SaleItem[] }>;
  products: Product[];
  clients: Client[];
  period: IntelligencePeriod;
  modality: ChartModality;
  metric: IntelligenceMetric;
  now?: Date;
}): CommercialIntelligenceReport {
  const now = params.now ?? new Date();
  const defs = buildBucketDefs(params.period, params.modality, now);
  const validSales = params.sales.filter((s) => s.status !== 'voided' && s.createdAt);

  // Build map of saleId -> profit from items when available
  const saleProfitById = new Map<string, number>();
  const itemsBySaleId = new Map<string, SaleItem[]>();
  const productCostById = new Map<string, number>();
  for (const p of params.products) {
    productCostById.set(p.id, p.costPrice);
  }
  if (params.salesWithItems) {
    for (const entry of params.salesWithItems) {
      if (entry.sale.status === 'voided') continue;
      itemsBySaleId.set(entry.sale.id, entry.items);
      let costSum = 0;
      let revSum = 0;
      for (const it of entry.items) {
        const unitCost = it.unitCost > 0 ? it.unitCost : productCostById.get(it.productId) ?? 0;
        costSum += roundMoney(it.quantity * unitCost);
        revSum += it.lineTotal;
      }
      // Adjust profit proportionally if sale discount was applied at ticket level
      const effectiveRev = entry.sale.total <= revSum ? entry.sale.total : revSum;
      saleProfitById.set(entry.sale.id, roundMoney(effectiveRev - costSum));
    }
  }

  // Track cumulative historical appearance of identified clients before current window
  const clientFirstSeenMs = new Map<string, number>();
  for (const s of validSales) {
    if (!s.clientId || !s.createdAt) continue;
    const t = s.createdAt.getTime();
    const prev = clientFirstSeenMs.get(s.clientId);
    if (prev === undefined || t < prev) {
      clientFirstSeenMs.set(s.clientId, t);
    }
  }

  const curStartMs = defs.curRangeStart.getTime();
  const curEndMs = defs.curRangeEnd.getTime();
  const prevStartMs = defs.prevRangeStart.getTime();
  const prevEndMs = defs.prevRangeEnd.getTime();

  const curWindowSales = validSales.filter((s) => {
    const t = s.createdAt!.getTime();
    return t >= curStartMs && t <= curEndMs;
  });
  const prevWindowSales = validSales.filter((s) => {
    const t = s.createdAt!.getTime();
    return t >= prevStartMs && t <= prevEndMs;
  });

  // 1. Compute points per bucket
  const points: IntelligenceBucketPoint[] = defs.buckets.map((b) => {
    const curSales = curWindowSales.filter((s) => {
      const t = s.createdAt!.getTime();
      return t >= b.curStart && t <= b.curEnd;
    });
    const prevSales = prevWindowSales.filter((s) => {
      const t = s.createdAt!.getTime();
      return t >= b.prevStart && t <= b.prevEnd;
    });

    const curBuyers = new Set<string>();
    const curIdentified = new Set<string>();
    let curAnon = 0;
    let curRev = 0;
    let curProfitSum = 0;
    let curProfitCount = 0;

    for (const s of curSales) {
      const bk = getBuyersMetricKey(s);
      curBuyers.add(bk.key);
      if (bk.isIdentified) curIdentified.add(bk.key);
      else curAnon += 1;
      curRev += s.total;
      const pVal = saleProfitById.get(s.id);
      if (pVal !== undefined) {
        curProfitSum += pVal;
        curProfitCount += 1;
      }
    }

    const prevBuyers = new Set<string>();
    let prevRev = 0;
    let prevProfitSum = 0;
    let prevProfitCount = 0;

    for (const s of prevSales) {
      prevBuyers.add(getBuyersMetricKey(s).key);
      prevRev += s.total;
      const pVal = saleProfitById.get(s.id);
      if (pVal !== undefined) {
        prevProfitSum += pVal;
        prevProfitCount += 1;
      }
    }

    curRev = roundMoney(curRev);
    prevRev = roundMoney(prevRev);
    const estimatedProfit = curProfitCount > 0 ? roundMoney(curProfitSum) : null;
    const previousEstimatedProfit = prevProfitCount > 0 ? roundMoney(prevProfitSum) : null;

    const curMetricVal = getMetricValueForDelta(
      params.metric,
      curRev,
      curBuyers.size,
      curSales.length,
      estimatedProfit
    ).cur;
    const prevMetricVal = getMetricValueForDelta(
      params.metric,
      prevRev,
      prevBuyers.size,
      prevSales.length,
      previousEstimatedProfit
    ).cur;

    const deltaAmount = roundMoney(curMetricVal - prevMetricVal);
    const deltaPct = prevMetricVal > 0 ? roundMoney((deltaAmount / prevMetricVal) * 100) : null;

    return {
      key: b.key,
      label: b.label,
      shortLabel: b.shortLabel,
      periodLabel: b.periodLabel,
      buyersCount: curBuyers.size,
      identifiedBuyersCount: curIdentified.size,
      anonymousOperationsCount: curAnon,
      operationsCount: curSales.length,
      revenue: curRev,
      estimatedProfit,
      previousBuyersCount: prevBuyers.size,
      previousOperationsCount: prevSales.length,
      previousRevenue: prevRev,
      previousEstimatedProfit,
      deltaAmount,
      deltaPct,
    };
  });

  // 2. Period totals & comparison
  const curBuyerKeys = new Set<string>();
  const curIdentifiedIds = new Set<string>();
  let anonymousOperationsCount = 0;
  let currentRevenue = 0;
  let curProfitTotal = 0;
  let curSalesWithProfit = 0;

  for (const s of curWindowSales) {
    const bk = getBuyersMetricKey(s);
    curBuyerKeys.add(bk.key);
    if (bk.isIdentified && s.clientId) curIdentifiedIds.add(s.clientId);
    else anonymousOperationsCount += 1;
    currentRevenue += s.total;
    const prof = saleProfitById.get(s.id);
    if (prof !== undefined) {
      curProfitTotal += prof;
      curSalesWithProfit += 1;
    }
  }

  const prevBuyerKeys = new Set<string>();
  let previousRevenue = 0;
  let prevProfitTotal = 0;
  let prevSalesWithProfit = 0;

  for (const s of prevWindowSales) {
    prevBuyerKeys.add(getBuyersMetricKey(s).key);
    previousRevenue += s.total;
    const prof = saleProfitById.get(s.id);
    if (prof !== undefined) {
      prevProfitTotal += prof;
      prevSalesWithProfit += 1;
    }
  }

  currentRevenue = roundMoney(currentRevenue);
  previousRevenue = roundMoney(previousRevenue);
  const revenueDeltaAmount = roundMoney(currentRevenue - previousRevenue);
  const revenueDeltaPct =
    previousRevenue > 0 ? roundMoney((revenueDeltaAmount / previousRevenue) * 100) : null;

  const estimatedProfit = curSalesWithProfit > 0 ? roundMoney(curProfitTotal) : null;
  const previousEstimatedProfit = prevSalesWithProfit > 0 ? roundMoney(prevProfitTotal) : null;
  const profitDataCoveragePct =
    curWindowSales.length > 0
      ? Math.round((curSalesWithProfit / curWindowSales.length) * 100)
      : 0;

  const operationsCount = curWindowSales.length;
  const previousOperationsCount = prevWindowSales.length;
  const operationsDeltaPct =
    previousOperationsCount > 0
      ? roundMoney(((operationsCount - previousOperationsCount) / previousOperationsCount) * 100)
      : null;

  const uniqueBuyersTotal = curBuyerKeys.size;
  const previousUniqueBuyersTotal = prevBuyerKeys.size;
  const buyersDeltaPct =
    previousUniqueBuyersTotal > 0
      ? roundMoney(((uniqueBuyersTotal - previousUniqueBuyersTotal) / previousUniqueBuyersTotal) * 100)
      : null;

  const hasSufficientComparison = previousOperationsCount > 0;
  const insufficientComparisonNote = !hasSufficientComparison
    ? `Sin operaciones registradas en ${defs.previousRangeLabel} para calcular una comparación porcentual real.`
    : undefined;

  // Trend direction from active metric series (weighted half-split vs start-to-end)
  const metricSeries = points.map((pt) =>
    params.metric === 'buyers'
      ? pt.buyersCount
      : params.metric === 'operations'
        ? pt.operationsCount
        : params.metric === 'profit'
          ? pt.estimatedProfit ?? 0
          : pt.revenue
  );
  let trendDirection: 'up' | 'down' | 'flat' = 'flat';
  const nonZeroIndices = metricSeries
    .map((val, idx) => ({ val, idx }))
    .filter((entry) => entry.val > 0);
  if (nonZeroIndices.length >= 2) {
    const firstHalfEnd = Math.ceil(metricSeries.length / 2);
    const firstAvg =
      metricSeries.slice(0, firstHalfEnd).reduce((a, b) => a + b, 0) / Math.max(1, firstHalfEnd);
    const secondSlice = metricSeries.slice(firstHalfEnd);
    const secondAvg =
      secondSlice.length > 0
        ? secondSlice.reduce((a, b) => a + b, 0) / secondSlice.length
        : firstAvg;
    if (secondAvg > firstAvg * 1.01) trendDirection = 'up';
    else if (secondAvg < firstAvg * 0.99) trendDirection = 'down';
  } else if (hasSufficientComparison) {
    const curVal =
      params.metric === 'buyers'
        ? uniqueBuyersTotal
        : params.metric === 'operations'
          ? operationsCount
          : params.metric === 'profit'
            ? estimatedProfit ?? 0
            : currentRevenue;
    const prevVal =
      params.metric === 'buyers'
        ? previousUniqueBuyersTotal
        : params.metric === 'operations'
          ? previousOperationsCount
          : params.metric === 'profit'
            ? previousEstimatedProfit ?? 0
            : previousRevenue;
    if (curVal > prevVal) trendDirection = 'up';
    else if (curVal < prevVal) trendDirection = 'down';
  }

  // 3. Customer Behavior Breakdown
  const hourlyMap = DAILY_HOUR_SLOTS.map((slot) => ({
    slot: slot.label,
    startHour: slot.startHour,
    endHour: slot.endHour,
    operations: 0,
    buyersSet: new Set<string>(),
    revenue: 0,
  }));

  const weekdayMap = WEEKDAY_NAMES_ES.map((name) => ({
    day: name,
    operations: 0,
    buyersSet: new Set<string>(),
    revenue: 0,
  }));

  const clientWindowStats = new Map<
    string,
    { name: string; timestamps: number[]; totalSpent: number }
  >();
  const clientNameById = new Map<string, string>();
  for (const c of params.clients) {
    clientNameById.set(c.id, c.name);
  }

  for (const s of curWindowSales) {
    const dt = s.createdAt!;
    const h = dt.getHours();
    const hourRow = hourlyMap.find((r) => h >= r.startHour && h < r.endHour);
    const buyerKey = getBuyersMetricKey(s).key;
    if (hourRow) {
      hourRow.operations += 1;
      hourRow.buyersSet.add(buyerKey);
      hourRow.revenue = roundMoney(hourRow.revenue + s.total);
    }

    const jsDay = dt.getDay();
    const monIdx = jsDay === 0 ? 6 : jsDay - 1;
    const wRow = weekdayMap[monIdx];
    wRow.operations += 1;
    wRow.buyersSet.add(buyerKey);
    wRow.revenue = roundMoney(wRow.revenue + s.total);

    if (s.clientId && s.clientId.trim().length > 0) {
      const entry = clientWindowStats.get(s.clientId) ?? {
        name: s.clientName || clientNameById.get(s.clientId) || 'Cliente',
        timestamps: [],
        totalSpent: 0,
      };
      entry.timestamps.push(dt.getTime());
      entry.totalSpent = roundMoney(entry.totalSpent + s.total);
      clientWindowStats.set(s.clientId, entry);
    }
  }

  // All-time intervals for identified buyers active in window
  let returningBuyersCount = 0;
  let newBuyersCount = 0;
  const intervalSamples: number[] = [];

  for (const cid of curIdentifiedIds) {
    const firstMs = clientFirstSeenMs.get(cid);
    const windowEntry = clientWindowStats.get(cid);
    const windowCount = windowEntry?.timestamps.length ?? 0;
    if (firstMs !== undefined && firstMs < curStartMs) {
      returningBuyersCount += 1;
    } else if (windowCount > 1) {
      returningBuyersCount += 1;
    } else {
      newBuyersCount += 1;
    }
  }

  const topCustomers = Array.from(clientWindowStats.entries())
    .map(([clientId, st]) => {
      const sorted = [...st.timestamps].sort((a, b) => a - b);
      let avgDaysInterval: number | null = null;
      if (sorted.length >= 2) {
        let diffSum = 0;
        for (let i = 1; i < sorted.length; i++) {
          diffSum += (sorted[i] - sorted[i - 1]) / (24 * 60 * 60 * 1000);
        }
        avgDaysInterval = Math.round((diffSum / (sorted.length - 1)) * 10) / 10;
        intervalSamples.push(avgDaysInterval);
      }
      return {
        clientId,
        clientName: st.name,
        purchasesCount: sorted.length,
        totalSpent: st.totalSpent,
        lastPurchaseIso: toIsoDate(new Date(sorted[sorted.length - 1])),
        avgDaysInterval,
      };
    })
    .sort((a, b) => b.purchasesCount - a.purchasesCount || b.totalSpent - a.totalSpent);

  const totalIdentifiedOps = topCustomers.reduce((acc, c) => acc + c.purchasesCount, 0);
  const avgPurchaseFrequency =
    curIdentifiedIds.size > 0
      ? Math.round((totalIdentifiedOps / curIdentifiedIds.size) * 10) / 10
      : null;

  const avgDaysBetweenPurchases =
    intervalSamples.length > 0
      ? Math.round((intervalSamples.reduce((a, b) => a + b, 0) / intervalSamples.length) * 10) / 10
      : null;

  const hourlyActivity = hourlyMap.map((r) => ({
    slot: r.slot,
    operations: r.operations,
    buyers: r.buyersSet.size,
    revenue: r.revenue,
  }));

  const weekdayActivity = weekdayMap.map((r) => ({
    day: r.day,
    operations: r.operations,
    buyers: r.buyersSet.size,
    revenue: r.revenue,
  }));

  const activeHours = [...hourlyActivity].filter((h) => h.operations > 0);
  const peakHourRaw = activeHours.sort((a, b) => b.operations - a.operations)[0] ?? null;
  const peakHourSlot =
    peakHourRaw && operationsCount > 0
      ? {
          label: peakHourRaw.slot,
          operations: peakHourRaw.operations,
          sharePct: Math.round((peakHourRaw.operations / operationsCount) * 100),
        }
      : null;

  const activeWeekdays = [...weekdayActivity].filter((w) => w.operations > 0);
  const sortedWeekdays = [...activeWeekdays].sort((a, b) => b.operations - a.operations || b.revenue - a.revenue);
  const busiestWeekday = sortedWeekdays[0]
    ? { label: sortedWeekdays[0].day, operations: sortedWeekdays[0].operations, revenue: sortedWeekdays[0].revenue }
    : null;
  const quietestWeekday =
    activeWeekdays.length >= 2
      ? (() => {
          const last = sortedWeekdays[sortedWeekdays.length - 1];
          return { label: last.day, operations: last.operations, revenue: last.revenue };
        })()
      : null;

  // 4. Top Products in Current & Previous Period (only when item details available)
  const topProdCur = new Map<string, { name: string; units: number; rev: number; profit: number }>();
  const topProdPrev = new Map<string, number>();

  for (const s of curWindowSales) {
    const items = itemsBySaleId.get(s.id);
    if (!items) continue;
    for (const it of items) {
      const unitCost = it.unitCost > 0 ? it.unitCost : productCostById.get(it.productId) ?? 0;
      const cur = topProdCur.get(it.productId) ?? { name: it.productName, units: 0, rev: 0, profit: 0 };
      cur.units = roundQty(cur.units + it.quantity);
      cur.rev = roundMoney(cur.rev + it.lineTotal);
      cur.profit = roundMoney(cur.profit + (it.lineTotal - it.quantity * unitCost));
      topProdCur.set(it.productId, cur);
    }
  }
  for (const s of prevWindowSales) {
    const items = itemsBySaleId.get(s.id);
    if (!items) continue;
    for (const it of items) {
      topProdPrev.set(it.productId, roundQty((topProdPrev.get(it.productId) ?? 0) + it.quantity));
    }
  }

  const topProducts: TopSoldProductStat[] = Array.from(topProdCur.entries())
    .map(([productId, st]) => {
      const prevUnits = topProdPrev.get(productId) ?? 0;
      const unitsDeltaPct =
        prevUnits > 0 ? roundMoney(((st.units - prevUnits) / prevUnits) * 100) : null;
      return {
        productId,
        productName: st.name,
        unitsSold: st.units,
        revenue: st.rev,
        profit: st.profit,
        previousUnitsSold: prevUnits,
        unitsDeltaPct,
      };
    })
    .sort((a, b) => b.unitsSold - a.unitsSold || b.revenue - a.revenue);

  // 5. Evidence-Gated Recommendations (only emit when real data threshold is met)
  const recommendations: IntelligenceRecommendation[] = [];

  if (operationsCount >= 5 && peakHourSlot && peakHourSlot.sharePct >= 25) {
    recommendations.push({
      id: 'rec-peak-hour',
      category: 'horario',
      title: `Reforzar atención en la franja ${peakHourSlot.label}`,
      actionText: 'Priorizá caja rápida, reposición previa en góndola y personal de mostrador antes de este pico.',
      evidenceText: `El ${peakHourSlot.sharePct}% de tus operaciones del período (${peakHourSlot.operations} de ${operationsCount}) se concentraron entre ${peakHourSlot.label}.`,
    });
  }

  if (
    operationsCount >= 7 &&
    busiestWeekday &&
    quietestWeekday &&
    busiestWeekday.label !== quietestWeekday.label &&
    busiestWeekday.operations >= quietestWeekday.operations * 1.4
  ) {
    recommendations.push({
      id: 'rec-quiet-day-promo',
      category: 'promocion',
      title: `Activar promoción los días ${quietestWeekday.label}`,
      actionText: `Evaluá combos o descuentos puntuales los ${quietestWeekday.label} para equilibrar el flujo semanal.`,
      evidenceText: `${quietestWeekday.label} registró ${quietestWeekday.operations} operaciones frente a ${busiestWeekday.operations} los ${busiestWeekday.label}.`,
    });
  }

  const risingProd = topProducts.find((p) => p.unitsDeltaPct !== null && p.unitsDeltaPct >= 15);
  if (risingProd) {
    recommendations.push({
      id: 'rec-rising-product',
      category: 'demanda',
      title: `Cuidar stock de "${risingProd.productName}"`,
      actionText: 'Aumentó su demanda: verificá cobertura en stock y adelantá su reposición con el proveedor.',
      evidenceText: `Subió +${risingProd.unitsDeltaPct}% (${risingProd.unitsSold} u. frente a ${risingProd.previousUnitsSold} u. en el período anterior).`,
    });
  }

  const fallingProd = topProducts.find(
    (p) => p.previousUnitsSold >= 3 && p.unitsDeltaPct !== null && p.unitsDeltaPct <= -20
  );
  if (fallingProd) {
    recommendations.push({
      id: 'rec-falling-product',
      category: 'demanda',
      title: `Revisar rotación de "${fallingProd.productName}"`,
      actionText: 'Analizá exhibición, precio frente a competencia o inclusión en combos para evitar sobrestock.',
      evidenceText: `Cayó ${fallingProd.unitsDeltaPct}% (${fallingProd.unitsSold} u. frente a ${fallingProd.previousUnitsSold} u. en el período previo).`,
    });
  }

  if (curIdentifiedIds.size >= 3 && returningBuyersCount >= 2) {
    const recurrentShare = Math.round((returningBuyersCount / curIdentifiedIds.size) * 100);
    recommendations.push({
      id: 'rec-loyalty',
      category: 'fidelizacion',
      title: 'Fidelizar clientes recurrentes identificados',
      actionText: 'Activá beneficios con puntos de fidelidad o seguimiento por WhatsApp en tu CRM.',
      evidenceText: `${returningBuyersCount} de ${curIdentifiedIds.size} clientes identificados (${recurrentShare}%) volvieron a comprar${avgDaysBetweenPurchases !== null ? ` con un intervalo promedio de ${avgDaysBetweenPurchases} días` : ''}.`,
    });
  }

  return {
    period: params.period,
    modality: params.modality,
    rangeLabel: defs.rangeLabel,
    previousRangeLabel: defs.previousRangeLabel,
    currentRevenue,
    previousRevenue,
    revenueDeltaAmount,
    revenueDeltaPct,
    estimatedProfit,
    previousEstimatedProfit,
    profitDataCoveragePct,
    operationsCount,
    previousOperationsCount,
    operationsDeltaPct,
    uniqueBuyersTotal,
    previousUniqueBuyersTotal,
    buyersDeltaPct,
    hasSufficientComparison,
    insufficientComparisonNote,
    posLimitationNote:
      'Los indicadores reflejan compradores y operaciones registrados en el sistema POS (no conteo físico de personas que ingresan al local sin comprar).',
    trendDirection,
    points,
    behavior: {
      totalIdentifiedBuyers: curIdentifiedIds.size,
      returningBuyersCount,
      newBuyersCount,
      anonymousOperationsCount,
      avgPurchaseFrequency,
      avgDaysBetweenPurchases,
      peakHourSlot,
      busiestWeekday,
      quietestWeekday,
      hourlyActivity,
      weekdayActivity,
      topCustomers: topCustomers.slice(0, 10),
    },
    topProducts: topProducts.slice(0, 12),
    recommendations,
  };
}

// ============================================================
// 4. Isolated Synthetic Volume Test Generator (30 / 100 / 500 / 1250 Buyers)
//    Used ONLY in unit tests & dev-only isolated test harness (never production)
// ============================================================

export function generateIsolatedTestSalesScenario(params: {
  dailyBuyersTarget: 30 | 100 | 500 | 1250;
  days?: number;
  now?: Date;
}): {
  sales: Sale[];
  products: Product[];
  clients: Client[];
  salesWithItems: Array<{ sale: Sale; items: SaleItem[] }>;
} {
  const now = params.now ?? new Date(2026, 11, 7, 15, 0, 0);
  const days = params.days ?? 14;
  const products: Product[] = [
    {
      id: 'sim-p1',
      name: 'Café Molido 500g',
      unit: 'u',
      costPrice: 3200,
      salePrice: 5400,
      stock: 42,
      minStock: 15,
      active: true,
      createdBy: 'test-user',
    },
    {
      id: 'sim-p2',
      name: 'Leche Entera 1L',
      unit: 'u',
      costPrice: 1100,
      salePrice: 1750,
      stock: 9,
      minStock: 20,
      active: true,
      createdBy: 'test-user',
    },
    {
      id: 'sim-p3',
      name: 'Medialunas x6',
      unit: 'pack',
      costPrice: 1400,
      salePrice: 2800,
      stock: 0,
      minStock: 10,
      active: true,
      createdBy: 'test-user',
    },
  ];

  const clients: Client[] = Array.from({ length: 12 }, (_, idx) => ({
    id: `sim-c${idx + 1}`,
    name: `Cliente Frecuente ${idx + 1}`,
    balance: idx % 4 === 0 ? 15000 : 0,
    loyaltyPoints: (idx + 1) * 25,
    discountPct: idx === 0 ? 10 : 0,
    active: true,
    createdBy: 'test-user',
  }));

  const sales: Sale[] = [];
  const salesWithItems: Array<{ sale: Sale; items: SaleItem[] }> = [];
  const sampleWave = [0.78, 0.92, 0.85, 1.05, 1.18, 1.24, 0.95];

  let seq = 1;
  for (let dOffset = 0; dOffset < days; dOffset++) {
    const wave = sampleWave[(days - 1 - dOffset) % sampleWave.length];
    const opsForDay = Math.max(1, Math.round(params.dailyBuyersTarget * wave));
    const dayDate = addDays(startOfDay(now), -dOffset);

    for (let i = 0; i < opsForDay; i++) {
      // Cluster peak around 10-12h and 17-20h realistically
      const hour = i % 3 === 0 ? 10 + (i % 3) : i % 3 === 1 ? 17 + (i % 3) : 9 + (i % 11);
      const created = new Date(dayDate);
      created.setHours(Math.min(22, hour), (i * 7) % 60, 0, 0);

      const prod = products[i % products.length];
      const qty = (i % 2) + 1;
      const lineTotal = roundMoney(prod.salePrice * qty);
      const client = i % 4 === 0 ? clients[i % clients.length] : null;
      const saleId = `sim-s-${seq}`;
      const sale: Sale = {
        id: saleId,
        saleNumber: `T-${String(seq).padStart(5, '0')}`,
        clientId: client?.id,
        clientName: client?.name,
        paymentMethod: i % 5 === 0 ? 'transfer' : i % 7 === 0 ? 'card' : 'cash',
        subtotal: lineTotal,
        discount: 0,
        total: lineTotal,
        status: 'completed',
        createdBy: 'test-user',
        createdAt: created,
        updatedAt: created,
      };
      sales.push(sale);
      if (dOffset <= 2 && salesWithItems.length < 350) {
        salesWithItems.push({
          sale,
          items: [
            {
              productId: prod.id,
              productName: prod.name,
              quantity: qty,
              unitPrice: prod.salePrice,
              unitCost: prod.costPrice,
              lineTotal,
            },
          ],
        });
      }
      seq += 1;
    }
  }

  return { sales, products, clients, salesWithItems };
}

// ============================================================
// 5. Commercial Intelligence CSV Exports (§10)
// ============================================================

export function buildSalesAnalysisCsv(report: CommercialIntelligenceReport): string {
  const headers = [
    'Período',
    'Compradores identificados/POS',
    'Compradores identificados',
    'Operaciones',
    'Ingresos registrados',
    'Ganancia bruta estimada',
    'Ingresos período anterior',
    'Variación absoluta',
    'Variación %',
  ];
  const lines = [
    headers.map(sanitizeCsvCell).join(';'),
    ...report.points.map((pt) =>
      [
        pt.periodLabel,
        pt.buyersCount,
        pt.identifiedBuyersCount,
        pt.operationsCount,
        pt.revenue.toFixed(2),
        pt.estimatedProfit !== null ? pt.estimatedProfit.toFixed(2) : 'Sin detalle de costos',
        pt.previousRevenue.toFixed(2),
        pt.deltaAmount.toFixed(2),
        pt.deltaPct !== null ? `${pt.deltaPct}%` : 'Sin referencia',
      ]
        .map(sanitizeCsvCell)
        .join(';')
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildCustomerActivityCsv(report: CommercialIntelligenceReport): string {
  const headers = [
    'Cliente / Franja',
    'Tipo',
    'Operaciones',
    'Compradores',
    'Facturación',
    'Intervalo promedio (días)',
    'Última compra',
  ];
  const rows: string[][] = [
    ...report.behavior.hourlyActivity.map((h) => [
      h.slot,
      'Franja horaria',
      String(h.operations),
      String(h.buyers),
      h.revenue.toFixed(2),
      '-',
      '-',
    ]),
    ...report.behavior.weekdayActivity.map((d) => [
      d.day,
      'Día de la semana',
      String(d.operations),
      String(d.buyers),
      d.revenue.toFixed(2),
      '-',
      '-',
    ]),
    ...report.behavior.topCustomers.map((c) => [
      c.clientName,
      'Cliente identificado',
      String(c.purchasesCount),
      '1',
      c.totalSpent.toFixed(2),
      c.avgDaysInterval !== null ? String(c.avgDaysInterval) : 'Insuficiente',
      c.lastPurchaseIso,
    ]),
  ];
  const lines = [
    headers.map(sanitizeCsvCell).join(';'),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(';')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildRevenueProfitEvolutionCsv(report: CommercialIntelligenceReport): string {
  const headers = [
    'Período',
    'Facturación (Ingresos)',
    'Ganancia bruta estimada',
    'Margen estimado (%)',
    'Facturación período anterior',
    'Ganancia período anterior',
  ];
  const lines = [
    headers.map(sanitizeCsvCell).join(';'),
    ...report.points.map((pt) => {
      const margin =
        pt.estimatedProfit !== null && pt.revenue > 0
          ? `${Math.round((pt.estimatedProfit / pt.revenue) * 1000) / 10}%`
          : 'Sin detalle';
      return [
        pt.periodLabel,
        pt.revenue.toFixed(2),
        pt.estimatedProfit !== null ? pt.estimatedProfit.toFixed(2) : 'Sin costos cargados',
        margin,
        pt.previousRevenue.toFixed(2),
        pt.previousEstimatedProfit !== null ? pt.previousEstimatedProfit.toFixed(2) : 'Sin costos cargados',
      ]
        .map(sanitizeCsvCell)
        .join(';');
    }),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}
