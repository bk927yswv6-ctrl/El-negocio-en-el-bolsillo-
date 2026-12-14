import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  Boxes,
  CalendarDays,
  HeartPulse,
  HelpCircle,
  MessageCircle,
  PackagePlus,
  Percent,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { LuxyAvatar } from './LuxyAvatar';
import {
  canManageCatalog,
  type Business,
  type CashSession,
  type Expense,
  type MemberRole,
  type Order,
  type PreparedModuleCounts,
  type Product,
  type Sale,
} from '../domain/types';
import {
  computeDashboardMetrics,
  formatMoney,
  formatQuantity,
  getStockStatus,
} from '../domain/validation';
import { computeStage2DashboardSummary } from '../domain/stage2Validation';
import {
  HEALTH_STATUS_LABELS,
  type BusinessHealthReport,
} from '../domain/businessHealth';
import type { AppTab } from './AppShell';

interface DashboardViewProps {
  business: Business;
  role: MemberRole;
  products: Product[];
  sales: Sale[];
  cashSessions: CashSession[];
  orders: Order[];
  expenses: Expense[];
  moduleCounts: PreparedModuleCounts | null;
  unreadAlertCount: number;
  loadingProducts: boolean;
  healthReport?: BusinessHealthReport | null;
  onNavigateTab: (tab: AppTab) => void;
  onQuickNewProduct: () => void;
  onQuickBulkPrice: () => void;
  onQuickAdjustStock: (product: Product) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  business,
  role,
  products,
  sales,
  cashSessions,
  orders,
  expenses,
  moduleCounts,
  unreadAlertCount,
  loadingProducts,
  healthReport,
  onNavigateTab,
  onQuickNewProduct,
  onQuickBulkPrice,
  onQuickAdjustStock,
}) => {
  const metrics = computeDashboardMetrics(products, business.lowStockThreshold);
  const stage2 = computeStage2DashboardSummary({
    sales,
    cashSessions,
    orders,
    expenses,
  });
  const totalAlerts = metrics.outOfStockCount + metrics.lowStockCount;
  const canEditCatalog = canManageCatalog(role);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
            Panel principal
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {business.name} · Moneda {business.currency} · Operación comercial en Cloud Firestore
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigateTab('sales')}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <ShoppingBag className="h-4 w-4" />
            Cobrar venta (POS)
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('reports')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <BarChart3 className="h-4 w-4 text-[#2563eb]" />
            Reportes e IVA
          </button>
          {canEditCatalog && (
            <>
              <button
                type="button"
                onClick={onQuickNewProduct}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
              >
                <PackagePlus className="h-4 w-4" />
                Nuevo producto
              </button>
              <button
                type="button"
                onClick={onQuickBulkPrice}
                disabled={metrics.activeProducts === 0}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-[44px] whitespace-nowrap cursor-pointer"
              >
                <Percent className="h-4 w-4" />
                Aumento %
              </button>
            </>
          )}
        </div>
      </div>

      {/* Stage 2 Live Operational Row */}
      <section aria-label="Resumen operativo diario" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('sales')}
          className="text-left rounded-2xl bg-white border border-slate-200 p-5 hover:border-slate-300 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Ventas de hoy</span>
            <ShoppingBag className="h-4 w-4 text-[#2563eb]" />
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums">
            {formatMoney(stage2.todaySalesTotal, business.currency)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {stage2.todaySalesCount} operación(es) hoy · Recientes:{' '}
            {formatMoney(stage2.recentSalesTotal, business.currency)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('cash')}
          className="text-left rounded-2xl bg-white border border-slate-200 p-5 hover:border-slate-300 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Caja diaria</span>
            <Wallet className={`h-4 w-4 ${stage2.openSession ? 'text-emerald-600' : 'text-slate-400'}`} />
          </div>
          <div className="mt-3 text-2xl font-extrabold text-slate-900 tabular-nums">
            {stage2.openSession ? 'Abierta' : 'Cerrada'}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {stage2.openSession
              ? `Fondo inicial: ${formatMoney(stage2.openSession.openingAmount, business.currency)}`
              : 'Tocá para abrir turno de caja'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('sales')}
          className="text-left rounded-2xl bg-white border border-slate-200 p-5 hover:border-slate-300 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Pedidos en curso</span>
            <Truck className="h-4 w-4 text-[#2563eb]" />
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums">
            {stage2.pendingOrdersCount}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {stage2.pendingOrdersCount > 0
              ? 'Pendientes de preparación o entrega'
              : 'Sin entregas pendientes'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('cash')}
          className="text-left rounded-2xl bg-white border border-slate-200 p-5 hover:border-slate-300 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Gastos pagados</span>
            <Receipt className="h-4 w-4 text-slate-500" />
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums">
            {formatMoney(stage2.paidExpensesTotal, business.currency)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {expenses.length} registro(s) recientes
          </div>
        </button>
      </section>

      {/* Real Catalog & Stock KPI Grid */}
      <section aria-label="Indicadores de inventario" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Catálogo activo</span>
            <Boxes className="h-4 w-4 text-[#2563eb]" />
          </div>
          <div className="mt-3 text-2xl font-extrabold text-slate-900 tabular-nums">
            {loadingProducts ? '—' : metrics.activeProducts}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {formatQuantity(metrics.totalUnits)} unidades totales en stock
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Stock valorizado (venta)</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-3 text-2xl font-extrabold text-slate-900 tabular-nums">
            {loadingProducts ? '—' : formatMoney(metrics.inventorySaleValue, business.currency)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            Costo invertido: {formatMoney(metrics.inventoryCostValue, business.currency)}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Margen potencial</span>
            <Wallet className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-3 text-2xl font-extrabold text-slate-900 tabular-nums">
            {loadingProducts ? '—' : formatMoney(metrics.potentialGrossProfit, business.currency)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {metrics.negativeMarginCount > 0
              ? `${metrics.negativeMarginCount} producto(s) bajo costo`
              : 'Todos los precios sobre costo'}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Alertas de stock</span>
            <AlertTriangle
              className={`h-4 w-4 ${totalAlerts > 0 ? 'text-amber-600' : 'text-slate-400'}`}
            />
          </div>
          <div
            className={`mt-3 text-2xl font-extrabold tabular-nums ${
              totalAlerts > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {loadingProducts ? '—' : totalAlerts}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {metrics.outOfStockCount} sin stock · {metrics.lowStockCount} en mínimo
          </div>
        </div>
      </section>

      {/* Main Two-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Stock Alerts Card */}
        <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Reposición prioritaria
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Productos por debajo del mínimo configurado ({business.lowStockThreshold} u. por
                defecto).
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('products')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] hover:underline min-h-[36px] whitespace-nowrap cursor-pointer"
            >
              Ver catálogo
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {loadingProducts ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Cargando inventario desde Firestore...
            </div>
          ) : products.length === 0 ? (
            <div className="mt-5 rounded-xl bg-slate-50 p-6 text-center">
              <p className="text-sm font-semibold text-slate-800">
                Todavía no cargaste productos en {business.name}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Agregá tu primer artículo con costo, precio y stock inicial para comenzar a operar.
              </p>
              {canEditCatalog && (
                <button
                  type="button"
                  onClick={onQuickNewProduct}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] min-h-[44px] whitespace-nowrap cursor-pointer"
                >
                  <PackagePlus className="h-4 w-4" />
                  Cargar primer producto
                </button>
              )}
            </div>
          ) : metrics.lowStockProducts.length === 0 ? (
            <div className="mt-5 rounded-xl bg-emerald-50/70 p-5 text-sm text-emerald-900">
              Sin alertas pendientes. Todos tus productos activos superan el stock mínimo.
            </div>
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {metrics.lowStockProducts.slice(0, 6).map((p) => {
                const status = getStockStatus(p.stock, p.minStock, business.lowStockThreshold);
                return (
                  <div
                    key={p.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {p.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        <span
                          className={
                            status === 'out'
                              ? 'font-semibold text-red-600'
                              : 'font-semibold text-amber-700'
                          }
                        >
                          {status === 'out' ? 'Sin stock' : 'Stock bajo'}
                        </span>
                        {' · '}
                        Actual: {formatQuantity(p.stock)} {p.unit}
                        {' · '}
                        Mínimo: {formatQuantity(p.minStock || business.lowStockThreshold)} {p.unit}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onQuickAdjustStock(p)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Reponer
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Commercial Modules Summary */}
        <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
          <h2 className="text-base font-bold text-slate-900">
            Módulos comerciales en Firestore
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Colecciones activas, aseguradas por rol y sincronizadas en tiempo real.
          </p>

          <div className="mt-4 divide-y divide-slate-100">
            <button
              type="button"
              onClick={() => onNavigateTab('sales')}
              className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 rounded-lg px-2 transition cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <ShoppingBag className="h-4 w-4 text-[#2563eb] shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">POS, Ventas y Pedidos</div>
                  <div className="text-xs text-slate-500">Cobro atómico y seguimiento de envíos</div>
                </div>
              </div>
              <span className="text-xs font-bold text-slate-700 tabular-nums">
                {moduleCounts
                  ? `${moduleCounts.sales} vta. · ${moduleCounts.orders} ped.`
                  : '—'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('cash')}
              className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 rounded-lg px-2 transition cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Wallet className="h-4 w-4 text-[#2563eb] shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">Caja, Compras y Gastos</div>
                  <div className="text-xs text-slate-500">Arqueo, reposición y egresos</div>
                </div>
              </div>
              <span className="text-xs font-bold text-slate-700 tabular-nums">
                {moduleCounts
                  ? `${moduleCounts.purchases} comp. · ${moduleCounts.expenses} gst.`
                  : '—'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('more')}
              className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 rounded-lg px-2 transition cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Users className="h-4 w-4 text-[#2563eb] shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">Clientes y Proveedores</div>
                  <div className="text-xs text-slate-500">Directorio, edición y cuenta corriente</div>
                </div>
              </div>
              <span className="text-xs font-bold text-slate-700 tabular-nums">
                {moduleCounts
                  ? `${moduleCounts.clients} cl. · ${moduleCounts.suppliers} prov.`
                  : '—'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('reports')}
              className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 rounded-lg px-2 transition cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <BarChart3 className="h-4 w-4 text-[#2563eb] shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">Reportes, IVA y CSV</div>
                  <div className="text-xs text-slate-500">Rentabilidad, posición fiscal y planillas</div>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-slate-400 shrink-0" />
            </button>
          </div>
        </section>
      </div>

      {/* Stage 6 & 6.5 Intelligent Modules Quick Access */}
      <section aria-label="Herramientas inteligentes y control">
        {healthReport && (
          <button
            type="button"
            data-testid="dashboard-health-card"
            onClick={() => onNavigateTab('health')}
            className="mb-4 w-full text-left rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 hover:border-blue-300 transition cursor-pointer flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="h-11 w-11 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
                <HeartPulse className="h-5 w-5 text-[#2563eb]" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">Salud de mi Negocio</span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                    {HEALTH_STATUS_LABELS[healthReport.globalLevel]}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                  {healthReport.problemasDetectados[0] ?? healthReport.aspectosPositivos[0]}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="text-right">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Índice orientativo
                </div>
                <div className="text-xl font-extrabold text-slate-900 tabular-nums">
                  {healthReport.globalScore !== null ? `${healthReport.globalScore}/100` : 'Sin datos'}
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </div>
          </button>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => onNavigateTab('intelligence')}
            className="text-left rounded-2xl bg-white border border-slate-200 p-4 hover:border-blue-300 transition cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <TrendingUp className="h-5 w-5 text-[#2563eb]" />
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900">Inteligencia Comercial</div>
            <p className="mt-1 text-xs text-slate-500">
              Curvas animadas, gráficos adaptativos, horarios pico, recurrencia y comparativas.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('purchasing')}
            className="text-left rounded-2xl bg-white border border-slate-200 p-4 hover:border-blue-300 transition cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <CalendarDays className="h-5 w-5 text-[#2563eb]" />
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900">Planificación de Compras</div>
            <p className="mt-1 text-xs text-slate-500">
              Calendario semanal de proveedores, lista inteligente, reposición y consumos.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('copilot')}
            className="text-left rounded-2xl bg-white border border-slate-200 p-4 hover:border-blue-300 transition cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <LuxyAvatar size="xs" badge />
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900">Copiloto Luxy</div>
            <p className="mt-1 text-xs text-slate-500">
              Preguntale a Luxy sobre ventas, ganancias reales, deudas y reposición.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('communications')}
            className="text-left rounded-2xl bg-white border border-slate-200 p-4 hover:border-blue-300 transition cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <MessageCircle className="h-5 w-5 text-emerald-600" />
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900">Comunicaciones y WhatsApp</div>
            <p className="mt-1 text-xs text-slate-500">
              15 plantillas para clientes y proveedores con control de duplicados y confirmaciones.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('alerts')}
            className="text-left rounded-2xl bg-white border border-slate-200 p-4 hover:border-blue-300 transition cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <Bell className={`h-5 w-5 ${unreadAlertCount > 0 ? 'text-amber-600' : 'text-[#2563eb]'}`} />
              <span className="text-xs font-bold tabular-nums text-slate-700">
                {unreadAlertCount > 0 ? `${unreadAlertCount} sin leer` : 'Al día'}
              </span>
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900">Alertas Inteligentes</div>
            <p className="mt-1 text-xs text-slate-500">
              Vencimientos, stock crítico, cuentas por cobrar y desvíos de caja.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('plans')}
            className="text-left rounded-2xl bg-white border border-slate-200 p-4 hover:border-blue-300 transition cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <ShieldCheck className="h-5 w-5 text-[#2563eb]" />
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900">Planes y Auditoría</div>
            <p className="mt-1 text-xs text-slate-500">
              5 planes comerciales, diagnóstico de cobros, historial de precios y auditoría.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('help')}
            className="text-left rounded-2xl bg-white border border-slate-200 p-4 hover:border-blue-300 transition cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <HelpCircle className="h-5 w-5 text-[#2563eb]" />
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900">Centro de Ayuda</div>
            <p className="mt-1 text-xs text-slate-500">
              Guías paso a paso en español sobre operación diaria, roles y respaldos.
            </p>
          </button>
        </div>
      </section>
    </div>
  );
};
