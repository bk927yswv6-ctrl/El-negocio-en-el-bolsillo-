import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { OfflineContingencyController } from '../hooks/useOfflineContingency';
import type { OfflineQueuedOperation } from '../domain/offlineContingency';
import type { SupportedCurrency } from '../domain/types';
import { formatMoney } from '../domain/validation';
import { useRegisterLevel3Back } from './NavigationBackContext';

interface OfflineContingencyModalProps {
  open: boolean;
  onClose: () => void;
  currency: SupportedCurrency;
  controller: OfflineContingencyController;
}

function formatIsoTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function describeOperation(op: OfflineQueuedOperation, currency: SupportedCurrency): {
  title: string;
  subtitle: string;
} {
  if (op.operationType === 'sale' && op.payload.kind === 'sale') {
    const s = op.payload.input;
    return {
      title: `Venta POS ${s.saleNumber}`,
      subtitle: `${formatMoney(s.total, currency)} · ${s.items.length} renglón(es)${
        s.clientName ? ` · ${s.clientName}` : ''
      }`,
    };
  }
  if (op.operationType === 'cash_movement' && op.payload.kind === 'cash_movement') {
    const m = op.payload.input;
    return {
      title: `Caja (${m.type === 'income' ? 'Ingreso' : 'Egreso'})`,
      subtitle: `${formatMoney(m.amount, currency)} · ${m.description}`,
    };
  }
  if (op.operationType === 'expense' && op.payload.kind === 'expense') {
    const e = op.payload.input;
    return {
      title: `Gasto · ${e.category}`,
      subtitle: `${formatMoney(e.amount, currency)} · ${e.description}`,
    };
  }
  return {
    title: 'Operación en cola',
    subtitle: op.id,
  };
}

const SYNC_STATUS_TEXT: Record<OfflineQueuedOperation['syncStatus'], string> = {
  pending: 'Pendiente de sincronización',
  syncing: 'Sincronizando con servidor...',
  synced: 'Confirmada en servidor',
  conflict: 'Conflicto con el servidor',
  error: 'Error al sincronizar',
};

