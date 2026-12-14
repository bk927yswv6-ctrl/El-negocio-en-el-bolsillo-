import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  Info,
  MessageCircle,
  Minus,
  Package,
  TrendingUp,
} from 'lucide-react';
import {
  canManageCatalog,
  canManageOperations,
  type Business,
  type Client,
  type MemberRole,
  type Product,
  type Sale,
  type SaleItem,
  type ShoppingListItem,
  type Supplier,
  type SupplierSchedule,
  type SupplyConsumptionProfile,
} from '../domain/types';
import {
  computeDemandPredictions,
  type SmartCommercialActionDraft,
} from '../domain/commercialPredictions';
import { validateShoppingListItemInput } from '../domain/stage65Purchasing';
import { formatMoney, formatQuantity, validateProductInput } from '../domain/validation';
import type { CopilotCommunicationDraft } from '../domain/stage6Copilot';
import { createShoppingListItem } from '../firebase/stage65Service';
import { updateProduct } from '../firebase/productService';
import { getFriendlyErrorMessage } from '../firebase/errors';

interface CommercialPredictionsPanelProps {
  business: Business;
  userId: string;
  role: MemberRole;
  products: Product[];
  sales: Sale[];
  salesWithItems: Array<{ sale: Sale; items: SaleItem[] }>;
  suppliers: Supplier[];
  schedules: SupplierSchedule[];
  supplyProfiles: SupplyConsumptionProfile[];
  shoppingList: ShoppingListItem[];
  clients: Client[];
  isolatedMode?: boolean;
  onIsolatedAddShoppingItem?: (item: ShoppingListItem) => void;
  onIsolatedUpdateProductPrice?: (productId: string, newSalePrice: number) => void;
  onOpenCommunicationDraft?: (draft: CopilotCommunicationDraft) => void;
}

const CONFIDENCE_STYLES = {
  sufficient: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  limited: 'bg-amber-50 text-amber-800 border-amber-200',
  insufficient: 'bg-slate-100 text-slate-700 border-slate-200',
} as const;

const CONFIDENCE_LABELS = {
  sufficient: 'Confianza estadística adecuada',
  limited: 'Confianza parcial (requiere ítems)',
  insufficient: 'Datos insuficientes (referencia)',
} as const;

