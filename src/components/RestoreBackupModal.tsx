import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, FileJson, Upload, X } from 'lucide-react';
import {
  canManageSettings,
  type Category,
  type Client,
  type MemberRole,
  type Product,
  type Supplier,
} from '../domain/types';
import { parseBackupForRestore, type BackupRestorePlan } from '../domain/stage5Tools';
import { restoreBackupEntitiesBatch } from '../firebase/moduleReadinessService';
import { getFriendlyErrorMessage } from '../firebase/errors';

interface RestoreBackupModalProps {
  open: boolean;
  businessId: string;
  businessName: string;
  userId: string;
  role?: MemberRole;
  defaultLowStockThreshold: number;
  categories: Category[];
  products: Product[];
  clients: Client[];
  suppliers: Supplier[];
  onRestored: () => Promise<void>;
  onClose: () => void;
}

export const RestoreBackupModal: React.FC<RestoreBackupModalProps> = ({
  open,
  businessId,
  businessName,
  userId,
  role,
  defaultLowStockThreshold,
  categories,
  products,
  clients,
  suppliers,
  onRestored,
  onClose,
}) => {
  const [plan, setPlan] = useState<BackupRestorePlan | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [includeCategories, setIncludeCategories] = useState(true);
  const [includeProducts, setIncludeProducts] = useState(true);
  const [includeClients, setIncludeClients] = useState(true);
  const [includeSuppliers, setIncludeSuppliers] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleFile = async (file: File | undefined) => {
    setParseError(null);
    setDoneMsg(null);
    setPlan(null);
    setConfirmed(false);
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setParseError('El archivo supera el límite seguro de 5 MB.');
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseBackupForRestore(text, {
        categories,
        products,
        clients,
        suppliers,
        defaultLowStockThreshold,
      });
      if (!parsed.ok) {
        setParseError(parsed.error);
        return;
      }
      setPlan(parsed.plan);
    } catch {
      setParseError('No se pudo leer el archivo JSON.');
    }
  };

  const totalSelected = plan
    ? (includeCategories ? plan.newCategories.length : 0) +
      (includeProducts ? plan.newProducts.length : 0) +
      (includeClients ? plan.newClients.length : 0) +
      (includeSuppliers ? plan.newSuppliers.length : 0)
    : 0;

  const canRestore = Boolean(role && canManageSettings(role));

  const handleConfirmRestore = async () => {
    if (!canRestore) {
      setParseError('Solo Dueño o Administrador puede restaurar respaldos.');
      return;
    }
    if (!plan || totalSelected === 0 || !confirmed) return;
    setBusy(true);
    setParseError(null);
    try {
      const res = await restoreBackupEntitiesBatch(businessId, userId, plan, {
        includeCategories,
        includeProducts,
        includeClients,
        includeSuppliers,
        actorRole: role,
      });
      await onRestored();
      setDoneMsg(
        `Restauración completada en ${businessName}: ${res.categories} categoría(s), ${res.products} producto(s), ${res.clients} cliente(s) y ${res.suppliers} proveedor(es).`
      );
      setPlan(null);
      setConfirmed(false);
    } catch (err) {
      setParseError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="restore-backup-title"
    >
      <div className="w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[90vh] overflow-y-auto space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-10 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center shrink-0">
              <FileJson className="h-5 w-5" />
            </div>
            <div>
              <h2 id="restore-backup-title" className="text-base font-bold text-slate-900">
                Restaurar datos desde respaldo JSON
              </h2>
              <p className="text-xs text-slate-500">
                Agrega categorías, productos, clientes y proveedores faltantes sin sobrescribir los actuales.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar restauración"
            className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center hover:border-[#2563eb] hover:bg-blue-50/30 transition cursor-pointer">
          <Upload className="h-5 w-5 text-[#2563eb]" />
          <span className="text-xs font-semibold text-slate-700">
            Seleccionar archivo de respaldo (.json)
          </span>
          <span className="text-[11px] text-slate-500">
            Compatible con archivos exportados (esquema enb-spark-v4)
          </span>
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleFile(e.target.files?.[0])}
            className="hidden"
          />
        </label>

        {parseError && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{parseError}</span>
          </div>
        )}

        {doneMsg && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-medium text-emerald-800 flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{doneMsg}</span>
          </div>
        )}

        {plan && (
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <div className="text-xs text-slate-600">
              Origen: <strong className="text-slate-900">{plan.sourceBusinessName}</strong>
              {plan.exportedAtIso ? ` · ${plan.exportedAtIso.slice(0, 10)}` : ''}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 cursor-pointer">
                <span className="flex items-center gap-2 font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={includeCategories}
                    onChange={(e) => setIncludeCategories(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                  />
                  Categorías nuevas
                </span>
                <span className="font-bold text-[#2563eb] tabular-nums">
                  {plan.newCategories.length}
                </span>
              </label>

              <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 cursor-pointer">
                <span className="flex items-center gap-2 font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={includeProducts}
                    onChange={(e) => setIncludeProducts(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                  />
                  Productos nuevos
                </span>
                <span className="font-bold text-[#2563eb] tabular-nums">
                  {plan.newProducts.length}
                </span>
              </label>

              <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 cursor-pointer">
                <span className="flex items-center gap-2 font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={includeClients}
                    onChange={(e) => setIncludeClients(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                  />
                  Clientes nuevos
                </span>
                <span className="font-bold text-[#2563eb] tabular-nums">
                  {plan.newClients.length}
                </span>
              </label>

              <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 cursor-pointer">
                <span className="flex items-center gap-2 font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={includeSuppliers}
                    onChange={(e) => setIncludeSuppliers(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                  />
                  Proveedores nuevos
                </span>
                <span className="font-bold text-[#2563eb] tabular-nums">
                  {plan.newSuppliers.length}
                </span>
              </label>
            </div>

            {(plan.skippedDuplicatesCount > 0 || plan.invalidCount > 0) && (
              <div className="text-[11px] text-slate-500 tabular-nums">
                {plan.skippedDuplicatesCount} duplicado(s) omitido(s) automáticamente
                {plan.invalidCount > 0 ? ` · ${plan.invalidCount} fila(s) inválida(s)` : ''}.
              </div>
            )}

            <label className="flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-900 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="h-4 w-4 mt-0.5 rounded border-amber-400 text-[#2563eb]"
              />
              <span>
                Confirmo restaurar {totalSelected} registro(s) nuevo(s) en{' '}
                <strong>{businessName}</strong> y dejar constancia en auditoría.
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] cursor-pointer"
              >
                Cerrar
              </button>
              <button
                type="button"
                disabled={busy || totalSelected === 0 || !confirmed}
                onClick={() => void handleConfirmRestore()}
                className="rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[40px] cursor-pointer"
              >
                {busy ? 'Restaurando en Firestore...' : `Restaurar ${totalSelected} registro(s)`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
