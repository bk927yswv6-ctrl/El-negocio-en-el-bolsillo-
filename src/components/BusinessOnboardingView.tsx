import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { Building2, Check, Copy, KeyRound, LogOut, Plus, UserCheck, X } from 'lucide-react';
import { createBusiness, joinAuthorizedBusiness } from '../firebase/businessService';
import { logoutUser } from '../firebase/authService';
import { getFriendlyErrorMessage } from '../firebase/errors';
import { SCHEMA_LIMITS, validateBusinessInput } from '../domain/validation';
import { ROLE_LABELS, type UserMembershipIndex } from '../domain/types';
import { BrandLogo } from './BrandLogo';

interface BusinessOnboardingViewProps {
  user: User;
  onCreated: (businessId: string) => void;
}

export const BusinessOnboardingView: React.FC<BusinessOnboardingViewProps> = ({
  user,
  onCreated,
}) => {
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [name, setName] = useState('');
  const [branchName, setBranchName] = useState('Casa Central');
  const [currency, setCurrency] = useState('ARS');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [pricesIncludeTax, setPricesIncludeTax] = useState(true);
  const [joinBusinessId, setJoinBusinessId] = useState('');
  const [copiedUid, setCopiedUid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCopyUid = async () => {
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      setErrorMsg('No se pudo copiar automáticamente; seleccioná tu UID manualmente.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = validateBusinessInput({
      name,
      branchName,
      currency,
      lowStockThreshold,
      pricesIncludeTax,
    });
    if (!parsed.ok) {
      setErrorMsg(parsed.error);
      return;
    }

    setBusy(true);
    try {
      const id = await createBusiness(user, parsed.value);
      onCreated(id);
    } catch (error) {
      setErrorMsg(getFriendlyErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!joinBusinessId.trim()) {
      setErrorMsg('Ingresá el ID del comercio que te compartió el dueño o administrador.');
      return;
    }

    setBusy(true);
    try {
      const joined = await joinAuthorizedBusiness(user, joinBusinessId);
      onCreated(joined.businessId);
    } catch (error) {
      setErrorMsg(getFriendlyErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <div className="inline-flex items-center gap-3 min-w-0">
            <BrandLogo variant="mark" className="h-12 w-12" />
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 truncate">
                {mode === 'create' ? 'Configurá tu primer comercio' : 'Unirme a un comercio'}
              </h1>
              <p className="text-xs text-slate-500 truncate">
                Sesión: {user.displayName || user.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logoutUser()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 min-h-[40px] whitespace-nowrap cursor-pointer shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            Salir
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('create');
              setErrorMsg(null);
            }}
            className={`rounded-lg py-2 px-3 text-xs sm:text-sm font-semibold transition cursor-pointer ${
              mode === 'create'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Crear comercio nuevo
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('join');
              setErrorMsg(null);
            }}
            className={`rounded-lg py-2 px-3 text-xs sm:text-sm font-semibold transition cursor-pointer ${
              mode === 'join'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Unirme con ID de comercio
          </button>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMsg}
          </div>
        )}

        {mode === 'create' ? (
          <>
            <p className="mt-4 text-sm text-slate-600">
              Cada comercio tiene su propio catálogo, stock y reglas de acceso aisladas en Firestore.
              Podés crear más sucursales o negocios después.
            </p>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="biz-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Nombre del comercio *
                </label>
                <input
                  id="biz-name"
                  type="text"
                  maxLength={SCHEMA_LIMITS.BUSINESS_NAME_MAX}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej: Almacén Don José"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-blue-500/20 min-h-[44px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="biz-branch" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Sucursal
                  </label>
                  <input
                    id="biz-branch"
                    type="text"
                    maxLength={SCHEMA_LIMITS.BRANCH_NAME_MAX}
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder="Casa Central"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-blue-500/20 min-h-[44px]"
                  />
                </div>

                <div>
                  <label htmlFor="biz-currency" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Moneda principal
                  </label>
                  <select
                    id="biz-currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-blue-500/20 min-h-[44px]"
                  >
                    <option value="ARS">ARS — Peso Argentino</option>
                    <option value="USD">USD — Dólar</option>
                    <option value="UYU">UYU — Peso Uruguayo</option>
                    <option value="CLP">CLP — Peso Chileno</option>
                    <option value="BRL">BRL — Real</option>
                    <option value="EUR">EUR — Euro</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div>
                  <label htmlFor="biz-threshold" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Alerta de stock bajo por defecto
                  </label>
                  <input
                    id="biz-threshold"
                    type="number"
                    min={0}
                    max={SCHEMA_LIMITS.LOW_STOCK_THRESHOLD_MAX}
                    value={lowStockThreshold}
                    onChange={(e) => setLowStockThreshold(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-blue-500/20 min-h-[44px]"
                  />
                </div>

                <label className="flex items-center gap-3 pt-4 sm:pt-6 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pricesIncludeTax}
                    onChange={(e) => setPricesIncludeTax(e.target.checked)}
                    className="h-5 w-5 rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb]"
                  />
                  <span className="text-sm font-medium text-slate-700">
                    Precios de lista incluyen IVA
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[46px] whitespace-nowrap cursor-pointer"
              >
                <Building2 className="h-4 w-4" />
                {busy ? 'Creando comercio en Firestore...' : 'Crear comercio y comenzar'}
              </button>
            </form>
          </>
        ) : (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-slate-600">
              Para unirte a un equipo existente en el plan gratuito Spark, compartí tu UID con el dueño o administrador para que te autorice en <strong>Configuración → Equipo y Roles</strong> y luego ingresá el ID del comercio.
            </p>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
              <div className="text-xs font-semibold text-slate-600">
                Tu identificador de usuario (UID)
              </div>
              <div className="flex items-center justify-between gap-2">
                <code className="text-xs font-mono text-slate-900 break-all">{user.uid}</code>
                <button
                  type="button"
                  onClick={() => void handleCopyUid()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
                >
                  {copiedUid ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedUid ? 'Copiado' : 'Copiar UID'}
                </button>
              </div>
            </div>

            <form onSubmit={handleJoinSubmit} className="space-y-4">
              <div>
                <label htmlFor="join-biz-id" className="block text-sm font-medium text-slate-700 mb-1.5">
                  ID del comercio *
                </label>
                <input
                  id="join-biz-id"
                  type="text"
                  value={joinBusinessId}
                  onChange={(e) => setJoinBusinessId(e.target.value)}
                  placeholder="Pegá el ID del comercio (ej: ADsmgfF7X62gB10wCIM9)"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono text-slate-900 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-blue-500/20 min-h-[44px]"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[46px] whitespace-nowrap cursor-pointer"
              >
                <UserCheck className="h-4 w-4" />
                {busy ? 'Validando autorización...' : 'Validar acceso y entrar'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};

interface BusinessSwitcherModalProps {
  open: boolean;
  user: User;
  memberships: UserMembershipIndex[];
  activeBusinessId: string | null;
  onSelect: (businessId: string) => void;
  onClose: () => void;
}

export const BusinessSwitcherModal: React.FC<BusinessSwitcherModalProps> = ({
  open,
  user,
  memberships,
  activeBusinessId,
  onSelect,
  onClose,
}) => {
  const [panelMode, setPanelMode] = useState<'none' | 'create' | 'join'>('none');
  const [name, setName] = useState('');
  const [branchName, setBranchName] = useState('');
  const [joinBusinessId, setJoinBusinessId] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = validateBusinessInput({
      name,
      branchName,
      currency: 'ARS',
      lowStockThreshold: 5,
      pricesIncludeTax: true,
    });
    if (!parsed.ok) {
      setErrorMsg(parsed.error);
      return;
    }
    setBusy(true);
    try {
      const id = await createBusiness(user, parsed.value);
      setName('');
      setBranchName('');
      setPanelMode('none');
      onSelect(id);
      onClose();
    } catch (error) {
      setErrorMsg(getFriendlyErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!joinBusinessId.trim()) {
      setErrorMsg('Ingresá el ID del comercio.');
      return;
    }
    setBusy(true);
    try {
      const joined = await joinAuthorizedBusiness(user, joinBusinessId);
      setJoinBusinessId('');
      setPanelMode('none');
      onSelect(joined.businessId);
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
      aria-label="Cambiar o crear comercio"
    >
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[85vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">Tus comercios</h2>
            <p className="text-xs text-slate-500">
              Seleccioná el negocio activo, creá una sucursal o unite por ID.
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

        <div className="mt-4 space-y-2">
          {memberships.map((m) => {
            const selected = m.businessId === activeBusinessId;
            return (
              <button
                key={m.businessId}
                type="button"
                onClick={() => {
                  onSelect(m.businessId);
                  onClose();
                }}
                className={`w-full flex items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition min-h-[56px] cursor-pointer ${
                  selected
                    ? 'border-[#2563eb] bg-blue-50/70'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {m.businessName}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {m.branchName ? `${m.branchName} · ` : ''}
                    {ROLE_LABELS[m.role]}
                  </div>
                </div>
                {selected && <Check className="h-5 w-5 text-[#2563eb] shrink-0" />}
              </button>
            );
          })}
        </div>

        {panelMode === 'none' && (
          <div className="mt-4 space-y-2">
            <button
              type="button"
              onClick={() => {
                setPanelMode('create');
                setErrorMsg(null);
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Crear otro comercio o sucursal
            </button>

            <button
              type="button"
              onClick={() => {
                setPanelMode('join');
                setErrorMsg(null);
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] whitespace-nowrap cursor-pointer"
            >
              <KeyRound className="h-4 w-4 text-[#2563eb]" />
              Unirme a otro comercio con su ID
            </button>
          </div>
        )}

        {panelMode === 'create' && (
          <form onSubmit={handleCreate} className="mt-4 pt-4 border-t border-slate-100 space-y-3">
            <div className="text-sm font-semibold text-slate-900">Nuevo comercio</div>
            {errorMsg && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {errorMsg}
              </div>
            )}
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.BUSINESS_NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre del comercio *"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
            />
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.BRANCH_NAME_MAX}
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="Sucursal (opcional)"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setPanelMode('none');
                  setErrorMsg(null);
                }}
                className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 min-h-[44px] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
              >
                {busy ? 'Guardando...' : 'Crear'}
              </button>
            </div>
          </form>
        )}

        {panelMode === 'join' && (
          <form onSubmit={handleJoin} className="mt-4 pt-4 border-t border-slate-100 space-y-3">
            <div className="text-sm font-semibold text-slate-900">Unirme a un comercio autorizado</div>
            <div className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600 font-mono break-all">
              Tu UID: {user.uid}
            </div>
            {errorMsg && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {errorMsg}
              </div>
            )}
            <input
              type="text"
              value={joinBusinessId}
              onChange={(e) => setJoinBusinessId(e.target.value)}
              placeholder="ID del comercio *"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono min-h-[44px]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setPanelMode('none');
                  setErrorMsg(null);
                }}
                className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 min-h-[44px] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
              >
                {busy ? 'Validando...' : 'Unirme'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
