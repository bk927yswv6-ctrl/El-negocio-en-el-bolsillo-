import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  FolderPlus,
  History,
  Percent,
  ScanBarcode,
  Trash2,
  X,
} from 'lucide-react';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import {
  canManageSettings,
  MOVEMENT_TYPE_LABELS,
  UNIT_LABELS,
  type Category,
  type InventoryMovement,
  type MemberRole,
  type Product,
  type ProductUnit,
  type SupportedCurrency,
} from '../domain/types';
import {
  calculateMarginStats,
  formatMoney,
  formatQuantity,
  parseNonNegativeNumber,
  SCHEMA_LIMITS,
  simulateBulkPriceUpdate,
  validateCategoryInput,
  validateProductInput,
  validateStockAdjustment,
  type PriceRoundingMode,
} from '../domain/validation';
import { simulateSuggestedPriceFromCost } from '../domain/stage6Analytics';
import {
  adjustProductStock,
  applyBulkPriceChanges,
  createCategory,
  createProduct,
  deleteCategory,
  deleteProduct,
  listRecentInventoryMovements,
  updateProduct,
} from '../firebase/productService';
import { getFriendlyErrorMessage } from '../firebase/errors';

interface ProductFormModalProps {
  open: boolean;
  businessId: string;
  userId: string;
  actorRole?: MemberRole;
  currency: SupportedCurrency;
  defaultLowThreshold: number;
  categories: Category[];
  editingProduct: Product | null;
  onClose: () => void;
  onRequestAdjustStock?: (product: Product) => void;
}

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  open,
  businessId,
  userId,
  actorRole,
  currency,
  defaultLowThreshold,
  categories,
  editingProduct,
  onClose,
  onRequestAdjustStock,
}) => {
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [unit, setUnit] = useState<ProductUnit>('u');
  const [costPrice, setCostPrice] = useState('0');
  const [salePrice, setSalePrice] = useState('0');
  const [stock, setStock] = useState('0');
  const [minStock, setMinStock] = useState(String(defaultLowThreshold));
  const [expirationDate, setExpirationDate] = useState('');
  const [targetMarginPct, setTargetMarginPct] = useState('35');
  const [priceChangeReason, setPriceChangeReason] = useState('');
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setPriceChangeReason('');
    if (editingProduct) {
      setName(editingProduct.name);
      setSku(editingProduct.sku || '');
      setBarcode(editingProduct.barcode || '');
      setCategoryId(editingProduct.categoryId || '');
      setUnit(editingProduct.unit);
      setCostPrice(String(editingProduct.costPrice));
      setSalePrice(String(editingProduct.salePrice));
      setStock(String(editingProduct.stock));
      setMinStock(String(editingProduct.minStock));
      setExpirationDate(editingProduct.expirationDate || '');
      setActive(editingProduct.active);
    } else {
      setName('');
      setSku('');
      setBarcode('');
      setCategoryId('');
      setUnit('u');
      setCostPrice('');
      setSalePrice('');
      setStock('0');
      setMinStock(String(defaultLowThreshold));
      setExpirationDate('');
      setActive(true);
    }
  }, [open, editingProduct, defaultLowThreshold]);

  if (!open) return null;

  const numCost = parseNonNegativeNumber(costPrice) ?? 0;
  const numSale = parseNonNegativeNumber(salePrice) ?? 0;
  const margin = calculateMarginStats(numCost, numSale);
  const suggested = simulateSuggestedPriceFromCost(
    numCost,
    Number(targetMarginPct.replace(',', '.')) || 35,
    'nearest10'
  );
  const priceChanged =
    Boolean(editingProduct) &&
    (editingProduct!.costPrice !== numCost || editingProduct!.salePrice !== numSale);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const chosenCat = categories.find((c) => c.id === categoryId);
    const parsed = validateProductInput({
      name,
      sku,
      barcode,
      categoryId,
      categoryName: chosenCat?.name,
      unit,
      costPrice: costPrice === '' ? '0' : costPrice,
      salePrice: salePrice === '' ? '0' : salePrice,
      stock: editingProduct ? editingProduct.stock : stock === '' ? '0' : stock,
      minStock: minStock === '' ? '0' : minStock,
      expirationDate,
      active,
    });

    if (!parsed.ok) {
      setErrorMsg(parsed.error);
      return;
    }

    setBusy(true);
    try {
      if (editingProduct) {
        await updateProduct(
          businessId,
          editingProduct.id,
          parsed.value,
          actorRole
            ? {
                userId,
                actorRole,
                previousProduct: editingProduct,
                reason: priceChangeReason.trim() || undefined,
              }
            : undefined
        );
      } else {
        await createProduct(businessId, userId, parsed.value);
      }
      onClose();
    } catch (error) {
      setErrorMsg(getFriendlyErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={editingProduct ? 'Editar producto' : 'Nuevo producto'}
    >
      <div className="w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[92vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <h2 className="text-lg font-bold text-slate-900">
            {editingProduct ? 'Editar producto' : 'Nuevo producto'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="h-10 w-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label htmlFor="prod-name" className="block text-sm font-medium text-slate-700 mb-1">
              Nombre del producto *
            </label>
            <input
              id="prod-name"
              type="text"
              maxLength={SCHEMA_LIMITS.PRODUCT_NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Yerba Mate Playadito 1kg"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="prod-cat" className="block text-sm font-medium text-slate-700 mb-1">
                Categoría
              </label>
              <select
                id="prod-cat"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                <option value="">Sin categoría</option>
                {categories
                  .filter((c) => c.active)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label htmlFor="prod-unit" className="block text-sm font-medium text-slate-700 mb-1">
                Unidad de medida
              </label>
              <select
                id="prod-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value as ProductUnit)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                {SCHEMA_LIMITS.UNITS.map((u) => (
                  <option key={u} value={u}>
                    {UNIT_LABELS[u]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="prod-cost" className="block text-sm font-medium text-slate-700 mb-1">
                Costo unitario ({currency}) *
              </label>
              <input
                id="prod-cost"
                type="number"
                step="0.01"
                min={0}
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="prod-sale" className="block text-sm font-medium text-slate-700 mb-1">
                Precio de venta ({currency}) *
              </label>
              <input
                id="prod-sale"
                type="number"
                step="0.01"
                min={0}
                value={salePrice}
                onChange={(e) => setSalePrice(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums min-h-[44px]"
              />
            </div>
          </div>

          {/* Live Margin Preview & Cost-Based Suggested Price Simulator */}
          <div
            className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
              margin.isBelowCost
                ? 'border-red-200 bg-red-50 text-red-800'
                : margin.isLowMargin
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <span>
              Ganancia unitaria:{' '}
              <strong className="tabular-nums">
                {formatMoney(margin.unitProfit, currency)}
              </strong>
            </span>
            <span className="tabular-nums">
              {margin.markupPct !== null ? `Recargo: ${margin.markupPct}%` : 'Recargo: —'}
              {' · '}
              {margin.grossMarginPct !== null
                ? `Margen s/venta: ${margin.grossMarginPct}%`
                : 'Margen: —'}
            </span>
          </div>

          {numCost > 0 && (
            <div className="rounded-xl border border-blue-100 bg-blue-50/50 px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2">
                <label htmlFor="prod-target-margin" className="font-medium text-slate-700">
                  Simular margen objetivo (%)
                </label>
                <input
                  id="prod-target-margin"
                  type="number"
                  min={1}
                  max={90}
                  value={targetMarginPct}
                  onChange={(e) => setTargetMarginPct(e.target.value)}
                  className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums min-h-[34px]"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-slate-600 tabular-nums">
                  Sugerido: <strong>{formatMoney(suggested.suggestedSalePrice, currency)}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setSalePrice(String(suggested.suggestedSalePrice))}
                  className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 font-semibold text-[#2563eb] hover:bg-blue-50 min-h-[34px] cursor-pointer"
                >
                  Aplicar sugerido
                </button>
              </div>
            </div>
          )}

          {priceChanged && (
            <div>
              <label htmlFor="prod-price-reason" className="block text-xs font-medium text-slate-600 mb-1">
                Motivo del cambio de costo/precio (auditoría)
              </label>
              <input
                id="prod-price-reason"
                type="text"
                maxLength={SCHEMA_LIMITS.MOVEMENT_REASON_MAX}
                value={priceChangeReason}
                onChange={(e) => setPriceChangeReason(e.target.value)}
                placeholder="Ej: Actualización de lista del proveedor"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs min-h-[40px]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {!editingProduct ? (
              <div>
                <label htmlFor="prod-stock" className="block text-sm font-medium text-slate-700 mb-1">
                  Stock inicial *
                </label>
                <input
                  id="prod-stock"
                  type="number"
                  step="0.001"
                  min={0}
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums min-h-[44px]"
                />
              </div>
            ) : (
              <div>
                <div className="block text-sm font-medium text-slate-700 mb-1">
                  Stock actual (control transaccional)
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 min-h-[44px]">
                  <span className="text-sm font-bold text-slate-900 tabular-nums">
                    {formatQuantity(editingProduct.stock)} {editingProduct.unit}
                  </span>
                  {onRequestAdjustStock && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRequestAdjustStock(editingProduct);
                      }}
                      className="text-xs font-semibold text-[#2563eb] hover:underline cursor-pointer"
                    >
                      Ajustar stock
                    </button>
                  )}
                </div>
              </div>
            )}

            <div>
              <label htmlFor="prod-minstock" className="block text-sm font-medium text-slate-700 mb-1">
                Stock mínimo de alerta
              </label>
              <input
                id="prod-minstock"
                type="number"
                step="0.001"
                min={0}
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums min-h-[44px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="prod-sku" className="block text-sm font-medium text-slate-700 mb-1">
                Código interno / SKU
              </label>
              <input
                id="prod-sku"
                type="text"
                maxLength={SCHEMA_LIMITS.SKU_MAX}
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="Opcional"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label htmlFor="prod-barcode" className="block text-sm font-medium text-slate-700 mb-1">
                Código de barras
              </label>
              <div className="flex gap-2">
                <input
                  id="prod-barcode"
                  type="text"
                  maxLength={SCHEMA_LIMITS.BARCODE_MAX}
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="EAN / UPC opcional"
                  className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  aria-label="Escanear código de barras"
                  title="Escanear con cámara"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 min-h-[44px] shrink-0 cursor-pointer"
                >
                  <ScanBarcode className="h-4 w-4 text-[#2563eb]" />
                  <span className="hidden sm:inline">Escanear</span>
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="prod-expiration" className="block text-sm font-medium text-slate-700 mb-1">
                Fecha de vencimiento (opcional)
              </label>
              <input
                id="prod-expiration"
                type="date"
                value={expirationDate}
                onChange={(e) => setExpirationDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="h-5 w-5 rounded border-slate-300 text-[#2563eb]"
                />
                <span className="text-sm font-medium text-slate-700">
                  Producto activo en catálogo
                </span>
              </label>
            </div>
          </div>

          <BarcodeScannerModal
            open={scannerOpen}
            title="Escanear código del producto"
            onDetected={(code) => setBarcode(code)}
            onClose={() => setScannerOpen(false)}
          />

          <div className="pt-3 border-t border-slate-100 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 rounded-xl bg-[#2563eb] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
            >
              {busy ? 'Guardando...' : editingProduct ? 'Guardar cambios' : 'Crear producto'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface StockAdjustModalProps {
  product: Product | null;
  businessId: string;
  userId: string;
  actorRole?: MemberRole;
  onClose: () => void;
}

export const StockAdjustModal: React.FC<StockAdjustModalProps> = ({
  product,
  businessId,
  userId,
  actorRole,
  onClose,
}) => {
  const [type, setType] = useState<'entry' | 'exit' | 'adjustment'>('entry');
  const [qty, setQty] = useState('1');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);

  useEffect(() => {
    if (!product) return;
    setType('entry');
    setQty('1');
    setReason('');
    setErrorMsg(null);
    let cancelled = false;
    listRecentInventoryMovements(businessId, product.id)
      .then((list) => {
        if (!cancelled) setMovements(list);
      })
      .catch(() => {
        if (!cancelled) setMovements([]);
      });
    return () => {
      cancelled = true;
    };
  }, [businessId, product]);

  if (!product) return null;

  const preview = validateStockAdjustment({
    currentStock: product.stock,
    type,
    inputQuantity: qty === '' ? '0' : qty,
    reason,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!preview.ok) {
      setErrorMsg(preview.error);
      return;
    }

    setBusy(true);
    try {
      await adjustProductStock(businessId, userId, product.id, preview.value, actorRole);
      onClose();
    } catch (error) {
      setErrorMsg(getFriendlyErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Ajustar stock"
    >
      <div className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[90vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 truncate">
              Movimiento de stock
            </h2>
            <p className="text-xs text-slate-500 truncate">
              {product.name} · Stock actual: {formatQuantity(product.stock)} {product.unit}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="h-10 w-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
            {(
              [
                ['entry', 'Ingresar (+)'],
                ['exit', 'Descontar (-)'],
                ['adjustment', 'Fijar exacto'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setType(val);
                  setQty(val === 'adjustment' ? String(product.stock) : '1');
                }}
                className={`rounded-lg px-2 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap cursor-pointer ${
                  type === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {errorMsg}
            </div>
          )}

          <div>
            <label htmlFor="stock-qty" className="block text-sm font-medium text-slate-700 mb-1">
              {type === 'adjustment'
                ? `Nuevo stock real (${product.unit})`
                : `Cantidad (${product.unit})`}
            </label>
            <input
              id="stock-qty"
              type="number"
              step="0.001"
              min={0}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="stock-reason" className="block text-sm font-medium text-slate-700 mb-1">
              Motivo / referencia
            </label>
            <input
              id="stock-reason"
              type="text"
              maxLength={SCHEMA_LIMITS.MOVEMENT_REASON_MAX}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej: Reposición semanal, rotura o conteo físico"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
            />
          </div>

          {preview.ok && (
            <div className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 text-sm text-blue-900 flex items-center justify-between">
              <span>Stock resultante tras confirmar:</span>
              <strong className="tabular-nums">
                {formatQuantity(preview.value.resultingStock)} {product.unit}
              </strong>
            </div>
          )}

          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 min-h-[44px] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
            >
              <ArrowDownUp className="h-4 w-4" />
              {busy ? 'Registrando...' : 'Confirmar movimiento'}
            </button>
          </div>
        </form>

        {movements.length > 0 && (
          <div className="mt-6 pt-4 border-t border-slate-100">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">
              Últimos movimientos registrados
            </h3>
            <div className="divide-y divide-slate-100 max-h-40 overflow-y-auto">
              {movements.slice(0, 6).map((m) => (
                <div key={m.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800">
                      {MOVEMENT_TYPE_LABELS[m.type]} ({formatQuantity(m.quantity)} {product.unit})
                    </div>
                    {m.reason && <div className="text-slate-500 truncate">{m.reason}</div>}
                  </div>
                  <div className="text-right tabular-nums text-slate-600 shrink-0">
                    {formatQuantity(m.previousStock)} → <strong>{formatQuantity(m.resultingStock)}</strong>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface BulkPriceModalProps {
  open: boolean;
  businessId: string;
  userId: string;
  actorRole?: MemberRole;
  currency: SupportedCurrency;
  products: Product[];
  categories: Category[];
  onClose: () => void;
}

export const BulkPriceModal: React.FC<BulkPriceModalProps> = ({
  open,
  businessId,
  userId,
  actorRole,
  currency,
  products,
  categories,
  onClose,
}) => {
  const [percent, setPercent] = useState('10');
  const [categoryId, setCategoryId] = useState('');
  const [rounding, setRounding] = useState<PriceRoundingMode>('nearest50');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneCount, setDoneCount] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setDoneCount(null);
    setReason('');
  }, [open]);

  if (!open) return null;

  const pctNum = Number(percent.replace(',', '.'));
  const simulations = Number.isFinite(pctNum)
    ? simulateBulkPriceUpdate(products, pctNum, rounding, categoryId || undefined)
    : [];
  const warningCount = simulations.filter((s) => s.warning !== null).length;

  const handleApply = async () => {
    setErrorMsg(null);
    if (simulations.length === 0) return;
    setBusy(true);
    try {
      const productsById = new Map<string, Product>(products.map((p) => [p.id, p]));
      const updated = await applyBulkPriceChanges(
        businessId,
        simulations,
        actorRole
          ? {
              userId,
              actorRole,
              reason: reason.trim() || undefined,
              productsById,
            }
          : undefined
      );
      setDoneCount(updated);
      setTimeout(() => onClose(), 700);
    } catch (error) {
      setErrorMsg(getFriendlyErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Simulador de aumento masivo de precios"
    >
      <div className="w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[92vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center">
              <Percent className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Simulador masivo de precios
              </h2>
              <p className="text-xs text-slate-500">
                Revisá el impacto antes de actualizar el catálogo en Firestore.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="h-10 w-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="bulk-pct" className="block text-xs font-semibold text-slate-600 mb-1">
              Variación (%)
            </label>
            <input
              id="bulk-pct"
              type="number"
              step="0.5"
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tabular-nums min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="bulk-cat" className="block text-xs font-semibold text-slate-600 mb-1">
              Categoría
            </label>
            <select
              id="bulk-cat"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
            >
              <option value="">Todo el catálogo activo</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="bulk-round" className="block text-xs font-semibold text-slate-600 mb-1">
              Redondeo
            </label>
            <select
              id="bulk-round"
              value={rounding}
              onChange={(e) => setRounding(e.target.value as PriceRoundingMode)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
            >
              <option value="nearest50">Múltiplo de $50</option>
              <option value="nearest100">Múltiplo de $100</option>
              <option value="nearest10">Múltiplo de $10</option>
              <option value="integer">Sin centavos</option>
              <option value="exact">Exacto (2 dec.)</option>
            </select>
          </div>
        </div>

        <div className="mt-3">
          <label htmlFor="bulk-reason" className="block text-xs font-semibold text-slate-600 mb-1">
            Motivo / referencia (historial y auditoría)
          </label>
          <input
            id="bulk-reason"
            type="text"
            maxLength={SCHEMA_LIMITS.MOVEMENT_REASON_MAX}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ej: Ajuste mensual por inflación o lista de proveedor"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
          />
        </div>

        {warningCount > 0 && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              {warningCount} producto(s) quedan con margen menor al 15% o por debajo del costo.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMsg}
          </div>
        )}

        {doneCount !== null && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center gap-2">
            <Check className="h-4 w-4" />
            Se actualizaron {doneCount} producto(s) en Firestore.
          </div>
        )}

        <div className="mt-4 border border-slate-200 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
          {simulations.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              No hay productos activos que coincidan con el filtro seleccionado.
            </div>
          ) : (
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">Producto</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Actual</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Nuevo</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Margen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {simulations.slice(0, 50).map((s) => (
                  <tr key={s.productId}>
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      <div className="truncate max-w-[180px] sm:max-w-xs">{s.productName}</div>
                      {s.warning === 'below_cost' && (
                        <div className="text-[11px] font-semibold text-red-600">Bajo costo</div>
                      )}
                      {s.warning === 'low_margin' && (
                        <div className="text-[11px] font-semibold text-amber-700">Margen bajo</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-500">
                      {formatMoney(s.currentSalePrice, currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-bold text-slate-900">
                      {formatMoney(s.newSalePrice, currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">
                      {s.newGrossMarginPct !== null ? `${s.newGrossMarginPct}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 min-h-[44px] cursor-pointer"
          >
            Cerrar
          </button>
          <button
            type="button"
            disabled={busy || simulations.length === 0}
            onClick={handleApply}
            className="flex-1 rounded-xl bg-[#2563eb] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
          >
            {busy ? 'Aplicando...' : `Aplicar a ${simulations.length} producto(s)`}
          </button>
        </div>
      </div>
    </div>
  );
};

interface CategoriesModalProps {
  open: boolean;
  businessId: string;
  role: MemberRole;
  categories: Category[];
  onClose: () => void;
}

export const CategoriesModal: React.FC<CategoriesModalProps> = ({
  open,
  businessId,
  role,
  categories,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const canDeleteCategories = canManageSettings(role);

  if (!open) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = validateCategoryInput({ name });
    if (!parsed.ok) {
      setErrorMsg(parsed.error);
      return;
    }
    setBusy(true);
    try {
      await createCategory(businessId, parsed.value);
      setName('');
    } catch (error) {
      setErrorMsg(getFriendlyErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (categoryId: string) => {
    setErrorMsg(null);
    try {
      await deleteCategory(businessId, categoryId);
    } catch (error) {
      setErrorMsg(getFriendlyErrorMessage(error));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Gestionar categorías"
    >
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[85vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <h2 className="text-lg font-bold text-slate-900">Categorías</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="h-10 w-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleAdd} className="mt-4 flex gap-2">
          <input
            type="text"
            maxLength={SCHEMA_LIMITS.CATEGORY_NAME_MAX}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nueva categoría (ej: Bebidas)"
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <FolderPlus className="h-4 w-4" />
            Agregar
          </button>
        </form>

        {errorMsg && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        <div className="mt-4 divide-y divide-slate-100">
          {categories.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              Todavía no creaste categorías.
            </p>
          ) : (
            categories.map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-slate-900">{c.name}</span>
                {canDeleteCategories && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(c.id)}
                    aria-label={`Eliminar categoría ${c.name}`}
                    className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

interface MovementsHistoryModalProps {
  open: boolean;
  businessId: string;
  onClose: () => void;
}

export const MovementsHistoryModal: React.FC<MovementsHistoryModalProps> = ({
  open,
  businessId,
  onClose,
}) => {
  const [items, setItems] = useState<InventoryMovement[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    listRecentInventoryMovements(businessId)
      .then((res) => setItems(res))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [open, businessId]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Historial de movimientos de stock"
    >
      <div className="w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[85vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <History className="h-5 w-5 text-[#2563eb]" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">Auditoría de inventario</h2>
              <p className="text-xs text-slate-500">
                Registro inmutable de movimientos en Firestore
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="h-10 w-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 divide-y divide-slate-100">
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">Cargando historial...</p>
          ) : items.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              Aún no hay movimientos registrados.
            </p>
          ) : (
            items.map((m) => (
              <div key={m.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate">{m.productName}</div>
                  <div className="text-xs text-slate-500">
                    {MOVEMENT_TYPE_LABELS[m.type]}
                    {m.reason ? ` · ${m.reason}` : ''}
                  </div>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <div className="font-bold text-slate-900">
                    {formatQuantity(m.previousStock)} → {formatQuantity(m.resultingStock)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {m.createdAt ? m.createdAt.toLocaleDateString('es-AR') : 'Reciente'}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

interface ConfirmDeleteProductModalProps {
  product: Product | null;
  businessId: string;
  onClose: () => void;
}

export const ConfirmDeleteProductModal: React.FC<ConfirmDeleteProductModalProps> = ({
  product,
  businessId,
  onClose,
}) => {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!product) return null;

  const handleConfirm = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await deleteProduct(businessId, product.id);
      onClose();
    } catch (error) {
      setErrorMsg(getFriendlyErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Confirmar eliminación"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-6 shadow-xl">
        <h2 className="text-lg font-bold text-slate-900">Eliminar producto</h2>
        <p className="mt-2 text-sm text-slate-600">
          ¿Confirmás eliminar <strong>{product.name}</strong> del catálogo? Si preferís conservarlo
          sin borrarlo, podés editarlo y desactivar "Producto activo".
        </p>
        {errorMsg && (
          <div className="mt-3 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {errorMsg}
          </div>
        )}
        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 min-h-[44px] cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className="flex-1 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60 min-h-[44px] cursor-pointer"
          >
            {busy ? 'Eliminando...' : 'Eliminar'}
          </button>
        </div>
      </div>
    </div>
  );
};
