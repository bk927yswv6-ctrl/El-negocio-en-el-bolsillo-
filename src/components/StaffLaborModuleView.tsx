import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BookOpen,
  Calculator,
  CalendarDays,
  Clock,
  ExternalLink,
  FileText,
  History,
  Lock,
  Printer,
  Save,
  Scale,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  canViewStaffEconomics,
  LABOR_CALCULATION_KIND_LABELS,
  LABOR_SEPARATION_REASON_LABELS,
  STORE_ACTIVITY_LABELS,
  type AttendanceRecord,
  type Business,
  type Employee,
  type LaborScaleOverride,
  type LaborSeparationReason,
  type MemberRole,
  type StaffLaborEstimation,
  type StoreActivityType,
} from '../domain/types';
import {
  ARGENTINE_CCT_CATALOG,
  getCctById,
  LABOR_DISCLAIMER_PARAGRAPHS,
  NATIONAL_NORMATIVE_LAYERS,
  OFFICIAL_LABOR_URLS,
  recommendCctByStoreActivity,
  resolveCctScale,
  searchCctCatalog,
  SMVM_MONTHLY_REFERENCE_ARS,
} from '../domain/stage9LaborCatalog';
import {
  calculateFinalSettlementAndSeverance,
  calculateGuidedSalaryEstimate,
  calculateOvertimeEstimate,
  calculateSacEstimate,
  calculateVacationEstimate,
  compareRolesOrCategories,
  computeSeniorityBreakdown,
  type LaborCalculationAuditMeta,
} from '../domain/stage9LaborCalculators';
import { getTodayIsoDate } from '../domain/stage2Validation';
import { formatMoney, roundMoney } from '../domain/validation';
import {
  LaborReportPrintModal,
  type PrintableLaborDraft,
} from './LaborReportPrintModal';

type LaborSubSection =
  | 'convenios'
  | 'asistente'
  | 'salarios'
  | 'horas_extras'
  | 'aguinaldo'
  | 'vacaciones'
  | 'liquidacion'
  | 'normativa'
  | 'historial';

