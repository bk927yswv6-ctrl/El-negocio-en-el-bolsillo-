import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  History,
  Info,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  canManageSubscription,
  canViewAuditTrail,
  ROLE_LABELS,
  type AuditAction,
  type AuditLogEntry,
  type BillingCycle,
  type Business,
  type BusinessSubscription,
  type MemberRole,
  type OfficialSubscriptionPlanId,
  type PriceHistoryEntry,
  type SubscriptionPaymentProvider,
} from '../domain/types';
import { formatMoney } from '../domain/validation';
import { getTodayIsoDate } from '../domain/stage2Validation';
import {
  buildSafeSubscriptionChangePayload,
  evaluateSubscriptionUsage,
  getSubscriptionPlanSpec,
  normalizeSubscriptionPlanId,
  PAYMENT_GATEWAY_DIAGNOSTIC,
  SUBSCRIPTION_FEATURE_COMPARISON,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_STATUS_META,
} from '../domain/stage7Plans';
import {
  listAuditLogs,
  listPriceHistory,
  saveBusinessSubscription,
} from '../firebase/stage6Service';
import { getFriendlyErrorMessage } from '../firebase/errors';

interface SubscriptionsAuditViewProps {
  business: Business;
  userId: string;
  role: MemberRole;
  productCount: number;
  memberCount: number;
  subscription: BusinessSubscription | null;
  isolatedMode?: boolean;
  onIsolatedSaveSubscription?: (sub: BusinessSubscription) => void;
}

type SubViewTab = 'plans' | 'audit' | 'prices';

const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  price_change: 'Cambio de precio',
  bulk_price_change: 'Aumento masivo',
  stock_adjustment: 'Ajuste de stock',
  sale_void: 'Anulación de venta',
  cash_open: 'Apertura de caja',
  cash_close_diff: 'Diferencia al cerrar caja',
  cash_manual: 'Movimiento manual caja',
  member_change: 'Cambio en equipo',
  backup_restore: 'Restauración JSON',
  subscription_change: 'Gestión de plan',
  purchase_void: 'Anulación de compra',
  expense_void: 'Anulación de gasto',
  order_converted: 'Pedido cobrado en POS',
  schedule_change: 'Agenda de proveedores',
  shopping_list_convert: 'Conversión lista de compras',
  communication_logged: 'Comunicación / WhatsApp',
  staff_change: 'Gestión de personal',
  staff_schedule_change: 'Cambio de turno',
  attendance_correction: 'Corrección de asistencia',
  staff_request_resolution: 'Resolución de solicitud',
  staff_payment_created: 'Movimiento privado de personal',
  labor_estimation_saved: 'Estimación laboral orientativa',
  fiscal_profile_updated: 'Perfil impositivo actualizado',
  tax_obligation_updated: 'Vencimiento impositivo actualizado',
  market_competitor_saved: 'Competidor de mercado guardado',
  market_price_logged: 'Precio de competencia registrado',
};

const STATUS_TONE_CLASSES: Record<
  'neutral' | 'info' | 'success' | 'warning' | 'danger',
  string
> = {
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
  info: 'bg-blue-50 text-[#2563eb] border-blue-200',
  success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-red-50 text-red-700 border-red-200',
};

