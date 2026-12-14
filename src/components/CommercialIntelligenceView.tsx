import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart2,
  Clock,
  Download,
  Info,
  Lightbulb,
  LineChart,
  RefreshCw,
  Scale,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  INTELLIGENCE_PERIOD_LABELS,
  SCALE_MODE_LABELS,
  type AdaptiveScaleMode,
  type AnalyticsPreference,
  type Business,
  type ChartModality,
  type Client,
  type CompetitorPriceEntry,
  type IntelligenceMetric,
  type IntelligencePeriod,
  type MarketCompetitor,
  type MemberRole,
  type Product,
  type Sale,
  type SaleItem,
  type ShoppingListItem,
  type Supplier,
  type SupplierSchedule,
  type SupplyConsumptionProfile,
} from '../domain/types';
import type { CopilotCommunicationDraft } from '../domain/stage6Copilot';
import {
  buildCustomerActivityCsv,
  buildRevenueProfitEvolutionCsv,
  buildSalesAnalysisCsv,
  computeCommercialIntelligence,
  getPeriodDaysSpan,
} from '../domain/stage65Intelligence';
import { buildProductRankingCsv, computeProductSalesRanking } from '../domain/stage5Tools';
import { formatMoney, formatQuantity } from '../domain/validation';
import { fetchProductRankingFromRecentSales } from '../firebase/salesService';
import {
  fetchSalesForIntelligence,
  invalidateIntelligenceSalesCache,
  saveAnalyticsPreference,
} from '../firebase/stage65Service';
import { getFriendlyErrorMessage } from '../firebase/errors';
import { IntelligenceCharts } from './IntelligenceCharts';
import { CommercialPredictionsPanel } from './CommercialPredictionsPanel';
import { MarketPriceComparatorPanel } from './MarketPriceComparatorPanel';

type IntelligenceSubTab = 'trends' | 'predictions' | 'comparator';

interface CommercialIntelligenceViewProps {
  business: Business;
  userId: string;
  role?: MemberRole;
  sales: Sale[];
  products: Product[];
  clients: Client[];
  initialPreference: AnalyticsPreference | null;
  suppliers?: Supplier[];
  schedules?: SupplierSchedule[];
  supplyProfiles?: SupplyConsumptionProfile[];
  shoppingList?: ShoppingListItem[];
  competitors?: MarketCompetitor[];
  competitorPrices?: CompetitorPriceEntry[];
  onOpenCommunicationDraft?: (draft: CopilotCommunicationDraft) => void;
  isolatedMode?: boolean;
  isolatedSalesWithItems?: Array<{ sale: Sale; items: SaleItem[] }>;
  onIsolatedAddShoppingItem?: (item: ShoppingListItem) => void;
  onIsolatedUpdateProductPrice?: (productId: string, newSalePrice: number) => void;
  onIsolatedAddCompetitor?: (competitor: MarketCompetitor) => void;
  onIsolatedLogCompetitorPrice?: (entry: CompetitorPriceEntry) => void;
  onIsolatedDeleteCompetitorPrice?: (entryId: string) => void;
}

const PERIOD_OPTIONS: readonly IntelligencePeriod[] = [
  'daily',
  'weekly',
  'monthly',
  'bimonthly',
  'quarterly',
  'semiannual',
];

const SCALE_OPTIONS: readonly AdaptiveScaleMode[] = ['auto', '50', '100', '500', '1000'];

const METRIC_LABELS: Record<IntelligenceMetric, string> = {
  buyers: 'Compradores (POS)',
  operations: 'Operaciones',
  revenue: 'Ingresos',
  profit: 'Ganancia estimada',
};

