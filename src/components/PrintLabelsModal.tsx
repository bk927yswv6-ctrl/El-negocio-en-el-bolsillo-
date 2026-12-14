import React, { useEffect, useMemo, useState } from 'react';
import { Barcode, CheckSquare, Printer, Square, Tag, X } from 'lucide-react';
import type { Category, Product, SupportedCurrency } from '../domain/types';
import { formatMoney, getStockStatus } from '../domain/validation';
import { encodeCode128B, getProductLabelBarcodeValue } from '../domain/stage5Tools';

interface PrintLabelsModalProps {
  open: boolean;
  businessName: string;
  currency: SupportedCurrency;
  defaultLowThreshold: number;
  products: Product[];
  categories: Category[];
  onClose: () => void;
}

type LabelPreset = 'shelf' | 'barcode';
type LabelSelectionFilter = 'all' | 'alerts' | 'category';

const Code128Svg: React.FC<{ value: string }> = ({ value }) => {
  const encoded = useMemo(() => encodeCode128B(value), [value]);
  const barRects = useMemo(() => {
    const rects: Array<{ x: number; w: number }> = [];
    let i = 0;
    while (i < encoded.modules.length) {
      if (encoded.modules[i] === 1) {
        const start = i;
        while (i < encoded.modules.length && encoded.modules[i] === 1) {
          i++;
        }
        rects.push({ x: start, w: i - start });
      } else {
        i++;
      }
    }
    return rects;
  }, [encoded]);

  const quietZone = 8;
  const viewWidth = encoded.totalWidth + quietZone * 2;

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${viewWidth} 40`}
        className="w-full max-w-[200px] h-10 bg-white"
        role="img"
        aria-label={`Código de barras ${encoded.text}`}
        preserveAspectRatio="none"
      >
        <rect x={0} y={0} width={viewWidth} height={40} fill="#ffffff" />
        {barRects.map((r) => (
          <rect
            key={`${r.x}-${r.w}`}
            x={r.x + quietZone}
            y={2}
            width={r.w}
            height={36}
            fill="#111111"
          />
        ))}
      </svg>
      <div className="text-[10px] font-mono tracking-wider text-slate-700 mt-0.5">
        {encoded.text}
      </div>
    </div>
  );
};

export const PrintLabelsModal: React.FC<PrintLabelsModalProps> = ({
  open,
  businessName,
  currency,
  defaultLowThreshold,
  products,
  categories,
  onClose,
}) => {
  const [preset, setPreset] = useState<LabelPreset>('barcode');
  const [filterMode, setFilterMode] = useState<LabelSelectionFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [showDate, setShowDate] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const activeProducts = useMemo(
    () => products.filter((p) => p.active),
    [products]
  );

  const visibleCandidates = useMemo(() => {
    return activeProducts.filter((p) => {
      if (filterMode === 'alerts') {
        return getStockStatus(p.stock, p.minStock, defaultLowThreshold) !== 'ok';
      }
      if (filterMode === 'category' && categoryFilter) {
        return p.categoryId === categoryFilter;
      }
      return true;
    });
  }, [activeProducts, filterMode, categoryFilter, defaultLowThreshold]);

  useEffect(() => {
    if (!open) return;
    document.body.classList.add('printing-labels');
    setSelectedIds(new Set(activeProducts.slice(0, 24).map((p) => p.id)));
    return () => {
      document.body.classList.remove('printing-labels');
    };
  }, [open, activeProducts]);

  if (!open) return null;

  const selectedProducts = activeProducts.filter((p) => selectedIds.has(p.id));
  const todayText = new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date());

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectFiltered = () => {
    setSelectedIds(new Set(visibleCandidates.slice(0, 60).map((p) => p.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4 print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-labelledby="print-labels-title"
    >
      <div className="print-label-sheet w-full sm:max-w-5xl rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[92vh] overflow-y-auto space-y-5">
        {/* Header */}
        <div className="no-print flex items-start justify-between gap-3">
          <div>
            <h2 id="print-labels-title" className="text-lg font-bold text-slate-900">
              Imprimir etiquetas de precio y código Code-128
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Generá planillas listas para imprimir en hoja A4 o guardá en PDF sin librerías ni servidores externos.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar etiquetas"
            className="h-10 w-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Controls */}
        <div className="no-print rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                Formato de etiqueta
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreset('barcode')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold min-h-[40px] cursor-pointer ${
                    preset === 'barcode'
                      ? 'bg-[#2563eb] text-white border-[#2563eb]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Barcode className="h-4 w-4" />
                  Con código
                </button>
                <button
                  type="button"
                  onClick={() => setPreset('shelf')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold min-h-[40px] cursor-pointer ${
                    preset === 'shelf'
                      ? 'bg-[#2563eb] text-white border-[#2563eb]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Tag className="h-4 w-4" />
                  Góndola
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Filtro rápido
              </label>
              <div className="flex gap-2">
                <select
                  value={filterMode}
                  onChange={(e) => setFilterMode(e.target.value as LabelSelectionFilter)}
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
                >
                  <option value="all">Todos los activos</option>
                  <option value="alerts">Solo alertas de stock</option>
                  <option value="category">Por categoría</option>
                </select>
                {filterMode === 'category' && (
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
                  >
                    <option value="">Elegir...</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div className="flex flex-col justify-between">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none mt-1 sm:mt-6">
                <input
                  type="checkbox"
                  checked={showDate}
                  onChange={(e) => setShowDate(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                Mostrar fecha de vigencia ({todayText})
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={selectFiltered}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 min-h-[38px] cursor-pointer"
              >
                Seleccionar filtrados ({visibleCandidates.length})
              </button>
              <button
                type="button"
                onClick={clearSelection}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 min-h-[38px] cursor-pointer"
              >
                Limpiar selección
              </button>
              <span className="text-xs font-bold text-slate-700 tabular-nums">
                {selectedProducts.length} etiqueta(s) seleccionada(s)
              </span>
            </div>

            <button
              type="button"
              disabled={selectedProducts.length === 0}
              onClick={() => window.print()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[42px] whitespace-nowrap cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              Imprimir / Guardar PDF
            </button>
          </div>

          {visibleCandidates.length > 0 && (
            <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 pt-2 border-t border-slate-200">
              {visibleCandidates.map((p) => {
                const checked = selectedIds.has(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleId(p.id)}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs cursor-pointer ${
                      checked
                        ? 'bg-blue-50 border-[#2563eb] text-slate-900'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="h-3.5 w-3.5 text-[#2563eb] shrink-0" />
                    ) : (
                      <Square className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    )}
                    <span className="truncate flex-1 font-medium">{p.name}</span>
                    <span className="tabular-nums font-bold shrink-0">
                      {formatMoney(p.salePrice, currency)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Printable Sheet Preview */}
        {selectedProducts.length === 0 ? (
          <div className="no-print rounded-xl bg-slate-50 border border-slate-200 p-8 text-center text-sm text-slate-500">
            Seleccioná al menos un producto para previsualizar e imprimir sus etiquetas.
          </div>
        ) : (
          <div
            className={`grid gap-3 print:gap-2 ${
              preset === 'shelf'
                ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3'
            }`}
          >
            {selectedProducts.map((p) => {
              const codeVal = getProductLabelBarcodeValue(p);
              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-slate-300 bg-white p-3.5 flex flex-col justify-between gap-2 break-inside-avoid print:rounded-md print:border-slate-400"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      <span className="truncate">{businessName}</span>
                      {showDate && <span className="tabular-nums shrink-0">{todayText}</span>}
                    </div>
                    <div className="mt-1 text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                      {p.name}
                    </div>
                    {p.categoryName && (
                      <div className="text-[11px] text-slate-500 truncate">{p.categoryName}</div>
                    )}
                  </div>

                  <div className="pt-1 border-t border-slate-100 flex items-baseline justify-between gap-2">
                    <span className="text-[11px] text-slate-500">Por {p.unit}</span>
                    <span className="text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                      {formatMoney(p.salePrice, currency)}
                    </span>
                  </div>

                  {preset === 'barcode' && (
                    <div className="pt-1.5 border-t border-dashed border-slate-200">
                      <Code128Svg value={codeVal} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
