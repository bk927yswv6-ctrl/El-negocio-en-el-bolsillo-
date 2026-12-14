import React, { useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Download,
  RefreshCw,
  Smartphone,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  GLOBAL_NETWORK_STATUS_LABELS,
  type GlobalNetworkStatus,
} from '../domain/offlineContingency';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Instalar aplicación"
        title="Instalar en este dispositivo"
        className={
          compact
            ? 'h-10 px-2.5 rounded-xl border border-blue-200 bg-blue-50 text-[#2563eb] inline-flex items-center gap-1.5 text-xs font-bold hover:bg-blue-100 shrink-0 cursor-pointer'
            : 'w-full inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-[#2563eb] hover:bg-blue-100 min-h-[40px] cursor-pointer'
        }
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>{compact ? 'Instalar' : 'Instalar app en el dispositivo'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Instalar en iPhone o iPad"
          className={
            compact
              ? 'h-10 px-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 inline-flex items-center gap-1 text-xs font-semibold hover:bg-slate-50 shrink-0 cursor-pointer'
              : 'w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 min-h-[40px] cursor-pointer'
          }
        >
          <Smartphone className="h-4 w-4 shrink-0" />
          <span>{compact ? 'Instalar' : 'Instalar en iPhone / iPad'}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-6 shadow-xl space-y-3">
              <div className="flex items-start justify-between gap-2">
                <h3 id="ios-install-title" className="text-base font-bold text-slate-900">
                  Instalar en iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Cerrar guía de instalación"
                  className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="text-sm text-slate-600 space-y-2 list-decimal pl-4">
                <li>
                  Tocá el botón <strong>Compartir</strong> en la barra inferior de Safari.
                </li>
                <li>
                  Elegí <strong>Agregar a inicio</strong> y confirmá <strong>Agregar</strong>.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-xl bg-[#2563eb] py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

interface NetworkSyncButtonProps {
  status: GlobalNetworkStatus;
  pendingCount: number;
  conflictCount: number;
  errorCount: number;
  compact?: boolean;
  onClick: () => void;
}

export const NetworkSyncButton: React.FC<NetworkSyncButtonProps> = ({
  status,
  pendingCount,
  conflictCount,
  errorCount,
  compact = false,
  onClick,
}) => {
  const label = GLOBAL_NETWORK_STATUS_LABELS[status];
  const issueCount = conflictCount + errorCount;
  const count = status === 'sync_error' ? issueCount : pendingCount;

  const toneClasses =
    status === 'offline'
      ? 'border-amber-300 bg-amber-50 text-amber-950'
      : status === 'sync_error'
        ? 'border-red-300 bg-red-50 text-red-900'
        : status === 'pending' || status === 'syncing'
          ? 'border-sky-300 bg-sky-50 text-sky-900'
          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50';

  const Icon =
    status === 'offline'
      ? WifiOff
      : status === 'sync_error'
        ? AlertTriangle
        : status === 'syncing'
          ? RefreshCw
          : status === 'pending'
            ? Clock
            : Wifi;

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={compact ? 'network-status-mobile' : 'network-status-desktop'}
      data-network-status={status}
      aria-label={`Estado de red y sincronización: ${label}`}
      className={
        compact
          ? `h-10 px-2.5 rounded-xl border inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${toneClasses}`
          : `w-full rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs font-semibold min-h-[40px] whitespace-nowrap cursor-pointer ${toneClasses}`
      }
    >
      <span className="flex items-center gap-1.5 min-w-0">
        <Icon
          className={`h-3.5 w-3.5 shrink-0 ${
            status === 'syncing' ? 'animate-spin' : ''
          }`}
        />
        <span className="truncate">{compact && status === 'online' ? 'En línea' : label}</span>
      </span>
      {count > 0 && (
        <span className="tabular-nums font-extrabold">
          {count}
        </span>
      )}
    </button>
  );
};

interface OfflineIndicatorProps {
  status?: GlobalNetworkStatus;
  pendingCount?: number;
  conflictCount?: number;
  errorCount?: number;
  onOpenCenter?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  status,
  pendingCount = 0,
  conflictCount = 0,
  errorCount = 0,
  onOpenCenter,
}) => {
  const hookOnline = useOnlineStatus();
  const effectiveStatus: GlobalNetworkStatus =
    status ?? (hookOnline ? 'online' : 'offline');

  if (effectiveStatus === 'online') return null;

  const isError = effectiveStatus === 'sync_error';
  const isOffline = effectiveStatus === 'offline';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-status-banner"
      className={`no-print mb-4 rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold ${
        isError
          ? 'border-red-300 bg-red-50 text-red-900'
          : isOffline
            ? 'border-amber-300 bg-amber-50 text-amber-950'
            : 'border-sky-300 bg-sky-50 text-sky-900'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {isOffline ? (
          <WifiOff className="h-4 w-4 text-amber-700 shrink-0" />
        ) : isError ? (
          <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
        ) : effectiveStatus === 'syncing' ? (
          <RefreshCw className="h-4 w-4 text-[#0284c7] animate-spin shrink-0" />
        ) : (
          <Clock className="h-4 w-4 text-[#0284c7] shrink-0" />
        )}
        <span>
          {isOffline &&
            `Sin conexión — modo contingencia activo con respaldo local.${
              pendingCount > 0 ? ` Tenés ${pendingCount} operación(es) pendiente(s) de sincronización.` : ''
            }`}
          {effectiveStatus === 'syncing' &&
            `Sincronizando ${pendingCount} operación(es) en orden con el servidor...`}
          {effectiveStatus === 'pending' &&
            `Operaciones pendientes (${pendingCount}) listas para sincronizar con el servidor.`}
          {isError &&
            `Error de sincronización: ${conflictCount + errorCount} operación(es) requieren revisión manual antes de confirmarse.`}
        </span>
      </div>
      {onOpenCenter && (
        <button
          type="button"
          onClick={onOpenCenter}
          className="rounded-lg border border-current/25 bg-white px-3 py-1.5 text-xs font-bold whitespace-nowrap hover:bg-slate-50 cursor-pointer shrink-0"
        >
          Ver cola de sincronización
        </button>
      )}
    </div>
  );
};