export const OfflineContingencyModal: React.FC<OfflineContingencyModalProps> = ({
  open,
  onClose,
  currency,
  controller,
}) => {
  const [busyOpId, setBusyOpId] = useState<string | null>(null);
  useRegisterLevel3Back(open, 'offline-contingency-modal', onClose);

  if (!open) return null;

  const {
    isOnline,
    isSyncing,
    networkStatus,
    networkStatusLabel,
    pendingCount,
    conflictCount,
    errorCount,
    snapshot,
    queue,
    syncQueueNow,
    adjustPriceConflictAndRetry,
    discardQueuedOperation,
    clearSyncedOperations,
  } = controller;

  const hasSyncable = pendingCount > 0 || errorCount > 0;
  const hasSynced = queue.some((q) => q.syncStatus === 'synced');

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-center-title"
      data-testid="offline-contingency-modal"
    >
      <div className="w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[90vh] overflow-y-auto space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
              {isOnline ? (
                <Wifi className="h-4 w-4 text-emerald-700 shrink-0" />
              ) : (
                <WifiOff className="h-4 w-4 text-amber-700 shrink-0" />
              )}
              <span>Estado de red: {networkStatusLabel}</span>
            </div>
            <h2
              id="offline-center-title"
              className="mt-1 text-lg sm:text-xl font-bold text-slate-900"
            >
              Modo Contingencia y Sincronización
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {snapshot
                ? `Último respaldo operativo local: ${formatIsoTime(snapshot.cachedAtIso)} · ${snapshot.products.length} productos · ${snapshot.clients.length} clientes`
                : 'Todavía no se guardó un respaldo operativo local en este navegador.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar centro de contingencia"
            className="h-10 w-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs text-slate-500">Pendientes</div>
            <div className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">
              {pendingCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs text-slate-500">Conflictos</div>
            <div
              className={`mt-1 text-lg font-extrabold tabular-nums ${
                conflictCount > 0 ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {conflictCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs text-slate-500">Errores red</div>
            <div
              className={`mt-1 text-lg font-extrabold tabular-nums ${
                errorCount > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {errorCount}
            </div>
          </div>
        </div>

        {/* Capabilities Transparency */}
        <div className="rounded-xl border border-slate-200 p-3.5 text-xs space-y-2">
          <div className="font-semibold text-slate-900">
            Alcance seguro sin conexión (Spark / navegador)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-slate-600">
            <div>
              <div className="font-semibold text-emerald-800">Permitido offline en cola</div>
              <ul className="mt-1 space-y-0.5 list-disc pl-4">
                <li>Ventas POS con comprobante provisional pendiente</li>
                <li>Movimientos manuales sobre caja ya abierta</li>
                <li>Registro de gastos operativos</li>
                <li>Consulta de catálogo y clientes cacheados</li>
              </ul>
            </div>
            <div>
              <div className="font-semibold text-amber-800">Solo con conexión verificada</div>
              <ul className="mt-1 space-y-0.5 list-disc pl-4">
                <li>Apertura o cierre de turno de caja</li>
                <li>Anulaciones con reversa de inventario</li>
                <li>Cambios de plan, backups y roles</li>
                <li>Validación definitiva de stock y precios</li>
              </ul>
            </div>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={!isOnline || isSyncing || !hasSyncable}
            onClick={() => void syncQueueNow()}
            data-testid="sync-now-button"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing
              ? 'Sincronizando...'
              : networkStatus === 'offline'
                ? 'Esperando conexión...'
                : 'Sincronizar ahora'}
          </button>

          {hasSynced && (
            <button
              type="button"
              onClick={clearSyncedOperations}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              Limpiar sincronizadas
            </button>
          )}
        </div>

        {/* Queue Entries */}
        {queue.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-600">
            No hay operaciones en la cola de contingencia. Todas las operaciones están confirmadas en servidor.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {queue.map((op) => {
              const info = describeOperation(op, currency);
              const isBusy = busyOpId === op.id;
              return (
                <div key={op.id} className="p-3.5 bg-white space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {info.title}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5 tabular-nums">
                        {info.subtitle}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-1.5">
                        {op.syncStatus === 'conflict' || op.syncStatus === 'error' ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0" />
                        ) : op.syncStatus === 'synced' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                        ) : (
                          <Clock className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                        )}
                        <span
                          className={
                            op.syncStatus === 'conflict' || op.syncStatus === 'error'
                              ? 'font-semibold text-red-700'
                              : op.syncStatus === 'synced'
                                ? 'font-semibold text-emerald-800'
                                : 'font-semibold text-amber-800'
                          }
                        >
                          {SYNC_STATUS_TEXT[op.syncStatus]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Capturada {formatIsoTime(op.localCreatedAtIso)}</span>
                        {op.attempts > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">Intentos: {op.attempts}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {(op.conflictReason || op.errorMessage) && (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                      {op.conflictReason || op.errorMessage}
                    </div>
                  )}

                  {op.syncStatus !== 'synced' && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {op.conflictCode === 'price_changed' && (
                        <button
                          type="button"
                          disabled={!isOnline || isSyncing || isBusy}
                          onClick={async () => {
                            setBusyOpId(op.id);
                            try {
                              await adjustPriceConflictAndRetry(op.id);
                            } finally {
                              setBusyOpId(null);
                            }
                          }}
                          className="rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[36px] whitespace-nowrap cursor-pointer"
                        >
                          {isBusy ? 'Actualizando...' : 'Actualizar al precio actual y reintentar'}
                        </button>
                      )}
                      {(op.syncStatus === 'error' || op.syncStatus === 'conflict' || op.syncStatus === 'pending') && (
                        <button
                          type="button"
                          disabled={!isOnline || isSyncing || isBusy}
                          onClick={async () => {
                            setBusyOpId(op.id);
                            try {
                              await syncQueueNow(op.id);
                            } finally {
                              setBusyOpId(null);
                            }
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-[36px] whitespace-nowrap cursor-pointer"
                        >
                          Reintentar
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => discardQueuedOperation(op.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 min-h-[36px] whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Descartar
                      </button>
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
