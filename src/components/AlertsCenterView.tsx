import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCheck,
  EyeOff,
  Info,
  MessageCircle,
  RotateCcw,
} from 'lucide-react';
import type { AlertCategory, AlertStatus, Business } from '../domain/types';
import {
  ALERT_CATEGORY_LABELS,
  type MergedBusinessAlert,
} from '../domain/stage6Alerts';
import { saveAlertStatus } from '../firebase/stage6Service';
import { getFriendlyErrorMessage } from '../firebase/errors';
import type { AppTab } from './AppShell';
import { LuxyAvatar } from './LuxyAvatar';

interface AlertsCenterViewProps {
  business: Business;
  alerts: MergedBusinessAlert[];
  onNavigateTab: (tab: AppTab) => void;
}

function getTargetTabForCategory(category: AlertCategory): { tab: AppTab; label: string } {
  switch (category) {
    case 'stock':
    case 'expiration':
    case 'margin':
      return { tab: 'products', label: 'Ir a Productos' };
    case 'restock':
    case 'payable':
    case 'cash_diff':
      return { tab: 'cash', label: 'Ir a Caja y Finanzas' };
    case 'receivable':
      return { tab: 'more', label: 'Ir a Clientes' };
    case 'order':
      return { tab: 'sales', label: 'Ir a Pedidos' };
    case 'sales_shift':
      return { tab: 'reports', label: 'Ver Reportes' };
    case 'subscription':
      return { tab: 'plans', label: 'Ver Planes' };
    case 'staff':
      return { tab: 'staff', label: 'Ir a Personal' };
  }
}

export const AlertsCenterView: React.FC<AlertsCenterViewProps> = ({
  business,
  alerts,
  onNavigateTab,
}) => {
  const [statusFilter, setStatusFilter] = useState<AlertStatus | 'all'>('unread');
  const [categoryFilter, setCategoryFilter] = useState<AlertCategory | 'all'>('all');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const counts = useMemo(() => {
    let unread = 0;
    let critical = 0;
    let read = 0;
    let dismissed = 0;
    for (const a of alerts) {
      if (a.status === 'unread') {
        unread += 1;
        if (a.severity === 'critical') critical += 1;
      } else if (a.status === 'read') {
        read += 1;
      } else {
        dismissed += 1;
      }
    }
    return { unread, critical, read, dismissed, total: alerts.length };
  }, [alerts]);

  const filtered = useMemo(() => {
    return alerts.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      return true;
    });
  }, [alerts, statusFilter, categoryFilter]);

  const handleSetStatus = async (alert: MergedBusinessAlert, nextStatus: AlertStatus) => {
    setErrorMsg(null);
    setBusyKey(alert.dedupKey);
    try {
      await saveAlertStatus(
        business.id,
        {
          dedupKey: alert.dedupKey,
          category: alert.category,
          severity: alert.severity,
          title: alert.title,
          message: alert.message,
          entityType: alert.entityType,
          entityId: alert.entityId,
        },
        nextStatus,
        alert.persistedId
      );
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
            Centro de Alertas Inteligentes
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Monitoreo automático de stock, vencimientos, cobros, pagos pendientes, arqueos y márgenes en {business.name}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateTab('communications')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <MessageCircle className="h-4 w-4 text-emerald-600" />
            Ir a Comunicaciones
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('copilot')}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <LuxyAvatar size="xs" />
            Preguntar a Luxy
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Pendientes sin leer
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
            {counts.unread}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Críticas activas
          </div>
          <div
            className={`mt-2 text-2xl font-extrabold tabular-nums ${
              counts.critical > 0 ? 'text-red-600' : 'text-slate-900'
            }`}
          >
            {counts.critical}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Leídas en seguimiento
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
            {counts.read}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Descartadas (historial)
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-500 tabular-nums">
            {counts.dismissed}
          </div>
        </div>
      </section>

      {errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Filters */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['unread', `Pendientes (${counts.unread})`],
              ['read', `Leídas (${counts.read})`],
              ['dismissed', `Descartadas (${counts.dismissed})`],
              ['all', `Todas (${counts.total})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatusFilter(id)}
              className={`rounded-xl px-3 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap cursor-pointer border ${
                statusFilter === id
                  ? 'bg-[#2563eb] text-white border-[#2563eb]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as AlertCategory | 'all')}
          aria-label="Filtrar alertas por categoría"
          className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold min-h-[40px]"
        >
          <option value="all">Todas las categorías</option>
          {(Object.keys(ALERT_CATEGORY_LABELS) as AlertCategory[]).map((cat) => (
            <option key={cat} value={cat}>
              {ALERT_CATEGORY_LABELS[cat]}
            </option>
          ))}
        </select>
      </section>

      {/* Alert List */}
      <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Bell className="h-8 w-8 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-800">
              No hay alertas en esta vista
            </p>
            <p className="text-xs text-slate-500">
              Cuando aparezcan quiebres de stock, vencimientos, diferencias de caja o deudas relevantes, se mostrarán aquí.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((alert) => {
              const target = getTargetTabForCategory(alert.category);
              const isBusy = busyKey === alert.dedupKey;
              return (
                <div
                  key={alert.dedupKey}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                        alert.severity === 'critical'
                          ? 'bg-red-50 text-red-600'
                          : alert.severity === 'warning'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-blue-50 text-[#2563eb]'
                      }`}
                    >
                      {alert.severity === 'critical' ? (
                        <AlertCircle className="h-5 w-5" />
                      ) : alert.severity === 'warning' ? (
                        <AlertTriangle className="h-5 w-5" />
                      ) : (
                        <Info className="h-5 w-5" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-500">
                          {ALERT_CATEGORY_LABELS[alert.category]}
                        </span>
                        <span
                          className={`font-bold ${
                            alert.severity === 'critical'
                              ? 'text-red-600'
                              : alert.severity === 'warning'
                                ? 'text-amber-700'
                                : 'text-[#2563eb]'
                          }`}
                        >
                          · {alert.severity === 'critical' ? 'Crítica' : alert.severity === 'warning' ? 'Advertencia' : 'Informativa'}
                        </span>
                        {alert.status !== 'unread' && (
                          <span className="text-slate-400">
                            · {alert.status === 'read' ? 'Leída' : 'Descartada'}
                          </span>
                        )}
                      </div>
                      <h2 className="text-sm font-bold text-slate-900">{alert.title}</h2>
                      <p className="text-xs text-slate-600 leading-relaxed">{alert.message}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onNavigateTab(target.tab)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#2563eb] hover:bg-blue-50 min-h-[38px] cursor-pointer"
                    >
                      {target.label}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>

                    {alert.status === 'unread' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSetStatus(alert, 'read')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-[38px] cursor-pointer"
                      >
                        <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                        Marcar leída
                      </button>
                    )}

                    {alert.status !== 'dismissed' ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSetStatus(alert, 'dismissed')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 min-h-[38px] cursor-pointer"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        Descartar
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSetStatus(alert, 'unread')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-[38px] cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reactivar
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