interface StaffLaborModuleViewProps {
  business: Business;
  role: MemberRole;
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  laborEstimations: StaffLaborEstimation[];
  laborScaleOverrides: LaborScaleOverride[];
  prefillEmployeeId?: string | null;
  onClearPrefillEmployee?: () => void;
  onSaveEstimation: (
    draft: Omit<StaffLaborEstimation, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onDeleteEstimation: (estimationId: string) => Promise<void>;
  onSaveScaleOverride: (input: {
    existingId?: string;
    cctId: string;
    categoryId: string;
    basicSalary: number;
    nonRemunerativeFixed: number;
    validFrom: string;
    validTo: string;
    sourceReference: string;
  }) => Promise<void>;
  onDeleteScaleOverride: (overrideId: string) => Promise<void>;
}

const SUB_SECTIONS: Array<{ id: LaborSubSection; label: string }> = [
  { id: 'convenios', label: 'Convenios y escalas' },
  { id: 'asistente', label: 'Asistente 8 pasos' },
  { id: 'salarios', label: 'Salarios y comparativa' },
  { id: 'horas_extras', label: 'Horas extras' },
  { id: 'aguinaldo', label: 'Aguinaldo (SAC)' },
  { id: 'vacaciones', label: 'Vacaciones' },
  { id: 'liquidacion', label: 'Liquidación e indemnización' },
  { id: 'normativa', label: 'Normativa y escalas locales' },
  { id: 'historial', label: 'Historial guardado' },
];

const STORE_ACTIVITY_KEYS = Object.keys(STORE_ACTIVITY_LABELS) as StoreActivityType[];
const SEPARATION_REASON_KEYS = Object.keys(
  LABOR_SEPARATION_REASON_LABELS
) as LaborSeparationReason[];

function AuditSummaryBlock({ audit }: { audit: LaborCalculationAuditMeta }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs text-slate-700">
      <div className="font-bold text-slate-900">Trazabilidad del cálculo orientativo</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        <div>
          <strong>Convenio y categoría:</strong> {audit.cctAndCategory}
        </div>
        <div>
          <strong>Vigencia escala:</strong> {audit.validPeriod} (act. {audit.updatedAtIso})
        </div>
        <div>
          <strong>Fuente:</strong> {audit.sourceUsed}
        </div>
        <div>
          <strong>Fecha consulta:</strong> {audit.queriedAtIso}
        </div>
      </div>
      <div>
        <strong>Fórmula aplicada:</strong> {audit.appliedFormula}
      </div>
      {audit.warnings.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/90 p-3 space-y-1 text-amber-950">
          <div className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" />
            Advertencias y puntos a validar
          </div>
          <ul className="list-disc pl-4 space-y-0.5">
            {audit.warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export const StaffLaborModuleView: React.FC<StaffLaborModuleViewProps> = ({
  business,
  role,
  employees,
  attendanceRecords,
  laborEstimations,
  laborScaleOverrides,
  prefillEmployeeId,
  onClearPrefillEmployee,
  onSaveEstimation,
  onDeleteEstimation,
  onSaveScaleOverride,
  onDeleteScaleOverride,
}) => {
  // Strict RBAC enforcement inside component boundary
  if (!canViewStaffEconomics(role)) {
    return null;
  }

  const todayIso = getTodayIsoDate();
  const currentYear = Number(todayIso.slice(0, 4)) || 2026;
  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status !== 'inactive'),
    [employees]
  );

  const [section, setSection] = useState<LaborSubSection>('convenios');
  const [selectedEmpId, setSelectedEmpId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [feedbackInfo, setFeedbackInfo] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [printDraft, setPrintDraft] = useState<PrintableLaborDraft | null>(null);

  // 1. Convenios & Escalas Search State
  const [cctQuery, setCctQuery] = useState('');
  const [cctActivityFilter, setCctActivityFilter] = useState<StoreActivityType | 'all'>('all');
  const [selectedCatalogCctId, setSelectedCatalogCctId] = useState<string>('cct-130-75');
  const [selectedScaleId, setSelectedScaleId] = useState<string>('');

  // 2. Guided 8-Step Hiring / Salary Assistant State
  const [wizardStep, setWizardStep] = useState<number>(1);
  const [wizActivity, setWizActivity] = useState<StoreActivityType>('supermercado');
  const [wizJobHint, setWizJobHint] = useState('Cajero');
  const [wizCctId, setWizCctId] = useState('cct-130-75');
  const [wizCategoryId, setWizCategoryId] = useState('130-cajero-a');
  const [wizWorkdayMode, setWizWorkdayMode] = useState<'full_time' | 'part_time'>('full_time');
  const [wizWeeklyHours, setWizWeeklyHours] = useState<number>(48);
  const [wizSeniorityYears, setWizSeniorityYears] = useState<number>(0);
  const [wizIncludePresentismo, setWizIncludePresentismo] = useState(true);
  const [wizIncludeFalloCaja, setWizIncludeFalloCaja] = useState(false);
  const [wizIncludeVidriera, setWizIncludeVidriera] = useState(false);
  const [wizIsPyme, setWizIsPyme] = useState(true);
  const [wizArtPct, setWizArtPct] = useState<number>(2.0);
  const [wizIncludeUnion, setWizIncludeUnion] = useState(true);
  const [wizIncludeSacProv, setWizIncludeSacProv] = useState(true);
  const [wizZone, setWizZone] = useState('');
  const [wizExtraRem, setWizExtraRem] = useState<string>('0');
  const [wizExtraNr, setWizExtraNr] = useState<string>('0');

  // 3. Salary Calculator + Comparison State
  const [salActivity, setSalActivity] = useState<StoreActivityType>('supermercado');
  const [salCctId, setSalCctId] = useState('cct-130-75');
  const [salCategoryId, setSalCategoryId] = useState('130-cajero-a');
  const [salWorkdayMode, setSalWorkdayMode] = useState<'full_time' | 'part_time'>('full_time');
  const [salWeeklyHours, setSalWeeklyHours] = useState<number>(48);
  const [salSeniorityYears, setSalSeniorityYears] = useState<number>(1);
  const [salBasicOverride, setSalBasicOverride] = useState<string>('');
  const [salPresentismo, setSalPresentismo] = useState(true);
  const [salFalloCaja, setSalFalloCaja] = useState(false);
  const [salIsPyme, setSalIsPyme] = useState(true);
  const [salCompareEnabled, setSalCompareEnabled] = useState(false);
  const [salCompareCctId, setSalCompareCctId] = useState('cct-130-75');
  const [salCompareCategoryId, setSalCompareCategoryId] = useState('130-vendedor-a');
  const [salCompareWorkdayMode, setSalCompareWorkdayMode] = useState<'full_time' | 'part_time'>('part_time');
  const [salCompareWeeklyHours, setSalCompareWeeklyHours] = useState<number>(24);

  // 4. Overtime State
  const [otMonthlySalary, setOtMonthlySalary] = useState<string>('1296973');
  const [otDivisor, setOtDivisor] = useState<string>('200');
  const [otOrdinaryHours, setOtOrdinaryHours] = useState<string>('0');
  const [ot50Hours, setOt50Hours] = useState<string>('6');
  const [ot100Hours, setOt100Hours] = useState<string>('4');
  const [otNightHours, setOtNightHours] = useState<string>('0');
  const [otUseBancoHoras, setOtUseBancoHoras] = useState(false);

  // 5. SAC (Aguinaldo) State
  const [sacYear, setSacYear] = useState<number>(currentYear);
  const [sacSemester, setSacSemester] = useState<1 | 2>(Number(todayIso.slice(5, 7)) <= 6 ? 1 : 2);
  const [sacHireDate, setSacHireDate] = useState<string>(`${currentYear}-01-01`);
  const [sacExitDate, setSacExitDate] = useState<string>('');
  const [sacBestRem, setSacBestRem] = useState<string>('1405000');
  const [sacBestNr, setSacBestNr] = useState<string>('100000');
  const [sacIncludeNr, setSacIncludeNr] = useState(false);

  // 6. Vacaciones State
  const [vacHireDate, setVacHireDate] = useState<string>('2022-03-01');
  const [vacYear, setVacYear] = useState<number>(currentYear);
  const [vacMonthlyRem, setVacMonthlyRem] = useState<string>('1405000');
  const [vacIsTermination, setVacIsTermination] = useState(false);
  const [vacExitDate, setVacExitDate] = useState<string>(todayIso);

  // 7. Liquidación Final & Indemnización (Mandatory Pre-Reveal Disclaimer Confirmation)
  const [liqReason, setLiqReason] = useState<LaborSeparationReason>('despido_sin_causa');
  const [liqHireDate, setLiqHireDate] = useState<string>('2022-03-01');
  const [liqExitDate, setLiqExitDate] = useState<string>(todayIso);
  const [liqMrmnhd, setLiqMrmnhd] = useState<string>('1405000');
  const [liqBestSem, setLiqBestSem] = useState<string>('1405000');
  const [liqCctId, setLiqCctId] = useState<string>('cct-130-75');
  const [liqPreavisoGiven, setLiqPreavisoGiven] = useState(false);
  const [liqCctCap, setLiqCctCap] = useState<string>('');
  const [liqUseFondoCese, setLiqUseFondoCese] = useState(false);
  const [liqFondoCeseAmount, setLiqFondoCeseAmount] = useState<string>('0');
  const [liqPendingExtra, setLiqPendingExtra] = useState<string>('0');
  const [liqDisclaimerAccepted, setLiqDisclaimerAccepted] = useState(false);
  const [liqResultsRevealed, setLiqResultsRevealed] = useState(false);

  // 8. Controlled Manual Scale Override Editor State
  const [ovCctId, setOvCctId] = useState<string>('cct-130-75');
  const [ovCatId, setOvCatId] = useState<string>('130-cajero-a');
  const [ovBasic, setOvBasic] = useState<string>('');
  const [ovNr, setOvNr] = useState<string>('0');
  const [ovValidFrom, setOvValidFrom] = useState<string>(todayIso);
  const [ovValidTo, setOvValidTo] = useState<string>(`${currentYear}-12-31`);
  const [ovSourceRef, setOvSourceRef] = useState<string>('');

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedEmpId) ?? null,
    [employees, selectedEmpId]
  );

  // Helper to populate calculators from an employee legajo
  const applyEmployeePrefill = (emp: Employee) => {
    setSelectedEmpId(emp.id);
    const seniority = computeSeniorityBreakdown(emp.hireDate, todayIso);
    const years = seniority.valid ? seniority.completedYears : 0;
    const isPartTime = emp.workdayType === 'part_time';
    const hrs = emp.weeklyHours || (isPartTime ? 24 : 48);
    const cctId = emp.cctId && getCctById(emp.cctId) ? emp.cctId : 'cct-130-75';
    const cctObj = getCctById(cctId) ?? ARGENTINE_CCT_CATALOG[0];
    const resolved = resolveCctScale(cctObj, {
      referenceDateIso: todayIso,
      overrides: laborScaleOverrides,
    });
    const catId =
      emp.cctCategoryId && resolved.scale.categories.some((c) => c.id === emp.cctCategoryId)
        ? emp.cctCategoryId
        : resolved.scale.categories[0]?.id || '130-cajero-a';
    const matchedCat =
      resolved.scale.categories.find((c) => c.id === catId) ?? resolved.scale.categories[0];

    const monthlyRef =
      emp.agreedBaseRemuneration && emp.agreedBaseRemuneration > 0
        ? String(emp.agreedBaseRemuneration)
        : String(matchedCat?.basicSalary ?? 1296973);

    setSalCctId(cctId);
    setSalCategoryId(catId);
    setSalWorkdayMode(isPartTime ? 'part_time' : 'full_time');
    setSalWeeklyHours(hrs);
    setSalSeniorityYears(years);

    setWizCctId(cctId);
    setWizCategoryId(catId);
    setWizWorkdayMode(isPartTime ? 'part_time' : 'full_time');
    setWizWeeklyHours(hrs);
    setWizSeniorityYears(years);
    setWizJobHint(emp.jobRole);

    setOtMonthlySalary(monthlyRef);
    // Count attendance worked hours for this employee if present
    const empAtt = attendanceRecords.filter(
      (a) => a.employeeId === emp.id && a.status === 'completed' && typeof a.workedMinutes === 'number'
    );
    if (empAtt.length > 0) {
      const totalHrs = roundMoney(
        empAtt.reduce((sum, a) => sum + (a.workedMinutes ?? 0), 0) / 60
      );
      setOtOrdinaryHours(String(totalHrs));
    }

    setSacHireDate(emp.hireDate);
    setSacBestRem(monthlyRef);
    setVacHireDate(emp.hireDate);
    setVacMonthlyRem(monthlyRef);
    setLiqHireDate(emp.hireDate);
    setLiqMrmnhd(monthlyRef);
    setLiqBestSem(monthlyRef);
    setLiqCctId(cctId);
    setLiqResultsRevealed(false);

    setFeedbackInfo(
      `Datos pre-cargados desde el legajo de ${emp.fullName} (antigüedad calculada: ${years} año/s, ingreso ${emp.hireDate}).`
    );
  };

  useEffect(() => {
    if (prefillEmployeeId) {
      const match = employees.find((e) => e.id === prefillEmployeeId);
      if (match) {
        applyEmployeePrefill(match);
        setSection('salarios');
      }
      onClearPrefillEmployee?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillEmployeeId]);

  // Catalog search results
  const searchedCcts = useMemo(
    () =>
      searchCctCatalog({
        query: cctQuery,
        activity: cctActivityFilter,
      }),
    [cctQuery, cctActivityFilter]
  );

  const selectedCatalogCct = useMemo(
    () => getCctById(selectedCatalogCctId) ?? searchedCcts[0] ?? ARGENTINE_CCT_CATALOG[0],
    [selectedCatalogCctId, searchedCcts]
  );

  const resolvedCatalogScale = useMemo(
    () =>
      resolveCctScale(selectedCatalogCct, {
        scaleId: selectedScaleId || undefined,
        referenceDateIso: todayIso,
        overrides: laborScaleOverrides,
      }),
    [selectedCatalogCct, selectedScaleId, todayIso, laborScaleOverrides]
  );

  // Activity recommendation for Wizard
  const wizRecommendation = useMemo(
    () =>
      recommendCctByStoreActivity({
        activity: wizActivity,
        jobTitleHint: wizJobHint,
        territoryNote: wizZone,
      }),
    [wizActivity, wizJobHint, wizZone]
  );

  const wizCctObj = useMemo(() => getCctById(wizCctId) ?? ARGENTINE_CCT_CATALOG[0], [wizCctId]);
  const wizResolvedScale = useMemo(
    () =>
      resolveCctScale(wizCctObj, {
        referenceDateIso: todayIso,
        overrides: laborScaleOverrides,
      }),
    [wizCctObj, todayIso, laborScaleOverrides]
  );

  const wizResult = useMemo(
    () =>
      calculateGuidedSalaryEstimate({
        storeActivity: wizActivity,
        cctId: wizCctId,
        categoryId: wizCategoryId,
        workdayMode: wizWorkdayMode,
        weeklyHours: wizWeeklyHours,
        seniorityYears: wizSeniorityYears,
        includePresentismo: wizIncludePresentismo,
        includeFalloDeCaja: wizIncludeFalloCaja,
        includeVidriera: wizIncludeVidriera,
        customRemunerativeExtra: Number(wizExtraRem) || 0,
        customNonRemunerativeExtra: Number(wizExtraNr) || 0,
        isPymeEmployer: wizIsPyme,
        artRatePct: wizArtPct,
        includeUnionSolidarity: wizIncludeUnion,
        includeSacProvisionInfo: wizIncludeSacProv,
        scaleOverrides: laborScaleOverrides,
        referenceDateIso: todayIso,
        provinceOrZone: wizZone,
      }),
    [
      wizActivity,
      wizCctId,
      wizCategoryId,
      wizWorkdayMode,
      wizWeeklyHours,
      wizSeniorityYears,
      wizIncludePresentismo,
      wizIncludeFalloCaja,
      wizIncludeVidriera,
      wizExtraRem,
      wizExtraNr,
      wizIsPyme,
      wizArtPct,
      wizIncludeUnion,
      wizIncludeSacProv,
      laborScaleOverrides,
      todayIso,
      wizZone,
    ]
  );

  // Salary Calculator & Comparison
  const salCctObj = useMemo(() => getCctById(salCctId) ?? ARGENTINE_CCT_CATALOG[0], [salCctId]);
  const salResolvedScale = useMemo(
    () =>
      resolveCctScale(salCctObj, {
        referenceDateIso: todayIso,
        overrides: laborScaleOverrides,
      }),
    [salCctObj, todayIso, laborScaleOverrides]
  );
  const salCompareCctObj = useMemo(
    () => getCctById(salCompareCctId) ?? ARGENTINE_CCT_CATALOG[0],
    [salCompareCctId]
  );
  const salCompareResolvedScale = useMemo(
    () =>
      resolveCctScale(salCompareCctObj, {
        referenceDateIso: todayIso,
        overrides: laborScaleOverrides,
      }),
    [salCompareCctObj, todayIso, laborScaleOverrides]
  );

  const parsedBasicOverride =
    salBasicOverride.trim() !== '' && Number.isFinite(Number(salBasicOverride))
      ? Number(salBasicOverride)
      : undefined;

  const salResult = useMemo(
    () =>
      calculateGuidedSalaryEstimate({
        storeActivity: salActivity,
        cctId: salCctId,
        categoryId: salCategoryId,
        workdayMode: salWorkdayMode,
        weeklyHours: salWeeklyHours,
        seniorityYears: salSeniorityYears,
        includePresentismo: salPresentismo,
        includeFalloDeCaja: salFalloCaja,
        customBasicOverride: parsedBasicOverride,
        isPymeEmployer: salIsPyme,
        includeUnionSolidarity: true,
        includeSacProvisionInfo: true,
        scaleOverrides: laborScaleOverrides,
        referenceDateIso: todayIso,
      }),
    [
      salActivity,
      salCctId,
      salCategoryId,
      salWorkdayMode,
      salWeeklyHours,
      salSeniorityYears,
      salPresentismo,
      salFalloCaja,
      parsedBasicOverride,
      salIsPyme,
      laborScaleOverrides,
      todayIso,
    ]
  );

  const salCompareResult = useMemo(() => {
    if (!salCompareEnabled) return null;
    return compareRolesOrCategories({
      optionA: {
        storeActivity: salActivity,
        cctId: salCctId,
        categoryId: salCategoryId,
        workdayMode: salWorkdayMode,
        weeklyHours: salWeeklyHours,
        seniorityYears: salSeniorityYears,
        includePresentismo: salPresentismo,
        includeFalloDeCaja: salFalloCaja,
        customBasicOverride: parsedBasicOverride,
        isPymeEmployer: salIsPyme,
        scaleOverrides: laborScaleOverrides,
        referenceDateIso: todayIso,
      },
      optionB: {
        storeActivity: salActivity,
        cctId: salCompareCctId,
        categoryId: salCompareCategoryId,
        workdayMode: salCompareWorkdayMode,
        weeklyHours: salCompareWeeklyHours,
        seniorityYears: salSeniorityYears,
        includePresentismo: salPresentismo,
        isPymeEmployer: salIsPyme,
        scaleOverrides: laborScaleOverrides,
        referenceDateIso: todayIso,
      },
    });
  }, [
    salCompareEnabled,
    salActivity,
    salCctId,
    salCategoryId,
    salWorkdayMode,
    salWeeklyHours,
    salSeniorityYears,
    salPresentismo,
    salFalloCaja,
    parsedBasicOverride,
    salIsPyme,
    salCompareCctId,
    salCompareCategoryId,
    salCompareWorkdayMode,
    salCompareWeeklyHours,
    laborScaleOverrides,
    todayIso,
  ]);

  // Overtime Result
  const otResult = useMemo(
    () =>
      calculateOvertimeEstimate({
        monthlyComputableRemunerative: Number(otMonthlySalary) || 0,
        hourlyDivisor: Number(otDivisor) || 200,
        ordinaryHours: Number(otOrdinaryHours) || 0,
        overtime50Hours: Number(ot50Hours) || 0,
        overtime100Hours: Number(ot100Hours) || 0,
        nightHours: Number(otNightHours) || 0,
        useBancoDeHorasLey27802: otUseBancoHoras,
        cctId: salCctObj.number,
        referenceDateIso: todayIso,
      }),
    [
      otMonthlySalary,
      otDivisor,
      otOrdinaryHours,
      ot50Hours,
      ot100Hours,
      otNightHours,
      otUseBancoHoras,
      salCctObj.number,
      todayIso,
    ]
  );

  // SAC Result
  const sacResult = useMemo(
    () =>
      calculateSacEstimate({
        year: sacYear,
        semester: sacSemester,
        hireDateIso: sacHireDate || `${sacYear}-01-01`,
        exitDateIso: sacExitDate || undefined,
        highestMonthlyRemunerative: Number(sacBestRem) || 0,
        nonRemunerativeInBestMonth: Number(sacBestNr) || 0,
        includeNonRemunerativeByAgreement: sacIncludeNr,
        referenceDateIso: todayIso,
      }),
    [sacYear, sacSemester, sacHireDate, sacExitDate, sacBestRem, sacBestNr, sacIncludeNr, todayIso]
  );

  // Vacaciones Result
  const vacResult = useMemo(
    () =>
      calculateVacationEstimate({
        hireDateIso: vacHireDate || todayIso,
        referenceYear: vacYear,
        monthlyComputableRemunerative: Number(vacMonthlyRem) || 0,
        isTerminationProportional: vacIsTermination,
        terminationDateIso: vacIsTermination ? vacExitDate : undefined,
        referenceDateIso: todayIso,
      }),
    [vacHireDate, vacYear, vacMonthlyRem, vacIsTermination, vacExitDate, todayIso]
  );

  // Liquidación Final Result (only revealed when liqResultsRevealed && liqDisclaimerAccepted)
  const liqResult = useMemo(() => {
    if (!liqResultsRevealed || !liqDisclaimerAccepted) return null;
    return calculateFinalSettlementAndSeverance({
      reason: liqReason,
      hireDateIso: liqHireDate,
      exitDateIso: liqExitDate,
      monthlyComputableMrmnhd: Number(liqMrmnhd) || 0,
      bestSemesterRemuneration: Number(liqBestSem) || undefined,
      cctId: liqCctId,
      preavisoWasGiven: liqPreavisoGiven,
      cctTopCapAmount: Number(liqCctCap) > 0 ? Number(liqCctCap) : undefined,
      useFondoCeseLaboralLey27802: liqUseFondoCese,
      fondoCeseAccumulatedAmount: Number(liqFondoCeseAmount) || 0,
      pendingAdditionalAmount: Number(liqPendingExtra) || 0,
      referenceDateIso: todayIso,
    });
  }, [
    liqResultsRevealed,
    liqDisclaimerAccepted,
    liqReason,
    liqHireDate,
    liqExitDate,
    liqMrmnhd,
    liqBestSem,
    liqCctId,
    liqPreavisoGiven,
    liqCctCap,
    liqUseFondoCese,
    liqFondoCeseAmount,
    liqPendingExtra,
    todayIso,
  ]);

  // Scale Override target categories
  const ovCctObj = useMemo(() => getCctById(ovCctId) ?? ARGENTINE_CCT_CATALOG[0], [ovCctId]);

  const handleSaveDraft = async (
    draft: Omit<StaffLaborEstimation, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
  ) => {
    setFeedbackError(null);
    setFeedbackInfo(null);
    setBusy(true);
    try {
      await onSaveEstimation(draft);
      setFeedbackInfo('Estimación guardada en el historial laboral (solo visible para Dueño y Admin).');
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'No se pudo guardar la estimación.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOverrideForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackError(null);
    setFeedbackInfo(null);
    const basicNum = Number(ovBasic);
    if (!Number.isFinite(basicNum) || basicNum <= 0) {
      setFeedbackError('Ingresá un básico mensual válido mayor a cero.');
      return;
    }
    if (basicNum < SMVM_MONTHLY_REFERENCE_ARS) {
      setFeedbackError(
        `El básico cargado ($${basicNum.toLocaleString('es-AR')}) no puede ser inferior al Salario Mínimo Vital y Móvil vigente ($${SMVM_MONTHLY_REFERENCE_ARS.toLocaleString('es-AR')}).`
      );
      return;
    }
    const effectiveFrom = ovValidFrom || todayIso;
    const effectiveTo = ovValidTo || `${currentYear}-12-31`;
    if (effectiveTo < effectiveFrom) {
      setFeedbackError('La fecha "Vigente hasta" debe ser posterior o igual a "Vigente desde".');
      return;
    }
    const existing = laborScaleOverrides.find(
      (o) => o.cctId === ovCctId && o.categoryId === ovCatId
    );
    setBusy(true);
    try {
      await onSaveScaleOverride({
        existingId: existing?.id,
        cctId: ovCctId,
        categoryId: ovCatId,
        basicSalary: basicNum,
        nonRemunerativeFixed: Number(ovNr) || 0,
        validFrom: ovValidFrom || todayIso,
        validTo: ovValidTo || `${currentYear}-12-31`,
        sourceReference: ovSourceRef || 'Escala paritaria cargada manualmente',
      });
      setFeedbackInfo('Escala local actualizada. Los cálculos del comercio ya aplican estos valores.');
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'No se pudo guardar la escala.');
    } finally {
      setBusy(false);
    }
  };

  // Build printable / savable drafts cleanly
  const buildGuidedDraft = (
    res: Extract<ReturnType<typeof calculateGuidedSalaryEstimate>, { ok: true }>,
    kind: 'hiring_guide' | 'salary',
    activity: StoreActivityType
  ): Omit<StaffLaborEstimation, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'> => ({
    kind,
    ...(selectedEmployee ? { employeeId: selectedEmployee.id, employeeName: selectedEmployee.fullName } : {}),
    storeActivity: activity,
    cctId: res.cct.id,
    cctName: `${res.cct.number} — ${res.cct.name}`,
    categoryId: res.category.id,
    categoryName: res.category.name,
    periodLabel: `Mensual · ${todayIso.slice(0, 7)}`,
    grossTotal: res.grossTotal,
    netTotal: res.estimatedNetSalary,
    employerCostTotal: res.estimatedEmployerTotalCost,
    totalEstimated: res.estimatedEmployerTotalCost,
    formulaSummary: res.audit.appliedFormula,
    sourceUsed: res.audit.sourceUsed,
    scaleValidFrom: res.audit.validPeriod.split(' al ')[0],
    scaleValidTo: res.audit.validPeriod.split(' al ')[1],
    scaleUpdatedAt: res.audit.updatedAtIso,
    queriedAtIso: res.audit.queriedAtIso,
    isOutdatedScale: res.audit.isOutdatedOrPending,
    warnings: res.audit.warnings,
    lineItems: res.lineItems,
  });