export const CommercialPredictionsPanel: React.FC<CommercialPredictionsPanelProps> = ({
  business,
  userId,
  role,
  products,
  sales,
  salesWithItems,
  suppliers,
  schedules,
  supplyProfiles,
  shoppingList,
  clients,
  isolatedMode = false,
  onIsolatedAddShoppingItem,
  onIsolatedUpdateProductPrice,
  onOpenCommunicationDraft,
}) => {
  const [confirmActionId, setConfirmActionId] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [completedActions, setCompletedActions] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const allowPurchasing = canManageOperations(role);
  const allowCatalogEdit = canManageCatalog(role);

  const summary = useMemo(
    () =>
      computeDemandPredictions({
        businessName: business.name,
        currency: business.currency === 'USD' || business.currency === 'UYU' || business.currency === 'CLP'
          ? business.currency
          : 'ARS',
        products,
        sales,
        salesWithItems,
        schedules,
        supplyProfiles,
        shoppingList,
        suppliers,
        clients,
        lowStockThreshold: business.lowStockThreshold,
      }),
    [
      business.name,
      business.currency,
      business.lowStockThreshold,
      products,
      sales,
      salesWithItems,
      schedules,
      supplyProfiles,
      shoppingList,
      suppliers,
      clients,
    ]
  );

  const executeSmartAction = async (action: SmartCommercialActionDraft) => {
    setActionError(null);

    if (action.kind === 'promo_communication_draft' && action.communicationDraft) {
      if (onOpenCommunicationDraft) {
        onOpenCommunicationDraft(action.communicationDraft);
        setCompletedActions((prev) => ({
          ...prev,
          [action.id]: 'Borrador abierto en Comunicaciones para edición y envío manual.',
        }));
      }
      setConfirmActionId(null);
      return;
    }

    if (action.kind === 'create_shopping_item' && action.shoppingItemDraft) {
      if (!allowPurchasing) {
        setActionError('Solo Dueño, Admin o Encargado pueden agregar ítems a la Lista de Compras.');
        return;
      }
      const parsed = validateShoppingListItemInput(action.shoppingItemDraft);
      if (!parsed.ok) {
        setActionError(parsed.error);
        return;
      }
      setBusyActionId(action.id);
      try {
        if (isolatedMode) {
          onIsolatedAddShoppingItem?.({
            id: `sl-pred-${Date.now()}`,
            ...parsed.value,
            status: 'pending',
            createdBy: userId,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        } else {
          await createShoppingListItem(business.id, userId, parsed.value);
        }
        setCompletedActions((prev) => ({
          ...prev,
          [action.id]: 'Agregado a Lista de Compras (no modifica caja hasta confirmar compra).',
        }));
        setConfirmActionId(null);
      } catch (err) {
        setActionError(getFriendlyErrorMessage(err));
      } finally {
        setBusyActionId(null);
      }
      return;
    }

    if (action.kind === 'margin_price_review' && action.priceReviewDraft) {
      if (!allowCatalogEdit) {
        setActionError('Solo Dueño, Admin o Encargado pueden modificar precios del catálogo.');
        return;
      }
      const draft = action.priceReviewDraft;
      const targetProduct = products.find((p) => p.id === draft.productId);
      if (!targetProduct) {
        setActionError('No se encontró el producto en el catálogo.');
        return;
      }
      const validated = validateProductInput({
        name: targetProduct.name,
        sku: targetProduct.sku ?? '',
        barcode: targetProduct.barcode ?? '',
        categoryId: targetProduct.categoryId ?? '',
        categoryName: targetProduct.categoryName ?? '',
        unit: targetProduct.unit,
        costPrice: targetProduct.costPrice,
        salePrice: draft.suggestedSalePrice,
        stock: targetProduct.stock,
        minStock: targetProduct.minStock,
        expirationDate: targetProduct.expirationDate ?? '',
        active: targetProduct.active,
      });
      if (!validated.ok) {
        setActionError(validated.error);
        return;
      }

      setBusyActionId(action.id);
      try {
        if (isolatedMode) {
          onIsolatedUpdateProductPrice?.(targetProduct.id, draft.suggestedSalePrice);
        } else {
          await updateProduct(business.id, targetProduct.id, validated.value, {
            userId,
            actorRole: role,
            previousProduct: targetProduct,
            reason: 'Ajuste de precio confirmado desde Predicción y Acciones Inteligentes',
          });
        }
        setCompletedActions((prev) => ({
          ...prev,
          [action.id]: `Precio actualizado a ${formatMoney(draft.suggestedSalePrice, business.currency)} y registrado en auditoría.`,
        }));
        setConfirmActionId(null);
      } catch (err) {
        setActionError(getFriendlyErrorMessage(err));
      } finally {
        setBusyActionId(null);
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Confidence & Honest Methodology Banner */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-[#2563eb]" />
            <h2 className="text-base font-bold text-slate-900">
              Predicción de demanda y reposición inteligente
            </h2>
          </div>
          <span
            className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-semibold ${
              CONFIDENCE_STYLES[summary.overallConfidence]
            }`}
          >
            {CONFIDENCE_LABELS[summary.overallConfidence]}
          </span>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-700">
          <Info className="h-4 w-4 text-[#2563eb] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div>{summary.dataSufficiencyMessage}</div>
            <div className="text-slate-500">
              Separación transparente: las unidades de los últimos 28 días y facturación por día son{' '}
              <span className="font-semibold text-slate-700">datos reales observados</span>; la proyección de días de stock y fecha de pedido es{' '}
              <span className="font-semibold text-slate-700">orientativa</span> y considera pedidos en tránsito.
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] font-semibold text-slate-500">Reposición urgente (&le; 7d)</div>
            <div className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
              {summary.urgentRestockCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] font-semibold text-slate-500">Margen bajo (&lt; 18%)</div>
            <div className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
              {summary.lowMarginCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] font-semibold text-slate-500">Baja rotación con stock</div>
            <div className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
              {summary.slowMovingCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] font-semibold text-slate-500">Acciones sugeridas</div>
            <div className="mt-1 text-xl font-extrabold text-[#2563eb] tabular-nums">
              {summary.smartActions.length}
            </div>
          </div>
        </div>
      </div>

      {/* Confirmable Smart Actions */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Acciones inteligentes con confirmación del usuario
            </h3>
            <p className="text-xs text-slate-500">
              Ninguna acción modifica precios, compras ni mensajes automáticamente sin tu confirmación explícita.
            </p>
          </div>
        </div>

        {actionError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            {actionError}
          </div>
        )}

        {summary.smartActions.length === 0 ? (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600">
            No se detectaron alertas urgentes de reposición, márgenes comprimidos ni sobrestock lento con los datos actuales.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {summary.smartActions.map((action) => {
              const completedMsg = completedActions[action.id];
              const isConfirming = confirmActionId === action.id;
              const isBusy = busyActionId === action.id;
              return (
                <div
                  key={action.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                        {action.kind === 'create_shopping_item' && (
                          <ClipboardList className="h-4 w-4 text-[#2563eb] shrink-0" />
                        )}
                        {action.kind === 'margin_price_review' && (
                          <DollarSign className="h-4 w-4 text-amber-600 shrink-0" />
                        )}
                        {action.kind === 'promo_communication_draft' && (
                          <MessageCircle className="h-4 w-4 text-emerald-700 shrink-0" />
                        )}
                        <span>{action.title}</span>
                      </div>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold whitespace-nowrap shrink-0 ${
                          action.priority === 'high'
                            ? 'bg-red-100 text-red-700'
                            : action.priority === 'medium'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-blue-100 text-[#2563eb]'
                        }`}
                      >
                        {action.priority === 'high'
                          ? 'Prioridad alta'
                          : action.priority === 'medium'
                            ? 'Prioridad media'
                            : 'Oportunidad'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700">{action.description}</p>
                    <div className="text-[11px] font-semibold text-slate-500">
                      Base: {action.evidenceSummary}
                    </div>
                  </div>

                  {completedMsg ? (
                    <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 flex items-center gap-2 text-xs text-emerald-800 font-semibold">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{completedMsg}</span>
                    </div>
                  ) : isConfirming ? (
                    <div className="rounded-lg bg-white border border-blue-200 p-2.5 space-y-2">
                      <div className="text-[11px] font-semibold text-slate-800">
                        {action.kind === 'margin_price_review' && action.priceReviewDraft
                          ? `Confirmar nuevo precio de venta: ${formatMoney(
                              action.priceReviewDraft.currentSalePrice,
                              business.currency
                            )} → ${formatMoney(
                              action.priceReviewDraft.suggestedSalePrice,
                              business.currency
                            )}`
                          : '¿Confirmás ejecutar esta acción ahora?'}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void executeSmartAction(action)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[36px] cursor-pointer"
                        >
                          {isBusy ? 'Guardando...' : 'Confirmar'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmActionId(null)}
                          className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[36px] cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (action.kind === 'promo_communication_draft') {
                          void executeSmartAction(action);
                        } else {
                          setConfirmActionId(action.id);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[40px] cursor-pointer"
                    >
                      <span>{action.requiresConfirmationLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5 text-[#2563eb]" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Weekday Observed Demand Index */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Patrón semanal observado (últimos 28 días)
            </h3>
            <p className="text-xs text-slate-500">
              Ayuda a programar reposiciones antes de los días fuertes y promociones en los más tranquilos.
            </p>
          </div>
          {summary.strongestWeekday && (
            <div className="text-xs font-semibold text-slate-700">
              Pico: <span className="text-[#2563eb]">{summary.strongestWeekday.weekdayLabel}</span>
              {summary.quietestWeekday
                ? ` · Menor demanda: ${summary.quietestWeekday.weekdayLabel}`
                : ''}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {summary.weekdayPatterns.map((day) => {
            const pct = Math.min(100, Math.round(day.relativeDemandIndex * 55));
            return (
              <div
                key={day.weekdayIndex}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5"
              >
                <div className="text-xs font-bold text-slate-900">{day.weekdayLabel}</div>
                <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#2563eb]"
                    style={{ width: `${day.observedSalesCount > 0 ? Math.max(12, pct) : 0}%` }}
                  />
                </div>
                <div className="text-xs font-extrabold text-slate-900 tabular-nums">
                  {day.observedSalesCount > 0
                    ? formatMoney(day.avgDailyRevenue, business.currency)
                    : 'Sin datos'}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {day.observedSalesCount} ops · {day.observedDaysCount} jor.
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Product-level Demand & Stockout Table */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-[#2563eb]" />
            <h3 className="text-base font-bold text-slate-900">
              Proyección de consumo y fecha estimada de reposición
            </h3>
          </div>
          <span className="text-xs text-slate-500">
            {summary.productPredictions.length} producto(s) activo(s)
          </span>
        </div>

        {summary.productPredictions.length === 0 ? (
          <p className="text-xs text-slate-500">No hay productos activos cargados en el catálogo.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                  <th className="py-2 pr-3">Producto</th>
                  <th className="py-2 px-2 text-right">Stock + Tránsito</th>
                  <th className="py-2 px-2 text-right">Real 14d / Prev. 14d</th>
                  <th className="py-2 px-2 text-right">Demanda est./día</th>
                  <th className="py-2 px-2 text-right">Cobertura est.</th>
                  <th className="py-2 px-2">Tendencia</th>
                  <th className="py-2 pl-2 text-right">Pedir antes de</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.productPredictions.slice(0, 20).map((row) => {
                  const isUrgent =
                    (row.projectedDaysOfStock !== null && row.projectedDaysOfStock <= 7) ||
                    row.currentStock <= row.minStock;
                  return (
                    <tr key={row.productId} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-900">{row.productName}</div>
                        <div className="text-[11px] text-slate-500">{row.confidenceNote}</div>
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                        <span className={isUrgent ? 'font-bold text-red-600' : 'font-semibold text-slate-800'}>
                          {formatQuantity(row.currentStock)} {row.unit}
                        </span>
                        {row.inTransitQty > 0 && (
                          <div className="text-[11px] text-[#2563eb]">
                            +{formatQuantity(row.inTransitQty)} en camino
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap text-slate-700">
                        {row.velocitySource === 'sales_items'
                          ? `${formatQuantity(row.observedUnitsRecent14d)} / ${formatQuantity(row.observedUnitsPrev14d)} u.`
                          : row.velocitySource === 'supply_profile'
                            ? 'Perfil manual'
                            : 'Sin ítems'}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap font-semibold text-slate-900">
                        {row.dailyDemandEstimate !== null
                          ? `${formatQuantity(row.dailyDemandEstimate)} ${row.unit}/d`
                          : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                        {row.projectedDaysOfStock !== null ? (
                          <span
                            className={`inline-flex items-center gap-1 font-bold ${
                              row.projectedDaysOfStock <= 5
                                ? 'text-red-600'
                                : row.projectedDaysOfStock <= 12
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {row.projectedDaysOfStock <= 5 && <AlertTriangle className="h-3.5 w-3.5" />}
                            {row.projectedDaysOfStock} días
                          </span>
                        ) : (
                          <span className="text-slate-400">Sin consumo</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        {row.trendDirection === 'accelerating' && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <ArrowUpRight className="h-3.5 w-3.5" /> En alza
                          </span>
                        )}
                        {row.trendDirection === 'slowing' && (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                            <ArrowDownRight className="h-3.5 w-3.5" /> En baja
                          </span>
                        )}
                        {row.trendDirection === 'stable' && (
                          <span className="inline-flex items-center gap-1 text-slate-700 font-semibold">
                            <Minus className="h-3.5 w-3.5" /> Estable
                          </span>
                        )}
                        {row.trendDirection === 'no_data' && (
                          <span className="text-slate-400">Sin historial</span>
                        )}
                      </td>
                      <td className="py-2.5 pl-2 text-right tabular-nums whitespace-nowrap font-semibold text-slate-800">
                        {row.recommendedReorderDateIso ?? '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
