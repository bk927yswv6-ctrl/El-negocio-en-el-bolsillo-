import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import type { Category, SupportedCurrency } from '../domain/types';
import { formatMoney } from '../domain/validation';
import {
  buildProductImportTemplateCsv,
  MAX_CSV_IMPORT_ROWS,
  parseProductsCsv,
} from '../domain/stage4Tools';
import { importProductsBatch } from '../firebase/productService';
import { getFriendlyErrorMessage } from '../firebase/errors';

interface ImportProductsModalProps {
  open: boolean;
  businessId: string;
  userId: string;
  currency: SupportedCurrency;
  defaultLowThreshold: number;
  categories: Category[];
  onClose: () => void;
}

export const ImportProductsModal: React.FC<ImportProductsModalProps> = ({
  open,
  businessId,
  userId,
  currency,
  defaultLowThreshold,
  categories,
  onClose,
}) => {
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const parsed = useMemo(() => {
    if (!csvText.trim()) return null;
    return parseProductsCsv(csvText, categories, defaultLowThreshold);
  }, [csvText, categories, defaultLowThreshold]);

  if (!open) return null;

  const handleDownloadTemplate = () => {
    const csv = buildProductImportTemplateCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'plantilla_productos_enb.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setErrorMsg('El archivo supera los 2 MB. Dividilo en lotes de hasta 500 productos.');
      return;
    }
    try {
      const content = await file.text();
      setFileName(file.name);
      setCsvText(content);
    } catch {
      setErrorMsg('No se pudo leer el archivo seleccionado.');
    }
  };

  const handleImport = async () => {
    if (!parsed || parsed.headerError || parsed.validCount === 0) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const validItems = parsed.rows
        .filter((r) => r.ok && r.value)
        .map((r) => r.value!);
      const count = await importProductsBatch(businessId, userId, validItems);
      setSuccessMsg(
        `Se importaron ${count} producto(s) correctamente con su movimiento de stock inicial.`
      );
      setCsvText('');
      setFileName(null);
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
      aria-labelledby="import-csv-title"
    >
      <div className="w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[92vh] overflow-y-auto shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 id="import-csv-title" className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-[#2563eb]" />
              Importar productos desde CSV / Excel
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cargá hasta {MAX_CSV_IMPORT_ROWS} artículos por lote con costo, precio, código de barras y stock inicial.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar importación"
            className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs">
          <div className="text-slate-600">
            Columnas esperadas: <code className="font-mono text-slate-800">nombre</code>,{' '}
            <code className="font-mono text-slate-800">precio_venta</code> y opcionales (
            <code className="font-mono">costo, stock, sku, codigo_barras, categoria, unidad</code>).
          </div>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#2563eb]" />
            Descargar plantilla CSV
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="space-y-3">
          <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/50 p-5 text-center hover:border-[#2563eb] hover:bg-blue-50/30 transition cursor-pointer">
            <Upload className="h-6 w-6 text-[#2563eb]" />
            <div className="text-sm font-semibold text-slate-800">
              {fileName ? `Archivo cargado: ${fileName}` : 'Elegí un archivo .csv desde tu PC o celular'}
            </div>
            <div className="text-xs text-slate-500">
              Soporta separador por punto y coma (;) o coma (,) y decimales argentinos.
            </div>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => void handleFileChange(e)}
              className="sr-only"
            />
          </label>

          <div>
            <label htmlFor="csv-paste-area" className="block text-xs font-semibold text-slate-700 mb-1">
              O pegá directamente filas CSV
            </label>
            <textarea
              id="csv-paste-area"
              rows={4}
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value);
                setSuccessMsg(null);
              }}
              placeholder="nombre;costo;precio_venta;stock&#10;Fideos Tallarines 500g;950;1450;20"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
            />
          </div>
        </div>

        {parsed && (
          <div className="space-y-2.5">
            {parsed.headerError ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{parsed.headerError}</span>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                  <span className="text-emerald-700">
                    {parsed.validCount} fila(s) válida(s) lista(s) para importar
                  </span>
                  {parsed.errorCount > 0 && (
                    <span className="text-red-600">
                      {parsed.errorCount} fila(s) con errores (se omitirán)
                    </span>
                  )}
                </div>

                <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
                  {parsed.rows.slice(0, 50).map((row) => (
                    <div
                      key={row.rowNumber}
                      className={`px-3 py-2 flex items-center justify-between gap-3 ${
                        row.ok ? 'bg-white' : 'bg-red-50/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-slate-400 mr-2">#{row.rowNumber}</span>
                        <span className="font-semibold text-slate-900">{row.rawName}</span>
                        {!row.ok && row.error && (
                          <div className="text-red-600 mt-0.5">{row.error}</div>
                        )}
                      </div>
                      {row.ok && row.value && (
                        <div className="text-right tabular-nums shrink-0 text-slate-700">
                          {formatMoney(row.value.salePrice, currency)} · Stock {row.value.stock}
                        </div>
                      )}
                    </div>
                  ))}
                  {parsed.rows.length > 50 && (
                    <div className="px-3 py-2 text-center text-slate-500 bg-slate-50">
                      ...y {parsed.rows.length - 50} fila(s) más.
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        <div className="pt-3 border-t border-slate-100 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] cursor-pointer"
          >
            Cerrar
          </button>
          <button
            type="button"
            disabled={busy || !parsed || Boolean(parsed.headerError) || parsed.validCount === 0}
            onClick={() => void handleImport()}
            className="rounded-xl bg-[#2563eb] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[44px] cursor-pointer"
          >
            {busy
              ? 'Importando en Firestore...'
              : `Importar ${parsed?.validCount ?? 0} producto(s)`}
          </button>
        </div>
      </div>
    </div>
  );
};
