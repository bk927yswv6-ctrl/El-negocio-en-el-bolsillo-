import React from 'react';
import { AlertTriangle, Printer, X } from 'lucide-react';
import {
  LABOR_CALCULATION_KIND_LABELS,
  STORE_ACTIVITY_LABELS,
  type Business,
  type StaffLaborEstimation,
  type StaffLaborEstimationLineItem,
} from '../domain/types';
import { LABOR_DISCLAIMER_PARAGRAPHS, LABOR_PDF_LEGEND } from '../domain/stage9LaborCatalog';
import { formatMoney } from '../domain/validation';
import { useRegisterLevel3Back } from './NavigationBackContext';

export interface PrintableLaborDraft {
  id?: string;
  kind: StaffLaborEstimation['kind'];
  employeeId?: string;
  employeeName?: string;
  storeActivity: StaffLaborEstimation['storeActivity'];
  cctId: string;
  cctName: string;
  categoryId?: string;
  categoryName?: string;
  periodLabel: string;
  grossTotal: number;
  netTotal: number;
  employerCostTotal: number;
  totalEstimated: number;
  formulaSummary: string;
  sourceUsed: string;
  scaleValidFrom?: string;
  scaleValidTo?: string;
  scaleUpdatedAt: string;
  queriedAtIso: string;
  isOutdatedScale: boolean;
  warnings: string[];
  lineItems: StaffLaborEstimationLineItem[];
  notes?: string;
}

interface LaborReportPrintModalProps {
  business: Business;
  estimation: PrintableLaborDraft | null;
  onClose: () => void;
}

const LINE_KIND_LABELS: Record<StaffLaborEstimationLineItem['kind'], string> = {
  remunerative: 'Remunerativo',
  non_remunerative: 'No remunerativo',
  deduction: 'Retención / Aporte',
  employer_cost: 'Contribución empleador',
  indemnity: 'Indemnizatorio',
  info: 'Referencia informativa',
};

