import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  History,
  Info,
  Plus,
  Scale,
  Store,
  Trash2,
} from 'lucide-react';
import {
  canManageOperations,
  MARKET_PRICE_SOURCE_LABELS,
  type Business,
  type CompetitorPriceEntry,
  type MarketCompetitor,
  type MarketPriceSourceType,
  type MemberRole,
  type Product,
} from '../domain/types';
import {
  computeMarketPriceComparison,
  MANUAL_VERIFIED_PRICE_ADAPTER,
  validateCompetitorPriceInput,
  validateMarketCompetitorInput,
} from '../domain/marketPriceComparator';
import { getTodayIsoDate } from '../domain/stage2Validation';
import { formatMoney } from '../domain/validation';
import {
  createMarketCompetitor,
  deleteCompetitorPrice,
  logCompetitorPrice,
} from '../firebase/marketComparatorService';
import { getFriendlyErrorMessage } from '../firebase/errors';

interface MarketPriceComparatorPanelProps {
  business: Business;
  userId: string;
  role: MemberRole;
  products: Product[];
  competitors: MarketCompetitor[];
  priceEntries: CompetitorPriceEntry[];
  isolatedMode?: boolean;
  onIsolatedAddCompetitor?: (competitor: MarketCompetitor) => void;
  onIsolatedLogPrice?: (entry: CompetitorPriceEntry) => void;
  onIsolatedDeletePrice?: (entryId: string) => void;
}

const POSITION_STYLES = {
  below_market: 'bg-blue-50 text-[#2563eb] border-blue-200',
  competitive: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  above_market: 'bg-amber-50 text-amber-800 border-amber-200',
} as const;

const POSITION_LABELS = {
  below_market: 'Por debajo del mercado',
  competitive: 'Competitivo (±5%)',
  above_market: 'Por encima del mercado',
} as const;