  return (
    <div className="space-y-5" data-testid="staff-labor-module">
      {/* Module Header + Mandatory Orientative Banner */}
      <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1E3A8A]">
              <Lock className="h-3.5 w-3.5" />
              <span>Herramienta privada para Dueño y Administrador · República Argentina</span>
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
              Sueldos y legislación laboral — Convenios, escalas y estimaciones
            </h2>
          </div>

          {/* Employee Legajo Prefill Selector */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Cargar datos desde legajo registrado"
              value={selectedEmpId}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  setSelectedEmpId('');
                  return;
                }
                const emp = employees.find((item) => item.id === val);
                if (emp) applyEmployeePrefill(emp);
              }}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 min-h-[40px]"
              data-testid="labor-employee-prefill-select"
            >
              <option value="">Cargar datos desde legajo (opcional)...</option>
              {activeEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.fullName} ({emp.jobRole} · ing. {emp.hireDate})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Always-Visible Orientative Disclaimer (Clean Hairline Callout, No Thick Left Border) */}
        <div
          className="rounded-xl border border-amber-200 bg-amber-50/75 px-4 py-3 text-xs text-amber-950 leading-relaxed flex items-start gap-2.5"
          data-testid="labor-mandatory-disclaimer"
        >
          <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            {LABOR_DISCLAIMER_PARAGRAPHS.map((paragraph, idx) => (
              <p key={idx}>{paragraph}</p>
            ))}
          </div>
        </div>

        {/* Sub-navigation Segmented Tabs */}
        <div className="flex flex-wrap gap-1.5 pt-1" data-gesture-ignore="true">
          {SUB_SECTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setFeedbackError(null);
                setSection(item.id);
              }}
              data-testid={`labor-subtab-${item.id}`}
              className={`rounded-xl px-3 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap cursor-pointer transition border ${
                section === item.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {item.label}
              {item.id === 'historial' && laborEstimations.length > 0
                ? ` (${laborEstimations.length})`
                : ''}
            </button>
          ))}
        </div>
      </section>

      {feedbackError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {feedbackError}
        </div>
      )}
      {feedbackInfo && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {feedbackInfo}
        </div>
      )}

      {/* ============================================================ */}
      {/* 1. CONVENIOS Y ESCALAS SALARIALES */}
      {/* ============================================================ */}
      {section === 'convenios' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Buscador por actividad y convenio</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                El convenio aplicable depende de la actividad principal del comercio, ámbito territorial y tareas reales (no solo del nombre del puesto).
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={cctQuery}
                  onChange={(e) => setCctQuery(e.target.value)}
                  placeholder="Buscar CCT 130/75, cajero, gastronomía, farmacia..."
                  aria-label="Buscar convenio colectivo o categoría"
                  className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-xs min-h-[40px]"
                  data-testid="labor-cct-search-input"
                />
              </div>

              <select
                aria-label="Filtrar por actividad del comercio"
                value={cctActivityFilter}
                onChange={(e) => setCctActivityFilter(e.target.value as StoreActivityType | 'all')}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium min-h-[40px]"
                data-testid="labor-cct-activity-filter"
              >
                <option value="all">Todas las actividades comerciales</option>
                {STORE_ACTIVITY_KEYS.map((act) => (
                  <option key={act} value={act}>
                    {STORE_ACTIVITY_LABELS[act]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              {searchedCcts.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">
                  No se encontraron convenios para esa búsqueda. Probá limpiar los filtros o consultar el buscador oficial del Ministerio.
                </p>
              ) : (
                searchedCcts.map((cct) => {
                  const isActive = selectedCatalogCct.id === cct.id;
                  const resolved = resolveCctScale(cct, {
                    referenceDateIso: todayIso,
                    overrides: laborScaleOverrides,
                  });
                  return (
                    <button
                      key={cct.id}
                      type="button"
                      onClick={() => {
                        setSelectedCatalogCctId(cct.id);
                        setSelectedScaleId(cct.scales[0]?.id || '');
                      }}
                      data-testid={`labor-cct-item-${cct.id}`}
                      className={`w-full text-left rounded-xl border p-3.5 transition cursor-pointer space-y-1 ${
                        isActive
                          ? 'border-[#2563eb] bg-sky-50/60'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-extrabold text-slate-900">
                          {cct.number} · {cct.name}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                          {resolved.scale.effectiveTo}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">{cct.unionOrSignatory}</div>
                      <div className="text-[11px] text-slate-500 line-clamp-2">
                        {cct.activitySummary}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="text-xs font-semibold text-[#0284c7]">
                  {selectedCatalogCct.number} · {selectedCatalogCct.unionOrSignatory}
                </div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  {selectedCatalogCct.name}
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  <strong>Ámbito territorial:</strong> {selectedCatalogCct.territorialScope}
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  {selectedCatalogCct.activitySummary}
                </p>
              </div>

              <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
                {selectedCatalogCct.scales.length > 1 && (
                  <select
                    aria-label="Versión de escala salarial"
                    value={resolvedCatalogScale.scale.id}
                    onChange={(e) => setSelectedScaleId(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    {selectedCatalogCct.scales.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.agreementName}
                      </option>
                    ))}
                  </select>
                )}
                <a
                  href={selectedCatalogCct.officialReferenceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] hover:underline"
                >
                  Consultar fuente paritaria
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            {resolvedCatalogScale.isExpired && (
              <div
                className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                data-testid="labor-expired-scale-alert"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    <strong>Escala vencida o pendiente de actualización:</strong> Esta escala rigió hasta el{' '}
                    <span className="tabular-nums font-bold">{resolvedCatalogScale.scale.effectiveTo}</span>. Podés cargar los nuevos montos paritarios en &quot;Normativa y escalas locales&quot;.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOvCctId(selectedCatalogCct.id);
                    setOvCatId(resolvedCatalogScale.scale.categories[0]?.id || '');
                    setSection('normativa');
                  }}
                  className="rounded-lg bg-amber-900 text-white px-3 py-1.5 text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  Actualizar escala
                </button>
              </div>
            )}

            <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
              <span>
                <strong>Acuerdo:</strong> {resolvedCatalogScale.scale.agreementName}
              </span>
              <span>
                <strong>Vigencia:</strong> {resolvedCatalogScale.scale.effectiveFrom} al{' '}
                {resolvedCatalogScale.scale.effectiveTo}
              </span>
              <span>
                <strong>Jornada base:</strong> {selectedCatalogCct.standardWeeklyHours}h/sem (divisor{' '}
                {selectedCatalogCct.defaultMonthlyDivisorHours}h)
              </span>
            </div>

            {/* Categories Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl" data-gesture-ignore="true">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Categoría</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Básico</th>
                    <th className="py-2.5 px-3 font-semibold text-right">No remun.</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Ref. conformada</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {resolvedCatalogScale.scale.categories.map((cat) => {
                    const totalRef = roundMoney(cat.basicSalary + cat.nonRemunerativeFixed);
                    return (
                      <tr key={cat.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900">{cat.name}</div>
                          <div className="text-[11px] text-slate-500">{cat.tasksDescription}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-slate-900">
                          {formatMoney(cat.basicSalary, business.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700">
                          {formatMoney(cat.nonRemunerativeFixed, business.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-extrabold text-slate-900">
                          {formatMoney(totalRef, business.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setSalCctId(selectedCatalogCct.id);
                              setSalCategoryId(cat.id);
                              setSalBasicOverride('');
                              setSection('salarios');
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2563eb] hover:bg-sky-50 cursor-pointer"
                          >
                            Calcular
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Additionals & Subsequent Agreements */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                <div className="font-bold text-slate-900">Adicionales del convenio</div>
                <ul className="space-y-1.5 text-slate-600">
                  {selectedCatalogCct.additionals.map((add) => (
                    <li key={add.id}>
                      <strong className="text-slate-900">{add.name}:</strong> {add.description}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                <div className="font-bold text-slate-900">Acuerdos posteriores y notas</div>
                {selectedCatalogCct.subsequentAgreements.length === 0 ? (
                  <p className="text-slate-500">
                    Sin acuerdos paritarios cargados posteriormente. Verificá en el enlace oficial.
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-slate-600">
                    {selectedCatalogCct.subsequentAgreements.map((ag, i) => (
                      <li key={i}>
                        <strong className="text-slate-900">
                          {ag.title} ({ag.dateIso}):
                        </strong>{' '}
                        {ag.summary}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ============================================================ */}
      {/* 2. ASISTENTE PROGRESIVO DE CONTRATACIÓN EN 8 PASOS */}
      {/* ============================================================ */}
      {section === 'asistente' && (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#2563eb]" />
                Asistente guiado de contratación y presupuesto salarial (8 pasos)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Respondé paso a paso para estimar cuánto deberías presupuestar por mes antes de incorporar personal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setWizActivity('supermercado');
                setWizJobHint('Cajero');
                setWizCctId('cct-130-75');
                setWizCategoryId('130-cajero-a');
                setWizWorkdayMode('full_time');
                setWizWeeklyHours(48);
                setWizSeniorityYears(0);
                setWizIncludePresentismo(true);
                setWizIncludeFalloCaja(true);
                setWizIncludeVidriera(false);
                setWizardStep(8);
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer shrink-0"
              data-testid="wizard-preset-cashier-supermarket"
            >
              Caso rápido: Cajero de supermercado
            </button>
          </div>

          {/* 8-Step Stepper Navigation */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5">
            {[
              '1. Actividad',
              '2. Convenio',
              '3. Categoría',
              '4. Jornada',
              '5. Antigüedad',
              '6. Adicionales',
              '7. Cargas/NR',
              '8. Resultado',
            ].map((lbl, idx) => {
              const stepNum = idx + 1;
              return (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => setWizardStep(stepNum)}
                  data-testid={`wizard-step-btn-${stepNum}`}
                  className={`rounded-xl px-2.5 py-2 text-[11px] font-bold border text-center cursor-pointer transition ${
                    wizardStep === stepNum
                      ? 'bg-[#2563eb] text-white border-[#2563eb]'
                      : wizardStep > stepNum
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {lbl}
                </button>
              );
            })}
          </div>

          {/* Step Content */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-4 text-xs">
            {wizardStep === 1 && (
              <div className="space-y-3">
                <div className="font-bold text-sm text-slate-900">
                  Paso 1 de 8 · Actividad principal del comercio y puesto a cubrir
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Actividad del establecimiento *
                    </label>
                    <select
                      value={wizActivity}
                      onChange={(e) => {
                        const act = e.target.value as StoreActivityType;
                        setWizActivity(act);
                        const rec = recommendCctByStoreActivity({
                          activity: act,
                          jobTitleHint: wizJobHint,
                        });
                        setWizCctId(rec.primaryCctId);
                        setWizCategoryId(rec.suggestedCategoryId);
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px]"
                    >
                      {STORE_ACTIVITY_KEYS.map((act) => (
                        <option key={act} value={act}>
                          {STORE_ACTIVITY_LABELS[act]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Puesto o tarea principal
                    </label>
                    <input
                      type="text"
                      value={wizJobHint}
                      onChange={(e) => setWizJobHint(e.target.value)}
                      placeholder="Ej: Cajero, Vendedor, Repositor"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Provincia / Zona (opcional)
                    </label>
                    <input
                      type="text"
                      value={wizZone}
                      onChange={(e) => setWizZone(e.target.value)}
                      placeholder="Ej: Buenos Aires, Córdoba, Neuquén"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px]"
                    />
                  </div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sky-950">
                  <strong>Encuadramiento sugerido:</strong> {wizRecommendation.explanation}{' '}
                  <span className="text-slate-600">{wizRecommendation.professionalWarning}</span>
                </div>
              </div>
            )}

            {wizardStep === 2 && (
              <div className="space-y-3">
                <div className="font-bold text-sm text-slate-900">
                  Paso 2 de 8 · Convenio Colectivo de Trabajo aplicable
                </div>
                <select
                  aria-label="Convenio colectivo del asistente"
                  value={wizCctId}
                  onChange={(e) => {
                    const nextCct = getCctById(e.target.value) ?? ARGENTINE_CCT_CATALOG[0];
                    setWizCctId(nextCct.id);
                    setWizCategoryId(nextCct.scales[0]?.categories[0]?.id || '');
                    setWizWeeklyHours(nextCct.standardWeeklyHours);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 min-h-[42px]"
                >
                  {ARGENTINE_CCT_CATALOG.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.number} — {c.name} ({c.unionOrSignatory})
                    </option>
                  ))}
                </select>
                <p className="text-slate-600">{wizCctObj.activitySummary}</p>
              </div>
            )}

            {wizardStep === 3 && (
              <div className="space-y-3">
                <div className="font-bold text-sm text-slate-900">
                  Paso 3 de 8 · Categoría laboral dentro de {wizCctObj.number}
                </div>
                <select
                  aria-label="Categoría del convenio"
                  value={wizCategoryId}
                  onChange={(e) => setWizCategoryId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 min-h-[42px]"
                >
                  {wizResolvedScale.scale.categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name} — Básico {formatMoney(cat.basicSalary, business.currency)} + NR{' '}
                      {formatMoney(cat.nonRemunerativeFixed, business.currency)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {wizardStep === 4 && (
              <div className="space-y-3">
                <div className="font-bold text-sm text-slate-900">
                  Paso 4 de 8 · Modalidad de jornada y carga horaria semanal
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Jornada</label>
                    <select
                      value={wizWorkdayMode}
                      onChange={(e) => {
                        const mode = e.target.value as 'full_time' | 'part_time';
                        setWizWorkdayMode(mode);
                        setWizWeeklyHours(
                          mode === 'full_time'
                            ? wizCctObj.standardWeeklyHours
                            : Math.round(wizCctObj.standardWeeklyHours / 2)
                        );
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px]"
                    >
                      <option value="full_time">
                        Jornada completa ({wizCctObj.standardWeeklyHours}h semanales)
                      </option>
                      <option value="part_time">Tiempo parcial / Media jornada (Art. 92 ter LCT)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Horas semanales reales
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={wizCctObj.standardWeeklyHours}
                      value={wizWeeklyHours}
                      disabled={wizWorkdayMode === 'full_time'}
                      onChange={(e) => setWizWeeklyHours(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px] tabular-nums"
                    />
                  </div>
                </div>
              </div>
            )}

            {wizardStep === 5 && (
              <div className="space-y-3">
                <div className="font-bold text-sm text-slate-900">
                  Paso 5 de 8 · Antigüedad computable del trabajador
                </div>
                <div className="max-w-xs">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Años de antigüedad (0 para nueva contratación)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={wizSeniorityYears}
                    onChange={(e) => setWizSeniorityYears(Math.max(0, Number(e.target.value)))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px] tabular-nums"
                  />
                </div>
              </div>
            )}

            {wizardStep === 6 && (
              <div className="space-y-3">
                <div className="font-bold text-sm text-slate-900">
                  Paso 6 de 8 · Adicionales convencionales del puesto
                </div>
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={wizIncludePresentismo}
                      onChange={(e) => setWizIncludePresentismo(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                    />
                    <span>Incluir Presentismo / Asistencia</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={wizIncludeFalloCaja}
                      onChange={(e) => setWizIncludeFalloCaja(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                    />
                    <span>Fallo de caja (si maneja efectivo)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={wizIncludeVidriera}
                      onChange={(e) => setWizIncludeVidriera(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                    />
                    <span>Armado de vidriera (Art. 23)</span>
                  </label>
                </div>
              </div>
            )}

            {wizardStep === 7 && (
              <div className="space-y-3">
                <div className="font-bold text-sm text-slate-900">
                  Paso 7 de 8 · Parámetros de cargas sociales, ART y extras
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Adicional remunerativo extra ($)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={wizExtraRem}
                      onChange={(e) => setWizExtraRem(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Suma no remunerativa extra ($)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={wizExtraNr}
                      onChange={(e) => setWizExtraNr(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Alícuota ART est. (%)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={15}
                      value={wizArtPct}
                      onChange={(e) => setWizArtPct(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 tabular-nums"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={wizIsPyme}
                      onChange={(e) => setWizIsPyme(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                    />
                    <span>Empleador MiPyME (SUSS 18% vs 20,4%)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={wizIncludeUnion}
                      onChange={(e) => setWizIncludeUnion(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                    />
                    <span>Retención sindical/solidaria CCT</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={wizIncludeSacProv}
                      onChange={(e) => setWizIncludeSacProv(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                    />
                    <span>Mostrar provisión mensual de aguinaldo</span>
                  </label>
                </div>
              </div>
            )}

            {wizardStep === 8 && wizResult.ok && (
              <div className="space-y-4" data-testid="wizard-step8-result">
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 tabular-nums">
                  <div className="rounded-xl bg-white border border-slate-200 p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Bruto mensual (Rem + NR)
                    </div>
                    <div className="mt-1 text-lg font-extrabold text-slate-900">
                      {formatMoney(wizResult.grossTotal, business.currency)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Rem: {formatMoney(wizResult.remunerativeSubtotal, business.currency)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white border border-slate-200 p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Retenciones al trabajador
                    </div>
                    <div className="mt-1 text-lg font-extrabold text-red-700">
                      -{formatMoney(wizResult.deductions.totalDeductions, business.currency)}
                    </div>
                    <div className="text-[11px] text-slate-500">Jub/PAMI/OS/CCT</div>
                  </div>
                  <div className="rounded-xl bg-white border border-slate-200 p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Neto estimado de bolsillo
                    </div>
                    <div className="mt-1 text-lg font-extrabold text-emerald-700">
                      {formatMoney(wizResult.estimatedNetSalary, business.currency)}
                    </div>
                    <div className="text-[11px] text-slate-500">A transferir al empleado</div>
                  </div>
                  <div className="rounded-xl bg-sky-50 border border-sky-200 p-3.5">
                    <div className="text-[11px] font-semibold text-sky-900">
                      Costo laboral total empleador
                    </div>
                    <div className="mt-1 text-lg font-extrabold text-slate-900">
                      {formatMoney(wizResult.estimatedEmployerTotalCost, business.currency)}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      Incluye contribuciones ({formatMoney(wizResult.employerContributions.totalEmployerContributions, business.currency)})
                    </div>
                  </div>
                </div>

                {/* Detailed Line Items Table */}
                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Concepto</th>
                        <th className="py-2 px-3 font-semibold text-right">Importe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {wizResult.lineItems.map((li, i) => (
                        <tr key={i}>
                          <td className="py-2 px-3 font-medium text-slate-900">{li.label}</td>
                          <td
                            className={`py-2 px-3 text-right font-bold ${
                              li.amount < 0 ? 'text-red-700' : 'text-slate-900'
                            }`}
                          >
                            {formatMoney(li.amount, business.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <AuditSummaryBlock audit={wizResult.audit} />

                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPrintDraft(buildGuidedDraft(wizResult, 'hiring_guide', wizActivity))
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 min-h-[40px] cursor-pointer"
                  >
                    <Printer className="h-4 w-4 text-[#2563eb]" />
                    Imprimir / PDF
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleSaveDraft(buildGuidedDraft(wizResult, 'hiring_guide', wizActivity))
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-bold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[40px] cursor-pointer"
                  >
                    <Save className="h-4 w-4" />
                    Guardar estimación
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-200">
              <button
                type="button"
                disabled={wizardStep <= 1}
                onClick={() => setWizardStep((s) => Math.max(1, s - 1))}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Paso anterior
              </button>
              {wizardStep < 8 && (
                <button
                  type="button"
                  onClick={() => setWizardStep((s) => Math.min(8, s + 1))}
                  className="rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-bold text-white hover:bg-[#1d4ed8] cursor-pointer"
                >
                  Siguiente paso
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ============================================================ */}
      {/* 3. CALCULADORA SALARIAL Y COMPARATIVA */}
      {/* ============================================================ */}
      {section === 'salarios' && (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Calculator className="h-4 w-4 text-[#2563eb]" />
                Calculadora salarial, proporcional por horas y comparativa
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Valida pisos legales/convencionales (bloqueando importes por debajo del mínimo) y alerta Art. 92 ter si la jornada parcial iguala o supera 2/3.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={salCompareEnabled}
                onChange={(e) => setSalCompareEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                data-testid="salary-compare-toggle"
              />
              <ArrowLeftRight className="h-3.5 w-3.5 text-[#2563eb]" />
              Comparar dos escenarios
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Actividad</label>
              <select
                value={salActivity}
                onChange={(e) => setSalActivity(e.target.value as StoreActivityType)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px]"
              >
                {STORE_ACTIVITY_KEYS.map((a) => (
                  <option key={a} value={a}>
                    {STORE_ACTIVITY_LABELS[a]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Convenio</label>
              <select
                value={salCctId}
                onChange={(e) => {
                  const next = getCctById(e.target.value) ?? ARGENTINE_CCT_CATALOG[0];
                  setSalCctId(next.id);
                  setSalCategoryId(next.scales[0]?.categories[0]?.id || '');
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px]"
              >
                {ARGENTINE_CCT_CATALOG.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.number} — {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Categoría</label>
              <select
                value={salCategoryId}
                onChange={(e) => setSalCategoryId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px]"
              >
                {salResolvedScale.scale.categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Básico manual (opc.)</label>
              <input
                type="number"
                value={salBasicOverride}
                onChange={(e) => setSalBasicOverride(e.target.value)}
                placeholder="Dejar vacío para usar escala"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
                data-testid="salary-custom-basic-input"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Modalidad jornada</label>
              <select
                value={salWorkdayMode}
                onChange={(e) => {
                  const mode = e.target.value as 'full_time' | 'part_time';
                  setSalWorkdayMode(mode);
                  setSalWeeklyHours(mode === 'full_time' ? 48 : 24);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px]"
                data-testid="salary-workday-mode-select"
              >
                <option value="full_time">Jornada completa</option>
                <option value="part_time">Tiempo parcial / Media jornada</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Horas semanales</label>
              <input
                type="number"
                min={1}
                max={48}
                disabled={salWorkdayMode === 'full_time'}
                value={salWeeklyHours}
                onChange={(e) => setSalWeeklyHours(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
                data-testid="salary-weekly-hours-input"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Antigüedad (años)</label>
              <input
                type="number"
                min={0}
                max={50}
                value={salSeniorityYears}
                onChange={(e) => setSalSeniorityYears(Math.max(0, Number(e.target.value)))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-5">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={salPresentismo}
                  onChange={(e) => setSalPresentismo(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                <span>Presentismo</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={salFalloCaja}
                  onChange={(e) => setSalFalloCaja(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                <span>Fallo caja</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={salIsPyme}
                  onChange={(e) => setSalIsPyme(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                <span>PyME</span>
              </label>
            </div>
          </div>

          {!salResult.ok ? (
            <div
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-800 flex items-start gap-2"
              data-testid="salary-floor-block-error"
            >
              <AlertTriangle className="h-4 w-4 text-red-700 shrink-0 mt-0.5" />
              <span>{salResult.error}</span>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="text-[11px] font-semibold text-slate-500">Básico proporcional</div>
                  <div className="mt-1 text-base font-extrabold text-slate-900">
                    {formatMoney(salResult.basicProportional, business.currency)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="text-[11px] font-semibold text-slate-500">Bruto total</div>
                  <div className="mt-1 text-base font-extrabold text-slate-900">
                    {formatMoney(salResult.grossTotal, business.currency)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="text-[11px] font-semibold text-slate-500">Neto estimado</div>
                  <div className="mt-1 text-base font-extrabold text-emerald-700">
                    {formatMoney(salResult.estimatedNetSalary, business.currency)}
                  </div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-3.5">
                  <div className="text-[11px] font-semibold text-sky-900">Costo empleador</div>
                  <div className="mt-1 text-base font-extrabold text-slate-900">
                    {formatMoney(salResult.estimatedEmployerTotalCost, business.currency)}
                  </div>
                </div>
              </div>

              <AuditSummaryBlock audit={salResult.audit} />

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPrintDraft(buildGuidedDraft(salResult, 'salary', salActivity))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 min-h-[40px] cursor-pointer"
                >
                  <Printer className="h-4 w-4 text-[#2563eb]" />
                  Imprimir / PDF
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleSaveDraft(buildGuidedDraft(salResult, 'salary', salActivity))
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-bold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[40px] cursor-pointer"
                >
                  <Save className="h-4 w-4" />
                  Guardar en historial
                </button>
              </div>
            </div>
          )}

          {/* Optional Side-by-Side Comparison */}
          {salCompareEnabled && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs">
              <div className="font-bold text-slate-900">Escenario B para comparar</div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <select
                  value={salCompareCctId}
                  onChange={(e) => {
                    const next = getCctById(e.target.value) ?? ARGENTINE_CCT_CATALOG[0];
                    setSalCompareCctId(next.id);
                    setSalCompareCategoryId(next.scales[0]?.categories[0]?.id || '');
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2"
                >
                  {ARGENTINE_CCT_CATALOG.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.number}
                    </option>
                  ))}
                </select>
                <select
                  value={salCompareCategoryId}
                  onChange={(e) => setSalCompareCategoryId(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2"
                >
                  {salCompareResolvedScale.scale.categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
                <select
                  value={salCompareWorkdayMode}
                  onChange={(e) => {
                    const m = e.target.value as 'full_time' | 'part_time';
                    setSalCompareWorkdayMode(m);
                    setSalCompareWeeklyHours(m === 'full_time' ? 48 : 24);
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="full_time">Jornada completa</option>
                  <option value="part_time">Media jornada</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={48}
                  disabled={salCompareWorkdayMode === 'full_time'}
                  value={salCompareWeeklyHours}
                  onChange={(e) => setSalCompareWeeklyHours(Number(e.target.value))}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 tabular-nums"
                />
              </div>

              {salCompareResult && salCompareResult.ok && (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 tabular-nums">
                  <div className="font-bold text-slate-900">{salCompareResult.value.summaryNote}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      Opción A Neto:{' '}
                      <strong>
                        {formatMoney(salCompareResult.value.optionA.estimatedNetSalary, business.currency)}
                      </strong>{' '}
                      · Costo:{' '}
                      <strong>
                        {formatMoney(
                          salCompareResult.value.optionA.estimatedEmployerTotalCost,
                          business.currency
                        )}
                      </strong>
                    </div>
                    <div>
                      Opción B Neto:{' '}
                      <strong>
                        {formatMoney(salCompareResult.value.optionB.estimatedNetSalary, business.currency)}
                      </strong>{' '}
                      · Costo:{' '}
                      <strong>
                        {formatMoney(
                          salCompareResult.value.optionB.estimatedEmployerTotalCost,
                          business.currency
                        )}
                      </strong>
                    </div>
                    <div>
                      Diferencia costo:{' '}
                      <strong
                        className={
                          salCompareResult.value.employerCostDiff <= 0
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }
                      >
                        {formatMoney(salCompareResult.value.employerCostDiff, business.currency)}
                      </strong>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* ============================================================ */}
      {/* 4. HORAS EXTRAS Y JORNADAS (CON BANCO DE HORAS LEY 27.802) */}
      {/* ============================================================ */}
      {section === 'horas_extras' && (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-5">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#2563eb]" />
              Calculadora de horas extras, nocturnidad y banco de horas (Ley 27.802)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Estima horas al 50% (lunes a viernes y sábados hasta 13h), al 100% (sábados post 13h, domingos y feriados), nocturnidad (21:00–06:00) y modalidad compensatoria Ley 27.802.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                Remuneración mensual computable ($)
              </label>
              <input
                type="number"
                min={0}
                value={otMonthlySalary}
                onChange={(e) => setOtMonthlySalary(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Divisor horario</label>
              <input
                type="number"
                min={1}
                max={300}
                value={otDivisor}
                onChange={(e) => setOtDivisor(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Horas al 50%</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={ot50Hours}
                onChange={(e) => setOt50Hours(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
                data-testid="overtime-50-input"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Horas al 100%</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={ot100Hours}
                onChange={(e) => setOt100Hours(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
                data-testid="overtime-100-input"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Horas nocturnas</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={otNightHours}
                onChange={(e) => setOtNightHours(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
            <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={otUseBancoHoras}
                onChange={(e) => setOtUseBancoHoras(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                data-testid="overtime-banco-horas-toggle"
              />
              <span>
                Simular modalidad Banco de Horas / Francos compensatorios (Ley 27.802, sujeto a acuerdo CCT)
              </span>
            </label>
            <div className="text-slate-600 tabular-nums">
              Horas ordinarias registradas: <strong>{otOrdinaryHours}h</strong>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Valor hora simple</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {formatMoney(otResult.hourlyRate, business.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Extras al 50%</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {formatMoney(otResult.overtime50Pay, business.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Extras al 100% + Noct.</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {formatMoney(
                  roundMoney(otResult.overtime100Pay + otResult.nightSurchargePay),
                  business.currency
                )}
              </div>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3.5">
              <div className="text-[11px] font-semibold text-sky-900">
                {otResult.bancoDeHorasActive ? 'Banco a compensar' : 'Total extra bruto'}
              </div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {otResult.bancoDeHorasActive
                  ? `${otResult.bancoDeHorasCompensatoryHours} h descanso`
                  : formatMoney(otResult.totalExtraMonetaryPay, business.currency)}
              </div>
            </div>
          </div>

          <AuditSummaryBlock audit={otResult.audit} />

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() =>
                setPrintDraft({
                  kind: 'overtime',
                  ...(selectedEmployee
                    ? { employeeId: selectedEmployee.id, employeeName: selectedEmployee.fullName }
                    : {}),
                  storeActivity: salActivity,
                  cctId: salCctObj.id,
                  cctName: `${salCctObj.number} — ${salCctObj.name}`,
                  periodLabel: `Horas extras · ${todayIso}`,
                  grossTotal: otResult.totalExtraMonetaryPay,
                  netTotal: roundMoney(otResult.totalExtraMonetaryPay * 0.83),
                  employerCostTotal: roundMoney(otResult.totalExtraMonetaryPay * 1.26),
                  totalEstimated: otResult.totalExtraMonetaryPay,
                  formulaSummary: otResult.audit.appliedFormula,
                  sourceUsed: otResult.audit.sourceUsed,
                  scaleUpdatedAt: otResult.audit.updatedAtIso,
                  queriedAtIso: otResult.audit.queriedAtIso,
                  isOutdatedScale: false,
                  warnings: otResult.audit.warnings,
                  lineItems: otResult.lineItems,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 min-h-[40px] cursor-pointer"
            >
              <Printer className="h-4 w-4 text-[#2563eb]" />
              Imprimir / PDF
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleSaveDraft({
                  kind: 'overtime',
                  ...(selectedEmployee
                    ? { employeeId: selectedEmployee.id, employeeName: selectedEmployee.fullName }
                    : {}),
                  storeActivity: salActivity,
                  cctId: salCctObj.id,
                  cctName: `${salCctObj.number} — ${salCctObj.name}`,
                  periodLabel: `Horas extras · ${todayIso}`,
                  grossTotal: otResult.totalExtraMonetaryPay,
                  netTotal: roundMoney(otResult.totalExtraMonetaryPay * 0.83),
                  employerCostTotal: roundMoney(otResult.totalExtraMonetaryPay * 1.26),
                  totalEstimated: otResult.totalExtraMonetaryPay,
                  formulaSummary: otResult.audit.appliedFormula,
                  sourceUsed: otResult.audit.sourceUsed,
                  scaleUpdatedAt: otResult.audit.updatedAtIso,
                  queriedAtIso: otResult.audit.queriedAtIso,
                  isOutdatedScale: false,
                  warnings: otResult.audit.warnings,
                  lineItems: otResult.lineItems,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-bold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[40px] cursor-pointer"
            >
              <Save className="h-4 w-4" />
              Guardar en historial
            </button>
          </div>
        </section>
      )}

      {/* ============================================================ */}
      {/* 5. AGUINALDO (SAC) */}
      {/* ============================================================ */}
      {section === 'aguinaldo' && (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-5">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#2563eb]" />
              Calculadora de Aguinaldo (SAC — Ley 27.073)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              50% de la mayor remuneración mensual devengada en el semestre, proporcional por días trabajados en caso de ingreso o egreso durante el semestre.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Año</label>
              <input
                type="number"
                value={sacYear}
                onChange={(e) => setSacYear(Number(e.target.value) || currentYear)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Semestre</label>
              <select
                value={sacSemester}
                onChange={(e) => setSacSemester(Number(e.target.value) as 1 | 2)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px]"
              >
                <option value={1}>1° Semestre (vence 30/06)</option>
                <option value={2}>2° Semestre (vence 18/12)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Fecha ingreso</label>
              <input
                type="date"
                value={sacHireDate}
                onChange={(e) => setSacHireDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px]"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Fecha egreso (opc.)</label>
              <input
                type="date"
                value={sacExitDate}
                onChange={(e) => setSacExitDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px]"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Mejor remun. del semestre ($)
              </label>
              <input
                type="number"
                min={0}
                value={sacBestRem}
                onChange={(e) => setSacBestRem(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Sumas NR del mejor mes ($)
              </label>
              <input
                type="number"
                min={0}
                value={sacBestNr}
                onChange={(e) => setSacBestNr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={sacIncludeNr}
              onChange={(e) => setSacIncludeNr(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
            />
            Incluir sumas no remunerativas en base SAC (solo si el acuerdo paritario lo establece expresamente)
          </label>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Vencimiento legal</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {sacResult.estimatedPaymentDateLabel}
              </div>
              <div className="text-[11px] text-slate-500">
                {sacResult.daysWorkedInSemester}/{sacResult.totalDaysInSemester} días
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Base computable SAC</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {formatMoney(sacResult.computableBestSalary, business.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3.5">
              <div className="text-[11px] font-semibold text-sky-900">SAC Bruto estimado</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {formatMoney(sacResult.sacGrossAmount, business.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
              <div className="text-[11px] font-semibold text-emerald-900">SAC Neto referencial</div>
              <div className="mt-1 text-base font-extrabold text-emerald-800">
                {formatMoney(sacResult.estimatedSacNetAmount, business.currency)}
              </div>
            </div>
          </div>

          <AuditSummaryBlock audit={sacResult.audit} />

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() =>
                setPrintDraft({
                  kind: 'sac',
                  ...(selectedEmployee
                    ? { employeeId: selectedEmployee.id, employeeName: selectedEmployee.fullName }
                    : {}),
                  storeActivity: salActivity,
                  cctId: salCctObj.id,
                  cctName: `${salCctObj.number} — ${salCctObj.name}`,
                  periodLabel: sacResult.semesterLabel,
                  grossTotal: sacResult.sacGrossAmount,
                  netTotal: sacResult.estimatedSacNetAmount,
                  employerCostTotal: roundMoney(sacResult.sacGrossAmount * 1.26),
                  totalEstimated: sacResult.sacGrossAmount,
                  formulaSummary: sacResult.audit.appliedFormula,
                  sourceUsed: sacResult.audit.sourceUsed,
                  scaleUpdatedAt: sacResult.audit.updatedAtIso,
                  queriedAtIso: sacResult.audit.queriedAtIso,
                  isOutdatedScale: false,
                  warnings: sacResult.audit.warnings,
                  lineItems: sacResult.lineItems,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 min-h-[40px] cursor-pointer"
            >
              <Printer className="h-4 w-4 text-[#2563eb]" />
              Imprimir / PDF
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleSaveDraft({
                  kind: 'sac',
                  ...(selectedEmployee
                    ? { employeeId: selectedEmployee.id, employeeName: selectedEmployee.fullName }
                    : {}),
                  storeActivity: salActivity,
                  cctId: salCctObj.id,
                  cctName: `${salCctObj.number} — ${salCctObj.name}`,
                  periodLabel: sacResult.semesterLabel,
                  grossTotal: sacResult.sacGrossAmount,
                  netTotal: sacResult.estimatedSacNetAmount,
                  employerCostTotal: roundMoney(sacResult.sacGrossAmount * 1.26),
                  totalEstimated: sacResult.sacGrossAmount,
                  formulaSummary: sacResult.audit.appliedFormula,
                  sourceUsed: sacResult.audit.sourceUsed,
                  scaleUpdatedAt: sacResult.audit.updatedAtIso,
                  queriedAtIso: sacResult.audit.queriedAtIso,
                  isOutdatedScale: false,
                  warnings: sacResult.audit.warnings,
                  lineItems: sacResult.lineItems,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-bold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[40px] cursor-pointer"
            >
              <Save className="h-4 w-4" />
              Guardar en historial
            </button>
          </div>
        </section>
      )}

      {/* ============================================================ */}
      {/* 6. VACACIONES Y PROPORCIONAL */}
      {/* ============================================================ */}
      {section === 'vacaciones' && (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-5">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-[#2563eb]" />
              Calculadora de vacaciones (LCT Art. 150 y Ley 27.802)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Escala 14 / 21 / 28 / 35 días corridos (o 1 día cada 20 trabajados si tiene menos de 6 meses al 31/12), base divisor 25, plus vacacional y proporcional por egreso.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Fecha ingreso *</label>
              <input
                type="date"
                value={vacHireDate}
                onChange={(e) => setVacHireDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px]"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Año de referencia</label>
              <input
                type="number"
                value={vacYear}
                onChange={(e) => setVacYear(Number(e.target.value) || currentYear)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Remuneración mensual computable ($)
              </label>
              <input
                type="number"
                min={0}
                value={vacMonthlyRem}
                onChange={(e) => setVacMonthlyRem(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={vacIsTermination}
                  onChange={(e) => setVacIsTermination(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                <span>Proporcional por egreso (Art. 156)</span>
              </label>
              {vacIsTermination && (
                <input
                  type="date"
                  value={vacExitDate}
                  onChange={(e) => setVacExitDate(e.target.value)}
                  aria-label="Fecha de egreso para vacaciones proporcionales"
                  className="w-full rounded-xl border border-slate-300 px-3 py-1.5"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Días correspondientes</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {vacResult.daysEntitled} días
              </div>
              <div className="text-[11px] text-slate-500">
                Antig. al 31/12: {vacResult.seniorityYearsAtDec31} años
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Valor día vacacional (/25)</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {formatMoney(vacResult.dailyVacationValueDiv25, business.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Plus diferencial (/25 vs /30)</div>
              <div className="mt-1 text-base font-extrabold text-emerald-700">
                {formatMoney(vacResult.vacationPlusDifferential, business.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3.5">
              <div className="text-[11px] font-semibold text-sky-900">
                {vacIsTermination ? 'Total c/ SAC prop.' : 'Importe licencia bruto'}
              </div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {formatMoney(vacResult.totalWithSacIfTermination, business.currency)}
              </div>
            </div>
          </div>

          <AuditSummaryBlock audit={vacResult.audit} />

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() =>
                setPrintDraft({
                  kind: 'vacation',
                  ...(selectedEmployee
                    ? { employeeId: selectedEmployee.id, employeeName: selectedEmployee.fullName }
                    : {}),
                  storeActivity: salActivity,
                  cctId: salCctObj.id,
                  cctName: `${salCctObj.number} — ${salCctObj.name}`,
                  periodLabel: `Vacaciones ${vacYear}`,
                  grossTotal: vacResult.vacationGrossPay,
                  netTotal: roundMoney(vacResult.vacationGrossPay * (vacIsTermination ? 1 : 0.83)),
                  employerCostTotal: roundMoney(vacResult.vacationGrossPay * (vacIsTermination ? 1 : 1.26)),
                  totalEstimated: vacResult.totalWithSacIfTermination,
                  formulaSummary: vacResult.audit.appliedFormula,
                  sourceUsed: vacResult.audit.sourceUsed,
                  scaleUpdatedAt: vacResult.audit.updatedAtIso,
                  queriedAtIso: vacResult.audit.queriedAtIso,
                  isOutdatedScale: false,
                  warnings: vacResult.audit.warnings,
                  lineItems: vacResult.lineItems,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 min-h-[40px] cursor-pointer"
            >
              <Printer className="h-4 w-4 text-[#2563eb]" />
              Imprimir / PDF
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleSaveDraft({
                  kind: 'vacation',
                  ...(selectedEmployee
                    ? { employeeId: selectedEmployee.id, employeeName: selectedEmployee.fullName }
                    : {}),
                  storeActivity: salActivity,
                  cctId: salCctObj.id,
                  cctName: `${salCctObj.number} — ${salCctObj.name}`,
                  periodLabel: `Vacaciones ${vacYear}`,
                  grossTotal: vacResult.vacationGrossPay,
                  netTotal: roundMoney(vacResult.vacationGrossPay * (vacIsTermination ? 1 : 0.83)),
                  employerCostTotal: roundMoney(vacResult.vacationGrossPay * (vacIsTermination ? 1 : 1.26)),
                  totalEstimated: vacResult.totalWithSacIfTermination,
                  formulaSummary: vacResult.audit.appliedFormula,
                  sourceUsed: vacResult.audit.sourceUsed,
                  scaleUpdatedAt: vacResult.audit.updatedAtIso,
                  queriedAtIso: vacResult.audit.queriedAtIso,
                  isOutdatedScale: false,
                  warnings: vacResult.audit.warnings,
                  lineItems: vacResult.lineItems,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-bold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[40px] cursor-pointer"
            >
              <Save className="h-4 w-4" />
              Guardar en historial
            </button>
          </div>
        </section>
      )}

      {/* ============================================================ */}
      {/* 7. LIQUIDACIÓN FINAL E INDEMNIZACIÓN (CONFIRMATORIO OBLIGATORIO) */}
      {/* ============================================================ */}
      {section === 'liquidacion' && (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-5">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Scale className="h-4 w-4 text-[#2563eb]" />
              Simulador orientativo de liquidación final e indemnización (LCT + Ley 27.802)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Contempla renuncia, despido con o sin causa, período de prueba, mutuo acuerdo, MRMNHD Ley 27.802, tope Art. 245 / piso Vizzoti (67%) y opción de Fondo de Cese Laboral.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Causal de desvinculación *</label>
              <select
                value={liqReason}
                onChange={(e) => {
                  setLiqReason(e.target.value as LaborSeparationReason);
                  setLiqResultsRevealed(false);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px]"
                data-testid="liquidacion-reason-select"
              >
                {SEPARATION_REASON_KEYS.map((r) => (
                  <option key={r} value={r}>
                    {LABOR_SEPARATION_REASON_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Fecha ingreso *</label>
              <input
                type="date"
                value={liqHireDate}
                onChange={(e) => {
                  setLiqHireDate(e.target.value);
                  setLiqResultsRevealed(false);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px]"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Fecha egreso *</label>
              <input
                type="date"
                value={liqExitDate}
                onChange={(e) => {
                  setLiqExitDate(e.target.value);
                  setLiqResultsRevealed(false);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px]"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                MRMNHD habitual mensual ($)
              </label>
              <input
                type="number"
                min={0}
                value={liqMrmnhd}
                onChange={(e) => {
                  setLiqMrmnhd(e.target.value);
                  setLiqResultsRevealed(false);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Mejor sueldo del semestre ($)
              </label>
              <input
                type="number"
                min={0}
                value={liqBestSem}
                onChange={(e) => {
                  setLiqBestSem(e.target.value);
                  setLiqResultsRevealed(false);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tope CCT Art. 245 (opc. $)</label>
              <input
                type="number"
                min={0}
                value={liqCctCap}
                onChange={(e) => {
                  setLiqCctCap(e.target.value);
                  setLiqResultsRevealed(false);
                }}
                placeholder="Sin tope ingresado"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Otros haberes pendientes ($)</label>
              <input
                type="number"
                min={0}
                value={liqPendingExtra}
                onChange={(e) => {
                  setLiqPendingExtra(e.target.value);
                  setLiqResultsRevealed(false);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={liqPreavisoGiven}
                onChange={(e) => {
                  setLiqPreavisoGiven(e.target.checked);
                  setLiqResultsRevealed(false);
                }}
                className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
              />
              <span>El preaviso fue otorgado oportunamente (no se liquida sustitutivo)</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={liqUseFondoCese}
                onChange={(e) => {
                  setLiqUseFondoCese(e.target.checked);
                  setLiqResultsRevealed(false);
                }}
                className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
              />
              <span>Aplicar Fondo de Cese Laboral CCT (Ley 27.802)</span>
            </label>
            {liqUseFondoCese && (
              <input
                type="number"
                min={0}
                value={liqFondoCeseAmount}
                onChange={(e) => {
                  setLiqFondoCeseAmount(e.target.value);
                  setLiqResultsRevealed(false);
                }}
                placeholder="Saldo Fondo de Cese ($)"
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs tabular-nums"
              />
            )}
          </div>

          {/* Mandatory Explicit Disclaimer Gate BEFORE Displaying Sensitive Results */}
          <div
            className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3 text-xs text-amber-950"
            data-testid="liquidacion-disclaimer-gate"
          >
            <div className="font-bold flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
              Confirmación obligatoria antes de visualizar la estimación de desvinculación
            </div>
            <p className="leading-relaxed">
              Las liquidaciones finales e indemnizaciones dependen de hechos verificables (fecha real de ingreso, modalidad contractual, telegramas, pruebas, tope paritario y acuerdos). Esta herramienta no afirma ni niega derechos laborales ni sustituye el dictamen de un contador público o abogado laboralista.
            </p>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
              <label className="inline-flex items-start gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={liqDisclaimerAccepted}
                  onChange={(e) => setLiqDisclaimerAccepted(e.target.checked)}
                  className="h-4 w-4 rounded border-amber-400 text-amber-800 mt-0.5"
                  data-testid="liquidacion-disclaimer-confirm"
                />
                <span>
                  Comprendo y acepto que los importes mostrados son estrictamente orientativos y no constituyen liquidación oficial.
                </span>
              </label>

              <button
                type="button"
                disabled={!liqDisclaimerAccepted}
                onClick={() => setLiqResultsRevealed(true)}
                data-testid="liquidacion-calculate-btn"
                className="rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40 min-h-[40px] shrink-0 cursor-pointer"
              >
                Calcular estimación orientativa
              </button>
            </div>
          </div>

          {liqResultsRevealed && liqResult && !liqResult.ok && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {liqResult.error}
            </div>
          )}

          {liqResultsRevealed && liqResult && liqResult.ok && (
            <div className="space-y-4" data-testid="liquidacion-result-panel">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="text-[11px] font-semibold text-slate-500">Haberes + SAC + Vac.</div>
                  <div className="mt-1 text-base font-extrabold text-slate-900">
                    {formatMoney(
                      roundMoney(
                        liqResult.workedDaysPay +
                          liqResult.sacProportional +
                          liqResult.unusedVacationPay +
                          liqResult.sacOnUnusedVacation
                      ),
                      business.currency
                    )}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="text-[11px] font-semibold text-slate-500">Preaviso + Integración</div>
                  <div className="mt-1 text-base font-extrabold text-slate-900">
                    {formatMoney(
                      roundMoney(
                        liqResult.preavisoAmount +
                          liqResult.sacOnPreaviso +
                          liqResult.integracionMesAmount +
                          liqResult.sacOnIntegracion
                      ),
                      business.currency
                    )}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Indemnización Art. 245 / Fondo
                  </div>
                  <div className="mt-1 text-base font-extrabold text-slate-900">
                    {formatMoney(
                      roundMoney(liqResult.indemnizacionAntiguedad + liqResult.fondoCeseLaboralAmount),
                      business.currency
                    )}
                  </div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-3.5">
                  <div className="text-[11px] font-semibold text-sky-900">Total bruto orientativo</div>
                  <div className="mt-1 text-base font-extrabold text-slate-900">
                    {formatMoney(liqResult.totalEstimatedSettlement, business.currency)}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 px-3 font-semibold">Rubro de liquidación</th>
                      <th className="py-2 px-3 font-semibold text-right">Importe orientativo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {liqResult.lineItems.map((li, i) => (
                      <tr key={i}>
                        <td className="py-2 px-3 font-medium text-slate-900">{li.label}</td>
                        <td className="py-2 px-3 text-right font-bold text-slate-900">
                          {formatMoney(li.amount, business.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <AuditSummaryBlock audit={liqResult.audit} />

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setPrintDraft({
                      kind: 'final_settlement',
                      ...(selectedEmployee
                        ? { employeeId: selectedEmployee.id, employeeName: selectedEmployee.fullName }
                        : {}),
                      storeActivity: salActivity,
                      cctId: liqCctId,
                      cctName: LABOR_SEPARATION_REASON_LABELS[liqReason],
                      periodLabel: `Egreso ${liqExitDate}`,
                      grossTotal: liqResult.totalEstimatedSettlement,
                      netTotal: liqResult.totalEstimatedSettlement,
                      employerCostTotal: liqResult.totalEstimatedSettlement,
                      totalEstimated: liqResult.totalEstimatedSettlement,
                      formulaSummary: liqResult.audit.appliedFormula,
                      sourceUsed: liqResult.audit.sourceUsed,
                      scaleUpdatedAt: liqResult.audit.updatedAtIso,
                      queriedAtIso: liqResult.audit.queriedAtIso,
                      isOutdatedScale: false,
                      warnings: liqResult.audit.warnings,
                      lineItems: liqResult.lineItems,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 min-h-[40px] cursor-pointer"
                >
                  <Printer className="h-4 w-4 text-[#2563eb]" />
                  Imprimir / PDF
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleSaveDraft({
                      kind: 'final_settlement',
                      ...(selectedEmployee
                        ? { employeeId: selectedEmployee.id, employeeName: selectedEmployee.fullName }
                        : {}),
                      storeActivity: salActivity,
                      cctId: liqCctId,
                      cctName: LABOR_SEPARATION_REASON_LABELS[liqReason],
                      periodLabel: `Egreso ${liqExitDate}`,
                      grossTotal: liqResult.totalEstimatedSettlement,
                      netTotal: liqResult.totalEstimatedSettlement,
                      employerCostTotal: liqResult.totalEstimatedSettlement,
                      totalEstimated: liqResult.totalEstimatedSettlement,
                      formulaSummary: liqResult.audit.appliedFormula,
                      sourceUsed: liqResult.audit.sourceUsed,
                      scaleUpdatedAt: liqResult.audit.updatedAtIso,
                      queriedAtIso: liqResult.audit.queriedAtIso,
                      isOutdatedScale: false,
                      warnings: liqResult.audit.warnings,
                      lineItems: liqResult.lineItems,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-bold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[40px] cursor-pointer"
                >
                  <Save className="h-4 w-4" />
                  Guardar en historial
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ============================================================ */}
      {/* 8. NORMATIVA, FUENTES OFICIALES Y ESCALAS LOCALES CONTROLADAS */}
      {/* ============================================================ */}
      {section === 'normativa' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#2563eb]" />
                Capas normativas y fuentes oficiales (Argentina)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Estructura jerárquica de normas nacionales y enlaces directos a portales oficiales para verificar actualizaciones paritarias sin costos ocultos.
              </p>
            </div>

            <div className="divide-y divide-slate-100">
              {NATIONAL_NORMATIVE_LAYERS.map((layer) => (
                <div key={layer.id} className="py-3 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{layer.title}</span>
                    <span className="text-[11px] font-semibold text-slate-500">
                      {layer.layerLabel} · {layer.effectiveReference}
                    </span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{layer.summary}</p>
                  {layer.officialUrl && (
                    <a
                      href={layer.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563eb] hover:underline"
                    >
                      Abrir texto / consulta oficial
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex flex-wrap gap-3 text-xs">
              <a
                href={OFFICIAL_LABOR_URLS.cctFinder}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#2563eb] hover:underline"
              >
                Buscador Oficial de Convenios (Argentina.gob.ar)
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <a
                href={OFFICIAL_LABOR_URLS.faecys}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#2563eb] hover:underline"
              >
                Escalas FAECYS Comercio
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </section>

          <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Actualización controlada de escala local
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Si un convenio tuvo un acuerdo nuevo y necesitás reflejarlo en tus cálculos del comercio sin esperar actualización del catálogo, cargá aquí el básico y no remunerativo vigentes.
              </p>
            </div>

            <form onSubmit={handleSaveOverrideForm} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Convenio</label>
                <select
                  value={ovCctId}
                  onChange={(e) => {
                    const next = getCctById(e.target.value) ?? ARGENTINE_CCT_CATALOG[0];
                    setOvCctId(next.id);
                    setOvCatId(next.scales[0]?.categories[0]?.id || '');
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px]"
                >
                  {ARGENTINE_CCT_CATALOG.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.number} — {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Categoría</label>
                <select
                  value={ovCatId}
                  onChange={(e) => setOvCatId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 min-h-[40px]"
                >
                  {(ovCctObj.scales[0]?.categories ?? []).map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Básico mensual ($) *</label>
                  <input
                    type="number"
                    min={1}
                    value={ovBasic}
                    onChange={(e) => setOvBasic(e.target.value)}
                    placeholder="Ej: 1350000"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Suma NR ($)</label>
                  <input
                    type="number"
                    min={0}
                    value={ovNr}
                    onChange={(e) => setOvNr(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Vigente desde</label>
                  <input
                    type="date"
                    value={ovValidFrom}
                    onChange={(e) => setOvValidFrom(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Vigente hasta</label>
                  <input
                    type="date"
                    value={ovValidTo}
                    onChange={(e) => setOvValidTo(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Fuente / Acuerdo paritario</label>
                <input
                  type="text"
                  maxLength={240}
                  value={ovSourceRef}
                  onChange={(e) => setOvSourceRef(e.target.value)}
                  placeholder="Ej: Acuerdo FAECYS Ene 2027"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 min-h-[40px]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 min-h-[40px] cursor-pointer"
              >
                Guardar escala local del comercio
              </button>
            </form>

            {laborScaleOverrides.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2 text-xs">
                <div className="font-bold text-slate-900">
                  Escalas personalizadas activas ({laborScaleOverrides.length})
                </div>
                {laborScaleOverrides.map((ov) => (
                  <div
                    key={ov.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between gap-2 tabular-nums"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">
                        {ov.cctId} · {ov.categoryId}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Básico {formatMoney(ov.basicSalary, business.currency)} + NR{' '}
                        {formatMoney(ov.nonRemunerativeFixed, business.currency)} · {ov.validFrom} al{' '}
                        {ov.validTo}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onDeleteScaleOverride(ov.id)}
                      aria-label="Eliminar escala personalizada"
                      className="text-red-600 hover:text-red-800 p-1.5 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ============================================================ */}
      {/* 9. HISTORIAL DE ESTIMACIONES GUARDADAS */}
      {/* ============================================================ */}
      {section === 'historial' && (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <History className="h-4 w-4 text-[#2563eb]" />
                Historial de estimaciones guardadas ({laborEstimations.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Registro privado del comercio con trazabilidad completa, fórmula aplicada e impresión en PDF.
              </p>
            </div>
          </div>

          {laborEstimations.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500 space-y-2">
              <p>Todavía no guardaste ninguna estimación salarial, aguinaldo o liquidación.</p>
              <button
                type="button"
                onClick={() => setSection('asistente')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2 font-bold text-white hover:bg-[#1d4ed8] cursor-pointer"
              >
                Abrir asistente de contratación
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100" data-testid="labor-history-list">
              {laborEstimations.map((est) => (
                <div
                  key={est.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold text-slate-900 flex flex-wrap items-center gap-2">
                      <span>{LABOR_CALCULATION_KIND_LABELS[est.kind]}</span>
                      {est.employeeName && (
                        <span className="text-[#0284c7]">· {est.employeeName}</span>
                      )}
                      {est.isOutdatedScale && (
                        <span className="text-amber-700 font-semibold">
                          · Escala pendiente actualización
                        </span>
                      )}
                    </div>
                    <div className="text-slate-600">
                      {est.cctName}
                      {est.categoryName ? ` · ${est.categoryName}` : ''} · {est.periodLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      Bruto {formatMoney(est.grossTotal, business.currency)} · Neto{' '}
                      {formatMoney(est.netTotal, business.currency)} · Total/Costo{' '}
                      <strong className="text-slate-900">
                        {formatMoney(est.totalEstimated, business.currency)}
                      </strong>{' '}
                      · Consulta {est.queriedAtIso}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPrintDraft(est)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5 text-[#2563eb]" />
                      Ver / PDF
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onDeleteEstimation(est.id)}
                      aria-label="Eliminar estimación guardada"
                      className="inline-flex items-center justify-center rounded-xl border border-red-200 bg-red-50 p-2 text-red-700 hover:bg-red-100 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Printable / PDF Modal */}
      <LaborReportPrintModal
        business={business}
        estimation={printDraft}
        onClose={() => setPrintDraft(null)}
      />
    </div>
  );
};
