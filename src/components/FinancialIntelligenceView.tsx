import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Calculator,
  CheckCircle2,
  ExternalLink,
  Info,
  Landmark,
  Plus,
  RefreshCw,
  Scale,
  ShieldAlert,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  ARGENTINA_JURISDICTION_LABELS,
  canManageOperations,
  canManageSettings,
  canViewStaffEconomics,
  IIBB_CONDITION_LABELS,
  TAX_OBLIGATION_CATEGORY_LABELS,
  TAX_OBLIGATION_STATUS_LABELS,
  TAX_REGIME_LABELS,
  type ArgentinaJurisdiction,
  type Business,
  type BusinessFiscalProfile,
  type CashSession,
  type Client,
  type Expense,
  type IibbConditionType,
  type MemberRole,
  type Product,
  type Purchase,
  type Sale,
  type StaffPayment,
  type SupplierSchedule,
  type TaxObligationCategory,
  type TaxObligationRecord,
  type TaxObligationStatus,
  type TaxRegimeType,
} from '../domain/types';
import { formatMoney, parseNonNegativeNumber } from '../domain/validation';
import { getTodayIsoDate } from '../domain/stage2Validation';
import {
  ARGENTINA_TAX_REGIME_GUIDES,
  computeBreakEvenAnalysis,
  computeCashflowProjection,
  generateArgentineTaxObligationsSchedule,
  TAX_DISCLAIMER_NOTICE,
  type CashflowHorizonDays,
} from '../domain/financialIntelligence';
import {
  deleteTaxObligation,
  saveFiscalProfile,
  seedTaxObligationsBatch,
  updateTaxObligationStatus,
  upsertTaxObligation,
} from '../firebase/financialIntelligenceService';
import { getFriendlyErrorMessage } from '../firebase/errors';
import type { AppTab } from './AppShell';

export interface FinancialIsolatedHandlers {
  onSaveFiscalProfile: (profile: BusinessFiscalProfile) => void;
  onSeedTaxObligations: (items: TaxObligationRecord[]) => void;
  onUpsertTaxObligation: (item: TaxObligationRecord) => void;
  onUpdateTaxStatus: (id: string, status: TaxObligationStatus, paidAtIso?: string) => void;
  onDeleteTaxObligation: (id: string) => void;
}

interface FinancialIntelligenceViewProps {
  business: Business;
  userId: string;
  role: MemberRole;
  products: Product[];
  sales: Sale[];
  cashSessions: CashSession[];
  purchases: Purchase[];
  expenses: Expense[];
  supplierSchedules: SupplierSchedule[];
  clients: Client[];
  staffPayments: StaffPayment[];
  fiscalProfile: BusinessFiscalProfile | null;
  taxObligations: TaxObligationRecord[];
  onNavigateTab?: (tab: AppTab) => void;
  isolatedMode?: boolean;
  isolatedHandlers?: FinancialIsolatedHandlers;
}

type FinanceSubTab = 'cashflow' | 'breakeven' | 'taxes';

const MONOTRIBUTO_CATEGORIES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];