export const MarketPriceComparatorPanel: React.FC<MarketPriceComparatorPanelProps> = ({
  business,
  userId,
  role,
  products,
  competitors,
  priceEntries,
  isolatedMode = false,
  onIsolatedAddCompetitor,
  onIsolatedLogPrice,
  onIsolatedDeletePrice,
}) => {
  const allowWrite = canManageOperations(role);
  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);
  const activeCompetitors = useMemo(() => competitors.filter((c) => c.active), [competitors]);

  // Competitor form
  const [compName, setCompName] = useState('');
  const [compZone, setCompZone] = useState('');
  const [compUrl, setCompUrl] = useState('');
  const [compBusy, setCompBusy] = useState(false);

  // Price observation form
  const [selectedCompetitorId, setSelectedCompetitorId] = useState(
    () => activeCompetitors[0]?.id ?? ''
  );
  const [selectedProductId, setSelectedProductId] = useState(
    () => activeProducts[0]?.id ?? ''
  );
  const [observedPrice, setObservedPrice] = useState('');
  const [observedDate, setObservedDate] = useState(() => getTodayIsoDate());
  const [sourceType, setSourceType] = useState<MarketPriceSourceType>('manual');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceLabel, setSourceLabel] = useState('');
  const [priceNotes, setPriceNotes] = useState('');
  const [priceBusy, setPriceBusy] = useState(false);

  const [selectedHistoryProductId, setSelectedHistoryProductId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formOk, setFormOk] = useState<string | null>(null);

  const effectiveCompetitorId =
    activeCompetitors.some((c) => c.id === selectedCompetitorId)
      ? selectedCompetitorId
      : activeCompetitors[0]?.id ?? '';
  const effectiveProductId =
    activeProducts.some((p) => p.id === selectedProductId)
      ? selectedProductId
      : activeProducts[0]?.id ?? '';

  const comparison = useMemo(
    () =>
      computeMarketPriceComparison({
        products,
        competitors,
        priceEntries,
      }),
    [products, competitors, priceEntries]
  );

  const selectedHistoryRow = useMemo(() => {
    if (!comparison.rows.length) return null;
    if (selectedHistoryProductId) {
      return comparison.rows.find((r) => r.productId === selectedHistoryProductId) ?? comparison.rows[0];
    }
    return comparison.rows[0];
  }, [comparison.rows, selectedHistoryProductId]);

  const handleAddCompetitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allowWrite) return;
    setFormError(null);
    setFormOk(null);

    const parsed = validateMarketCompetitorInput({
      name: compName,
      zoneOrChannel: compZone,
      websiteUrl: compUrl,
      active: true,
    });
    if (!parsed.ok) {
      setFormError(parsed.error);
      return;
    }

    setCompBusy(true);
    try {
      if (isolatedMode) {
        const ts = new Date();
        const id = `comp-${Date.now()}`;
        onIsolatedAddCompetitor?.({
          id,
          ...parsed.value,
          createdBy: userId,
          createdAt: ts,
          updatedAt: ts,
        });
        setSelectedCompetitorId(id);
      } else {
        const id = await createMarketCompetitor(business.id, userId, role, parsed.value);
        setSelectedCompetitorId(id);
      }
      setCompName('');
      setCompZone('');
      setCompUrl('');
      setFormOk(`Competidor "${parsed.value.name}" registrado correctamente.`);
    } catch (err) {
      setFormError(getFriendlyErrorMessage(err));
    } finally {
      setCompBusy(false);
    }
  };

  const handleLogCompetitorPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allowWrite) return;
    setFormError(null);
    setFormOk(null);

    const competitor = activeCompetitors.find((c) => c.id === effectiveCompetitorId);
    const product = activeProducts.find((p) => p.id === effectiveProductId);
    if (!competitor || !product) {
      setFormError('Primero registrá un competidor y seleccioná un producto.');
      return;
    }

    const parsed = validateCompetitorPriceInput({
      competitorId: competitor.id,
      competitorName: competitor.name,
      productId: product.id,
      productName: product.name,
      competitorPrice: observedPrice,
      ownPriceSnapshot: product.salePrice,
      observedDate,
      sourceType,
      sourceUrl,
      sourceLabel,
      notes: priceNotes,
    });
    if (!parsed.ok) {
      setFormError(parsed.error);
      return;
    }

    setPriceBusy(true);
    try {
      if (isolatedMode) {
        const ts = new Date();
        onIsolatedLogPrice?.({
          id: `cprice-${Date.now()}`,
          ...parsed.value,
          createdBy: userId,
          createdAt: ts,
          updatedAt: ts,
        });
      } else {
        await logCompetitorPrice(business.id, userId, role, parsed.value);
      }
      setObservedPrice('');
      setSourceUrl('');
      setSourceLabel('');
      setPriceNotes('');
      setSelectedHistoryProductId(product.id);
      setFormOk(`Precio de "${product.name}" en "${competitor.name}" guardado.`);
    } catch (err) {
      setFormError(getFriendlyErrorMessage(err));
    } finally {
      setPriceBusy(false);
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (!allowWrite) return;
    setFormError(null);
    try {
      if (isolatedMode) {
        onIsolatedDeletePrice?.(entryId);
      } else {
        await deleteCompetitorPrice(business.id, entryId);
      }
    } catch (err) {
      setFormError(getFriendlyErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      {/* Honest Architecture & Adapter Notice */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-[#2563eb]" />
            <h2 className="text-base font-bold text-slate-900">
              Comparador de precios del mercado e impacto en margen
            </h2>
          </div>
          <span className="text-xs font-semibold text-slate-500">
            Fuente activa: {MANUAL_VERIFIED_PRICE_ADAPTER.label}
          </span>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-700">
          <Info className="h-4 w-4 text-[#2563eb] shrink-0 mt-0.5" />
          <div>
            Para mantener datos 100% reales y respetar Spark ($0), ENB no realiza scraping ni simula precios de competidores. Compara tus precios y costos reales contra relevamientos manuales, presupuestos y enlaces HTTPS verificados (con arquitectura extensible para futuras APIs oficiales).
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] font-semibold text-slate-500">Competidores activos</div>
            <div className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
              {comparison.totalCompetitorsActive}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] font-semibold text-slate-500">Productos comparados</div>
            <div className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
              {comparison.comparedProductsCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] font-semibold text-slate-500">Por encima del promedio</div>
            <div className="mt-1 text-xl font-extrabold text-amber-700 tabular-nums">
              {comparison.aboveMarketCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] font-semibold text-slate-500">Competitivos / debajo</div>
            <div className="mt-1 text-xl font-extrabold text-emerald-700 tabular-nums">
              {comparison.competitiveCount + comparison.belowMarketCount}
            </div>
          </div>
        </div>
      </div>

      {formError && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
          {formError}
        </div>
      )}
      {formOk && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs text-emerald-800 font-semibold">
          {formOk}
        </div>
      )}

      {/* Forms: Add Competitor + Log Observed Price */}
      {allowWrite && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleAddCompetitor(e)}
            className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center gap-2">
              <Store className="h-4 w-4 text-[#2563eb]" />
              <h3 className="text-sm font-bold text-slate-900">1. Registrar competidor</h3>
            </div>
            <div>
              <label htmlFor="comp-name-input" className="block text-xs font-semibold text-slate-600 mb-1">
                Nombre del comercio / canal
              </label>
              <input
                id="comp-name-input"
                type="text"
                required
                value={compName}
                onChange={(e) => setCompName(e.target.value)}
                placeholder="Ej. Autoservicio Norte / Mayorista Sur"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 min-h-[40px]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="comp-zone-input" className="block text-xs font-semibold text-slate-600 mb-1">
                  Zona / canal (opc.)
                </label>
                <input
                  id="comp-zone-input"
                  type="text"
                  value={compZone}
                  onChange={(e) => setCompZone(e.target.value)}
                  placeholder="Barrio / Tienda online"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 min-h-[40px]"
                />
              </div>
              <div>
                <label htmlFor="comp-url-input" className="block text-xs font-semibold text-slate-600 mb-1">
                  Web HTTPS (opc.)
                </label>
                <input
                  id="comp-url-input"
                  type="url"
                  value={compUrl}
                  onChange={(e) => setCompUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 min-h-[40px]"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={compBusy}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 min-h-[42px] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {compBusy ? 'Guardando...' : 'Agregar competidor'}
            </button>
          </form>

          <form
            onSubmit={(e) => void handleLogCompetitorPrice(e)}
            className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-[#2563eb]" />
              <h3 className="text-sm font-bold text-slate-900">2. Cargar precio observado</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="price-comp-select" className="block text-xs font-semibold text-slate-600 mb-1">
                  Competidor
                </label>
                <select
                  id="price-comp-select"
                  value={effectiveCompetitorId}
                  onChange={(e) => setSelectedCompetitorId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 min-h-[40px]"
                >
                  {activeCompetitors.length === 0 && (
                    <option value="">Primero agregá un competidor</option>
                  )}
                  {activeCompetitors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="price-prod-select" className="block text-xs font-semibold text-slate-600 mb-1">
                  Producto de tu catálogo
                </label>
                <select
                  id="price-prod-select"
                  value={effectiveProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 min-h-[40px]"
                >
                  {activeProducts.length === 0 && <option value="">Sin productos activos</option>}
                  {activeProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatMoney(p.salePrice, business.currency)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="comp-price-val" className="block text-xs font-semibold text-slate-600 mb-1">
                  Precio competencia
                </label>
                <input
                  id="comp-price-val"
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={observedPrice}
                  onChange={(e) => setObservedPrice(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 min-h-[40px]"
                />
              </div>
              <div>
                <label htmlFor="comp-price-date" className="block text-xs font-semibold text-slate-600 mb-1">
                  Fecha relevada
                </label>
                <input
                  id="comp-price-date"
                  type="date"
                  required
                  value={observedDate}
                  onChange={(e) => setObservedDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 min-h-[40px]"
                />
              </div>
              <div>
                <label htmlFor="comp-source-type" className="block text-xs font-semibold text-slate-600 mb-1">
                  Origen del dato
                </label>
                <select
                  id="comp-source-type"
                  value={sourceType}
                  onChange={(e) => setSourceType(e.target.value as MarketPriceSourceType)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 min-h-[40px]"
                >
                  {(Object.keys(MARKET_PRICE_SOURCE_LABELS) as MarketPriceSourceType[]).map((st) => (
                    <option key={st} value={st}>
                      {MARKET_PRICE_SOURCE_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="comp-source-url" className="block text-xs font-semibold text-slate-600 mb-1">
                  {sourceType === 'verified_url' ? 'Enlace HTTPS verificado *' : 'Enlace HTTPS de respaldo (opc.)'}
                </label>
                <input
                  id="comp-source-url"
                  type="url"
                  required={sourceType === 'verified_url'}
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 min-h-[40px]"
                />
              </div>
              <div>
                <label htmlFor="comp-source-label" className="block text-xs font-semibold text-slate-600 mb-1">
                  Nota / folleto / referencia (opc.)
                </label>
                <input
                  id="comp-source-label"
                  type="text"
                  value={sourceLabel}
                  onChange={(e) => setSourceLabel(e.target.value)}
                  placeholder="Ej. Cartel en góndola / Lista Mayo"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 min-h-[40px]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={priceBusy || activeCompetitors.length === 0 || activeProducts.length === 0}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[42px] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {priceBusy ? 'Registrando...' : 'Registrar precio observado'}
            </button>
          </form>
        </div>
      )}

      {/* Comparison Matrix & Margin Impact */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">
            Brecha de precios y simulación de impacto en margen
          </h3>
          <span className="text-xs text-slate-500">
            {comparison.totalObservationsCount} observación(es) registrada(s)
          </span>
        </div>

        {comparison.rows.length === 0 ? (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600">
            Todavía no cargaste precios de competidores. Registrá un competidor y su precio observado para comparar tu margen real contra el mercado.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                  <th className="py-2 pr-3">Producto</th>
                  <th className="py-2 px-2 text-right">Tu precio (margen)</th>
                  <th className="py-2 px-2 text-right">Mín. mercado</th>
                  <th className="py-2 px-2 text-right">Prom. mercado</th>
                  <th className="py-2 px-2 text-right">Brecha vs prom.</th>
                  <th className="py-2 px-2">Posición</th>
                  <th className="py-2 px-2 text-right">Margen si igualás mín.</th>
                  <th className="py-2 pl-2 text-right">Historial</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {comparison.rows.map((row) => (
                  <tr key={row.productId} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-slate-900">{row.productName}</div>
                      <div className="text-[11px] text-slate-500">
                        {row.competitorsCount} competidor(es) · costo{' '}
                        {formatMoney(row.ownCostPrice, business.currency)}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                      <div className="font-bold text-slate-900">
                        {formatMoney(row.ownSalePrice, business.currency)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {row.ownMarginPct !== null ? `${row.ownMarginPct}% margen` : 'Sin costo'}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap font-semibold text-slate-800">
                      {formatMoney(row.marketMinPrice, business.currency)}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap font-semibold text-slate-800">
                      {formatMoney(row.marketAvgPrice, business.currency)}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap font-bold">
                      <span
                        className={
                          row.gapVsMarketAvgPct > 5
                            ? 'text-amber-700'
                            : row.gapVsMarketAvgPct < -5
                              ? 'text-[#2563eb]'
                              : 'text-emerald-700'
                        }
                      >
                        {row.gapVsMarketAvgPct > 0 ? '+' : ''}
                        {row.gapVsMarketAvgPct}%
                      </span>
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          POSITION_STYLES[row.position]
                        }`}
                      >
                        {POSITION_LABELS[row.position]}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                      {row.projectedMarginAtMarketMinPct !== null ? (
                        <span
                          className={`inline-flex items-center gap-1 font-bold ${
                            row.matchingMinBreaksMargin ? 'text-red-600' : 'text-emerald-700'
                          }`}
                        >
                          {row.matchingMinBreaksMargin && <AlertTriangle className="h-3.5 w-3.5" />}
                          {row.projectedMarginAtMarketMinPct}%
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedHistoryProductId(row.productId)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <History className="h-3.5 w-3.5 text-[#2563eb]" />
                        Ver ({row.evolutionHistory.length})
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Evolution History & Logged Observations */}
      {selectedHistoryRow && (
        <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#2563eb]" />
              <h3 className="text-sm font-bold text-slate-900">
                Evolución histórica de mercado: {selectedHistoryRow.productName}
              </h3>
            </div>
            <span className="text-xs text-slate-500">
              {selectedHistoryRow.evolutionHistory.length} registro(s) por fecha
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {[...selectedHistoryRow.evolutionHistory].reverse().map((entry) => (
              <div
                key={entry.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold text-slate-900">
                    {entry.competitorName} ·{' '}
                    <span className="text-slate-500 font-normal">{entry.observedDate}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                    <span>{MARKET_PRICE_SOURCE_LABELS[entry.sourceType]}</span>
                    {entry.sourceLabel && <span>· {entry.sourceLabel}</span>}
                    {entry.sourceUrl && (
                      <a
                        href={entry.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#2563eb] font-semibold hover:underline"
                      >
                        Ver fuente <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right tabular-nums">
                    <div className="font-bold text-slate-900">
                      Comp.: {formatMoney(entry.competitorPrice, business.currency)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Propio ref.: {formatMoney(entry.ownPriceSnapshot, business.currency)}
                    </div>
                  </div>
                  {allowWrite && (
                    <button
                      type="button"
                      aria-label={`Eliminar precio de ${entry.competitorName}`}
                      onClick={() => void handleDeleteEntry(entry.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