function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const CommercialIntelligenceView: React.FC<CommercialIntelligenceViewProps> = ({
  business,
  userId,
  role = 'owner',
  sales,
  products,
  clients,
  initialPreference,
  suppliers = [],
  schedules = [],
  supplyProfiles = [],
  shoppingList = [],
  competitors = [],
  competitorPrices = [],
  onOpenCommunicationDraft,
  isolatedMode = false,
  isolatedSalesWithItems,
  onIsolatedAddShoppingItem,
  onIsolatedUpdateProductPrice,
  onIsolatedAddCompetitor,
  onIsolatedLogCompetitorPrice,
  onIsolatedDeleteCompetitorPrice,
}) => {
  const [subTab, setSubTab] = useState<IntelligenceSubTab>('trends');
  const [chartMode, setChartMode] = useState<ChartModality>(
    initialPreference?.chartMode ?? 'line'
  );
  const [period, setPeriod] = useState<IntelligencePeriod>(
    initialPreference?.period ?? 'weekly'
  );
  const [metric, setMetric] = useState<IntelligenceMetric>(
    initialPreference?.metric ?? 'buyers'
  );
  const [scaleMode, setScaleMode] = useState<AdaptiveScaleMode>(
    initialPreference?.scaleMode ?? 'auto'
  );
  const [comparePrevious, setComparePrevious] = useState<boolean>(
    initialPreference?.comparePrevious ?? true
  );
  const [selectedPointIdx, setSelectedPointIdx] = useState<number>(0);

  const [extendedSales, setExtendedSales] = useState<Sale[] | null>(null);
  const [salesTruncated, setSalesTruncated] = useState(false);
  const [loadingSales, setLoadingSales] = useState(false);
  const [salesError, setSalesError] = useState<string | null>(null);

  const [salesWithItems, setSalesWithItems] = useState<Array<{ sale: Sale; items: SaleItem[] }>>(
    () => isolatedSalesWithItems ?? []
  );
  const [loadingItems, setLoadingItems] = useState(false);
  const [prefLoadedOnce, setPrefLoadedOnce] = useState(false);

  // Sync incoming initial preference once loaded
  useEffect(() => {
    if (!initialPreference || prefLoadedOnce) return;
    setChartMode(initialPreference.chartMode);
    setPeriod(initialPreference.period);
    setMetric(initialPreference.metric);
    setScaleMode(initialPreference.scaleMode);
    setComparePrevious(initialPreference.comparePrevious);
    setPrefLoadedOnce(true);
  }, [initialPreference, prefLoadedOnce]);

  useEffect(() => {
    if (isolatedSalesWithItems) {
      setSalesWithItems(isolatedSalesWithItems);
    }
  }, [isolatedSalesWithItems]);

  // Load bounded sales history on demand when period requires > 14 days (2x window for comparison)
  useEffect(() => {
    if (isolatedMode) {
      setExtendedSales(null);
      return;
    }
    const spanDays = getPeriodDaysSpan(period);
    const totalDaysNeeded = spanDays * 2 + 2;
    if (period === 'daily' && sales.length > 0) {
      // Check if recent snapshot covers last 48h, still safe to use directly unless empty
      setExtendedSales(null);
      return;
    }

    let cancelled = false;
    setLoadingSales(true);
    setSalesError(null);
    fetchSalesForIntelligence(business.id, totalDaysNeeded)
      .then((res) => {
        if (!cancelled) {
          setExtendedSales(res.sales);
          setSalesTruncated(res.truncated);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSalesError(getFriendlyErrorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSales(false);
      });

    return () => {
      cancelled = true;
    };
  }, [business.id, period, isolatedMode, sales.length]);

  const effectiveSales = useMemo(() => {
    if (isolatedMode || !extendedSales) return sales;
    // Merge recent live sales with bounded historical query without duplicates
    const byId = new Map<string, Sale>();
    for (const s of extendedSales) byId.set(s.id, s);
    for (const s of sales) byId.set(s.id, s);
    return Array.from(byId.values());
  }, [isolatedMode, extendedSales, sales]);

  const report = useMemo(
    () =>
      computeCommercialIntelligence({
        sales: effectiveSales,
        salesWithItems,
        products,
        clients,
        period,
        modality: chartMode,
        metric,
      }),
    [effectiveSales, salesWithItems, products, clients, period, chartMode, metric]
  );

  useEffect(() => {
    if (report.points.length > 0) {
      setSelectedPointIdx(report.points.length - 1);
    }
  }, [period, chartMode, report.points.length]);

  const persistPref = (next: {
    chartMode?: ChartModality;
    period?: IntelligencePeriod;
    metric?: IntelligenceMetric;
    scaleMode?: AdaptiveScaleMode;
    comparePrevious?: boolean;
  }) => {
    if (isolatedMode) return;
    void saveAnalyticsPreference(business.id, userId, {
      chartMode: next.chartMode ?? chartMode,
      period: next.period ?? period,
      metric: next.metric ?? metric,
      scaleMode: next.scaleMode ?? scaleMode,
      comparePrevious: next.comparePrevious ?? comparePrevious,
    }).catch((err) => console.warn('No se pudo guardar preferencia analítica:', err));
  };

  const handleAnalyzeItemCosts = async () => {
    if (isolatedMode || effectiveSales.length === 0) return;
    setLoadingItems(true);
    setSalesError(null);
    try {
      const loaded = await fetchProductRankingFromRecentSales(business.id, effectiveSales, 60);
      setSalesWithItems(loaded);
    } catch (err) {
      setSalesError(getFriendlyErrorMessage(err));
    } finally {
      setLoadingItems(false);
    }
  };

  const handleRefreshHistory = async () => {
    if (isolatedMode) return;
    invalidateIntelligenceSalesCache(business.id);
    setLoadingSales(true);
    setSalesError(null);
    try {
      const spanDays = getPeriodDaysSpan(period);
      const res = await fetchSalesForIntelligence(business.id, spanDays * 2 + 2, true);
      setExtendedSales(res.sales);
      setSalesTruncated(res.truncated);
    } catch (err) {
      setSalesError(getFriendlyErrorMessage(err));
    } finally {
      setLoadingSales(false);
    }
  };

  const handleExportTopProductsCsv = () => {
    const ranking = computeProductSalesRanking(salesWithItems);
    triggerCsvDownload(
      `productos_mas_vendidos_${business.name.replace(/\s+/g, '_').toLowerCase()}.csv`,
      buildProductRankingCsv(ranking)
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
            Inteligencia comercial
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Evolución de compradores, operaciones, ingresos reales, ganancia estimada y comportamiento por horarios.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loadingSales || isolatedMode}
            onClick={() => void handleRefreshHistory()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 min-h-[44px] cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${loadingSales ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
          <button
            type="button"
            disabled={loadingItems || isolatedMode || effectiveSales.length === 0}
            onClick={() => void handleAnalyzeItemCosts()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
          >
            <TrendingUp className="h-4 w-4" />
            {loadingItems
              ? 'Calculando costos...'
              : salesWithItems.length > 0
                ? 'Recalcular costos e ítems'
                : 'Analizar costos e ítems vendidos'}
          </button>
        </div>
      </div>

      {/* Module Sub-tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Secciones de inteligencia comercial">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'trends'}
          data-testid="intel-subtab-trends"
          onClick={() => setSubTab('trends')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] whitespace-nowrap cursor-pointer border ${
            subTab === 'trends'
              ? 'bg-[#2563eb] text-white border-[#2563eb]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <LineChart className="h-4 w-4" />
          Análisis y tendencias
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'predictions'}
          data-testid="intel-subtab-predictions"
          onClick={() => setSubTab('predictions')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] whitespace-nowrap cursor-pointer border ${
            subTab === 'predictions'
              ? 'bg-[#2563eb] text-white border-[#2563eb]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Sparkles className="h-4 w-4" />
          Predicción y acciones
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'comparator'}
          data-testid="intel-subtab-comparator"
          onClick={() => setSubTab('comparator')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] whitespace-nowrap cursor-pointer border ${
            subTab === 'comparator'
              ? 'bg-[#2563eb] text-white border-[#2563eb]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Scale className="h-4 w-4" />
          Comparador de mercado
        </button>
      </div>

      {salesError && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {salesError}
        </div>
      )}

      {subTab === 'predictions' && (
        <CommercialPredictionsPanel
          business={business}
          userId={userId}
          role={role}
          products={products}
          sales={effectiveSales}
          salesWithItems={salesWithItems}
          suppliers={suppliers}
          schedules={schedules}
          supplyProfiles={supplyProfiles}
          shoppingList={shoppingList}
          clients={clients}
          isolatedMode={isolatedMode}
          onIsolatedAddShoppingItem={onIsolatedAddShoppingItem}
          onIsolatedUpdateProductPrice={onIsolatedUpdateProductPrice}
          onOpenCommunicationDraft={onOpenCommunicationDraft}
        />
      )}

      {subTab === 'comparator' && (
        <MarketPriceComparatorPanel
          business={business}
          userId={userId}
          role={role}
          products={products}
          competitors={competitors}
          priceEntries={competitorPrices}
          isolatedMode={isolatedMode}
          onIsolatedAddCompetitor={onIsolatedAddCompetitor}
          onIsolatedLogPrice={onIsolatedLogCompetitorPrice}
          onIsolatedDeletePrice={onIsolatedDeleteCompetitorPrice}
        />
      )}

      {subTab === 'trends' && (
        <div className="space-y-6">
          {/* Honest POS Foot-Traffic Disclaimer */}
          <div className="rounded-2xl bg-white border border-slate-200 px-4 py-3 flex items-start gap-3 text-xs text-slate-600">
            <Info className="h-4 w-4 text-[#2563eb] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div>{report.posLimitationNote}</div>
              {salesTruncated && (
                <div className="text-amber-700 font-semibold">
                  Se consultaron hasta 2.000 operaciones recientes en Firestore para proteger la cuota gratuita Spark.
                </div>
              )}
              {report.insufficientComparisonNote && (
                <div className="text-slate-500">{report.insufficientComparisonNote}</div>
              )}
            </div>
          </div>

          {/* Control Panel: Chart Modality, 6 Periods, Metric, Adaptive Scale, Comparison */}
          <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Modality Switcher */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 self-start">
            <button
              type="button"
              onClick={() => {
                setChartMode('line');
                persistPref({ chartMode: 'line' });
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold min-h-[38px] cursor-pointer transition ${
                chartMode === 'line'
                  ? 'bg-white text-[#2563eb] border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LineChart className="h-4 w-4" />
              Gráfico de líneas
            </button>
            <button
              type="button"
              onClick={() => {
                setChartMode('bar');
                persistPref({ chartMode: 'bar' });
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold min-h-[38px] cursor-pointer transition ${
                chartMode === 'bar'
                  ? 'bg-white text-[#2563eb] border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart2 className="h-4 w-4" />
              Gráfico de barras
            </button>
          </div>

          {/* 6 Periods */}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Período de análisis">
            {PERIOD_OPTIONS.map((pId) => (
              <button
                key={pId}
                type="button"
                onClick={() => {
                  setPeriod(pId);
                  persistPref({ period: pId });
                }}
                className={`rounded-xl px-3 py-2 text-xs font-semibold min-h-[38px] border cursor-pointer ${
                  period === pId
                    ? 'bg-[#2563eb] text-white border-[#2563eb]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {INTELLIGENCE_PERIOD_LABELS[pId]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
          <div>
            <label
              htmlFor="intel-metric-select"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Indicador principal
            </label>
            <select
              id="intel-metric-select"
              value={metric}
              onChange={(e) => {
                const next = e.target.value as IntelligenceMetric;
                setMetric(next);
                persistPref({ metric: next });
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]"
            >
              {(['buyers', 'operations', 'revenue', 'profit'] as const).map((m) => (
                <option key={m} value={m}>
                  {METRIC_LABELS[m]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="intel-scale-select"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Escala adaptativa de referencia
            </label>
            <select
              id="intel-scale-select"
              value={scaleMode}
              onChange={(e) => {
                const next = e.target.value as AdaptiveScaleMode;
                setScaleMode(next);
                persistPref({ scaleMode: next });
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]"
            >
              {SCALE_OPTIONS.map((sc) => (
                <option key={sc} value={sc}>
                  {SCALE_MODE_LABELS[sc]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <label className="w-full flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 min-h-[42px] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={comparePrevious}
                onChange={(e) => {
                  setComparePrevious(e.target.checked);
                  persistPref({ comparePrevious: e.target.checked });
                }}
                className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
              />
              <span className="text-xs font-semibold text-slate-700">
                Comparar vs. {report.previousRangeLabel}
              </span>
            </label>
          </div>
        </div>
      </section>

      {/* 4 Real KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Compradores POS</span>
            <Users className="h-4 w-4 text-[#2563eb]" />
          </div>
          <div className="mt-2.5 text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatQuantity(report.uniqueBuyersTotal)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {report.behavior.totalIdentifiedBuyers} con ficha · {report.behavior.anonymousOperationsCount} sin ficha
            {report.buyersDeltaPct !== null && (
              <span
                className={`ml-1.5 font-bold ${
                  report.buyersDeltaPct >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                ({report.buyersDeltaPct >= 0 ? '+' : ''}
                {report.buyersDeltaPct}%)
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Operaciones ({report.rangeLabel})</span>
            <ShoppingBag className="h-4 w-4 text-[#2563eb]" />
          </div>
          <div className="mt-2.5 text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatQuantity(report.operationsCount)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Previo: {formatQuantity(report.previousOperationsCount)}
            {report.operationsDeltaPct !== null && (
              <span
                className={`ml-1.5 font-bold ${
                  report.operationsDeltaPct >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                ({report.operationsDeltaPct >= 0 ? '+' : ''}
                {report.operationsDeltaPct}%)
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Ingresos registrados</span>
            <Activity className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2.5 text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatMoney(report.currentRevenue, business.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Previo: {formatMoney(report.previousRevenue, business.currency)}
            {report.revenueDeltaPct !== null && (
              <span
                className={`ml-1.5 font-bold ${
                  report.revenueDeltaPct >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                ({report.revenueDeltaPct >= 0 ? '+' : ''}
                {report.revenueDeltaPct}%)
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Ganancia bruta estimada</span>
            <TrendingUp className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2.5 text-2xl font-extrabold text-slate-900 tabular-nums">
            {report.estimatedProfit !== null
              ? formatMoney(report.estimatedProfit, business.currency)
              : 'Pendiente'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {report.estimatedProfit !== null
              ? `Cobertura de costos: ${report.profitDataCoveragePct}% de ventas`
              : 'Tocá "Analizar costos e ítems vendidos" para calcular ganancia'}
          </div>
        </div>
      </section>

      {/* Dual Chart System */}
      <IntelligenceCharts
        points={report.points}
        modality={chartMode}
        metric={metric}
        scaleMode={scaleMode}
        trendDirection={report.trendDirection}
        comparePrevious={comparePrevious}
        currency={business.currency}
        selectedIndex={selectedPointIdx}
        onSelectIndex={setSelectedPointIdx}
      />

      {/* Customer Behavior & Hourly / Weekday Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Horarios pico y días de actividad
              </h2>
              <p className="text-xs text-slate-500">
                Basado en marca horaria real de ventas no anuladas del período.
              </p>
            </div>
            {report.behavior.peakHourSlot && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563eb] tabular-nums">
                <Clock className="h-3.5 w-3.5" />
                Pico: {report.behavior.peakHourSlot.label} ({report.behavior.peakHourSlot.sharePct}%)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Hourly Slots */}
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Por franja horaria
              </div>
              {report.behavior.hourlyActivity.map((h) => {
                const maxOps = Math.max(
                  1,
                  ...report.behavior.hourlyActivity.map((x) => x.operations)
                );
                const pct = Math.round((h.operations / maxOps) * 100);
                return (
                  <div key={h.slot} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between tabular-nums">
                      <span className="font-semibold text-slate-700">{h.slot}</span>
                      <span className="text-slate-500">
                        {h.operations} op. · {formatMoney(h.revenue, business.currency)}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#2563eb]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Weekdays */}
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Por día de la semana
              </div>
              {report.behavior.weekdayActivity.map((d) => {
                const maxOps = Math.max(
                  1,
                  ...report.behavior.weekdayActivity.map((x) => x.operations)
                );
                const pct = Math.round((d.operations / maxOps) * 100);
                return (
                  <div key={d.day} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between tabular-nums">
                      <span className="font-semibold text-slate-700">{d.day}</span>
                      <span className="text-slate-500">
                        {d.operations} op. · {formatMoney(d.revenue, business.currency)}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-600"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Customer Frequency, Returning vs New & Recommendations */}
        <div className="lg:col-span-5 space-y-5">
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Comportamiento de clientes identificados
            </h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-slate-500">Recurrentes / Nuevos</div>
                <div className="mt-1 text-base font-extrabold text-slate-900 tabular-nums">
                  {report.behavior.returningBuyersCount} / {report.behavior.newBuyersCount}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-slate-500">Frecuencia / Intervalo</div>
                <div className="mt-1 text-base font-extrabold text-slate-900 tabular-nums">
                  {report.behavior.avgPurchaseFrequency !== null
                    ? `${report.behavior.avgPurchaseFrequency}×`
                    : '—'}{' '}
                  {report.behavior.avgDaysBetweenPurchases !== null
                    ? `· c/${report.behavior.avgDaysBetweenPurchases}d`
                    : ''}
                </div>
              </div>
            </div>

            {report.behavior.topCustomers.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">
                Asigná clientes en el POS para medir frecuencia real e intervalos de recompra.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {report.behavior.topCustomers.slice(0, 6).map((c) => (
                  <div
                    key={c.clientId}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{c.clientName}</div>
                      <div className="text-slate-500 tabular-nums">
                        {c.purchasesCount} compra(s)
                        {c.avgDaysInterval !== null ? ` · c/${c.avgDaysInterval} días` : ''}
                      </div>
                    </div>
                    <div className="font-bold text-slate-900 tabular-nums shrink-0">
                      {formatMoney(c.totalSpent, business.currency)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Lightbulb className="h-4 w-4 text-amber-600" />
              <h2 className="text-base font-bold text-slate-900">
                Recomendaciones basadas en evidencia
              </h2>
            </div>

            {report.recommendations.length === 0 ? (
              <p className="text-xs text-slate-500">
                Todavía no se alcanzan umbrales mínimos de operaciones para emitir sugerencias estadísticas confiables.
              </p>
            ) : (
              <div className="space-y-2.5">
                {report.recommendations.map((rec) => (
                  <div
                    key={rec.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1 text-xs"
                  >
                    <div className="font-bold text-slate-900">{rec.title}</div>
                    <div className="text-slate-700">{rec.actionText}</div>
                    <div className="text-[11px] font-semibold text-[#2563eb] pt-0.5">
                      Evidencia: {rec.evidenceText}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Top Sold Products & CSV Exports */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">Productos más vendidos</h2>
            <span className="text-xs text-slate-500">
              {report.topProducts.length > 0
                ? `${report.topProducts.length} artículos con detalle`
                : 'Requiere analizar ítems vendidos'}
            </span>
          </div>

          {report.topProducts.length === 0 ? (
            <div className="rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
              Para ver el ranking real por producto y ganancia estimada, presioná{' '}
              <span className="font-bold">"Analizar costos e ítems vendidos"</span> arriba. Así cuidamos tus lecturas diarias de Spark.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {report.topProducts.slice(0, 8).map((p) => (
                <div
                  key={p.productId}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{p.productName}</div>
                    <div className="text-slate-500 tabular-nums">
                      {formatQuantity(p.unitsSold)} u. vendidas
                      {p.unitsDeltaPct !== null && (
                        <span
                          className={`ml-1.5 font-bold ${
                            p.unitsDeltaPct >= 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          ({p.unitsDeltaPct >= 0 ? '+' : ''}
                          {p.unitsDeltaPct}% vs previo)
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <div className="font-bold text-slate-900">
                      {formatMoney(p.revenue, business.currency)}
                    </div>
                    {p.profit !== null && (
                      <div className="text-[11px] text-emerald-700">
                        +{formatMoney(p.profit, business.currency)} est.
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-slate-900">Exportar inteligencia a CSV</h2>
          <p className="text-xs text-slate-500">
            Compatibles con Excel y Google Sheets (UTF-8 con BOM y separador punto y coma).
          </p>
          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() =>
                triggerCsvDownload(
                  `analisis_ventas_${period}.csv`,
                  buildSalesAnalysisCsv(report)
                )
              }
              className="w-full inline-flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[42px] cursor-pointer"
            >
              <span>Análisis de ventas ({INTELLIGENCE_PERIOD_LABELS[period]})</span>
              <Download className="h-4 w-4 text-[#2563eb]" />
            </button>
            <button
              type="button"
              onClick={() =>
                triggerCsvDownload(
                  `actividad_clientes_${period}.csv`,
                  buildCustomerActivityCsv(report)
                )
              }
              className="w-full inline-flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[42px] cursor-pointer"
            >
              <span>Actividad horaria y clientes identificados</span>
              <Download className="h-4 w-4 text-[#2563eb]" />
            </button>
            <button
              type="button"
              onClick={() =>
                triggerCsvDownload(
                  `evolucion_ingresos_ganancia_${period}.csv`,
                  buildRevenueProfitEvolutionCsv(report)
                )
              }
              className="w-full inline-flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[42px] cursor-pointer"
            >
              <span>Evolución de ingresos y ganancia estimada</span>
              <Download className="h-4 w-4 text-[#2563eb]" />
            </button>
            <button
              type="button"
              disabled={salesWithItems.length === 0}
              onClick={handleExportTopProductsCsv}
              className="w-full inline-flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-[42px] cursor-pointer"
            >
              <span>Productos más vendidos y margen real</span>
              <Download className="h-4 w-4 text-[#2563eb]" />
            </button>
          </div>
        </section>
      </div>
        </div>
      )}
    </div>
  );
};
