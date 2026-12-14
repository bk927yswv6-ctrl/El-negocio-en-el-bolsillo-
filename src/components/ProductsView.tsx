import React, { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Check,
  Edit3,
  FolderOpen,
  History,
  PackagePlus,
  Percent,
  Printer,
  Search,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  canAdjustStock,
  canManageCatalog,
  type Business,
  type Category,
  type MemberRole,
  type Product,
} from '../domain/types';
import {
  calculateMarginStats,
  formatMoney,
  formatQuantity,
  getStockStatus,
} from '../domain/validation';
import { buildPriceListShareText } from '../domain/stage4Tools';

type StockFilter = 'all' | 'alerts' | 'archived';

interface ProductsViewProps {
  business: Business;
  role: MemberRole;
  products: Product[];
  categories: Category[];
  loading: boolean;
  onNewProduct: () => void;
  onEditProduct: (product: Product) => void;
  onAdjustStock: (product: Product) => void;
  onDeleteProduct: (product: Product) => void;
  onOpenBulkPrice: () => void;
  onOpenCategories: () => void;
  onOpenMovements: () => void;
  onOpenImportCsv: () => void;
  onOpenPrintLabels: () => void;
}

export const ProductsView: React.FC<ProductsViewProps> = ({
  business,
  role,
  products,
  categories,
  loading,
  onNewProduct,
  onEditProduct,
  onAdjustStock,
  onDeleteProduct,
  onOpenBulkPrice,
  onOpenCategories,
  onOpenMovements,
  onOpenImportCsv,
  onOpenPrintLabels,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [copiedCatalog, setCopiedCatalog] = useState(false);

  const canEdit = canManageCatalog(role);
  const canStock = canAdjustStock(role);

  const handleCopyPriceList = async () => {
    const text = buildPriceListShareText(business.name, products, business.currency);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCatalog(true);
      setTimeout(() => setCopiedCatalog(false), 2200);
    } catch {
      // clipboard unavailable
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (stockFilter === 'archived') {
        if (p.active) return false;
      } else {
        if (!p.active) return false;
        if (stockFilter === 'alerts') {
          const st = getStockStatus(p.stock, p.minStock, business.lowStockThreshold);
          if (st === 'ok') return false;
        }
      }

      if (categoryFilter && p.categoryId !== categoryFilter) {
        return false;
      }

      if (q) {
        const hay = `${p.name} ${p.sku || ''} ${p.barcode || ''} ${p.categoryName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [products, search, categoryFilter, stockFilter, business.lowStockThreshold]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
            Productos e inventario
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Precios, costos, márgenes y control transaccional de stock.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={onNewProduct}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              <PackagePlus className="h-4 w-4" />
              Nuevo producto
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={onOpenBulkPrice}
              disabled={products.length === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              <Percent className="h-4 w-4" />
              Precios %
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={onOpenImportCsv}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              Importar CSV
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={onOpenCategories}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              <FolderOpen className="h-4 w-4" />
              Categorías
            </button>
          )}
          <button
            type="button"
            onClick={onOpenMovements}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <History className="h-4 w-4" />
            Movimientos
          </button>
          {products.length > 0 && (
            <button
              type="button"
              onClick={onOpenPrintLabels}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              <Printer className="h-4 w-4 text-[#2563eb]" />
              Etiquetas
            </button>
          )}
          {products.length > 0 && (
            <button
              type="button"
              onClick={() => void handleCopyPriceList()}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              {copiedCatalog ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" />
                  Lista copiada
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4 text-[#2563eb]" />
                  Lista WhatsApp
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, SKU o código de barras..."
              className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm min-h-[44px]"
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filtrar por categoría"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
            >
              <option value="">Todas las categorías</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
            {(
              [
                ['all', 'Activos'],
                ['alerts', 'Alertas'],
                ['archived', 'Inactivos'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStockFilter(val)}
                className={`rounded-lg px-2 py-1.5 text-xs font-semibold min-h-[36px] whitespace-nowrap cursor-pointer ${
                  stockFilter === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Product List */}
      {loading ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm text-slate-500">
          Cargando catálogo desde Firestore...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-8 sm:p-10 text-center">
          <p className="text-base font-bold text-slate-900">
            {products.length === 0
              ? 'Tu catálogo está vacío'
              : 'No encontramos productos con esos filtros'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {products.length === 0
              ? 'Creá tu primer producto para empezar a controlar costos, precios y existencias.'
              : 'Probá limpiar el buscador o cambiar el filtro de stock o categoría.'}
          </p>
          {products.length === 0 && canEdit && (
            <button
              type="button"
              onClick={onNewProduct}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] min-h-[44px] cursor-pointer"
            >
              <PackagePlus className="h-4 w-4" />
              Cargar primer producto
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile Card List */}
          <div className="md:hidden space-y-3">
            {filtered.map((p) => {
              const margin = calculateMarginStats(p.costPrice, p.salePrice);
              const stockState = getStockStatus(p.stock, p.minStock, business.lowStockThreshold);

              return (
                <div key={p.id} className="rounded-2xl bg-white border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-base font-bold text-slate-900 truncate">{p.name}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {p.categoryName || 'Sin categoría'}
                        {p.sku ? ` · SKU ${p.sku}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-base font-extrabold text-slate-900 tabular-nums">
                        {formatMoney(p.salePrice, business.currency)}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        Costo {formatMoney(p.costPrice, business.currency)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                    <div className="tabular-nums">
                      <span
                        className={`font-bold ${
                          stockState === 'out'
                            ? 'text-red-600'
                            : stockState === 'low'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        Stock: {formatQuantity(p.stock)} {p.unit}
                      </span>
                      {' · '}
                      <span className="text-slate-500">
                        Margen {margin.grossMarginPct !== null ? `${margin.grossMarginPct}%` : '—'}
                      </span>
                      {p.expirationDate && (
                        <span className="block text-[11px] text-slate-500 mt-0.5">
                          Vence: {p.expirationDate}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    {canStock && (
                      <button
                        type="button"
                        onClick={() => onAdjustStock(p)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] cursor-pointer"
                      >
                        <ArrowDownUp className="h-3.5 w-3.5" />
                        Stock
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onEditProduct(p)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Editar
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onDeleteProduct(p)}
                        aria-label={`Eliminar ${p.name}`}
                        className="h-11 w-11 rounded-xl border border-slate-200 flex items-center justify-center text-slate-500 hover:text-red-600 hover:border-red-200 hover:bg-red-50 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Data Table */}
          <div className="hidden md:block rounded-2xl bg-white border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto" data-gesture-ignore="true">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="py-3.5 px-4 font-semibold">Producto</th>
                    <th className="py-3.5 px-4 font-semibold">Categoría</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Costo</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Venta</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Margen</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Stock</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((p) => {
                    const margin = calculateMarginStats(p.costPrice, p.salePrice);
                    const stockState = getStockStatus(
                      p.stock,
                      p.minStock,
                      business.lowStockThreshold
                    );

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">{p.name}</div>
                          {(p.sku || p.barcode || p.expirationDate) && (
                            <div className="text-xs text-slate-500 font-mono mt-0.5">
                              {p.sku ? `SKU ${p.sku}` : ''}
                              {p.sku && p.barcode ? ' · ' : ''}
                              {p.barcode ? p.barcode : ''}
                              {(p.sku || p.barcode) && p.expirationDate ? ' · ' : ''}
                              {p.expirationDate ? `Vence ${p.expirationDate}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600">
                          {p.categoryName || 'Sin categoría'}
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums text-slate-600">
                          {formatMoney(p.costPrice, business.currency)}
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums font-bold text-slate-900">
                          {formatMoney(p.salePrice, business.currency)}
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums">
                          <span
                            className={
                              margin.isBelowCost
                                ? 'font-semibold text-red-600'
                                : margin.isLowMargin
                                  ? 'font-semibold text-amber-700'
                                  : 'text-slate-700'
                            }
                          >
                            {margin.grossMarginPct !== null ? `${margin.grossMarginPct}%` : '—'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums">
                          <span
                            className={`font-bold ${
                              stockState === 'out'
                                ? 'text-red-600'
                                : stockState === 'low'
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {formatQuantity(p.stock)} {p.unit}
                          </span>
                          <div className="text-[11px] text-slate-400">
                            Mín: {formatQuantity(p.minStock || business.lowStockThreshold)}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canStock && (
                              <button
                                type="button"
                                onClick={() => onAdjustStock(p)}
                                title="Ajustar stock"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                              >
                                <ArrowDownUp className="h-3.5 w-3.5" />
                                Stock
                              </button>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => onEditProduct(p)}
                                title="Editar producto"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Editar
                              </button>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => onDeleteProduct(p)}
                                aria-label={`Eliminar ${p.name}`}
                                className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
