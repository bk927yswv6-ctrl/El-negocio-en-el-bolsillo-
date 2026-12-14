import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Database,
  MessageCircle,
  PlusCircle,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  canManageOperations,
  canViewStaffEconomics,
  type AttendanceRecord,
  type Business,
  type BusinessFiscalProfile,
  type CashSession,
  type Client,
  type ClientPayment,
  type CommunicationRecord,
  type CompetitorPriceEntry,
  type Employee,
  type Expense,
  type MarketCompetitor,
  type MemberRole,
  type Order,
  type PriceHistoryEntry,
  type Product,
  type Purchase,
  type Sale,
  type SaleItem,
  type ShoppingListItem,
  type StaffPayment,
  type StaffRequest,
  type StaffTask,
  type Supplier,
  type SupplierSchedule,
  type SupplyConsumptionProfile,
  type TaxObligationRecord,
  type WorkSchedule,
} from '../domain/types';
import type { MergedBusinessAlert } from '../domain/stage6Alerts';
import {
  COPILOT_SUGGESTED_QUESTIONS,
  LocalGroundedCopilotAdapter,
  buildGuidedHiringCopilotResponse,
  type CopilotCommunicationDraft,
  type CopilotResponse,
  type CopilotSuggestedAction,
} from '../domain/stage6Copilot';
import {
  ARGENTINE_CCT_CATALOG,
  getCctById,
  recommendCctByStoreActivity,
  resolveCctScale,
} from '../domain/stage9LaborCatalog';
import {
  STORE_ACTIVITY_LABELS,
  type StoreActivityType,
} from '../domain/types';
import { fetchProductRankingFromRecentSales } from '../firebase/salesService';
import { getFriendlyErrorMessage } from '../firebase/errors';
import type { AppTab } from './AppShell';
import { LuxyAvatar } from './LuxyAvatar';

interface CopilotViewProps {
  business: Business;
  products: Product[];
  sales: Sale[];
  expenses: Expense[];
  purchases: Purchase[];
  clients: Client[];
  orders: Order[];
  cashSessions: CashSession[];
  alerts: MergedBusinessAlert[];
  suppliers?: Supplier[];
  priceHistory?: PriceHistoryEntry[];
  supplierSchedules?: SupplierSchedule[];
  shoppingList?: ShoppingListItem[];
  communications?: CommunicationRecord[];
  clientPayments?: ClientPayment[];
  role?: MemberRole;
  userId?: string;
  employees?: Employee[];
  workSchedules?: WorkSchedule[];
  attendanceRecords?: AttendanceRecord[];
  staffRequests?: StaffRequest[];
  staffTasks?: StaffTask[];
  staffPayments?: StaffPayment[];
  fiscalProfile?: BusinessFiscalProfile | null;
  taxObligations?: TaxObligationRecord[];
  marketCompetitors?: MarketCompetitor[];
  competitorPrices?: CompetitorPriceEntry[];
  supplyProfiles?: SupplyConsumptionProfile[];
  pendingOfflineCount?: number;
  initialQuestion?: string | null;
  onConsumeInitialQuestion?: () => void;
  onNavigateTab: (tab: AppTab) => void;
  onOpenCommunicationDraft?: (draft: CopilotCommunicationDraft) => void;
  isolatedMode?: boolean;
  isolatedSalesWithItems?: Array<{ sale: Sale; items: SaleItem[] }>;
}

interface ChatTurn {
  id: string;
  question: string | null;
  response: CopilotResponse;
  askedAtLabel: string;
}

const copilotAdapter = new LocalGroundedCopilotAdapter();

function mapSuggestedActionTab(tab: CopilotSuggestedAction['tab']): AppTab {
  switch (tab) {
    case 'pos':
      return 'sales';
    case 'catalog':
      return 'products';
    case 'finance':
      return 'cash';
    case 'finances':
      return 'finances';
    case 'health':
      return 'health';
    case 'purchasing':
      return 'purchasing';
    case 'reports':
      return 'reports';
    case 'alerts':
      return 'alerts';
    case 'communications':
      return 'communications';
    case 'intelligence':
      return 'intelligence';
    case 'staff':
      return 'staff';
    case 'more':
    default:
      return 'more';
  }
}