function formatDateTime(date: Date | null | undefined): string {
  if (!date) return 'Recién';
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export const SubscriptionsAuditView: React.FC<SubscriptionsAuditViewProps> = ({
  business,
  userId,
  role,
  productCount,
  memberCount,
  subscription,
  isolatedMode = false,
  onIsolatedSaveSubscription,
}) => {
  const [subTab, setSubTab] = useState<SubViewTab>('plans');

  // Plan management form (owner only)
  const [requestedPlanId, setRequestedPlanId] = useState<OfficialSubscriptionPlanId>(
    normalizeSubscriptionPlanId(subscription?.requestedPlanId ?? subscription?.planId)
  );
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(
    subscription?.billingCycle ?? 'free'
  );
  const [paymentProvider, setPaymentProvider] = useState<SubscriptionPaymentProvider>(
    subscription?.paymentProvider ?? 'mercadopago'
  );
  const [requestNotes, setRequestNotes] = useState(subscription?.requestNotes ?? '');
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planMsg, setPlanMsg] = useState<string | null>(null);

  // Audit & Price History state (owner / admin / manager)
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [priceHistory, setPriceHistory] = useState<PriceHistoryEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [auditActionFilter, setAuditActionFilter] = useState<AuditAction | 'all'>('all');

  const isOwner = canManageSubscription(role);
  const allowAudit = canViewAuditTrail(role);

  const usage = evaluateSubscriptionUsage({
    subscription,
    productCount,
    memberCount,
  });

  useEffect(() => {
    setRequestedPlanId(
      normalizeSubscriptionPlanId(subscription?.requestedPlanId ?? subscription?.planId)
    );
    setBillingCycle(subscription?.billingCycle ?? 'free');
    setPaymentProvider(subscription?.paymentProvider ?? 'mercadopago');
    setRequestNotes(subscription?.requestNotes ?? '');
  }, [subscription]);

  const loadAuditAndPrices = async () => {
    if (!allowAudit || isolatedMode) return;
    setLogsError(null);
    setLoadingLogs(true);
    try {
      const [logs, prices] = await Promise.all([
        listAuditLogs(business.id, 80),
        listPriceHistory(business.id, undefined, 60),
      ]);
      setAuditLogs(logs);
      setPriceHistory(prices);
    } catch (err) {
      setLogsError(getFriendlyErrorMessage(err));
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    if ((subTab === 'audit' || subTab === 'prices') && allowAudit) {
      void loadAuditAndPrices();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, business.id, allowAudit]);

  const handleSaveSubscriptionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setPlanError(null);
    setPlanMsg(null);
    setPlanBusy(true);

    const payload = buildSafeSubscriptionChangePayload({
      existingSub: subscription,
      requestedPlanId,
      billingCycle,
      paymentProvider: requestedPlanId === 'free' ? 'none' : paymentProvider,
      notes: requestNotes,
      todayIso: getTodayIsoDate(),
    });

    try {
      if (isolatedMode) {
        onIsolatedSaveSubscription?.({
          id: 'current',
          ...payload,
          updatedBy: userId,
          updatedAt: new Date(),
        });
      } else {
        await saveBusinessSubscription(business.id, userId, role, subscription, payload);
      }

      const targetPlan = getSubscriptionPlanSpec(requestedPlanId);
      setPlanMsg(
        requestedPlanId === 'free'
          ? 'Plan Gratis ($0 / Spark) activo y verificado.'
          : `Solicitud registrada para ${targetPlan.name} en estado "Pendiente de pago". No se efectuó ningún cobro automático ni se habilitó facturación.`
      );
    } catch (err) {
      setPlanError(getFriendlyErrorMessage(err));
    } finally {
      setPlanBusy(false);
    }
  };

  const filteredAuditLogs = auditLogs.filter(
    (log) => auditActionFilter === 'all' || log.action === auditActionFilter
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
          Suscripción, 5 Planes y Auditoría
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Administrá tu plan actual sobre Firebase Spark ($0), compará los 5 niveles comerciales, revisá el diagnóstico real de cobros y auditá acciones críticas.
        </p>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('plans')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] whitespace-nowrap cursor-pointer border ${
            subTab === 'plans'
              ? 'bg-[#2563eb] text-white border-[#2563eb]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <CreditCard className="h-4 w-4" />
          Planes y pagos
        </button>

        <button
          type="button"
          onClick={() => setSubTab('audit')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] whitespace-nowrap cursor-pointer border ${
            subTab === 'audit'
              ? 'bg-[#2563eb] text-white border-[#2563eb]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          Auditoría del comercio
        </button>

        <button
          type="button"
          onClick={() => setSubTab('prices')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] whitespace-nowrap cursor-pointer border ${
            subTab === 'prices'
              ? 'bg-[#2563eb] text-white border-[#2563eb]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <TrendingUp className="h-4 w-4" />
          Historial de precios y costos
        </button>
      </div>

      {/* SUB-TAB 1: 5 PLANS, QUOTAS & REAL GATEWAY DIAGNOSTIC */}
      {subTab === 'plans' && (
        <div className="space-y-6">
          {/* Active Subscription Card */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Suscripción actual · {business.name}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2.5">
                  <h2 className="text-lg font-extrabold text-slate-900">
                    {usage.currentPlan.name} ({usage.currentPlan.monthlyPriceArsLabel})
                  </h2>
                  <span
                    className={`text-xs font-bold border rounded-lg px-2.5 py-1 ${STATUS_TONE_CLASSES[usage.statusMeta.tone]}`}
                  >
                    {usage.statusMeta.label}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">{usage.statusMeta.description}</p>
              </div>

              {subscription?.requestedPlanId && subscription.requestedPlanId !== 'free' && (
                <div className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
                  Solicitud registrada: {getSubscriptionPlanSpec(subscription.requestedPlanId).name}
                  {subscription.paymentProvider && subscription.paymentProvider !== 'none'
                    ? ` · Vía ${subscription.paymentProvider === 'mercadopago' ? 'Mercado Pago' : subscription.paymentProvider === 'naranjax' ? 'Naranja X' : 'Manual'}`
                    : ''}
                </div>
              )}
            </div>

            {usage.requiresAttention && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-950 flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <strong>Atención de suscripción:</strong>{' '}
                  {subscription?.gatewayDiagnostic ||
                    (usage.isExpired
                      ? 'El período promocional o contratado venció.'
                      : usage.expiringSoon
                        ? `Quedan ${usage.daysUntilExpiration} día(s) hasta el vencimiento.`
                        : usage.statusMeta.description)}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-slate-700">Productos activos</span>
                  <span className="tabular-nums text-slate-900">
                    {productCount} / {usage.currentPlan.maxProducts} ({usage.productUsagePct}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      usage.nearProductLimit ? 'bg-amber-500' : 'bg-[#2563eb]'
                    }`}
                    style={{ width: `${Math.min(100, usage.productUsagePct)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-slate-700">Integrantes autorizados</span>
                  <span className="tabular-nums text-slate-900">
                    {memberCount} / {usage.currentPlan.maxMembers} ({usage.memberUsagePct}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      usage.nearMemberLimit ? 'bg-amber-500' : 'bg-emerald-600'
                    }`}
                    style={{ width: `${Math.min(100, usage.memberUsagePct)}%` }}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* All 5 Plans Grid */}
          <section aria-label="Catálogo de 5 planes">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {SUBSCRIPTION_PLANS.map((plan) => {
                const isCurrent = usage.currentPlan.id === plan.id;
                const isRecommended = Boolean(plan.recommended);
                return (
                  <article
                    key={plan.id}
                    className={`rounded-2xl bg-white p-5 flex flex-col justify-between space-y-4 transition ${
                      isRecommended
                        ? 'border-2 border-[#2563eb] shadow-md ring-2 ring-blue-100'
                        : isCurrent
                          ? 'border-2 border-emerald-500 shadow-xs'
                          : 'border border-slate-200'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-base font-extrabold text-slate-900">{plan.name}</h3>
                          <div className="text-[11px] font-semibold text-slate-500 mt-0.5">
                            {plan.maxBranchesLabel} · Hasta {plan.maxMembers} roles
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {isRecommended && (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-[#2563eb] px-2.5 py-1 text-[11px] font-bold text-white">
                              <Sparkles className="h-3 w-3" />
                              {plan.badge || 'Recomendado'}
                            </span>
                          )}
                          {isCurrent && (
                            <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                              Plan activo
                            </span>
                          )}
                        </div>
                      </div>

                      <p className="text-xs text-slate-600">{plan.tagline}</p>

                      <div>
                        <div className="text-xl font-extrabold text-slate-900 tabular-nums">
                          {plan.monthlyPriceArsLabel}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {plan.annualPriceArsLabel}
                        </div>
                      </div>

                      <ul className="space-y-1.5 text-xs text-slate-700">
                        {plan.highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="pt-3 border-t border-slate-100 space-y-2.5">
                      <p className="text-[11px] text-slate-500 leading-relaxed">{plan.honestNote}</p>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => {
                            setRequestedPlanId(plan.id);
                            setBillingCycle(plan.id === 'free' ? 'free' : 'monthly');
                          }}
                          className={`w-full rounded-xl px-3.5 py-2 text-xs font-bold min-h-[38px] cursor-pointer transition ${
                            requestedPlanId === plan.id
                              ? 'bg-[#2563eb] text-white'
                              : 'border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                          }`}
                        >
                          {requestedPlanId === plan.id
                            ? 'Seleccionado abajo'
                            : `Elegir ${plan.name}`}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* 5-Plan Comparison Table */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-3">
            <h2 className="text-base font-bold text-slate-900">Cuadro comparativo de planes</h2>
            <div className="overflow-x-auto" data-gesture-ignore="true">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-y border-slate-200 text-slate-600 uppercase">
                  <tr>
                    <th className="py-2.5 px-3 font-bold">Capacidad / Función</th>
                    <th className="py-2.5 px-3 font-bold">Gratis</th>
                    <th className="py-2.5 px-3 font-bold">Premium</th>
                    <th className="py-2.5 px-3 font-bold text-[#2563eb]">Profesional ★</th>
                    <th className="py-2.5 px-3 font-bold">Business</th>
                    <th className="py-2.5 px-3 font-bold">Corporativo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {SUBSCRIPTION_FEATURE_COMPARISON.map((row) => (
                    <tr key={row.feature}>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{row.feature}</td>
                      <td className="py-2.5 px-3 text-slate-600">{row.values.free}</td>
                      <td className="py-2.5 px-3 text-slate-600">{row.values.premium}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 bg-blue-50/40">
                        {row.values.professional}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{row.values.business}</td>
                      <td className="py-2.5 px-3 text-slate-600">{row.values.corporate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Real Payment Gateway Diagnostic */}
          <section className="rounded-2xl bg-[#1E3A8A] text-white p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="h-5 w-5 text-[#38BDF8] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-base font-bold">
                  Diagnóstico técnico real de cobros y pasarelas (Mercado Pago / Naranja X)
                </h2>
                <p className="text-xs text-blue-100 leading-relaxed">
                  {PAYMENT_GATEWAY_DIAGNOSTIC.previousFailureCause}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-white/10 border border-white/15 p-3.5 text-xs text-blue-50 space-y-1.5">
              <div className="font-bold text-[#38BDF8] flex items-center gap-1.5">
                <Info className="h-4 w-4" />
                Límite actual de infraestructura (Firebase Spark $0)
              </div>
              <p>{PAYMENT_GATEWAY_DIAGNOSTIC.sparkLimitation}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {PAYMENT_GATEWAY_DIAGNOSTIC.supportedProviders.map((prov) => (
                <div
                  key={prov.provider}
                  className="rounded-xl bg-white/10 border border-white/15 p-3.5 space-y-1.5 text-xs"
                >
                  <div className="font-bold text-white">{prov.label}</div>
                  <div className="text-[#38BDF8] font-semibold">{prov.currentStatus}</div>
                  <div className="text-slate-300 leading-relaxed">
                    {prov.requirementForLiveCheckout}
                  </div>
                </div>
              ))}
            </div>

            <ul className="text-xs text-slate-300 space-y-1 list-disc pl-4">
              {PAYMENT_GATEWAY_DIAGNOSTIC.securityProtections.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </section>

          {/* Owner Plan Selection / Payment Request Form */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Registrar solicitud de plan o confirmar Plan Gratis
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Los planes pagos quedan registrados en estado <strong>Pendiente de pago</strong> hasta que exista acreditación real verificada.
              </p>
            </div>

            {!isOwner ? (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900">
                Solo el usuario con rol <strong>Dueño</strong> puede registrar solicitudes o actualizar el estado del plan del comercio.
              </div>
            ) : (
              <form onSubmit={handleSaveSubscriptionRequest} className="space-y-4 max-w-2xl">
                {planError && (
                  <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
                    {planError}
                  </div>
                )}
                {planMsg && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800">
                    {planMsg}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label
                      htmlFor="sub-plan-select"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Plan deseado
                    </label>
                    <select
                      id="sub-plan-select"
                      value={requestedPlanId}
                      onChange={(e) => {
                        const next = e.target.value as OfficialSubscriptionPlanId;
                        setRequestedPlanId(next);
                        if (next === 'free') setBillingCycle('free');
                        else if (billingCycle === 'free') setBillingCycle('monthly');
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
                    >
                      {SUBSCRIPTION_PLANS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.monthlyPriceArsLabel})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="sub-cycle-select"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Modalidad
                    </label>
                    <select
                      id="sub-cycle-select"
                      value={billingCycle}
                      disabled={requestedPlanId === 'free'}
                      onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm min-h-[44px] disabled:bg-slate-50"
                    >
                      <option value="free">Gratuito (Spark)</option>
                      <option value="monthly">Mensual</option>
                      <option value="annual">Anual (2 meses bonif.)</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="sub-provider-select"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Medio preferido
                    </label>
                    <select
                      id="sub-provider-select"
                      value={requestedPlanId === 'free' ? 'none' : paymentProvider}
                      disabled={requestedPlanId === 'free'}
                      onChange={(e) =>
                        setPaymentProvider(e.target.value as SubscriptionPaymentProvider)
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm min-h-[44px] disabled:bg-slate-50"
                    >
                      {requestedPlanId === 'free' && <option value="none">Sin pasarela ($0)</option>}
                      <option value="mercadopago">Mercado Pago (pendiente webhook)</option>
                      <option value="naranjax">Naranja X (pendiente webhook)</option>
                      <option value="manual">Transferencia / Manual</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="sub-notes-input"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Comentario / contacto de coordinación
                  </label>
                  <input
                    id="sub-notes-input"
                    type="text"
                    maxLength={300}
                    value={requestNotes}
                    onChange={(e) => setRequestNotes(e.target.value)}
                    placeholder="Ej: Solicitamos activar Profesional con pago mensual vía Mercado Pago"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={planBusy}
                  className="rounded-xl bg-[#2563eb] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
                >
                  {planBusy
                    ? 'Guardando...'
                    : requestedPlanId === 'free'
                      ? 'Confirmar Plan Gratis ($0)'
                      : 'Registrar solicitud (Pendiente de pago)'}
                </button>
              </form>
            )}
          </section>
        </div>
      )}

      {/* SUB-TAB 2: AUDIT LOGS */}
      {subTab === 'audit' && (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Auditoría inmutable de acciones críticas
              </h2>
              <p className="text-xs text-slate-500">
                Cambios de precio, ajustes de stock, anulaciones, diferencias de caja, equipo, comunicaciones y respaldos.
              </p>
            </div>
            {allowAudit && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={auditActionFilter}
                  onChange={(e) => setAuditActionFilter(e.target.value as AuditAction | 'all')}
                  aria-label="Filtrar eventos de auditoría"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
                >
                  <option value="all">Todos los eventos</option>
                  {(Object.keys(AUDIT_ACTION_LABELS) as AuditAction[]).map((a) => (
                    <option key={a} value={a}>
                      {AUDIT_ACTION_LABELS[a]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={loadingLogs || isolatedMode}
                  onClick={() => void loadAuditAndPrices()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
                  Actualizar
                </button>
              </div>
            )}
          </div>

          {!allowAudit ? (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900">
              Por seguridad del comercio, el registro completo de auditoría solo puede ser consultado por Dueño, Administrador o Encargado.
            </div>
          ) : logsError ? (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
              {logsError}
            </div>
          ) : loadingLogs ? (
            <p className="py-8 text-center text-sm text-slate-500">Cargando auditoría...</p>
          ) : filteredAuditLogs.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              Aún no hay eventos registrados con este filtro.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredAuditLogs.map((log) => (
                <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#2563eb]">
                      {AUDIT_ACTION_LABELS[log.action] || log.action} · {ROLE_LABELS[log.actorRole]}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5">{log.summary}</div>
                    {log.details && <div className="text-xs text-slate-500 mt-0.5">{log.details}</div>}
                  </div>
                  <div className="text-left sm:text-right text-[11px] text-slate-500 shrink-0 tabular-nums">
                    <div>{formatDateTime(log.createdAt)}</div>
                    <div className="font-mono text-slate-400">UID: {log.actorId.slice(0, 10)}…</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SUB-TAB 3: PRICE & COST HISTORY */}
      {subTab === 'prices' && (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Historial de cambios de precios y costos
              </h2>
              <p className="text-xs text-slate-500">
                Trazabilidad de actualizaciones manuales, aumentos masivos y compras recibidas.
              </p>
            </div>
            {allowAudit && (
              <button
                type="button"
                disabled={loadingLogs || isolatedMode}
                onClick={() => void loadAuditAndPrices()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] cursor-pointer"
              >
                <History className="h-3.5 w-3.5" />
                Recargar historial
              </button>
            )}
          </div>

          {!allowAudit ? (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900">
              El historial detallado de costos y precios está reservado para Dueño, Administrador o Encargado.
            </div>
          ) : loadingLogs ? (
            <p className="py-8 text-center text-sm text-slate-500">Cargando historial de precios...</p>
          ) : priceHistory.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              Todavía no se registraron modificaciones de precio o costo desde la activación de auditoría.
            </p>
          ) : (
            <div className="overflow-x-auto" data-gesture-ignore="true">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 border-y border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="py-3 px-3 font-semibold">Producto</th>
                    <th className="py-3 px-3 font-semibold">Origen</th>
                    <th className="py-3 px-3 font-semibold text-right">Costo Ant. → Nuevo</th>
                    <th className="py-3 px-3 font-semibold text-right">Venta Ant. → Nueva</th>
                    <th className="py-3 px-3 font-semibold text-right">Fecha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {priceHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">{h.productName}</div>
                        {h.reason && <div className="text-[11px] text-slate-500">{h.reason}</div>}
                      </td>
                      <td className="py-3 px-3 text-slate-600 capitalize">{h.source}</td>
                      <td className="py-3 px-3 text-right text-slate-700">
                        {formatMoney(h.previousCost, business.currency)} →{' '}
                        <strong>{formatMoney(h.newCost, business.currency)}</strong>
                      </td>
                      <td className="py-3 px-3 text-right text-slate-900">
                        {formatMoney(h.previousPrice, business.currency)} →{' '}
                        <strong className="text-[#2563eb]">{formatMoney(h.newPrice, business.currency)}</strong>
                      </td>
                      <td className="py-3 px-3 text-right text-slate-500 text-xs">
                        {formatDateTime(h.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
