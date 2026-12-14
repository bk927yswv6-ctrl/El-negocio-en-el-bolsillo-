import React, { useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Download,
  FileSpreadsheet,
  Landmark,
  Receipt,
  RefreshCw,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import {
  canManageOperations,
  canViewStaffEconomics,
  type Business,
  type BusinessSettings,
  type CashSession,
  type Client,
  type Employee,
  type Expense,
  type MemberRole,
  type Product,
  type Purchase,
  type Sale,
  type SaleItem,
} from '../domain/types';
import { computeDashboardMetrics, formatMoney, roundMoney } from '../domain/validation';
import {
  buildClientsCsv,
  buildExpensesCsv,
  buildInventoryCsv,
  buildSalesCsv,
  computeFinancialReport,
  REPORT_PERIOD_LABELS,
  type ReportPeriod,
} from '../domain/stage3Analytics';
import {
  buildProductRankingCsv,
  computeProductSalesRanking,
  type ProductRankingRow,
} from '../domain/stage5Tools';
import {
  computeCashVsDigitalAndDiscrepancies,
  computeCategoryProfitability,
  computeFinancialPeriodComparison,
  computeLiquidityAndDebtIndicators,
} from '../domain/stage6Analytics';
import { computeStaffPayrollBudgetSummary } from '../domain/stage9LaborCalculators';
import { fetchProductRankingFromRecentSales } from '../firebase/salesService';
import { getFriendlyErrorMessage } from '../firebase/errors';
import type { AppTab } from './AppShell';

interface ReportsFinanceViewProps {
  business: Business;
  settings: BusinessSettings | null;
  role: MemberRole;
  products: Product[];
  sales: Sale[];
  purchases: Purchase[];
  expenses: Expense[];
  clients: Client[];
  cashSessions: CashSession[];
  employees?: Employee[];
  onNavigateTab?: (tab: AppTab) => void;
}

function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const ReportsFinanceView: React.FC<ReportsFinanceViewProps> = ({
  business,
  settings,
  role,
  products,
  sales,
  purchases,
  expenses,
  clients,
  cashSessions,
  employees = [],
  onNavigateTab,
}) => {
  const [period, setPeriod] = useState<ReportPeriod>('30d');
  const [vatRatePct, setVatRatePct] = useState<number>(21);
  const [exportedLabel, setExportedLabel] = useState<string | null>(null);
  const [rankingRows, setRankingRows] = useState<ProductRankingRow[] | null>(null);
  const [analyzedSalesWithItems, setAnalyzedSalesWithItems] = useState<
    Array<{ sale: Sale; items: SaleItem[] }> | undefined
  >(undefined);
  const [rankingBusy, setRankingBusy] = useState(false);
  const [rankingError, setRankingError] = useState<string | null>(null);

  const pricesIncludeTax = settings?.pricesIncludeTax ?? true;

  const report = useMemo(
    () =>
      computeFinancialReport({
        sales,
        expenses,
        purchases,
        clients,
        products,
        pricesIncludeTax,
        vatRatePct,
        period,
      }),
    [sales, expenses, purchases, clients, products, pricesIncludeTax, vatRatePct, period]
  );

  const inventoryMetrics = useMemo(
    () => computeDashboardMetrics(products, business.lowStockThreshold),
    [products, business.lowStockThreshold]
  );

  const periodComparison = useMemo(
    () =>
      computeFinancialPeriodComparison({
        sales,
        expenses,
        salesWithItems: analyzedSalesWithItems,
        windowDays: 7,
      }),
    [sales, expenses, analyzedSalesWithItems]
  );

  const cashDigitalSplit = useMemo(
    () => computeCashVsDigitalAndDiscrepancies(sales, cashSessions),
    [sales, cashSessions]
  );

  const liquidityIndicators = useMemo(
    () =>
      computeLiquidityAndDebtIndicators({
        clients,
        expenses,
        purchases,
        products,
      }),
    [clients, expenses, purchases, products]
  );

  const categoryProfitability = useMemo(
    () =>
      computeCategoryProfitability({
        products,
        salesWithItems: analyzedSalesWithItems,
      }),
    [products, analyzedSalesWithItems]
  );

  const maxTrendTotal = useMemo(
    () => Math.max(1, ...report.dailyTrend.map((d) => d.salesTotal)),
    [report.dailyTrend]
  );

  const totalOutflows = roundMoney(report.paidExpenses + report.receivedPurchases);
  const canExportFinance = canManageOperations(role);
  const canSeePayrollBudget = canViewStaffEconomics(role);

  const payrollBudget = useMemo(
    () => (canSeePayrollBudget ? computeStaffPayrollBudgetSummary(employees) : null),
    [canSeePayrollBudget, employees]
  );

  const triggerDownload = (kind: string, filename: string, csv: string) => {
    downloadCsvFile(filename, csv);
    setExportedLabel(`Archivo ${kind} descargado (${filename}).`);
  };

  const handleComputeRanking = async () => {
    setRankingError(null);
    setRankingBusy(true);
    try {
      const salesWithItems = await fetchProductRankingFromRecentSales(business.id, sales, 20);
      setAnalyzedSalesWithItems(salesWithItems);
      setRankingRows(computeProductSalesRanking(salesWithItems));
    } catch (err) {
      setRankingError(getFriendlyErrorMessage(err));
    } finally {
      setRankingBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Period Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
            Reportes, rentabilidad e IVA
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Análisis comercial en tiempo real, estimación fiscal orientativa y exportación a Excel/CSV sin costo adicional.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('finances')}
              className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-[#0284c7] hover:bg-sky-100 min-h-[40px] whitespace-nowrap cursor-pointer"
            >
              <Landmark className="h-4 w-4" />
              Flujo de caja, Equilibrio y Fisco
            </button>
          )}
          <div className="flex flex-wrap gap-1.5 rounded-2xl bg-white border border-slate-200 p-1.5">
            {(['today', '7d', '30d', 'month', 'all'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`rounded-xl px-3 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap cursor-pointer transition ${
                  period === p
                    ? 'bg-[#2563eb] text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {REPORT_PERIOD_LABELS[p]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Executive KPI Cards */}
      <section aria-label="Resumen financiero del período" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Ventas netas</span>
            <TrendingUp className="h-4 w-4 text-[#2563eb]" />
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums">
            {formatMoney(report.netSales, business.currency)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {report.salesCount} operación(es) · {report.voidedSalesCount} anulada(s)
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Ticket promedio</span>
            <Receipt className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums">
            {formatMoney(report.averageTicket, business.currency)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            Descuentos otorgados: {formatMoney(report.totalDiscounts, business.currency)}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Egresos del período</span>
            <Wallet className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums">
            {formatMoney(totalOutflows, business.currency)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            Gastos: {formatMoney(report.paidExpenses, business.currency)} · Compras:{' '}
            {formatMoney(report.receivedPurchases, business.currency)}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Resultado operativo</span>
            <BarChart3
              className={`h-4 w-4 ${
                report.netOperationalCashflow >= 0 ? 'text-emerald-600' : 'text-red-600'
              }`}
            />
          </div>
          <div
            className={`mt-3 text-2xl sm:text-3xl font-extrabold tabular-nums ${
              report.netOperationalCashflow >= 0 ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {formatMoney(report.netOperationalCashflow, business.currency)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Ventas netas menos compras recibidas y gastos pagados
          </div>
        </div>
      </section>

      {/* Trend & Payment Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-6">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Evolución de ventas (últimos 7 días)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Facturación diaria acumulada excluyendo comprobantes anulados.
            </p>

            <div className="mt-5 grid grid-cols-7 gap-2 items-end h-44 pt-6 border-b border-slate-100 pb-2">
              {report.dailyTrend.map((day) => {
                const heightPct =
                  day.salesTotal > 0 ? Math.max(8, Math.round((day.salesTotal / maxTrendTotal) * 100)) : 4;
                return (
                  <div key={day.dateIso} className="flex flex-col items-center justify-end h-full gap-1.5">
                    <span className="text-[10px] font-bold text-slate-700 tabular-nums text-center leading-tight">
                      {day.salesTotal > 0 ? formatMoney(day.salesTotal, business.currency) : '—'}
                    </span>
                    <div className="w-full max-w-[36px] flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t-lg transition-all ${
                          day.salesTotal > 0 ? 'bg-[#2563eb]' : 'bg-slate-200'
                        }`}
                        style={{ height: `${heightPct}%` }}
                        title={`${day.label}: ${formatMoney(day.salesTotal, business.currency)} (${day.salesCount} ventas)`}
                      />
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                      {day.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-slate-900">Distribución por medio de pago</h3>
            <div className="mt-3 space-y-3">
              {report.paymentBreakdown.map((row) => (
                <div key={row.method} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">
                      {row.label} ({row.count})
                    </span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatMoney(row.amount, business.currency)} · {row.sharePct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#2563eb]"
                      style={{ width: `${Math.min(100, row.sharePct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Right: Expenses by Category + Cta Cte & Inventory */}
        <div className="lg:col-span-5 space-y-6">
          <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Gastos pagados por rubro</h2>
            {report.expensesByCategory.length === 0 ? (
              <p className="text-xs text-slate-500">
                No hay gastos pagados registrados en el período seleccionado.
              </p>
            ) : (
              <div className="space-y-3">
                {report.expensesByCategory.map((cat) => (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 truncate pr-2">
                        {cat.category} ({cat.count})
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums shrink-0">
                        {formatMoney(cat.amount, business.currency)} · {cat.sharePct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-amber-500"
                        style={{ width: `${Math.min(100, cat.sharePct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {report.pendingExpenses > 0 && (
              <div className="pt-2 border-t border-slate-100 flex justify-between text-xs text-amber-800 font-semibold tabular-nums">
                <span>Gastos pendientes de pago</span>
                <span>{formatMoney(report.pendingExpenses, business.currency)}</span>
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-3">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#2563eb]" />
              <h2 className="text-base font-bold text-slate-900">Estado patrimonial actual</h2>
            </div>
            <div className="divide-y divide-slate-100 text-sm">
              <div className="py-2.5 flex justify-between gap-2 tabular-nums">
                <span className="text-slate-600">
                  Cuentas corrientes a cobrar ({report.debtorsCount} cl.)
                </span>
                <span className="font-bold text-amber-700">
                  {formatMoney(report.accountsReceivableTotal, business.currency)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-2 tabular-nums">
                <span className="text-slate-600">Stock a valor de costo</span>
                <span className="font-bold text-slate-900">
                  {formatMoney(inventoryMetrics.inventoryCostValue, business.currency)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-2 tabular-nums">
                <span className="text-slate-600">Stock a precio de venta</span>
                <span className="font-bold text-emerald-700">
                  {formatMoney(inventoryMetrics.inventorySaleValue, business.currency)}
                </span>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Tax Estimation & CSV Export Center */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <Landmark className="h-5 w-5 text-[#2563eb]" />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Estimación fiscal e IVA (Argentina)
                </h2>
                <p className="text-xs text-slate-500">
                  {pricesIncludeTax
                    ? 'Tus precios de lista incluyen IVA (se desglosa del total).'
                    : 'Tus precios son netos (se calcula IVA adicional).'}
                </p>
              </div>
            </div>

            <select
              value={String(vatRatePct)}
              onChange={(e) => setVatRatePct(Number(e.target.value))}
              aria-label="Alícuota de IVA"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
            >
              <option value="21">IVA 21% (General)</option>
              <option value="10.5">IVA 10,5% (Reducido)</option>
              <option value="0">0% (Monotributo / Exento)</option>
            </select>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-sm tabular-nums">
            <div className="flex justify-between text-slate-600">
              <span>Neto gravado estimado (ventas)</span>
              <span className="font-semibold text-slate-900">
                {formatMoney(report.taxEstimation.netTaxableSales, business.currency)}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>IVA débito estimado ({vatRatePct}%)</span>
              <span className="font-semibold text-slate-900">
                {formatMoney(report.taxEstimation.estimatedVatDebit, business.currency)}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>IVA crédito estimado (compras recibidas)</span>
              <span className="font-semibold text-emerald-700">
                -{formatMoney(report.taxEstimation.estimatedVatCredit, business.currency)}
              </span>
            </div>
            <div className="pt-2 border-t border-slate-200 flex justify-between font-extrabold text-slate-900">
              <span>Posición técnica orientativa</span>
              <span>{formatMoney(report.taxEstimation.estimatedVatBalance, business.currency)}</span>
            </div>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            Cálculo orientativo de gestión interna (sin validez fiscal AFIP). El adaptador de facturación electrónica (WSAA/WSFE con CAE) queda desacoplado de esta etapa para operar sin servidores pagos en Firebase Spark.
          </p>
        </section>

        <section className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-[#2563eb]" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Exportación a Excel / CSV y respaldo
              </h2>
              <p className="text-xs text-slate-500">
                Descargá planillas compatibles con Excel en español sin consumir lecturas extra de Firestore.
              </p>
            </div>
          </div>

          {exportedLabel && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              {exportedLabel}
            </div>
          )}

          {!canExportFinance ? (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900">
              Por seguridad del comercio, la descarga masiva de planillas CSV está habilitada para dueño, administrador o encargado.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    'Ventas',
                    `ventas_${business.name.toLowerCase().replace(/\s+/g, '_')}.csv`,
                    buildSalesCsv(sales)
                  )
                }
                className="inline-flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 min-h-[48px] cursor-pointer"
              >
                <span>Ventas ({sales.length})</span>
                <Download className="h-4 w-4 text-[#2563eb] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    'Gastos',
                    `gastos_${business.name.toLowerCase().replace(/\s+/g, '_')}.csv`,
                    buildExpensesCsv(expenses)
                  )
                }
                className="inline-flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 min-h-[48px] cursor-pointer"
              >
                <span>Gastos ({expenses.length})</span>
                <Download className="h-4 w-4 text-[#2563eb] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    'Inventario',
                    `inventario_${business.name.toLowerCase().replace(/\s+/g, '_')}.csv`,
                    buildInventoryCsv(products)
                  )
                }
                className="inline-flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 min-h-[48px] cursor-pointer"
              >
                <span>Inventario ({products.length})</span>
                <Download className="h-4 w-4 text-[#2563eb] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    'Clientes y Cta Cte',
                    `clientes_${business.name.toLowerCase().replace(/\s+/g, '_')}.csv`,
                    buildClientsCsv(clients)
                  )
                }
                className="inline-flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 min-h-[48px] cursor-pointer"
              >
                <span>Clientes ({clients.length})</span>
                <Download className="h-4 w-4 text-[#2563eb] shrink-0" />
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Stage 5: On-Demand Top-Selling Products & Real Profit Ranking */}
      <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Award className="h-5 w-5 text-[#2563eb] shrink-0" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Ranking de productos más vendidos y margen real
              </h2>
              <p className="text-xs text-slate-500">
                Analiza bajo demanda los renglones de tus últimas 20 ventas válidas sin consumir lecturas extra al navegar.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {rankingRows && rankingRows.length > 0 && canExportFinance && (
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    'Ranking de productos',
                    `ranking_productos_${business.name.toLowerCase().replace(/\s+/g, '_')}.csv`,
                    buildProductRankingCsv(rankingRows)
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] whitespace-nowrap cursor-pointer"
              >
                <Download className="h-4 w-4 text-[#2563eb]" />
                Exportar ranking CSV
              </button>
            )}
            <button
              type="button"
              disabled={rankingBusy || sales.filter((s) => s.status !== 'voided').length === 0}
              onClick={() => void handleComputeRanking()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[40px] whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${rankingBusy ? 'animate-spin' : ''}`} />
              {rankingBusy ? 'Analizando ventas...' : rankingRows ? 'Actualizar ranking' : 'Analizar últimas 20 ventas'}
            </button>
          </div>
        </div>

        {rankingError && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            {rankingError}
          </div>
        )}

        {rankingRows === null ? (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-5 text-xs text-slate-600">
            Tocá <strong>Analizar últimas 20 ventas</strong> para ver qué artículos generan mayor volumen y ganancia bruta en tu comercio.
          </div>
        ) : rankingRows.length === 0 ? (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-5 text-xs text-slate-500">
            No se encontraron renglones de venta válidos para generar el ranking todavía.
          </div>
        ) : (
          <div className="overflow-x-auto" data-gesture-ignore="true">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-y border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="py-3 px-3 font-semibold">#</th>
                  <th className="py-3 px-3 font-semibold">Producto</th>
                  <th className="py-3 px-3 font-semibold text-right">Unidades</th>
                  <th className="py-3 px-3 font-semibold text-right">Ingresos</th>
                  <th className="py-3 px-3 font-semibold text-right">Ganancia</th>
                  <th className="py-3 px-3 font-semibold text-right">Margen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {rankingRows.slice(0, 15).map((row, idx) => (
                  <tr key={row.productId} className="hover:bg-slate-50/60">
                    <td className="py-3 px-3 font-bold text-slate-400">{idx + 1}</td>
                    <td className="py-3 px-3 font-semibold text-slate-900">
                      {row.productName}
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        · {row.ordersCount} ticket(s)
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-semibold text-slate-800">
                      {row.unitsSold}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-slate-900">
                      {formatMoney(row.revenue, business.currency)}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-emerald-700">
                      {formatMoney(row.profit, business.currency)}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-600">
                      {row.marginPct !== null ? `${row.marginPct}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Stage 6: Financial Comparison, Cash vs Digital & Liquidity Indicators */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Comparativa semanal (últimos {periodComparison.windowDays} días vs. anteriores)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Seguimiento de ritmo comercial y resultado estimado.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm tabular-nums">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div className="text-xs font-semibold text-slate-500">Ingresos últimos 7 días</div>
              <div className="mt-1 text-lg font-extrabold text-slate-900">
                {formatMoney(periodComparison.currentSalesTotal, business.currency)}
              </div>
              <div
                className={`text-xs font-semibold mt-1 ${
                  periodComparison.salesDeltaAmount >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {periodComparison.salesDeltaAmount >= 0 ? '+' : ''}
                {formatMoney(periodComparison.salesDeltaAmount, business.currency)}
                {periodComparison.salesDeltaPct !== null
                  ? ` (${periodComparison.salesDeltaPct > 0 ? '+' : ''}${periodComparison.salesDeltaPct}%)`
                  : ''}{' '}
                vs. 7 días previos
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div className="text-xs font-semibold text-slate-500">
                {periodComparison.estimatedGrossProfitFromItems !== null
                  ? 'Ganancia bruta estimada (7d)'
                  : 'Resultado neto estimado (7d)'}
              </div>
              <div
                className={`mt-1 text-lg font-extrabold ${
                  (periodComparison.estimatedGrossProfitFromItems ??
                    periodComparison.estimatedNetResult) >= 0
                    ? 'text-emerald-700'
                    : 'text-red-600'
                }`}
              >
                {formatMoney(
                  periodComparison.estimatedGrossProfitFromItems ??
                    periodComparison.estimatedNetResult,
                  business.currency
                )}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Gastos pagados 7d: {formatMoney(periodComparison.currentExpensesPaid, business.currency)}
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            {periodComparison.clarificationNote}
          </p>
        </section>

        <section className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Efectivo vs. Digital y Liquidez de Cuentas
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cobertura de compromisos y control de diferencias en cierres de caja.
            </p>
          </div>

          <div className="divide-y divide-slate-100 text-sm tabular-nums">
            <div className="py-2 flex justify-between gap-2">
              <span className="text-slate-600">
                Efectivo ({cashDigitalSplit.cashSharePct}%) / Digital ({cashDigitalSplit.digitalSharePct}%)
              </span>
              <span className="font-bold text-slate-900">
                {formatMoney(cashDigitalSplit.cashTotal, business.currency)} /{' '}
                {formatMoney(cashDigitalSplit.digitalTotal, business.currency)}
              </span>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <span className="text-slate-600">
                Cierres de caja ({cashDigitalSplit.closedSessionsCount} cerrados ·{' '}
                {cashDigitalSplit.sessionsWithDiscrepancyCount} con diferencia)
              </span>
              <span
                className={`font-bold ${
                  cashDigitalSplit.netCashDiscrepancy === 0
                    ? 'text-emerald-700'
                    : cashDigitalSplit.netCashDiscrepancy > 0
                      ? 'text-blue-700'
                      : 'text-amber-700'
                }`}
              >
                {cashDigitalSplit.netCashDiscrepancy > 0 ? '+' : ''}
                {formatMoney(cashDigitalSplit.netCashDiscrepancy, business.currency)}
              </span>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <span className="text-slate-600">
                Cuentas por pagar (gastos + compras pendientes)
              </span>
              <span className="font-bold text-red-600">
                {formatMoney(liquidityIndicators.totalAccountsPayable, business.currency)}
              </span>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <span className="text-slate-600">Posición neta (a cobrar - a pagar)</span>
              <span
                className={`font-bold ${
                  liquidityIndicators.netReceivableMinusPayable >= 0
                    ? 'text-emerald-700'
                    : 'text-red-600'
                }`}
              >
                {formatMoney(liquidityIndicators.netReceivableMinusPayable, business.currency)}
              </span>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <span className="text-slate-600">Cobertura corto plazo (cobros + stock / deudas)</span>
              <span className="font-bold text-slate-900">
                {liquidityIndicators.shortTermCoverageRatio !== null
                  ? `${liquidityIndicators.shortTermCoverageRatio}x`
                  : 'Sin deuda pendiente'}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Stage 6: Category Profitability */}
      <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Rentabilidad y capital inmovilizado por categoría
            </h2>
            <p className="text-xs text-slate-500">
              {analyzedSalesWithItems
                ? 'Incluye ingresos, costo y margen real calculado sobre las últimas 20 ventas analizadas.'
                : 'Mostrando valuación actual por rubro. Tocá "Analizar últimas 20 ventas" arriba para sumar ventas y margen real.'}
            </p>
          </div>
        </div>

        {categoryProfitability.length === 0 ? (
          <p className="text-xs text-slate-500">No hay productos activos categorizados todavía.</p>
        ) : (
          <div className="overflow-x-auto" data-gesture-ignore="true">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-y border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="py-3 px-3 font-semibold">Categoría</th>
                  <th className="py-3 px-3 font-semibold text-right">Artículos</th>
                  <th className="py-3 px-3 font-semibold text-right">Stock (costo)</th>
                  <th className="py-3 px-3 font-semibold text-right">Stock (venta)</th>
                  <th className="py-3 px-3 font-semibold text-right">Ingresos (20 vtas)</th>
                  <th className="py-3 px-3 font-semibold text-right">Ganancia / Margen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {categoryProfitability.map((cat) => (
                  <tr key={cat.categoryName} className="hover:bg-slate-50/60">
                    <td className="py-3 px-3 font-semibold text-slate-900">{cat.categoryName}</td>
                    <td className="py-3 px-3 text-right text-slate-600">{cat.productCount}</td>
                    <td className="py-3 px-3 text-right text-slate-700">
                      {formatMoney(cat.stockCostValue, business.currency)}
                    </td>
                    <td className="py-3 px-3 text-right font-semibold text-slate-900">
                      {formatMoney(cat.stockSaleValue, business.currency)}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-900">
                      {analyzedSalesWithItems ? formatMoney(cat.revenue, business.currency) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-emerald-700">
                      {analyzedSalesWithItems
                        ? `${formatMoney(cat.profit, business.currency)}${
                            cat.marginPct !== null ? ` (${cat.marginPct}%)` : ''
                          }`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Stage 9.5: Orientative Staff Payroll Budget (Strictly Owner / Admin ONLY) */}
      {canSeePayrollBudget && payrollBudget && (
        <section
          data-testid="reports-payroll-budget"
          className="rounded-2xl bg-white border border-blue-200 p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Presupuesto orientativo mensual de personal (privado Dueño / Admin)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Información orientativa sobre remuneraciones base acordadas en legajos activos.
              </p>
            </div>
            <span className="text-xs font-semibold text-[#1E3A8A] tabular-nums">
              {payrollBudget.employeesWithSalaryCount}/{payrollBudget.activeEmployeesCount} legajo(s) con base cargada
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm tabular-nums">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div className="text-xs text-slate-500">Masa salarial base mensual</div>
              <div className="mt-1 text-lg font-extrabold text-slate-900">
                {formatMoney(payrollBudget.monthlyBaseSum, business.currency)}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div className="text-xs text-slate-500">Cargas patronales PyME est. (26%)</div>
              <div className="mt-1 text-lg font-extrabold text-slate-900">
                {formatMoney(payrollBudget.estimatedEmployerContributionsSum, business.currency)}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div className="text-xs text-slate-500">Provisión mensual SAC (8,33%)</div>
              <div className="mt-1 text-lg font-extrabold text-slate-900">
                {formatMoney(payrollBudget.estimatedMonthlySacProvision, business.currency)}
              </div>
            </div>
            <div className="rounded-xl bg-blue-50 border border-blue-200 p-3.5">
              <div className="text-xs font-semibold text-[#1E3A8A]">Presupuesto mensual estimado</div>
              <div className="mt-1 text-lg font-extrabold text-[#1E3A8A]">
                {formatMoney(payrollBudget.estimatedTotalMonthlyBudget, business.currency)}
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">{payrollBudget.disclaimerNote}</p>
        </section>
      )}
    </div>
  );
};