function formatTurnTime(date: Date): string {
  return new Intl.DateTimeFormat('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export const CopilotView: React.FC<CopilotViewProps> = ({
  business,
  products,
  sales,
  expenses,
  purchases,
  clients,
  orders,
  cashSessions,
  alerts,
  suppliers,
  priceHistory,
  supplierSchedules,
  shoppingList,
  communications,
  clientPayments,
  role = 'owner',
  userId,
  employees,
  workSchedules,
  attendanceRecords,
  staffRequests,
  staffTasks,
  staffPayments,
  fiscalProfile,
  taxObligations,
  marketCompetitors,
  competitorPrices,
  supplyProfiles,
  pendingOfflineCount,
  initialQuestion,
  onConsumeInitialQuestion,
  onNavigateTab,
  onOpenCommunicationDraft,
  isolatedMode = false,
  isolatedSalesWithItems,
}) => {
  const [questionInput, setQuestionInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingItems, setLoadingItems] = useState(false);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const [loadedSalesWithItems, setLoadedSalesWithItems] = useState<
    Array<{ sale: Sale; items: SaleItem[] }> | undefined
  >(undefined);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [welcomeTurn, setWelcomeTurn] = useState<ChatTurn | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizStep, setWizStep] = useState<number>(1);
  const [wizActivity, setWizActivity] = useState<StoreActivityType>('supermercado');
  const [wizCctId, setWizCctId] = useState<string>('cct-130-75');
  const [wizCatId, setWizCatId] = useState<string>('130-cajero-a');
  const [wizWorkday, setWizWorkday] = useState<'full_time' | 'part_time'>('full_time');
  const [wizWeeklyHours, setWizWeeklyHours] = useState<number>(48);
  const [wizSeniorityYears, setWizSeniorityYears] = useState<number>(0);
  const [wizPresentismo, setWizPresentismo] = useState<boolean>(true);
  const [wizFalloCaja, setWizFalloCaja] = useState<boolean>(true);
  const [wizZone, setWizZone] = useState<string>('Buenos Aires / General');
  const chatFeedRef = useRef<HTMLDivElement | null>(null);

  const effectiveSalesWithItems = isolatedSalesWithItems ?? loadedSalesWithItems;
  const isEmployeePortalOnly = role === 'employee';
  const showEconomicsChips = canViewStaffEconomics(role);
  const canManageBusinessOps = canManageOperations(role);

  const visibleSuggestedQuestions = useMemo(() => {
    if (isEmployeePortalOnly) {
      return [
        '¿Quién trabaja mañana?',
        '¿Cómo quedaron organizados los turnos de esta semana?',
        '¿Qué tareas están pendientes?',
        '¿Cuántas horas trabajó este mes?',
        '¿Hay solicitudes de permiso pendientes?',
      ];
    }
    return COPILOT_SUGGESTED_QUESTIONS.filter((q) => {
      const low = q.toLowerCase();
      if (!showEconomicsChips) {
        if (
          low.includes('adelant') ||
          low.includes('contratar') ||
          low.includes('escala salarial') ||
          low.includes('horas extras') ||
          low.includes('aguinaldo') ||
          low.includes('media jornada')
        ) {
          return false;
        }
      }
      if (!canManageBusinessOps) {
        if (
          low.includes('flujo de caja') ||
          low.includes('punto de equilibrio') ||
          low.includes('impositivos') ||
          low.includes('competencia')
        ) {
          return false;
        }
      }
      return true;
    });
  }, [isEmployeePortalOnly, showEconomicsChips, canManageBusinessOps]);

  const copilotContext = useMemo(
    () => ({
      business,
      products,
      sales,
      salesWithItems: effectiveSalesWithItems,
      expenses,
      purchases,
      clients,
      orders,
      cashSessions,
      alerts,
      suppliers,
      priceHistory,
      supplierSchedules,
      shoppingList,
      communications,
      clientPayments,
      employees,
      workSchedules,
      attendanceRecords,
      staffRequests,
      staffTasks,
      staffPayments,
      fiscalProfile: canManageBusinessOps ? fiscalProfile : null,
      taxObligations: canManageBusinessOps ? taxObligations : [],
      marketCompetitors: canManageBusinessOps ? marketCompetitors : [],
      competitorPrices: canManageBusinessOps ? competitorPrices : [],
      supplyProfiles,
      pendingOfflineCount,
      actorRole: role,
      actorUserId: userId,
    }),
    [
      business,
      products,
      sales,
      effectiveSalesWithItems,
      expenses,
      purchases,
      clients,
      orders,
      cashSessions,
      alerts,
      suppliers,
      priceHistory,
      supplierSchedules,
      shoppingList,
      communications,
      clientPayments,
      employees,
      workSchedules,
      attendanceRecords,
      staffRequests,
      staffTasks,
      staffPayments,
      fiscalProfile,
      taxObligations,
      marketCompetitors,
      competitorPrices,
      supplyProfiles,
      pendingOfflineCount,
      canManageBusinessOps,
      role,
      userId,
    ]
  );

  useEffect(() => {
    let active = true;
    const initialPrompt = isEmployeePortalOnly
      ? '¿Qué tareas están pendientes?'
      : 'Resumen general del negocio';
    void copilotAdapter.ask(initialPrompt, copilotContext).then((res) => {
      if (!active) return;
      setWelcomeTurn({
        id: 'luxy-welcome',
        question: null,
        response: res,
        askedAtLabel: formatTurnTime(new Date()),
      });
    });
    return () => {
      active = false;
    };
  }, [copilotContext]);

  useEffect(() => {
    if (turns.length > 0 && chatFeedRef.current) {
      chatFeedRef.current.scrollTo({
        top: chatFeedRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [turns.length, busy]);

  useEffect(() => {
    if (!initialQuestion) return;
    let active = true;
    void copilotAdapter.ask(initialQuestion, copilotContext).then((response) => {
      if (!active) return;
      setTurns((prev) => [
        ...prev,
        {
          id: response.id,
          question: initialQuestion,
          response,
          askedAtLabel: formatTurnTime(new Date()),
        },
      ]);
      onConsumeInitialQuestion?.();
    });
    return () => {
      active = false;
    };
  }, [initialQuestion, copilotContext, onConsumeInitialQuestion]);

  const askQuestion = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || busy) return;
    setQuestionInput('');
    setBusy(true);
    try {
      const response = await copilotAdapter.ask(trimmed, copilotContext);
      const nextTurn: ChatTurn = {
        id: response.id,
        question: trimmed,
        response,
        askedAtLabel: formatTurnTime(new Date()),
      };
      setTurns((prev) => [...prev, nextTurn]);
    } finally {
      setBusy(false);
    }
  };

  const handleLoadSaleItems = async () => {
    if (isolatedMode) return;
    setItemsError(null);
    setLoadingItems(true);
    try {
      const loaded = await fetchProductRankingFromRecentSales(business.id, sales, 25);
      setLoadedSalesWithItems(loaded);
    } catch (err) {
      setItemsError(getFriendlyErrorMessage(err));
    } finally {
      setLoadingItems(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void askQuestion(questionInput);
  };

  const handleResetChat = () => {
    setTurns([]);
    setQuestionInput('');
  };

  const wizRecommendation = useMemo(
    () => recommendCctByStoreActivity({ activity: wizActivity, jobTitleHint: 'cajero' }),
    [wizActivity]
  );

  const wizCct = useMemo(() => getCctById(wizCctId) ?? ARGENTINE_CCT_CATALOG[0], [wizCctId]);
  const wizScale = useMemo(() => resolveCctScale(wizCct).scale, [wizCct]);

  const handleRunWizardEstimate = () => {
    if (!showEconomicsChips) return;
    const response = buildGuidedHiringCopilotResponse(
      {
        storeActivity: wizActivity,
        cctId: wizCctId,
        categoryId: wizCatId,
        workdayMode: wizWorkday,
        weeklyHours: wizWorkday === 'full_time' ? wizCct.standardWeeklyHours : wizWeeklyHours,
        seniorityYears: wizSeniorityYears,
        includePresentismo: wizPresentismo,
        includeFalloDeCaja: wizFalloCaja,
        isPymeEmployer: true,
        provinceOrZone: wizZone,
      },
      { business, actorRole: role }
    );
    setTurns((prev) => [
      ...prev,
      {
        id: response.id,
        question: response.question,
        response,
        askedAtLabel: formatTurnTime(new Date()),
      },
    ]);
    setWizardOpen(false);
  };

  const displayedTurns = welcomeTurn ? [welcomeTurn, ...turns] : turns;

  return (
    <div className="space-y-4 min-w-0 w-full">
      {/* Header Bar */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <LuxyAvatar size="md" badge />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900">
                Copiloto Luxy
              </h1>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2563EB] bg-sky-50 border border-sky-200 rounded-lg px-2 py-0.5">
                <Sparkles className="h-3 w-3" />
                Asistente de {business.name}
              </span>
            </div>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
              Preguntame sobre ventas, ganancia real, reposición, deudores, caja y comparativas mensuales sobre tus datos reales.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isolatedMode && !isEmployeePortalOnly && (
            <button
              type="button"
              disabled={loadingItems || sales.filter((s) => s.status !== 'voided').length === 0}
              onClick={() => void handleLoadSaleItems()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-[40px] whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#2563eb] ${loadingItems ? 'animate-spin' : ''}`} />
              {effectiveSalesWithItems
                ? `Ítems cargados (${effectiveSalesWithItems.length} vtas.)`
                : loadingItems
                  ? 'Analizando...'
                  : 'Enriquecer con ítems vendidos'}
            </button>
          )}
          {turns.length > 0 && (
            <button
              type="button"
              onClick={handleResetChat}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] whitespace-nowrap cursor-pointer"
            >
              <PlusCircle className="h-3.5 w-3.5 text-slate-500" />
              Nueva conversación
            </button>
          )}
          {!isEmployeePortalOnly && (
            <button
              type="button"
              onClick={() => onNavigateTab('communications')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50/80 px-3 py-2 text-xs font-semibold text-[#1E3A8A] hover:bg-sky-100 min-h-[40px] whitespace-nowrap cursor-pointer"
            >
              <MessageCircle className="h-3.5 w-3.5 text-[#2563eb]" />
              Centro WhatsApp
            </button>
          )}
          {showEconomicsChips && (
            <button
              type="button"
              data-testid="luxy-open-hiring-wizard-btn"
              onClick={() => {
                setWizardOpen((v) => !v);
                setWizStep(1);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] min-h-[40px] whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Simulador contratación (8 pasos)
            </button>
          )}
        </div>
      </div>

      {showEconomicsChips && wizardOpen && (
        <section
          data-testid="luxy-hiring-wizard"
          className="rounded-2xl bg-white border border-blue-200 p-4 sm:p-5 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                Guía progresiva de contratación y costo laboral (Paso {wizStep} de 8)
              </h2>
              <p className="text-xs text-slate-500">
                Evaluamos actividad del comercio, convenio, categoría, jornada, antigüedad y adicionales antes de estimar.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setWizardOpen(false)}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              Cerrar
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">1. Actividad del comercio</label>
              <select
                value={wizActivity}
                onChange={(e) => {
                  const act = e.target.value as StoreActivityType;
                  setWizActivity(act);
                  const rec = recommendCctByStoreActivity({ activity: act, jobTitleHint: 'cajero' });
                  setWizCctId(rec.primaryCctId);
                  setWizCatId(rec.suggestedCategoryId);
                  setWizStep(2);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[38px]"
              >
                {(Object.keys(STORE_ACTIVITY_LABELS) as StoreActivityType[]).map((k) => (
                  <option key={k} value={k}>
                    {STORE_ACTIVITY_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">2. Convenio sugerido</label>
              <select
                value={wizCctId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setWizCctId(nextId);
                  const nextCct = getCctById(nextId);
                  if (nextCct) {
                    setWizCatId(nextCct.scales[0]?.categories[0]?.id || '');
                    setWizWeeklyHours(
                      wizWorkday === 'full_time' ? nextCct.standardWeeklyHours : 24
                    );
                  }
                  setWizStep(3);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[38px]"
              >
                {ARGENTINE_CCT_CATALOG.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.number} — {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">3. Categoría laboral</label>
              <select
                value={wizCatId}
                onChange={(e) => {
                  setWizCatId(e.target.value);
                  setWizStep(4);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[38px]"
              >
                {wizScale.categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.code} — {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">4. Jornada laboral</label>
              <select
                value={wizWorkday}
                onChange={(e) => {
                  const mode = e.target.value as 'full_time' | 'part_time';
                  setWizWorkday(mode);
                  setWizWeeklyHours(mode === 'full_time' ? wizCct.standardWeeklyHours : 24);
                  setWizStep(5);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[38px]"
              >
                <option value="full_time">Jornada completa ({wizCct.standardWeeklyHours}h)</option>
                <option value="part_time">Tiempo parcial (proporcional)</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">5. Horas semanales</label>
              <input
                type="number"
                min={4}
                max={48}
                disabled={wizWorkday === 'full_time'}
                value={wizWorkday === 'full_time' ? wizCct.standardWeeklyHours : wizWeeklyHours}
                onChange={(e) => {
                  setWizWeeklyHours(Number(e.target.value));
                  setWizStep(6);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[38px] tabular-nums disabled:bg-slate-100"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">6. Antigüedad (años)</label>
              <input
                type="number"
                min={0}
                max={45}
                value={wizSeniorityYears}
                onChange={(e) => {
                  setWizSeniorityYears(Number(e.target.value));
                  setWizStep(7);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[38px] tabular-nums"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">7. Adicionales</label>
              <div className="flex flex-col gap-1 pt-1">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={wizPresentismo}
                    onChange={(e) => {
                      setWizPresentismo(e.target.checked);
                      setWizStep(8);
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                  />
                  <span>Presentismo</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={wizFalloCaja}
                    onChange={(e) => {
                      setWizFalloCaja(e.target.checked);
                      setWizStep(8);
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                  />
                  <span>Fallo de caja (si maneja dinero)</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">8. Provincia / Zona</label>
              <input
                type="text"
                maxLength={60}
                value={wizZone}
                onChange={(e) => {
                  setWizZone(e.target.value);
                  setWizStep(8);
                }}
                placeholder="Ej: Buenos Aires / Patagonia"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[38px]"
              />
            </div>
          </div>

          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2 text-[11px] text-amber-950">
            <strong>Encuadramiento sugerido:</strong> {wizRecommendation.explanation} {wizRecommendation.professionalWarning}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              data-testid="luxy-wizard-calculate-btn"
              onClick={handleRunWizardEstimate}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-bold text-white hover:bg-[#1d4ed8] min-h-[40px] cursor-pointer"
            >
              Calcular presupuesto orientativo en Luxy
            </button>
          </div>
        </section>
      )}

      {/* Grounded Spark Notice */}
      <div className="rounded-xl bg-blue-50/70 border border-blue-200/80 px-4 py-2.5 flex items-start gap-2.5 text-xs text-slate-700">
        <Database className="h-4 w-4 text-[#2563eb] shrink-0 mt-0.5" />
        <span>
          <strong className="text-slate-900">Motor verificado en tiempo real (Spark $0):</strong>{' '}
          Luxy consulta las colecciones de {business.name} sin inventar cifras ni exponer claves en el navegador, distinguiendo hechos registrados, estimaciones y próximos pasos.
        </span>
      </div>

      {itemsError && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
          {itemsError}
        </div>
      )}

      {/* Chronological Conversation Container */}
      <section
        aria-label="Conversación con Luxy"
        className="rounded-2xl bg-white border border-slate-200 flex flex-col overflow-hidden min-w-0 w-full"
      >
        {/* Scrollable Message Thread */}
        <div
          ref={chatFeedRef}
          data-testid="luxy-chat-feed"
          className="p-4 sm:p-6 space-y-6 max-h-[58vh] min-h-[320px] overflow-y-auto bg-slate-50/40"
        >
          {displayedTurns.map((turn) => {
            const res = turn.response;
            const isWelcome = turn.question === null;
            return (
              <div key={turn.id} className="space-y-4">
                {/* User Message Bubble */}
                {turn.question && (
                  <div className="flex justify-end">
                    <div className="max-w-[88%] sm:max-w-xl rounded-2xl rounded-tr-xs bg-[#2563eb] text-white px-4 py-3 shadow-xs">
                      <p className="text-sm font-medium leading-relaxed">{turn.question}</p>
                      <div className="mt-1 text-[10px] text-blue-100 text-right tabular-nums">
                        Vos · {turn.askedAtLabel}
                      </div>
                    </div>
                  </div>
                )}

                {/* Luxy Assistant Message */}
                <div className="flex items-start gap-3">
                  <LuxyAvatar size="sm" className="mt-0.5" />
                  <div className="flex-1 min-w-0 rounded-2xl rounded-tl-xs bg-white border border-slate-200 p-4 sm:p-5 shadow-xs space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-extrabold text-[#1E3A8A]">Luxy</span>
                        <span className="text-[11px] text-slate-400">·</span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {isWelcome ? 'Resumen inicial del comercio' : turn.askedAtLabel}
                        </span>
                      </div>
                    </div>

                    <h2 className="text-base font-extrabold text-slate-900 leading-snug">
                      {res.headline}
                    </h2>

                    {res.insufficientDataNote && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                        <span>{res.insufficientDataNote}</span>
                      </div>
                    )}

                    {/* Structured Table Breakdown if available */}
                    {res.tableRows && res.tableRows.length > 0 && (
                      <div className="rounded-xl border border-slate-200 overflow-hidden">
                        <div className="divide-y divide-slate-100 text-xs">
                          {res.tableRows.map((row, idx) => (
                            <div
                              key={idx}
                              className="px-3.5 py-2 flex items-center justify-between gap-3 bg-slate-50/50"
                            >
                              <div className="min-w-0">
                                <span className="font-semibold text-slate-800">{row.label}</span>
                                {row.note && (
                                  <span className="ml-2 text-slate-500">({row.note})</span>
                                )}
                              </div>
                              <span className="font-bold text-slate-900 tabular-nums shrink-0">
                                {row.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Facts / Estimates / Actions */}
                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-1.5">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                          Hechos reales
                        </div>
                        <ul className="text-xs text-slate-700 space-y-1.5 leading-relaxed">
                          {res.facts.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>

                      <div className="rounded-xl bg-sky-50/60 border border-sky-200/70 p-3.5 space-y-1.5">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-sky-900">
                          Contexto y criterio
                        </div>
                        {res.estimates.length === 0 ? (
                          <p className="text-xs text-slate-500">
                            Cálculo directo sobre los comprobantes registrados.
                          </p>
                        ) : (
                          <ul className="text-xs text-slate-700 space-y-1.5 leading-relaxed">
                            {res.estimates.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/80 p-3.5 space-y-1.5">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-900">
                          Próximo paso sugerido
                        </div>
                        <ul className="text-xs text-emerald-950 space-y-1.5 leading-relaxed">
                          {res.recommendations.map((item, idx) => (
                            <li key={idx}>· {item}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {/* Actionable Buttons + Sources */}
                    <div className="pt-2.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                      <span className="text-[11px] text-slate-500">
                        Fuentes: {res.sources.join(' · ')}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {res.suggestedCommunicationDraft && onOpenCommunicationDraft && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenCommunicationDraft(res.suggestedCommunicationDraft!)
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 min-h-[36px] whitespace-nowrap cursor-pointer"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Preparar mensaje en Comunicaciones
                          </button>
                        )}
                        {res.suggestedAction && (
                          <button
                            type="button"
                            onClick={() =>
                              onNavigateTab(mapSuggestedActionTab(res.suggestedAction!.tab))
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#2563eb] hover:bg-blue-50 min-h-[36px] whitespace-nowrap cursor-pointer"
                          >
                            {res.suggestedAction.label}
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {busy && (
            <div className="flex items-start gap-3">
              <LuxyAvatar size="sm" />
              <div className="rounded-2xl rounded-tl-xs bg-white border border-slate-200 px-4 py-3 text-xs font-semibold text-slate-600">
                Luxy está analizando tus datos...
              </div>
            </div>
          )}
        </div>

        {/* Sticky Composer + Quick Suggestions */}
        <div className="border-t border-slate-200 bg-white p-4 sm:p-5 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {visibleSuggestedQuestions.map((q) => (
              <button
                key={q}
                type="button"
                disabled={busy}
                onClick={() => void askQuestion(q)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:border-blue-200 hover:text-[#2563eb] transition min-h-[34px] cursor-pointer text-left"
              >
                {q}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder="Preguntale a Luxy: ¿Cuánto vendí hoy?, ¿Qué clientes dejaron de comprar?, ¿Qué reponer?"
              aria-label="Hacer una consulta al Copiloto Luxy"
              className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm min-h-[46px] focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            <button
              type="submit"
              disabled={busy || !questionInput.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[46px] whitespace-nowrap cursor-pointer"
            >
              <Send className="h-4 w-4" />
              Preguntar a Luxy
            </button>
          </form>
        </div>
      </section>
    </div>
  );
};