export const LaborReportPrintModal: React.FC<LaborReportPrintModalProps> = ({
  business,
  estimation,
  onClose,
}) => {
  useRegisterLevel3Back(Boolean(estimation), 'labor-report-print-modal', onClose);

  if (!estimation) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-start sm:items-center justify-center p-0 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-labelledby="labor-print-title"
      data-testid="labor-print-modal"
    >
      <div className="w-full sm:max-w-3xl rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 max-h-[94vh] flex flex-col overflow-hidden shadow-xl print-label-sheet print:max-h-none print:shadow-none print:border-0">
        {/* Top Modal Action Bar (hidden on print) */}
        <div className="no-print px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div>
            <h2 id="labor-print-title" className="text-sm font-bold text-slate-900">
              Vista previa de reporte orientativo / PDF
            </h2>
            <p className="text-xs text-slate-500">
              Usá el diálogo de impresión del navegador y elegí &quot;Guardar como PDF&quot;.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-bold text-white hover:bg-[#1d4ed8] min-h-[40px] cursor-pointer"
              data-testid="labor-print-trigger"
            >
              <Printer className="h-4 w-4" />
              Imprimir / Guardar PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar vista de impresión"
              className="h-10 w-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-200/70 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div
          className="p-6 sm:p-8 overflow-y-auto space-y-5 text-slate-900 print:overflow-visible print:p-4"
          data-testid="labor-print-sheet"
        >
          {/* Mandatory Orientative Legend Banner */}
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-center">
            <p className="text-xs sm:text-sm font-extrabold tracking-wide text-amber-950">
              {LABOR_PDF_LEGEND}
            </p>
          </div>

          {/* Header Metadata */}
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-500">{business.name}</div>
              <h3 className="text-lg font-extrabold text-slate-900">
                {LABOR_CALCULATION_KIND_LABELS[estimation.kind]}
              </h3>
              <p className="text-xs text-slate-600">
                Actividad: {STORE_ACTIVITY_LABELS[estimation.storeActivity]} · Período:{' '}
                <strong className="text-slate-900">{estimation.periodLabel}</strong>
              </p>
              {estimation.employeeName && (
                <p className="text-xs text-slate-700">
                  Legajo de referencia: <strong>{estimation.employeeName}</strong>
                </p>
              )}
            </div>

            <div className="text-xs text-slate-600 sm:text-right space-y-0.5 tabular-nums">
              <div>
                <strong>Convenio:</strong> {estimation.cctName}
              </div>
              {estimation.categoryName && (
                <div>
                  <strong>Categoría:</strong> {estimation.categoryName}
                </div>
              )}
              <div>
                <strong>Fecha de consulta:</strong> {estimation.queriedAtIso}
              </div>
              <div>
                <strong>Vigencia escala:</strong>{' '}
                {estimation.scaleValidFrom && estimation.scaleValidTo
                  ? `${estimation.scaleValidFrom} al ${estimation.scaleValidTo}`
                  : estimation.scaleUpdatedAt}
              </div>
            </div>
          </div>

          {estimation.isOutdatedScale && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                <strong>Escala vencida o pendiente de actualización:</strong> Verificá acuerdos paritarios vigentes posteriores al {estimation.scaleValidTo || estimation.scaleUpdatedAt}.
              </span>
            </div>
          )}

          {/* KPI Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold text-slate-500">Total bruto / base</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {formatMoney(estimation.grossTotal, business.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold text-slate-500">Neto estimado</div>
              <div className="mt-1 text-base font-extrabold text-emerald-700">
                {formatMoney(estimation.netTotal, business.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold text-slate-500">Cargas empleador</div>
              <div className="mt-1 text-base font-extrabold text-slate-800">
                {formatMoney(estimation.employerCostTotal, business.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-sky-50 p-3">
              <div className="text-[11px] font-semibold text-sky-900">Total estimado</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {formatMoney(estimation.totalEstimated, business.currency)}
              </div>
            </div>
          </div>

          {/* Itemized Breakdown Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">Concepto</th>
                  <th className="py-2.5 px-3 font-semibold">Clasificación</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Importe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {estimation.lineItems.map((item, idx) => (
                  <tr key={`${item.label}-${idx}`}>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900">{item.label}</div>
                      {item.note && (
                        <div className="text-[11px] text-slate-500 mt-0.5">{item.note}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{LINE_KIND_LABELS[item.kind]}</td>
                    <td
                      className={`py-2.5 px-3 text-right font-bold ${
                        item.amount < 0 ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      {item.kind === 'info' && item.label.toLowerCase().includes('días de licencia')
                        ? `${item.amount} días`
                        : formatMoney(item.amount, business.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Formula, Source & Warnings */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs text-slate-700">
            <div>
              <strong>Fórmula aplicada:</strong> {estimation.formulaSummary}
            </div>
            <div>
              <strong>Fuente / Referencia:</strong> {estimation.sourceUsed} (act. {estimation.scaleUpdatedAt})
            </div>
            {estimation.notes && (
              <div>
                <strong>Notas:</strong> {estimation.notes}
              </div>
            )}
            {estimation.warnings.length > 0 && (
              <div className="pt-1 border-t border-slate-200 space-y-1">
                <strong className="text-slate-900">Advertencias consideradas:</strong>
                <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
                  {estimation.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Mandatory Disclaimer Footer */}
          <div className="border-t border-slate-200 pt-3 space-y-1.5 text-[11px] text-slate-600 leading-relaxed">
            {LABOR_DISCLAIMER_PARAGRAPHS.map((paragraph, idx) => (
              <p key={idx}>{paragraph}</p>
            ))}
            <p className="font-bold text-slate-800 text-center pt-1">{LABOR_PDF_LEGEND}</p>
          </div>
        </div>
      </div>
    </div>
  );
};