export const FinancialIntelligenceView: React.FC<FinancialIntelligenceViewProps> = ({
  business,
  userId,
  role,
  products,
  sales,
  cashSessions,
  purchases,
  expenses,
  supplierSchedules,
  clients,
  staffPayments,
  fiscalProfile,
  taxObligations,
  onNavigateTab,
  isolatedMode = false,
  isolatedHandlers,
}) => {
  const [subTab, setSubTab] = useState<FinanceSubTab>('cashflow');
  const canEditProfile = canManageSettings(role);
  const canEditObligations = canManageOperations(role);
  const canViewPayroll = canViewStaffEconomics(role);
  const todayIso = getTodayIsoDate();

  // ---------------- Cashflow State ----------------
  const [horizonDays, setHorizonDays] = useState<CashflowHorizonDays>(15);
  const [manualOpeningCashInput, setManualOpeningCashInput] = useState('');
  const [includeReceivables, setIncludeReceivables] = useState(true);
  const [includeRecurringExpenses, setIncludeRecurringExpenses] = useState(true);
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);

  const manualOpeningOverride = useMemo(() => {
    if (!manualOpeningCashInput.trim()) return null;
    return parseNonNegativeNumber(manualOpeningCashInput);
  }, [manualOpeningCashInput]);

  const cashflow = useMemo(
    () =>
      computeCashflowProjection({
        horizonDays,
        sales,
        cashSessions,
        purchases,
        expenses,
        supplierSchedules,
        clients,
        taxObligations,
        staffPayments: canViewPayroll ? staffPayments : [],
        fiscalProfile,
        canViewPayroll,
        manualOpeningCashOverride: manualOpeningOverride,
        includeReceivablesEstimate: includeReceivables,
        includeRecurringExpenses,
      }),
    [
      horizonDays,
      sales,
      cashSessions,
      purchases,
      expenses,
      supplierSchedules,
      clients,
      taxObligations,
      staffPayments,
      canViewPayroll,
      fiscalProfile,
      manualOpeningOverride,
      includeReceivables,
      includeRecurringExpenses,
    ]
  );

  // ---------------- Break-Even State ----------------
  const [openDaysPerMonth, setOpenDaysPerMonth] = useState(26);
  const [manualFixedInput, setManualFixedInput] = useState('');
  const [manualVarPctInput, setManualVarPctInput] = useState('');
  const [whatIfPricePct, setWhatIfPricePct] = useState(0);
  const [whatIfFixedPct, setWhatIfFixedPct] = useState(0);
  const [whatIfCostPct, setWhatIfCostPct] = useState(0);

  const manualFixedOverride = useMemo(() => {
    if (!manualFixedInput.trim()) return null;
    return parseNonNegativeNumber(manualFixedInput);
  }, [manualFixedInput]);

  const manualVarPctOverride = useMemo(() => {
    if (!manualVarPctInput.trim()) return null;
    const val = parseNonNegativeNumber(manualVarPctInput);
    if (val === null) return null;
    return Math.min(95, Math.max(1, val));
  }, [manualVarPctInput]);

  const breakEven = useMemo(
    () =>
      computeBreakEvenAnalysis({
        products,
        sales,
        expenses,
        staffPayments: canViewPayroll ? staffPayments : [],
        fiscalProfile,
        canViewPayroll,
        openDaysPerMonth,
        manualFixedCostMonthly: manualFixedOverride,
        manualVariableCostPct: manualVarPctOverride,
        whatIfPriceDeltaPct: whatIfPricePct,
        whatIfFixedCostDeltaPct: whatIfFixedPct,
        whatIfUnitCostDeltaPct: whatIfCostPct,
      }),
    [
      products,
      sales,
      expenses,
      staffPayments,
      canViewPayroll,
      fiscalProfile,
      openDaysPerMonth,
      manualFixedOverride,
      manualVarPctOverride,
      whatIfPricePct,
      whatIfFixedPct,
      whatIfCostPct,
    ]
  );

  // ---------------- Argentine Fiscal Profile & Taxes State ----------------
  const [taxRegime, setTaxRegime] = useState<TaxRegimeType>(
    fiscalProfile?.taxRegime ?? 'monotributo'
  );
  const [monoCat, setMonoCat] = useState(fiscalProfile?.monotributoCategory ?? 'C');
  const [jurisdiction, setJurisdiction] = useState<ArgentinaJurisdiction>(
    fiscalProfile?.jurisdiction ?? 'buenos_aires_arba'
  );
  const [iibbCondition, setIibbCondition] = useState<IibbConditionType>(
    fiscalProfile?.iibbCondition ?? 'local'
  );
  const [hasEmployees, setHasEmployees] = useState<boolean>(
    fiscalProfile?.hasEmployees ?? false
  );
  const [cuitDigitInput, setCuitDigitInput] = useState(
    fiscalProfile?.cuitLastDigit !== undefined ? String(fiscalProfile.cuitLastDigit) : '0'
  );
  const [monthlyFixedProfileInput, setMonthlyFixedProfileInput] = useState(
    fiscalProfile?.monthlyRecurringFixedEstimate !== undefined
      ? String(fiscalProfile.monthlyRecurringFixedEstimate)
      : ''
  );
  const [cashReserveProfileInput, setCashReserveProfileInput] = useState(
    fiscalProfile?.initialCashReserve !== undefined ? String(fiscalProfile.initialCashReserve) : ''
  );
  const [fiscalNotes, setFiscalNotes] = useState(fiscalProfile?.notes ?? '');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    if (!fiscalProfile) return;
    setTaxRegime(fiscalProfile.taxRegime);
    setMonoCat(fiscalProfile.monotributoCategory ?? 'C');
    setJurisdiction(fiscalProfile.jurisdiction);
    setIibbCondition(fiscalProfile.iibbCondition);
    setHasEmployees(fiscalProfile.hasEmployees);
    setCuitDigitInput(
      fiscalProfile.cuitLastDigit !== undefined ? String(fiscalProfile.cuitLastDigit) : '0'
    );
    setMonthlyFixedProfileInput(
      fiscalProfile.monthlyRecurringFixedEstimate !== undefined
        ? String(fiscalProfile.monthlyRecurringFixedEstimate)
        : ''
    );
    setCashReserveProfileInput(
      fiscalProfile.initialCashReserve !== undefined ? String(fiscalProfile.initialCashReserve) : ''
    );
    setFiscalNotes(fiscalProfile.notes ?? '');
  }, [fiscalProfile]);

  // Manual obligation creation
  const [obTitle, setObTitle] = useState('');
  const [obCategory, setObCategory] = useState<TaxObligationCategory>('monotributo');
  const [obPeriod, setObPeriod] = useState(todayIso.slice(0, 7));
  const [obDueDate, setObDueDate] = useState(todayIso);
  const [obAmount, setObAmount] = useState('');
  const [obNotes, setObNotes] = useState('');
  const [taxBusy, setTaxBusy] = useState(false);
  const [taxStatusFilter, setTaxStatusFilter] = useState<'all' | TaxObligationStatus>('all');
  const [taxFeedback, setTaxFeedback] = useState<string | null>(null);
  const [taxError, setTaxError] = useState<string | null>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditProfile) return;
    setProfileError(null);
    setProfileFeedback(null);

    const parsedDigit = Number.parseInt(cuitDigitInput, 10);
    const cuitLastDigit =
      Number.isInteger(parsedDigit) && parsedDigit >= 0 && parsedDigit <= 9 ? parsedDigit : 0;
    const fixedEst = monthlyFixedProfileInput.trim()
      ? parseNonNegativeNumber(monthlyFixedProfileInput)
      : undefined;
    const reserveEst = cashReserveProfileInput.trim()
      ? parseNonNegativeNumber(cashReserveProfileInput)
      : undefined;

    if (fixedEst === null || reserveEst === null) {
      setProfileError('Verificá que los montos estimados sean números válidos mayores o iguales a 0.');
      return;
    }

    const payload = {
      taxRegime,
      monotributoCategory: taxRegime === 'monotributo' ? monoCat : undefined,
      jurisdiction,
      iibbCondition,
      hasEmployees,
      cuitLastDigit,
      monthlyRecurringFixedEstimate: fixedEst,
      initialCashReserve: reserveEst,
      notes: fiscalNotes.trim() || undefined,
    };

    setProfileBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        const ts = new Date();
        isolatedHandlers.onSaveFiscalProfile({
          id: 'current',
          ...payload,
          updatedBy: userId,
          createdAt: fiscalProfile?.createdAt ?? ts,
          updatedAt: ts,
        });
        setProfileFeedback('Perfil fiscal actualizado en entorno aislado.');
      } else {
        await saveFiscalProfile(business.id, userId, role, payload);
        setProfileFeedback('Perfil fiscal guardado en Cloud Firestore.');
      }
    } catch (err) {
      setProfileError(getFriendlyErrorMessage(err));
    } finally {
      setProfileBusy(false);
    }
  };

  const handleSeedSchedule = async () => {
    if (!canEditObligations) return;
    setTaxError(null);
    setTaxFeedback(null);
    const parsedDigit = Number.parseInt(cuitDigitInput, 10);
    const drafts = generateArgentineTaxObligationsSchedule({
      profile: {
        taxRegime,
        monotributoCategory: taxRegime === 'monotributo' ? monoCat : undefined,
        jurisdiction,
        iibbCondition,
        hasEmployees,
        cuitLastDigit: Number.isInteger(parsedDigit) ? parsedDigit : 0,
      },
      monthsAhead: 3,
      existingObligations: taxObligations,
    });

    if (drafts.length === 0) {
      setTaxFeedback('Los próximos 3 meses ya están generados según tu configuración actual.');
      return;
    }

    setTaxBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        const ts = new Date();
        isolatedHandlers.onSeedTaxObligations(
          drafts.map((d) => ({
            ...d,
            updatedBy: userId,
            createdAt: ts,
            updatedAt: ts,
          }))
        );
        setTaxFeedback(`Se agregaron ${drafts.length} vencimiento(s) orientativos para los próximos 3 meses.`);
      } else {
        const count = await seedTaxObligationsBatch(business.id, userId, role, drafts);
        setTaxFeedback(
          count > 0
            ? `Se generaron ${count} vencimiento(s) orientativos en Firestore.`
            : 'No hubo nuevos vencimientos por generar.'
        );
      }
    } catch (err) {
      setTaxError(getFriendlyErrorMessage(err));
    } finally {
      setTaxBusy(false);
    }
  };

  const handleCreateObligation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditObligations) return;
    setTaxError(null);
    setTaxFeedback(null);

    if (!obTitle.trim()) {
      setTaxError('Ingresá un título para el vencimiento.');
      return;
    }
    const amt = obAmount.trim() ? parseNonNegativeNumber(obAmount) : 0;
    if (amt === null) {
      setTaxError('El importe estimado debe ser un número válido >= 0.');
      return;
    }

    setTaxBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        const ts = new Date();
        isolatedHandlers.onUpsertTaxObligation({
          id: `tax-man-${Date.now()}`,
          title: obTitle.trim(),
          category: obCategory,
          periodLabel: obPeriod.trim() || obDueDate.slice(0, 7),
          dueDate: obDueDate,
          estimatedAmount: amt,
          status: 'pending',
          notes: obNotes.trim() || undefined,
          updatedBy: userId,
          createdAt: ts,
          updatedAt: ts,
        });
      } else {
        await upsertTaxObligation(business.id, userId, role, {
          title: obTitle.trim(),
          category: obCategory,
          periodLabel: obPeriod.trim() || obDueDate.slice(0, 7),
          dueDate: obDueDate,
          estimatedAmount: amt,
          status: 'pending',
          notes: obNotes.trim() || undefined,
        });
      }
      setObTitle('');
      setObAmount('');
      setObNotes('');
      setTaxFeedback('Vencimiento agregado al calendario fiscal.');
    } catch (err) {
      setTaxError(getFriendlyErrorMessage(err));
    } finally {
      setTaxBusy(false);
    }
  };

  const handleToggleObligationStatus = async (
    item: TaxObligationRecord,
    nextStatus: TaxObligationStatus
  ) => {
    if (!canEditObligations) return;
    setTaxError(null);
    const paidAtIso = nextStatus === 'paid' ? todayIso : undefined;
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onUpdateTaxStatus(item.id, nextStatus, paidAtIso);
      } else {
        await updateTaxObligationStatus(business.id, userId, role, item, nextStatus, paidAtIso);
      }
    } catch (err) {
      setTaxError(getFriendlyErrorMessage(err));
    }
  };

  const handleUpdateAmount = async (item: TaxObligationRecord, rawVal: string) => {
    if (!canEditObligations) return;
    const amt = parseNonNegativeNumber(rawVal);
    if (amt === null || amt === item.estimatedAmount) return;
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onUpsertTaxObligation({
          ...item,
          estimatedAmount: amt,
          updatedBy: userId,
          updatedAt: new Date(),
        });
      } else {
        await upsertTaxObligation(business.id, userId, role, {
          id: item.id,
          title: item.title,
          category: item.category,
          periodLabel: item.periodLabel,
          dueDate: item.dueDate,
          estimatedAmount: amt,
          status: item.status,
          paidAtIso: item.paidAtIso,
          officialPortalUrl: item.officialPortalUrl,
          notes: item.notes,
        });
      }
    } catch (err) {
      setTaxError(getFriendlyErrorMessage(err));
    }
  };

  const handleDeleteObligation = async (id: string) => {
    if (!canEditProfile) return;
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onDeleteTaxObligation(id);
      } else {
        await deleteTaxObligation(business.id, id);
      }
    } catch (err) {
      setTaxError(getFriendlyErrorMessage(err));
    }
  };

  const filteredObligations = useMemo(() => {
    const base = [...taxObligations].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    if (taxStatusFilter === 'all') return base;
    return base.filter((o) => o.status === taxStatusFilter);
  }, [taxObligations, taxStatusFilter]);

  const activeDayPoint =
    selectedDayIdx !== null && cashflow.timeline[selectedDayIdx]
      ? cashflow.timeline[selectedDayIdx]
      : cashflow.timeline[cashflow.timeline.length - 1] ?? null;

  // ---------------- Chart Geometry (Cashflow SVG) ----------------
  const chartGeometry = useMemo(() => {
    const width = 680;
    const height = 220;
    const padX = 42;
    const padY = 24;
    const pts = cashflow.timeline;
    if (pts.length === 0) {
      return { width, height, points: [], pathD: '', areaD: '', zeroY: height - padY };
    }
    const vals = [cashflow.openingLiquidCash, ...pts.map((p) => p.cumulativeBalance), 0];
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    const span = Math.max(1, maxVal - minVal);
    const toX = (idx: number) =>
      padX + (pts.length === 1 ? 0 : (idx / (pts.length - 1)) * (width - padX * 2));
    const toY = (val: number) =>
      padY + ((maxVal - val) / span) * (height - padY * 2);

    const coords = pts.map((p, i) => ({
      x: toX(i),
      y: toY(p.cumulativeBalance),
      point: p,
    }));

    const pathD = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const baseLineY = toY(0);
    const areaD =
      coords.length > 0
        ? `${pathD} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`
        : '';

    return {
      width,
      height,
      points: coords,
      pathD,
      areaD,
      zeroY: Math.min(height - padY, Math.max(padY, baseLineY)),
    };
  }, [cashflow.timeline, cashflow.openingLiquidCash]);

  const cashSourceLabel =
    cashflow.cashSource === 'session_open'
      ? 'Caja diaria abierta'
      : cashflow.cashSource === 'last_closed_session'
        ? 'Último cierre de caja'
        : cashflow.cashSource === 'manual_reserve'
          ? 'Saldo base manual'
          : 'Sin saldo inicial';

  return (
    <div className="space-y-6" data-testid="financial-intelligence-view">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
            Inteligencia Financiera
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {business.name} · Flujo de caja proyectado, punto de equilibrio y agenda tributaria de Argentina.
          </p>
        </div>
        {onNavigateTab && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('reports')}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              Reportes P&amp;L e IVA
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['cashflow', 'Flujo de caja 7/15/30d', Wallet],
            ['breakeven', 'Punto de equilibrio', Scale],
            ['taxes', 'Calendario impositivo Argentina', Landmark],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            data-testid={`finances-subtab-${id}`}
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] whitespace-nowrap cursor-pointer border ${
              subTab === id
                ? 'bg-[#2563eb] text-white border-[#2563eb]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {label}
          </button>
        ))}
      </div>

      {/* ==================== TAB 1: CASHFLOW 7/15/30D ==================== */}
      {subTab === 'cashflow' && (
        <div className="space-y-5" data-testid="finances-cashflow-panel">
          {/* Controls Strip */}
          <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-500 mr-1">Horizonte:</span>
              {([7, 15, 30] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  data-testid={`cashflow-horizon-${days}`}
                  onClick={() => {
                    setHorizonDays(days);
                    setSelectedDayIdx(null);
                  }}
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold min-h-[40px] whitespace-nowrap border cursor-pointer ${
                    horizonDays === days
                      ? 'bg-sky-50 text-[#0284c7] border-sky-300'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {days} días
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={includeReceivables}
                  onChange={(e) => setIncludeReceivables(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                Estimar cobro parcial Cta. Cte.
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={includeRecurringExpenses}
                  onChange={(e) => setIncludeRecurringExpenses(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                Prorratear gastos recurrentes
              </label>
              <div className="flex items-center gap-2">
                <label htmlFor="manual-opening-cash" className="text-slate-600 font-medium">
                  Saldo inicial manual:
                </label>
                <input
                  id="manual-opening-cash"
                  type="text"
                  inputMode="decimal"
                  value={manualOpeningCashInput}
                  onChange={(e) => setManualOpeningCashInput(e.target.value)}
                  placeholder="Automático"
                  className="w-28 rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-semibold tabular-nums min-h-[38px]"
                />
              </div>
            </div>
          </div>

          {/* Warnings when underlying data is incomplete */}
          {cashflow.missingDataWarnings.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                <Info className="h-4 w-4 shrink-0" />
                Consideraciones sobre los datos disponibles
              </div>
              <ul className="text-xs text-amber-900 list-disc pl-5 space-y-1">
                {cashflow.missingDataWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 tabular-nums">
            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">Liquidez inicial</div>
              <div className="mt-1 text-xl font-extrabold text-slate-900">
                {formatMoney(cashflow.openingLiquidCash, business.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">{cashSourceLabel}</div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">
                Ingresos proyectados ({horizonDays}d)
              </div>
              <div className="mt-1 text-xl font-extrabold text-emerald-700">
                +{formatMoney(cashflow.totalProjectedInflows, business.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Est. {formatMoney(cashflow.dailySalesAverageUsed, business.currency)}/día ({cashflow.salesSampleDays} días con ventas)
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">
                Egresos comprometidos ({horizonDays}d)
              </div>
              <div className="mt-1 text-xl font-extrabold text-rose-700">
                -{formatMoney(cashflow.totalScheduledOutflows, business.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Compras, gastos, agenda, fisco{canViewPayroll ? ' y nómina' : ''}
              </div>
            </div>

            <div
              className={`rounded-2xl border p-4 ${
                cashflow.stressRiskLevel === 'deficit_risk'
                  ? 'bg-red-50/70 border-red-200'
                  : cashflow.stressRiskLevel === 'tight'
                    ? 'bg-amber-50/70 border-amber-200'
                    : 'bg-emerald-50/60 border-emerald-200'
              }`}
            >
              <div className="text-xs font-medium text-slate-600">
                Saldo proyectado día {horizonDays}
              </div>
              <div
                data-testid="cashflow-ending-balance"
                className={`mt-1 text-xl font-extrabold ${
                  cashflow.projectedEndingBalance < 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {formatMoney(cashflow.projectedEndingBalance, business.currency)}
              </div>
              <div className="mt-1 text-xs font-semibold flex items-center gap-1.5">
                {cashflow.stressRiskLevel === 'deficit_risk' ? (
                  <span className="text-red-700">
                    Riesgo de déficit ({formatMoney(cashflow.minimumProjectedBalance, business.currency)} el {cashflow.minimumBalanceDateIso})
                  </span>
                ) : cashflow.stressRiskLevel === 'tight' ? (
                  <span className="text-amber-800">
                    Margen ajustado (mín. {formatMoney(cashflow.minimumProjectedBalance, business.currency)})
                  </span>
                ) : (
                  <span className="text-emerald-800">
                    Cobertura saludable (mín. {formatMoney(cashflow.minimumProjectedBalance, business.currency)})
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Chart + Breakdown Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <section className="lg:col-span-8 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Curva proyectada de liquidez ({horizonDays} días)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Tocá un punto del gráfico para inspeccionar entradas, compromisos y saldo estimado de ese día.
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-500">
                  Proyección orientativa no contable
                </span>
              </div>

              <div className="overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
                  className="w-full h-56 select-none"
                  role="img"
                  aria-label="Gráfico de proyección de flujo de caja"
                >
                  <line
                    x1={42}
                    y1={chartGeometry.zeroY}
                    x2={chartGeometry.width - 42}
                    y2={chartGeometry.zeroY}
                    stroke="#cbd5e1"
                    strokeDasharray="4 4"
                    strokeWidth="1.5"
                  />
                  {chartGeometry.areaD && (
                    <path d={chartGeometry.areaD} fill="#0ea5e9" fillOpacity="0.1" />
                  )}
                  {chartGeometry.pathD && (
                    <path
                      d={chartGeometry.pathD}
                      fill="none"
                      stroke="#0284c7"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )}
                  {chartGeometry.points.map(({ x, y, point }, idx) => {
                    const isSelected = activeDayPoint?.dateIso === point.dateIso;
                    const isNegative = point.cumulativeBalance < 0;
                    return (
                      <g
                        key={point.dateIso}
                        className="cursor-pointer"
                        onClick={() => setSelectedDayIdx(idx)}
                      >
                        <circle
                          cx={x}
                          cy={y}
                          r={isSelected ? 6 : 4}
                          fill={isNegative ? '#dc2626' : isSelected ? '#0284c7' : '#ffffff'}
                          stroke={isNegative ? '#dc2626' : '#0284c7'}
                          strokeWidth="2"
                        />
                        {(idx === 0 ||
                          idx === chartGeometry.points.length - 1 ||
                          (horizonDays <= 15 && idx % 2 === 0) ||
                          (horizonDays === 30 && idx % 5 === 0)) && (
                          <text
                            x={x}
                            y={chartGeometry.height - 4}
                            textAnchor="middle"
                            fontSize="10"
                            fill="#64748b"
                          >
                            {point.label}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>

              {activeDayPoint && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-2 tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-slate-900">
                      Día {activeDayPoint.dayIndex} · {activeDayPoint.dateIso}
                    </strong>
                    <span
                      className={`font-bold ${
                        activeDayPoint.cumulativeBalance < 0 ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      Saldo acumulado: {formatMoney(activeDayPoint.cumulativeBalance, business.currency)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-4 text-slate-600">
                    <span>
                      Ingreso est.:{' '}
                      <strong className="text-emerald-700">
                        +{formatMoney(activeDayPoint.projectedInflow, business.currency)}
                      </strong>
                    </span>
                    <span>
                      Egreso prog.:{' '}
                      <strong className="text-rose-700">
                        -{formatMoney(activeDayPoint.scheduledOutflow, business.currency)}
                      </strong>
                    </span>
                    <span>
                      Neto del día:{' '}
                      <strong className={activeDayPoint.netDay >= 0 ? 'text-emerald-700' : 'text-red-700'}>
                        {formatMoney(activeDayPoint.netDay, business.currency)}
                      </strong>
                    </span>
                  </div>
                  {activeDayPoint.outflowDetails.length > 0 && (
                    <div className="text-slate-600">
                      Compromisos del día: {activeDayPoint.outflowDetails.join(' · ')}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Component Breakdown */}
            <section className="lg:col-span-4 rounded-2xl bg-white border border-slate-200 p-5 space-y-4 tabular-nums text-xs">
              <h2 className="text-base font-bold text-slate-900">Desglose del horizonte</h2>

              <div className="space-y-2">
                <div className="font-bold uppercase tracking-wide text-slate-500">
                  Entradas estimadas
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                  <span className="text-slate-600">Ventas proyectadas ({horizonDays}d)</span>
                  <span className="font-bold text-emerald-700">
                    +{formatMoney(cashflow.projectedSalesInflows, business.currency)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                  <span className="text-slate-600">
                    Cta. Cte. cobrable est. (de {formatMoney(cashflow.receivablesTotal, business.currency)})
                  </span>
                  <span className="font-bold text-emerald-700">
                    +{formatMoney(cashflow.estimatedReceivablesCollectible, business.currency)}
                  </span>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <div className="font-bold uppercase tracking-wide text-slate-500">
                  Salidas y compromisos
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                  <span className="text-slate-600">Compras impagas / por vencer</span>
                  <span className="font-bold text-slate-900">
                    -{formatMoney(cashflow.pendingPurchasesDue, business.currency)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                  <span className="text-slate-600">Pedidos agenda proveedores</span>
                  <span className="font-bold text-slate-900">
                    -{formatMoney(cashflow.scheduledSupplierOrdersTotal, business.currency)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                  <span className="text-slate-600">Gastos pendientes</span>
                  <span className="font-bold text-slate-900">
                    -{formatMoney(cashflow.pendingExpensesDue, business.currency)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                  <span className="text-slate-600">Gastos fijos prorrateados</span>
                  <span className="font-bold text-slate-900">
                    -{formatMoney(cashflow.estimatedRecurringExpenses, business.currency)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                  <span className="text-slate-600">Vencimientos fiscales</span>
                  <span className="font-bold text-slate-900">
                    -{formatMoney(cashflow.pendingTaxObligationsDue, business.currency)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-1">
                  <span className="text-slate-600">Pagos pendientes personal</span>
                  {cashflow.payrollHiddenByRole ? (
                    <span className="text-slate-400 italic">Restringido por rol</span>
                  ) : (
                    <span className="font-bold text-slate-900">
                      -{formatMoney(cashflow.pendingStaffPayrollDue, business.currency)}
                    </span>
                  )}
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: BREAK-EVEN & WHAT-IF ==================== */}
      {subTab === 'breakeven' && (
        <div className="space-y-5" data-testid="finances-breakeven-panel">
          {breakEven.warnings.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-1 text-xs text-amber-900">
              <div className="font-bold flex items-center gap-2">
                <Info className="h-4 w-4 shrink-0" />
                Notas de cálculo del punto de equilibrio
              </div>
              <ul className="list-disc pl-5 space-y-1">
                {breakEven.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 tabular-nums">
            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">Punto de equilibrio mensual</div>
              <div data-testid="breakeven-monthly-target" className="mt-1 text-xl font-extrabold text-slate-900">
                {formatMoney(breakEven.monthlyBreakEvenRevenue, business.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Margen de contribución: {breakEven.contributionMarginPct}%
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">
                Meta diaria ({breakEven.openDaysPerMonth} días/mes)
              </div>
              <div className="mt-1 text-xl font-extrabold text-[#0284c7]">
                {formatMoney(breakEven.dailyBreakEvenRevenue, business.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {breakEven.estimatedBreakEvenTransactionsPerMonth > 0
                  ? `~${breakEven.estimatedBreakEvenTransactionsPerMonth} ventas/mes (ticket ${formatMoney(breakEven.averageTicket, business.currency)})`
                  : 'Cargá ventas para estimar cantidad de tickets'}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">
                Facturación del mes ({breakEven.currentMonthIso})
              </div>
              <div className="mt-1 text-xl font-extrabold text-emerald-700">
                {formatMoney(breakEven.currentMonthRevenue, business.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Avance: {breakEven.progressPct}% del equilibrio
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">
                {breakEven.gapToBreakEven > 0 ? 'Falta para cubrir estructura' : 'Superávit sobre equilibrio'}
              </div>
              <div
                className={`mt-1 text-xl font-extrabold ${
                  breakEven.gapToBreakEven > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {breakEven.gapToBreakEven > 0
                  ? formatMoney(breakEven.gapToBreakEven, business.currency)
                  : formatMoney(
                      Math.max(0, breakEven.currentMonthRevenue - breakEven.monthlyBreakEvenRevenue),
                      business.currency
                    )}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {breakEven.safetyMarginPct !== null
                  ? `Margen de seguridad: ${breakEven.safetyMarginPct}%`
                  : 'Sin ventas en el mes actual'}
              </div>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700 tabular-nums">
              <span>Progreso mensual hacia el punto de equilibrio</span>
              <span>
                {formatMoney(breakEven.currentMonthRevenue, business.currency)} /{' '}
                {formatMoney(breakEven.monthlyBreakEvenRevenue, business.currency)}
              </span>
            </div>
            <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  breakEven.progressPct >= 100 ? 'bg-emerald-600' : 'bg-[#2563eb]'
                }`}
                style={{ width: `${Math.min(100, breakEven.progressPct)}%` }}
              />
            </div>
          </div>

          {/* Assumptions & What-If Simulator */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Calculator className="h-4 w-4 text-[#2563eb]" />
                <h2 className="text-base font-bold text-slate-900">Parámetros base</h2>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Costo fijo mensual (auto:{' '}
                    {formatMoney(
                      breakEven.operatingExpensesMonthly + breakEven.payrollIncludedMonthly,
                      business.currency
                    )}
                    )
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={manualFixedInput}
                    onChange={(e) => setManualFixedInput(e.target.value)}
                    placeholder="Usar gastos reales + nómina"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums min-h-[42px]"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Costo variable mercadería (% sobre venta, actual:{' '}
                    {breakEven.estimatedVariableCostPct}%)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={manualVarPctInput}
                    onChange={(e) => setManualVarPctInput(e.target.value)}
                    placeholder="Calculado desde costos del catálogo"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums min-h-[42px]"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Días de apertura por mes: {openDaysPerMonth} días
                  </label>
                  <input
                    type="range"
                    min={15}
                    max={31}
                    value={openDaysPerMonth}
                    onChange={(e) => setOpenDaysPerMonth(Number(e.target.value))}
                    className="w-full"
                  />
                </div>
              </div>
            </section>

            <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-[#0284c7]" />
                  <h2 className="text-base font-bold text-slate-900">
                    Simulador de escenarios (&ldquo;¿Qué pasa si...?&rdquo;)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setWhatIfPricePct(0);
                    setWhatIfFixedPct(0);
                    setWhatIfCostPct(0);
                  }}
                  className="text-xs font-semibold text-[#0284c7] hover:underline cursor-pointer"
                >
                  Restablecer
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs tabular-nums">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Precios de venta: {whatIfPricePct > 0 ? `+${whatIfPricePct}` : whatIfPricePct}%
                  </label>
                  <input
                    type="range"
                    min={-25}
                    max={40}
                    step={1}
                    value={whatIfPricePct}
                    onChange={(e) => setWhatIfPricePct(Number(e.target.value))}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Costos fijos: {whatIfFixedPct > 0 ? `+${whatIfFixedPct}` : whatIfFixedPct}%
                  </label>
                  <input
                    type="range"
                    min={-30}
                    max={60}
                    step={2}
                    value={whatIfFixedPct}
                    onChange={(e) => setWhatIfFixedPct(Number(e.target.value))}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Costo proveedor: {whatIfCostPct > 0 ? `+${whatIfCostPct}` : whatIfCostPct}%
                  </label>
                  <input
                    type="range"
                    min={-25}
                    max={40}
                    step={1}
                    value={whatIfCostPct}
                    onChange={(e) => setWhatIfCostPct(Number(e.target.value))}
                    className="w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs tabular-nums pt-2">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1">
                  <div className="text-slate-500 font-semibold">Escenario actual</div>
                  <div className="text-base font-extrabold text-slate-900">
                    {formatMoney(breakEven.monthlyBreakEvenRevenue, business.currency)} / mes
                  </div>
                  <div className="text-slate-600">
                    Meta diaria: {formatMoney(breakEven.dailyBreakEvenRevenue, business.currency)} · Margen{' '}
                    {breakEven.contributionMarginPct}%
                  </div>
                </div>
                <div className="rounded-xl bg-sky-50/70 border border-sky-200 p-3.5 space-y-1">
                  <div className="text-[#0284c7] font-semibold">Escenario simulado</div>
                  <div className="text-base font-extrabold text-slate-900">
                    {formatMoney(breakEven.simulated.monthlyBreakEvenRevenue, business.currency)} / mes
                  </div>
                  <div className="text-slate-700">
                    Meta diaria:{' '}
                    {formatMoney(breakEven.simulated.dailyBreakEvenRevenue, business.currency)} · Margen{' '}
                    {breakEven.simulated.contributionMarginPct}%
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: ARGENTINE TAX CALENDAR ==================== */}
      {subTab === 'taxes' && (
        <div className="space-y-5" data-testid="finances-taxes-panel">
          <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4 flex items-start gap-3 text-xs text-slate-700">
            <ShieldAlert className="h-4 w-4 text-[#0284c7] shrink-0 mt-0.5" />
            <div>
              <strong className="text-slate-900">Herramienta orientativa · República Argentina:</strong>{' '}
              {TAX_DISCLAIMER_NOTICE}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Fiscal Profile Configuration */}
            <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Encuadre fiscal del comercio</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configurá tu régimen para generar vencimientos orientativos y alimentar el flujo de caja.
                </p>
              </div>

              {profileError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                  {profileError}
                </div>
              )}
              {profileFeedback && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                  {profileFeedback}
                </div>
              )}

              <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Régimen nacional</label>
                  <select
                    value={taxRegime}
                    disabled={!canEditProfile}
                    onChange={(e) => setTaxRegime(e.target.value as TaxRegimeType)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[42px]"
                  >
                    {Object.entries(TAX_REGIME_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                {taxRegime === 'monotributo' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Categoría Monotributo
                    </label>
                    <select
                      value={monoCat}
                      disabled={!canEditProfile}
                      onChange={(e) => setMonoCat(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[42px]"
                    >
                      {MONOTRIBUTO_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          Categoría {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Jurisdicción</label>
                    <select
                      value={jurisdiction}
                      disabled={!canEditProfile}
                      onChange={(e) => setJurisdiction(e.target.value as ArgentinaJurisdiction)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs min-h-[42px]"
                    >
                      {Object.entries(ARGENTINA_JURISDICTION_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Condición IIBB</label>
                    <select
                      value={iibbCondition}
                      disabled={!canEditProfile}
                      onChange={(e) => setIibbCondition(e.target.value as IibbConditionType)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs min-h-[42px]"
                    >
                      {Object.entries(IIBB_CONDITION_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Último dígito CUIT (0–9)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={9}
                      disabled={!canEditProfile}
                      value={cuitDigitInput}
                      onChange={(e) => setCuitDigitInput(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums min-h-[42px]"
                    />
                  </div>
                  <div className="flex items-end pb-2">
                    <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canEditProfile}
                        checked={hasEmployees}
                        onChange={(e) => setHasEmployees(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                      />
                      Tiene personal registrado (F.931)
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Gasto fijo base / mes
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={!canEditProfile}
                      value={monthlyFixedProfileInput}
                      onChange={(e) => setMonthlyFixedProfileInput(e.target.value)}
                      placeholder="Opcional"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums min-h-[42px]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Reserva caja inicial
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={!canEditProfile}
                      value={cashReserveProfileInput}
                      onChange={(e) => setCashReserveProfileInput(e.target.value)}
                      placeholder="Opcional"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums min-h-[42px]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Notas del estudio contable / recordatorios
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    disabled={!canEditProfile}
                    value={fiscalNotes}
                    onChange={(e) => setFiscalNotes(e.target.value)}
                    placeholder="Ej: Recategorización en enero, débito automático..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>

                {canEditProfile ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={profileBusy}
                      data-testid="save-fiscal-profile-btn"
                      className="rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[42px] cursor-pointer"
                    >
                      {profileBusy ? 'Guardando...' : 'Guardar perfil fiscal'}
                    </button>
                    <button
                      type="button"
                      disabled={taxBusy}
                      data-testid="seed-tax-schedule-btn"
                      onClick={() => void handleSeedSchedule()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3.5 py-2.5 text-xs font-semibold text-[#0284c7] hover:bg-sky-100 disabled:opacity-60 min-h-[42px] cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Generar próximos 3 meses
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 italic">
                    Solo el Dueño o Administrador pueden modificar el encuadre fiscal del comercio.
                  </p>
                )}
              </form>
            </section>

            {/* Tax Obligations Calendar List & Quick Add */}
            <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Agenda de vencimientos y cargas ({filteredObligations.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Cargá montos estimados para que impacten automáticamente en el flujo de caja proyectado.
                  </p>
                </div>
                <select
                  value={taxStatusFilter}
                  onChange={(e) => setTaxStatusFilter(e.target.value as 'all' | TaxObligationStatus)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold min-h-[38px]"
                >
                  <option value="all">Todos los estados</option>
                  {Object.entries(TAX_OBLIGATION_STATUS_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              {taxError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                  {taxError}
                </div>
              )}
              {taxFeedback && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                  {taxFeedback}
                </div>
              )}

              {canEditObligations && (
                <form
                  onSubmit={handleCreateObligation}
                  className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5 text-xs"
                >
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Plus className="h-3.5 w-3.5 text-[#2563eb]" />
                    Agregar vencimiento o tasa manual
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="text"
                      maxLength={160}
                      value={obTitle}
                      onChange={(e) => setObTitle(e.target.value)}
                      placeholder="Ej: Tasa Seguridad e Higiene Municipal"
                      className="sm:col-span-5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs min-h-[38px]"
                    />
                    <select
                      value={obCategory}
                      onChange={(e) => setObCategory(e.target.value as TaxObligationCategory)}
                      className="sm:col-span-3 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs min-h-[38px]"
                    >
                      {Object.entries(TAX_OBLIGATION_CATEGORY_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={obDueDate}
                      onChange={(e) => setObDueDate(e.target.value)}
                      className="sm:col-span-2 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs min-h-[38px]"
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      value={obAmount}
                      onChange={(e) => setObAmount(e.target.value)}
                      placeholder="Monto est."
                      className="sm:col-span-2 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs tabular-nums min-h-[38px]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 flex-1">
                      <input
                        type="text"
                        maxLength={64}
                        value={obPeriod}
                        onChange={(e) => setObPeriod(e.target.value)}
                        placeholder="Período (ej: 2026-12)"
                        className="w-36 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs min-h-[36px]"
                      />
                      <input
                        type="text"
                        maxLength={400}
                        value={obNotes}
                        onChange={(e) => setObNotes(e.target.value)}
                        placeholder="Observación opcional"
                        className="flex-1 min-w-[160px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs min-h-[36px]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={taxBusy}
                      className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 min-h-[36px] cursor-pointer"
                    >
                      Agregar
                    </button>
                  </div>
                </form>
              )}

              {filteredObligations.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 space-y-2">
                  <Calendar className="h-6 w-6 text-slate-400 mx-auto" />
                  <p>
                    Todavía no hay vencimientos fiscales cargados. Usá{' '}
                    <strong>Generar próximos 3 meses</strong> o agregá uno manualmente.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border-y border-slate-100">
                  {filteredObligations.map((item) => {
                    const isOverdue = item.status === 'pending' && item.dueDate < todayIso;
                    return (
                      <div
                        key={item.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900">{item.title}</span>
                            {isOverdue && (
                              <span className="inline-flex items-center gap-1 text-red-700 font-bold">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                Vencido
                              </span>
                            )}
                            {item.status === 'paid' && (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Pagado
                              </span>
                            )}
                          </div>
                          <div className="text-slate-500 tabular-nums">
                            {TAX_OBLIGATION_CATEGORY_LABELS[item.category]} · Período {item.periodLabel} · Vence{' '}
                            <strong className={isOverdue ? 'text-red-700' : 'text-slate-700'}>
                              {item.dueDate}
                            </strong>
                            {item.paidAtIso ? ` · Pagado el ${item.paidAtIso}` : ''}
                          </div>
                          {item.notes && <div className="text-slate-500">{item.notes}</div>}
                          {item.officialPortalUrl && (
                            <a
                              href={item.officialPortalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#0284c7] font-semibold hover:underline"
                            >
                              Consultar portal oficial
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0 tabular-nums">
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={!canEditObligations}
                            defaultValue={item.estimatedAmount > 0 ? String(item.estimatedAmount) : ''}
                            onBlur={(e) => void handleUpdateAmount(item, e.target.value)}
                            placeholder="Monto est."
                            aria-label={`Monto estimado ${item.title}`}
                            className="w-28 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-bold tabular-nums min-h-[36px]"
                          />
                          <select
                            value={item.status}
                            disabled={!canEditObligations}
                            onChange={(e) =>
                              void handleToggleObligationStatus(
                                item,
                                e.target.value as TaxObligationStatus
                              )
                            }
                            aria-label={`Estado ${item.title}`}
                            className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold min-h-[36px]"
                          >
                            {Object.entries(TAX_OBLIGATION_STATUS_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                          {canEditProfile && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteObligation(item.id)}
                              title="Eliminar vencimiento"
                              aria-label={`Eliminar ${item.title}`}
                              className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" />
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

          {/* Reference Guides */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              Guía tributaria orientativa por régimen (Argentina)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {ARGENTINA_TAX_REGIME_GUIDES.map((guide) => (
                <div
                  key={guide.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">{guide.title}</h3>
                    <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                      Rev. {guide.lastReviewedIso}
                    </span>
                  </div>
                  <div className="text-slate-600">
                    <strong>Frecuencia:</strong> {guide.frequency} · <strong>Ventana habitual:</strong>{' '}
                    {guide.typicalDueWindow}
                  </div>
                  <p className="text-slate-700 leading-relaxed">{guide.summary}</p>
                  <ul className="list-disc pl-4 text-slate-600 space-y-1">
                    {guide.checklist.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                  <a
                    href={guide.officialPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-semibold text-[#0284c7] hover:underline pt-1"
                  >
                    {guide.officialPortalLabel}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
