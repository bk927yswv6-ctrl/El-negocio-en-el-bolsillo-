import React, { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Clock, HelpCircle, Search, Wrench } from 'lucide-react';
import {
  filterHelpTopics,
  HELP_CATEGORIES,
  type HelpCategoryId,
  type HelpTopicAvailability,
} from '../domain/stage6HelpCenter';

function AvailabilityTag({ status }: { status: HelpTopicAvailability }) {
  if (status === 'Disponible') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Disponible
      </span>
    );
  }
  if (status === 'Parcialmente disponible') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
        <Wrench className="h-3.5 w-3.5" />
        Parcialmente disponible
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
      <Clock className="h-3.5 w-3.5" />
      En preparación
    </span>
  );
}

export const HelpCenterView: React.FC = () => {
  const [queryText, setQueryText] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<HelpCategoryId | 'all'>('all');

  const topics = useMemo(
    () => filterHelpTopics(queryText, selectedCategory),
    [queryText, selectedCategory]
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
          Centro de Ayuda y Aprendizaje
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Guías paso a paso en español, preguntas frecuentes y transparencia sobre funciones activas o en preparación.
        </p>
      </div>

      {/* Search & Category Tabs */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Buscar guía (ej: caja, ticket, margen, código de barras, respaldo, AFIP)..."
            aria-label="Buscar tema de ayuda"
            className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 py-2.5 text-sm min-h-[44px]"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`rounded-xl px-3 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap cursor-pointer border ${
              selectedCategory === 'all'
                ? 'bg-[#2563eb] text-white border-[#2563eb]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            Todos los temas
          </button>
          {HELP_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`rounded-xl px-3 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap cursor-pointer border ${
                selectedCategory === cat.id
                  ? 'bg-[#2563eb] text-white border-[#2563eb]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </section>

      {/* Topics Grid */}
      {topics.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-2">
          <HelpCircle className="h-8 w-8 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-800">
            No encontramos guías con "{queryText}"
          </p>
          <p className="text-xs text-slate-500">
            Probá buscar con términos más generales como "venta", "stock", "cliente" o "respaldo".
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {topics.map((topic) => (
            <article
              key={topic.id}
              className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <BookOpen className="h-3.5 w-3.5 text-[#2563eb] shrink-0" />
                  <span>{topic.categoryLabel}</span>
                </div>
                <AvailabilityTag status={topic.availability} />
              </div>

              <div>
                <h2 className="text-base font-bold text-slate-900">{topic.title}</h2>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">{topic.summary}</p>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-100 p-3.5 space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Pasos recomendados
                </div>
                <ol className="text-xs text-slate-700 space-y-1 list-decimal pl-4">
                  {topic.steps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>

              {topic.faqs.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {topic.faqs.map((faq, i) => (
                    <div key={i} className="text-xs">
                      <div className="font-semibold text-slate-900">{faq.q}</div>
                      <div className="text-slate-600 mt-0.5">{faq.a}</div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
