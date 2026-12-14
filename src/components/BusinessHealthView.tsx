import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  HeartPulse,
  Info,
  Lightbulb,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { Business, MemberRole } from '../domain/types';
import {
  HEALTH_STATUS_LABELS,
  type BusinessHealthReport,
  type BusinessHealthStatus,
} from '../domain/businessHealth';
import type { AppTab } from './AppShell';

interface BusinessHealthViewProps {
  business: Business;
  role: MemberRole;
  report: BusinessHealthReport;
  onNavigateTab: (tab: AppTab) => void;
  onAskLuxyAboutHealth: () => void;
}

function getStatusBadgeClasses(status: BusinessHealthStatus): string {
  switch (status) {
    case 'excelente':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'saludable':
      return 'bg-blue-50 text-blue-800 border-blue-200';
    case 'atencion':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'riesgo':
      return 'bg-red-50 text-red-800 border-red-200';
    case 'sin_datos':
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

function getBarColorClasses(status: BusinessHealthStatus): string {
  switch (status) {
    case 'excelente':
      return 'bg-emerald-500';
    case 'saludable':
      return 'bg-blue-600';
    case 'atencion':
      return 'bg-amber-500';
    case 'riesgo':
      return 'bg-red-600';
    case 'sin_datos':
    default:
      return 'bg-slate-300';
  }
}

export const BusinessHealthView: React.FC<BusinessHealthViewProps> = ({
  business,
  role,
  report,
  onNavigateTab,
  onAskLuxyAboutHealth,
}) => {
  const canSeePayrollNote = role === 'owner' || role === 'admin';

  return (
    <div className="space-y-6" data-testid="business-health-view">
      {/* Header + Global Score Banner */}
      <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <div className="h-12 w-12 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
              <HeartPulse className="h-6 w-6 text-[#2563eb]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
                  Salud de mi Negocio
                </h1>
                <span
                  className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-bold ${getStatusBadgeClasses(report.globalLevel)}`}
                >
                  {HEALTH_STATUS_LABELS[report.globalLevel]}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-500">
                Diagnóstico orientativo integral para {business.name} · Corte {report.generatedAtIso}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div
              data-testid="health-global-score"
              className="rounded-2xl border border-slate-200 bg-slate-50 px-5 py-3 text-center min-w-[140px]"
            >
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Índice orientativo
              </div>
              <div className="mt-0.5 text-3xl font-extrabold text-slate-900 tabular-nums">
                {report.globalScore !== null ? `${report.globalScore}/100` : 'Sin datos'}
              </div>
            </div>
            <button
              type="button"
              data-testid="health-ask-luxy-btn"
              onClick={onAskLuxyAboutHealth}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              Preguntar a Luxy
            </button>
          </div>
        </div>

        <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3 flex items-start gap-2.5 text-xs text-slate-700">
          <Info className="h-4 w-4 text-[#2563eb] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-slate-800">{report.missingDimensionsNote}</p>
            {!canSeePayrollNote && (
              <p className="text-slate-500">
                Por tu rol ({role}), los montos privados de nómina se mantienen protegidos fuera de este tablero.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 6 Dimensions Breakdown */}
      <section aria-label="Dimensiones de salud del negocio" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {report.dimensions.map((dim) => (
          <div
            key={dim.id}
            data-testid={`health-dimension-${dim.id}`}
            className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between gap-4"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400 tabular-nums">
                    Peso {dim.weightPct}%
                  </span>
                  <h2 className="text-base font-bold text-slate-900">{dim.label}</h2>
                </div>
                <span
                  className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${getStatusBadgeClasses(dim.status)}`}
                >
                  {dim.score !== null ? `${dim.score}/100` : 'Sin datos'}
                </span>
              </div>

              <div className="mt-3 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${getBarColorClasses(dim.status)}`}
                  style={{ width: `${dim.score !== null ? dim.score : 0}%` }}
                />
              </div>

              <p className="mt-3 text-xs font-semibold text-slate-800 leading-relaxed">
                {dim.headline}
              </p>
              {dim.facts.length > 0 && (
                <ul className="mt-2 space-y-1 text-xs text-slate-600">
                  {dim.facts.map((fact, idx) => (
                    <li key={idx}>· {fact}</li>
                  ))}
                </ul>
              )}
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab(dim.targetTab as AppTab)}
              className="inline-flex items-center justify-between w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-[#2563eb] hover:bg-blue-50 cursor-pointer"
            >
              <span>Abrir área correspondiente</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </section>

      {/* 6 Diagnostic Sections */}
      <section aria-label="Diagnóstico detallado" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. Aspectos positivos */}
        <div
          data-testid="health-section-positivos"
          className="rounded-2xl bg-white border border-slate-200 p-5"
        >
          <div className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="text-base font-bold text-slate-900">Aspectos positivos</h2>
          </div>
          <ul className="mt-3 space-y-2 text-sm text-slate-700">
            {report.aspectosPositivos.map((item, idx) => (
              <li key={idx} className="rounded-xl bg-emerald-50/60 border border-emerald-200/70 px-3.5 py-2.5 text-xs leading-relaxed">
                {item}
              </li>
            ))}
          </ul>
        </div>

        {/* 2. Problemas detectados */}
        <div
          data-testid="health-section-problemas"
          className="rounded-2xl bg-white border border-slate-200 p-5"
        >
          <div className="flex items-center gap-2 text-amber-700">
            <AlertTriangle className="h-5 w-5" />
            <h2 className="text-base font-bold text-slate-900">Problemas detectados</h2>
          </div>
          <ul className="mt-3 space-y-2 text-sm text-slate-700">
            {report.problemasDetectados.map((item, idx) => (
              <li key={idx} className="rounded-xl bg-amber-50/60 border border-amber-200/70 px-3.5 py-2.5 text-xs leading-relaxed">
                {item}
              </li>
            ))}
          </ul>
        </div>

        {/* 3. Riesgos */}
        <div
          data-testid="health-section-riesgos"
          className="rounded-2xl bg-white border border-slate-200 p-5"
        >
          <div className="flex items-center gap-2 text-red-700">
            <ShieldAlert className="h-5 w-5" />
            <h2 className="text-base font-bold text-slate-900">Riesgos</h2>
          </div>
          <ul className="mt-3 space-y-2 text-sm text-slate-700">
            {report.riesgos.map((item, idx) => (
              <li key={idx} className="rounded-xl bg-red-50/50 border border-red-200/70 px-3.5 py-2.5 text-xs leading-relaxed">
                {item}
              </li>
            ))}
          </ul>
        </div>

        {/* 4. Oportunidades */}
        <div
          data-testid="health-section-oportunidades"
          className="rounded-2xl bg-white border border-slate-200 p-5"
        >
          <div className="flex items-center gap-2 text-[#2563eb]">
            <Lightbulb className="h-5 w-5" />
            <h2 className="text-base font-bold text-slate-900">Oportunidades</h2>
          </div>
          <ul className="mt-3 space-y-2 text-sm text-slate-700">
            {report.oportunidades.map((item, idx) => (
              <li key={idx} className="rounded-xl bg-sky-50/60 border border-sky-200/70 px-3.5 py-2.5 text-xs leading-relaxed">
                {item}
              </li>
            ))}
          </ul>
        </div>

        {/* 5. Comparación evolutiva */}
        <div
          data-testid="health-section-evolucion"
          className="rounded-2xl bg-white border border-slate-200 p-5"
        >
          <div className="flex items-center gap-2 text-slate-800">
            <TrendingUp className="h-5 w-5 text-[#2563eb]" />
            <h2 className="text-base font-bold text-slate-900">Comparación evolutiva</h2>
          </div>
          <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50">
            {report.comparacionEvolutiva.map((row) => (
              <div key={row.label} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-800">{row.label}</div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    Anterior: {row.previousValue} · {row.deltaText}
                  </div>
                </div>
                <div className="text-sm font-extrabold text-slate-900 tabular-nums shrink-0">
                  {row.currentValue}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 6. Recomendaciones accionables */}
        <div
          data-testid="health-section-recomendaciones"
          className="rounded-2xl bg-white border border-slate-200 p-5"
        >
          <div className="flex items-center gap-2 text-slate-800">
            <Activity className="h-5 w-5 text-[#2563eb]" />
            <h2 className="text-base font-bold text-slate-900">Recomendaciones accionables</h2>
          </div>
          <div className="mt-3 space-y-2.5">
            {report.recomendacionesAccionables.map((rec) => (
              <div
                key={rec.id}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                        rec.priority === 'high'
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : rec.priority === 'medium'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {rec.priority === 'high' ? 'Alta' : rec.priority === 'medium' ? 'Media' : 'Sugerencia'}
                    </span>
                    <h3 className="text-xs font-bold text-slate-900">{rec.title}</h3>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">{rec.detail}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab(rec.targetTab as AppTab)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-[#2563eb] hover:bg-blue-50 min-h-[38px] whitespace-nowrap cursor-pointer shrink-0"
                >
                  {rec.actionLabel}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
