import { roundMoney } from './validation';
import { getTodayIsoDate } from './stage2Validation';
import {
  getCctById,
  LABOR_DISCLAIMER_TEXT,
  resolveCctScale,
  SMVM_MONTHLY_REFERENCE_ARS,
  type CctCategoryScale,
  type CctDefinition,
} from './stage9LaborCatalog';
import type {
  Employee,
  LaborScaleOverride,
  LaborSeparationReason,
  StaffLaborEstimationLineItem,
  StoreActivityType,
} from './types';

// ============================================================
// Stage 9.5 — Argentine Labor Estimation Engines
// Pure, Deterministic & Spark-Compatible Calculation Functions
// ============================================================

export interface LaborCalculationAuditMeta {
  sourceUsed: string;
  cctAndCategory: string;
  updatedAtIso: string;
  validPeriod: string;
  queriedAtIso: string;
  appliedFormula: string;
  includedConcepts: string[];
  excludedConcepts: string[];
  warnings: string[];
  isOutdatedOrPending: boolean;
  disclaimer: string;
}

export interface GuidedSalaryInput {
  storeActivity: StoreActivityType;
  cctId: string;
  categoryId: string;
  workdayMode: 'full_time' | 'part_time';
  weeklyHours: number;
  seniorityYears: number;
  includePresentismo: boolean;
  includeFalloDeCaja?: boolean;
  includeVidriera?: boolean;
  customRemunerativeExtra?: number;
  customNonRemunerativeExtra?: number;
  customBasicOverride?: number;
  isPymeEmployer?: boolean;
  artRatePct?: number; // default ~2.0%
  includeUnionSolidarity?: boolean;
  includeSacProvisionInfo?: boolean;
  scaleId?: string;
  scaleOverrides?: LaborScaleOverride[];
  referenceDateIso?: string;
  provinceOrZone?: string;
}

export interface GuidedSalaryResult {
  ok: true;
  cct: CctDefinition;
  category: CctCategoryScale;
  minimumAllowedBasic: number;
  proportionalRatio: number;
  basicProportional: number;
  seniorityAmount: number;
  presentismoAmount: number;
  falloDeCajaAmount: number;
  vidrieraAmount: number;
  customRemunerativeExtra: number;
  remunerativeSubtotal: number;
  nonRemunerativeScale: number;
  customNonRemunerativeExtra: number;
  nonRemunerativeSubtotal: number;
  grossTotal: number;
  deductions: {
    jubilacion11: number;
    pami3: number;
    obraSocial3: number;
    unionOrFaecys: number;
    totalDeductions: number;
  };
  estimatedNetSalary: number;
  employerContributions: {
    sussRatePct: number;
    sussAmount: number;
    obraSocial6Amount: number;
    artRatePct: number;
    artAmount: number;
    lifeInsuranceFixed: number;
    totalEmployerContributions: number;
    monthlySacProvisionRef: number;
  };
  estimatedEmployerTotalCost: number;
  hourlyGrossEstimate: number;
  lineItems: StaffLaborEstimationLineItem[];
  audit: LaborCalculationAuditMeta;
}

export interface GuidedSalaryError {
  ok: false;
  error: string;
  minimumAllowedBasic?: number;
}

function parseIsoDateParts(iso: string): { y: number; m: number; d: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    return null;
  }
  return { y, m, d };
}

export function diffDaysInclusive(startIso: string, endIso: string): number {
  const s = parseIsoDateParts(startIso);
  const e = parseIsoDateParts(endIso);
  if (!s || !e) return 0;
  const startUtc = Date.UTC(s.y, s.m - 1, s.d);
  const endUtc = Date.UTC(e.y, e.m - 1, e.d);
  if (endUtc < startUtc) return 0;
  return Math.floor((endUtc - startUtc) / 86400000) + 1;
}

export function computeSeniorityBreakdown(
  hireDateIso: string,
  referenceDateIso: string
): {
  valid: boolean;
  completedYears: number;
  remainingMonths: number;
  remainingDays: number;
  totalDays: number;
  art245ComputableYears: number;
} {
  const s = parseIsoDateParts(hireDateIso);
  const e = parseIsoDateParts(referenceDateIso);
  if (!s || !e) {
    return {
      valid: false,
      completedYears: 0,
      remainingMonths: 0,
      remainingDays: 0,
      totalDays: 0,
      art245ComputableYears: 0,
    };
  }
  const startUtc = Date.UTC(s.y, s.m - 1, s.d);
  const endUtc = Date.UTC(e.y, e.m - 1, e.d);
  if (endUtc < startUtc) {
    return {
      valid: false,
      completedYears: 0,
      remainingMonths: 0,
      remainingDays: 0,
      totalDays: 0,
      art245ComputableYears: 0,
    };
  }

  let years = e.y - s.y;
  let months = e.m - s.m;
  let days = e.d - s.d;

  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(e.y, e.m - 1, 0).getDate();
    days += prevMonthLastDay;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const totalDays = Math.floor((endUtc - startUtc) / 86400000) + 1;
  // LCT Art. 245: 1 month per year of service or fraction > 3 months
  const hasFractionOver3Months = months > 3 || (months === 3 && days > 0);
  const art245ComputableYears =
    years === 0 && !hasFractionOver3Months ? 0 : years + (hasFractionOver3Months ? 1 : 0);

  return {
    valid: true,
    completedYears: Math.max(0, years),
    remainingMonths: Math.max(0, months),
    remainingDays: Math.max(0, days),
    totalDays,
    art245ComputableYears,
  };
}

export function calculateGuidedSalaryEstimate(
  input: GuidedSalaryInput
): GuidedSalaryResult | GuidedSalaryError {
  const refIso = input.referenceDateIso || getTodayIsoDate();
  const cct = getCctById(input.cctId);
  if (!cct) {
    return { ok: false, error: 'El convenio colectivo seleccionado no existe en el catálogo.' };
  }

  const { scale, isExpired, hasCustomOverride } = resolveCctScale(cct, {
    scaleId: input.scaleId,
    referenceDateIso: refIso,
    overrides: input.scaleOverrides,
  });

  const category =
    scale.categories.find((c) => c.id === input.categoryId) ?? scale.categories[0];
  if (!category) {
    return { ok: false, error: 'No se encontró una categoría válida dentro del convenio.' };
  }

  const stdHours = cct.standardWeeklyHours || 48;
  const clampedHours = Math.max(1, Math.min(stdHours, Number(input.weeklyHours || stdHours)));
  const ratio =
    input.workdayMode === 'full_time' ? 1 : roundMoney(clampedHours / stdHours);

  const minimumAllowedBasic = roundMoney(
    Math.max(category.basicSalary, cct.id === 'lct-smvm-base' ? SMVM_MONTHLY_REFERENCE_ARS : 0) *
      ratio
  );

  const defaultProportionalBasic = roundMoney(category.basicSalary * ratio);
  const basicProportional =
    input.customBasicOverride !== undefined && Number.isFinite(input.customBasicOverride)
      ? roundMoney(input.customBasicOverride)
      : defaultProportionalBasic;

  if (basicProportional < minimumAllowedBasic) {
    return {
      ok: false,
      minimumAllowedBasic,
      error: `El básico ingresado ($${basicProportional.toLocaleString('es-AR')}) es inferior al mínimo legal/convencional proporcional (${category.code}: $${minimumAllowedBasic.toLocaleString('es-AR')}). No se permite liquidar por debajo del piso vigente.`,
    };
  }

  const warnings: string[] = [];

  if (isExpired) {
    warnings.push(
      `Escala vencida o pendiente de actualización: la escala cargada venció el ${scale.effectiveTo}. Revisá acuerdos posteriores o actualizá la escala local.`
    );
  }
  if (!cct.coveredActivities.includes(input.storeActivity)) {
    warnings.push(
      `Atención encuadramiento: elegiste "${cct.number}" para actividad "${input.storeActivity}". Verificá con un profesional que corresponda a la actividad principal real.`
    );
  }
  if (input.workdayMode === 'part_time' && clampedHours >= (stdHours * 2) / 3) {
    warnings.push(
      `Art. 92 ter LCT: ${clampedHours} h/semana alcanza o supera los 2/3 de la jornada habitual (${Math.round((stdHours * 2) / 3)} h). Si iguala o supera 2/3, corresponde abonar el salario de jornada completa.`
    );
  }
  if (input.provinceOrZone && /patagonia|tierra del fuego|neuquen|rio negro|chubut|santa cruz/i.test(input.provinceOrZone)) {
    warnings.push(
      `Zona desfavorable / Patagonia detectada (${input.provinceOrZone}): pueden corresponder adicionales zonales del 20% al 100% según convenio y jurisdicción.`
    );
  }
  if (hasCustomOverride) {
    warnings.push('Se aplicó una escala manual/personalizada configurada en tu comercio.');
  }

  const years = Math.max(0, Math.floor(input.seniorityYears || 0));
  const antRule = cct.additionals.find((a) => a.calculationMode === 'pct_per_year_of_basic');
  const presRule = cct.additionals.find(
    (a) => a.id.includes('presentismo') || a.id.includes('asistencia')
  );
  const vidrieraRule = cct.additionals.find((a) => a.id.includes('vidriera'));

  const seniorityPct = antRule ? antRule.value * years : 0;
  const seniorityAmount = roundMoney((basicProportional * seniorityPct) / 100);

  const presentismoAmount =
    input.includePresentismo && presRule
      ? roundMoney(((basicProportional + seniorityAmount) * presRule.value) / 100)
      : 0;

  const falloBase = category.falloDeCajaAmount ?? 42000;
  const falloDeCajaAmount =
    input.includeFalloDeCaja && category.falloDeCajaEligible
      ? roundMoney(falloBase * ratio)
      : 0;

  const vidrieraAmount =
    input.includeVidriera && vidrieraRule
      ? roundMoney(vidrieraRule.value * ratio)
      : 0;

  const customRemunerativeExtra = Math.max(0, roundMoney(input.customRemunerativeExtra ?? 0));
  const remunerativeSubtotal = roundMoney(
    basicProportional +
      seniorityAmount +
      presentismoAmount +
      falloDeCajaAmount +
      vidrieraAmount +
      customRemunerativeExtra
  );

  const nonRemunerativeScale = roundMoney(category.nonRemunerativeFixed * ratio);
  const customNonRemunerativeExtra = Math.max(0, roundMoney(input.customNonRemunerativeExtra ?? 0));
  const nonRemunerativeSubtotal = roundMoney(nonRemunerativeScale + customNonRemunerativeExtra);

  const grossTotal = roundMoney(remunerativeSubtotal + nonRemunerativeSubtotal);

  // Worker statutory deductions (Argentina)
  const jubilacion11 = roundMoney(remunerativeSubtotal * 0.11);
  const pami3 = roundMoney(remunerativeSubtotal * 0.03);
  // FAECYS & several CCT agreements compute Obra Social 3% + Union Solidarity on NR sums as well
  const nrSubjectToSocialAndUnion = cct.id === 'cct-130-75' ? nonRemunerativeScale : 0;
  const obraSocial3 = roundMoney((remunerativeSubtotal + nrSubjectToSocialAndUnion) * 0.03);
  const includeUnion = input.includeUnionSolidarity ?? true;
  const unionPct = includeUnion ? cct.employeeUnionDeductionPct : 0;
  const unionOrFaecys = roundMoney(
    ((remunerativeSubtotal + nrSubjectToSocialAndUnion) * unionPct) / 100
  );

  const totalDeductions = roundMoney(jubilacion11 + pami3 + obraSocial3 + unionOrFaecys);
  const estimatedNetSalary = roundMoney(grossTotal - totalDeductions);

  // Employer contributions (Argentina Ley 27.541 PyME vs General)
  const isPyme = input.isPymeEmployer ?? true;
  const sussRatePct = isPyme ? 18 : 20.4;
  const sussAmount = roundMoney((remunerativeSubtotal * sussRatePct) / 100);
  const obraSocial6Amount = roundMoney((remunerativeSubtotal + nrSubjectToSocialAndUnion) * 0.06);
  const artRatePct = Math.max(0, Math.min(15, Number(input.artRatePct ?? 2.0)));
  const artAmount = roundMoney((remunerativeSubtotal * artRatePct) / 100);
  const lifeInsuranceFixed = 1500;
  const totalEmployerContributions = roundMoney(
    sussAmount + obraSocial6Amount + artAmount + lifeInsuranceFixed
  );

  const monthlySacProvisionRef = roundMoney((remunerativeSubtotal / 12) * 1.24); // SAC + contrib ref
  const estimatedEmployerTotalCost = roundMoney(grossTotal + totalEmployerContributions);

  const monthlyHours =
    input.workdayMode === 'full_time'
      ? cct.defaultMonthlyDivisorHours
      : Math.max(1, roundMoney(cct.defaultMonthlyDivisorHours * ratio));
  const hourlyGrossEstimate = roundMoney(grossTotal / monthlyHours);

  const lineItems: StaffLaborEstimationLineItem[] = [
    {
      label: `Básico proporcional (${category.code} · ${input.workdayMode === 'full_time' ? 'Jornada completa' : `${clampedHours}h/sem`})`,
      amount: basicProportional,
      kind: 'remunerative',
    },
  ];
  if (seniorityAmount > 0) {
    lineItems.push({
      label: `Antigüedad (${years} año/s · ${seniorityPct}%)`,
      amount: seniorityAmount,
      kind: 'remunerative',
    });
  }
  if (presentismoAmount > 0) {
    lineItems.push({
      label: presRule?.name || 'Presentismo / Asistencia',
      amount: presentismoAmount,
      kind: 'remunerative',
    });
  }
  if (falloDeCajaAmount > 0) {
    lineItems.push({
      label: 'Fallo de caja (referencia)',
      amount: falloDeCajaAmount,
      kind: 'remunerative',
    });
  }
  if (vidrieraAmount > 0) {
    lineItems.push({
      label: 'Armado de vidriera (Art. 23)',
      amount: vidrieraAmount,
      kind: 'remunerative',
    });
  }
  if (customRemunerativeExtra > 0) {
    lineItems.push({
      label: 'Adicional remunerativo manual',
      amount: customRemunerativeExtra,
      kind: 'remunerative',
    });
  }
  if (nonRemunerativeScale > 0) {
    lineItems.push({
      label: 'Suma no remunerativa de convenio',
      amount: nonRemunerativeScale,
      kind: 'non_remunerative',
    });
  }
  if (customNonRemunerativeExtra > 0) {
    lineItems.push({
      label: 'Suma no remunerativa adicional',
      amount: customNonRemunerativeExtra,
      kind: 'non_remunerative',
    });
  }
  lineItems.push(
    { label: 'Retención Jubilación (11%)', amount: -jubilacion11, kind: 'deduction' },
    { label: 'Retención PAMI Ley 19.032 (3%)', amount: -pami3, kind: 'deduction' },
    { label: 'Retención Obra Social (3%)', amount: -obraSocial3, kind: 'deduction' }
  );
  if (unionOrFaecys > 0) {
    lineItems.push({
      label: `Aporte convencional/sindical (${unionPct}%)`,
      amount: -unionOrFaecys,
      kind: 'deduction',
      note: cct.employeeUnionDeductionNote,
    });
  }
  lineItems.push(
    {
      label: `Contribuciones SUSS (${sussRatePct}% ${isPyme ? 'PyME' : 'General'})`,
      amount: sussAmount,
      kind: 'employer_cost',
    },
    {
      label: 'Contribución Obra Social empleador (6%)',
      amount: obraSocial6Amount,
      kind: 'employer_cost',
    },
    {
      label: `ART estimativa (${artRatePct}%) + Seguro Vida Oblig.`,
      amount: roundMoney(artAmount + lifeInsuranceFixed),
      kind: 'employer_cost',
    }
  );
  if (input.includeSacProvisionInfo) {
    lineItems.push({
      label: 'Provisión mensual orientativa de Aguinaldo (SAC + cargas)',
      amount: monthlySacProvisionRef,
      kind: 'info',
      note: 'Reserva sugerida para presupuesto mensual (no es pago directo del mes).',
    });
  }

  return {
    ok: true,
    cct,
    category,
    minimumAllowedBasic,
    proportionalRatio: ratio,
    basicProportional,
    seniorityAmount,
    presentismoAmount,
    falloDeCajaAmount,
    vidrieraAmount,
    customRemunerativeExtra,
    remunerativeSubtotal,
    nonRemunerativeScale,
    customNonRemunerativeExtra,
    nonRemunerativeSubtotal,
    grossTotal,
    deductions: {
      jubilacion11,
      pami3,
      obraSocial3,
      unionOrFaecys,
      totalDeductions,
    },
    estimatedNetSalary,
    employerContributions: {
      sussRatePct,
      sussAmount,
      obraSocial6Amount,
      artRatePct,
      artAmount,
      lifeInsuranceFixed,
      totalEmployerContributions,
      monthlySacProvisionRef,
    },
    estimatedEmployerTotalCost,
    hourlyGrossEstimate,
    lineItems,
    audit: {
      sourceUsed: `${scale.agreementName} (${scale.resolutionOrHomologationNote})`,
      cctAndCategory: `${cct.number} · ${category.name}`,
      updatedAtIso: scale.lastUpdatedIso,
      validPeriod: `${scale.effectiveFrom} al ${scale.effectiveTo}`,
      queriedAtIso: refIso,
      appliedFormula:
        'Bruto = (Básico × coef. jornada) + Antigüedad + Presentismo + Adicionales + Sumas NR | Neto = Bruto - Retenciones | Costo Empleador = Bruto + Contribuciones Patronales',
      includedConcepts: lineItems.map((l) => l.label),
      excludedConcepts: [
        'Horas extras variables',
        'Comisiones / premios no declarados',
        'SAC (se muestra solo como provisión opcional separada)',
      ],
      warnings,
      isOutdatedOrPending: isExpired,
      disclaimer: LABOR_DISCLAIMER_TEXT,
    },
  };
}

// ============================================================
// Role / Jornada Comparison Calculator
// ============================================================

export interface RoleComparisonOutput {
  optionA: GuidedSalaryResult;
  optionB: GuidedSalaryResult;
  grossDiff: number;
  netDiff: number;
  employerCostDiff: number;
  summaryNote: string;
}

export function compareRolesOrCategories(params: {
  optionA: GuidedSalaryInput;
  optionB: GuidedSalaryInput;
}): { ok: true; value: RoleComparisonOutput } | { ok: false; error: string } {
  const resA = calculateGuidedSalaryEstimate(params.optionA);
  if (!resA.ok) return { ok: false, error: `Opción A: ${resA.error}` };
  const resB = calculateGuidedSalaryEstimate(params.optionB);
  if (!resB.ok) return { ok: false, error: `Opción B: ${resB.error}` };

  const grossDiff = roundMoney(resB.grossTotal - resA.grossTotal);
  const netDiff = roundMoney(resB.estimatedNetSalary - resA.estimatedNetSalary);
  const employerCostDiff = roundMoney(
    resB.estimatedEmployerTotalCost - resA.estimatedEmployerTotalCost
  );

  const summaryNote =
    employerCostDiff === 0
      ? 'Ambas opciones tienen idéntico costo laboral total estimado.'
      : employerCostDiff < 0
        ? `La Opción B reduce el costo laboral total en $${Math.abs(employerCostDiff).toLocaleString('es-AR')}/mes respecto de la Opción A.`
        : `La Opción B incrementa el costo laboral total en $${employerCostDiff.toLocaleString('es-AR')}/mes respecto de la Opción A.`;

  return {
    ok: true,
    value: {
      optionA: resA,
      optionB: resB,
      grossDiff,
      netDiff,
      employerCostDiff,
      summaryNote,
    },
  };
}

// ============================================================
// Overtime & Workday Calculator (LCT + Ley 27.802 Banco de Horas)
// ============================================================

export interface OvertimeEstimateInput {
  monthlyComputableRemunerative: number;
  hourlyDivisor?: number; // default 200 (or proportional)
  ordinaryHours?: number;
  overtime50Hours: number; // Mon-Fri & Sat until 13:00
  overtime100Hours: number; // Sat after 13:00, Sun, Feriados
  nightHours?: number; // 21:00 to 06:00 (LCT Art. 200: 7h = 8h equivalence -> +8 min/hr)
  useBancoDeHorasLey27802?: boolean;
  cctId?: string;
  referenceDateIso?: string;
}

export interface OvertimeEstimateResult {
  hourlyRate: number;
  ordinaryReferencePay: number;
  overtime50Pay: number;
  overtime100Pay: number;
  nightSurchargePay: number;
  totalExtraMonetaryPay: number;
  bancoDeHorasCompensatoryHours: number;
  bancoDeHorasActive: boolean;
  lineItems: StaffLaborEstimationLineItem[];
  audit: LaborCalculationAuditMeta;
}

export function calculateOvertimeEstimate(input: OvertimeEstimateInput): OvertimeEstimateResult {
  const refIso = input.referenceDateIso || getTodayIsoDate();
  const divisor = Math.max(1, Number(input.hourlyDivisor ?? 200));
  const monthlyRem = Math.max(0, Number(input.monthlyComputableRemunerative || 0));
  const hourlyRate = roundMoney(monthlyRem / divisor);

  const hOrd = Math.max(0, Number(input.ordinaryHours || 0));
  const h50 = Math.max(0, Number(input.overtime50Hours || 0));
  const h100 = Math.max(0, Number(input.overtime100Hours || 0));
  const hNight = Math.max(0, Number(input.nightHours || 0));

  const ordinaryReferencePay = roundMoney(hOrd * hourlyRate);
  // LCT Art. 200: 1 night hour = 1h 8m => surcharge of 8/52 (~15.3846%) over day hourly rate
  const nightSurchargePay = roundMoney(hNight * hourlyRate * (8 / 52));

  const bancoActive = Boolean(input.useBancoDeHorasLey27802);
  const raw50Pay = roundMoney(h50 * hourlyRate * 1.5);
  const raw100Pay = roundMoney(h100 * hourlyRate * 2.0);

  const overtime50Pay = bancoActive ? 0 : raw50Pay;
  const overtime100Pay = bancoActive ? 0 : raw100Pay;
  const totalExtraMonetaryPay = roundMoney(
    overtime50Pay + overtime100Pay + nightSurchargePay
  );
  // Under compensatory time bank (if agreed by CCT under Ley 27.802), track hours to compensate
  const bancoDeHorasCompensatoryHours = bancoActive ? roundMoney(h50 + h100) : 0;

  const warnings: string[] = [];
  if (bancoActive) {
    warnings.push(
      `Ley 27.802 (Banco de horas / Franco compensatorio): se estimaron ${bancoDeHorasCompensatoryHours} h a compensar con descanso. Requiere acuerdo explícito habilitado por el CCT o convenio de empresa y respeto estricto de descansos mínimos entre jornadas (12h) y semanal (35h). Referencia monetaria LCT sin banco: $${roundMoney(raw50Pay + raw100Pay).toLocaleString('es-AR')}.`
    );
  }
  if (hNight > 0) {
    warnings.push(
      'Jornada nocturna (21:00 a 06:00): LCT Art. 200 fija 7 horas máximas o recargo de 8 minutos por cada hora nocturna trabajada.'
    );
  }
  const totalOvertimeHours = roundMoney(h50 + h100);
  if (totalOvertimeHours > 30) {
    warnings.push(
      `Tope legal de horas suplementarias (Dto. 484/2000 y LCT Art. 201): 30 horas extras mensuales y 200 horas anuales sin autorización administrativa previa (ingresaste ${totalOvertimeHours} h en el mes).`
    );
  }

  const lineItems: StaffLaborEstimationLineItem[] = [
    {
      label: `Valor hora normal (${monthlyRem.toLocaleString('es-AR')} / ${divisor}h)`,
      amount: hourlyRate,
      kind: 'info',
    },
    ...(hOrd > 0
      ? [
          {
            label: `Horas ordinarias informadas (${hOrd}h)`,
            amount: ordinaryReferencePay,
            kind: 'remunerative' as const,
          },
        ]
      : []),
    {
      label: bancoActive
        ? `Horas al 50% en banco compensatorio (${h50}h — ref. monetaria $${raw50Pay.toLocaleString('es-AR')})`
        : `Horas extras al 50% (${h50}h × 1,5)`,
      amount: overtime50Pay,
      kind: bancoActive ? 'info' : 'remunerative',
    },
    {
      label: bancoActive
        ? `Horas al 100% en banco compensatorio (${h100}h — ref. monetaria $${raw100Pay.toLocaleString('es-AR')})`
        : `Horas extras al 100% (${h100}h × 2,0 — sábados post 13h, dom. o feriados)`,
      amount: overtime100Pay,
      kind: bancoActive ? 'info' : 'remunerative',
    },
  ];
  if (nightSurchargePay > 0) {
    lineItems.push({
      label: `Recargo por nocturnidad (${hNight}h × 8/52 min)`,
      amount: nightSurchargePay,
      kind: 'remunerative',
    });
  }

  return {
    hourlyRate,
    ordinaryReferencePay,
    overtime50Pay,
    overtime100Pay,
    nightSurchargePay,
    totalExtraMonetaryPay,
    bancoDeHorasCompensatoryHours,
    bancoDeHorasActive: bancoActive,
    lineItems,
    audit: {
      sourceUsed: 'LCT 20.744 (Arts. 197, 200, 201) y Ley 27.802 (Art. 198 / banco de horas)',
      cctAndCategory: input.cctId ? `${input.cctId} (Divisor ${divisor}h)` : `Régimen LCT (Divisor ${divisor}h)`,
      updatedAtIso: '2026-12-01',
      validPeriod: 'Legislación nacional vigente',
      queriedAtIso: refIso,
      appliedFormula: bancoActive
        ? 'Banco de horas Ley 27.802: horas acumuladas a compensar + recargo nocturno 8/52'
        : 'Hora = Remuneración / Divisor | HE 50% = h×1,5 | HE 100% = h×2,0 | Nocturnidad = h×(8/52)',
      includedConcepts: lineItems.map((l) => l.label),
      excludedConcepts: ['Aportes y contribuciones sobre el extra (se calculan sobre el bruto final)'],
      warnings,
      isOutdatedOrPending: false,
      disclaimer: LABOR_DISCLAIMER_TEXT,
    },
  };
}

// ============================================================
// Aguinaldo (SAC) Calculator — Ley 27.073
// ============================================================

export interface SacEstimateInput {
  year: number;
  semester: 1 | 2;
  hireDateIso: string;
  exitDateIso?: string;
  highestMonthlyRemunerative: number;
  nonRemunerativeInBestMonth?: number;
  includeNonRemunerativeByAgreement?: boolean;
  referenceDateIso?: string;
}

export interface SacEstimateResult {
  semesterLabel: string;
  estimatedPaymentDateLabel: string;
  semesterStartIso: string;
  semesterEndIso: string;
  totalDaysInSemester: number;
  daysWorkedInSemester: number;
  isProportional: boolean;
  computableBestSalary: number;
  sacGrossAmount: number;
  estimatedSacNetAmount: number; // approx -17% to -19.5%
  lineItems: StaffLaborEstimationLineItem[];
  audit: LaborCalculationAuditMeta;
}

export function calculateSacEstimate(input: SacEstimateInput): SacEstimateResult {
  const refIso = input.referenceDateIso || getTodayIsoDate();
  const semesterStartIso = input.semester === 1 ? `${input.year}-01-01` : `${input.year}-07-01`;
  const semesterEndIso = input.semester === 1 ? `${input.year}-06-30` : `${input.year}-12-31`;
  const estimatedPaymentDateLabel =
    input.semester === 1 ? `30/06/${input.year}` : `18/12/${input.year}`;

  const totalDaysInSemester = diffDaysInclusive(semesterStartIso, semesterEndIso);
  const effectiveStart =
    input.hireDateIso > semesterStartIso ? input.hireDateIso : semesterStartIso;
  const effectiveEnd =
    input.exitDateIso && input.exitDateIso < semesterEndIso
      ? input.exitDateIso
      : semesterEndIso;

  const daysWorkedInSemester =
    effectiveEnd < effectiveStart ? 0 : diffDaysInclusive(effectiveStart, effectiveEnd);
  const isProportional = daysWorkedInSemester < totalDaysInSemester;

  const nr = Math.max(0, Number(input.nonRemunerativeInBestMonth ?? 0));
  const computableBestSalary = roundMoney(
    Math.max(0, Number(input.highestMonthlyRemunerative || 0)) +
      (input.includeNonRemunerativeByAgreement ? nr : 0)
  );

  const sacGrossAmount =
    totalDaysInSemester > 0
      ? roundMoney((computableBestSalary / 2) * (daysWorkedInSemester / totalDaysInSemester))
      : 0;
  // Standard statutory deductions on SAC (17% min without union, ~19% with union)
  const estimatedSacNetAmount = roundMoney(sacGrossAmount * 0.83);

  const warnings: string[] = [];
  if (isProportional) {
    warnings.push(
      `SAC proporcional: se computan ${daysWorkedInSemester} días sobre ${totalDaysInSemester} días del semestre.`
    );
  }
  if (nr > 0 && !input.includeNonRemunerativeByAgreement) {
    warnings.push(
      `Se excluyeron $${nr.toLocaleString('es-AR')} no remunerativos de la base del SAC porque no computan salvo que el acuerdo paritario lo disponga expresamente.`
    );
  }
  warnings.push(
    'Recordatorio: la base del SAC es la mayor remuneración mensual devengada en el semestre (incluye básico, adicionales, horas extras y comisiones habituales, no solo el básico).'
  );

  const lineItems: StaffLaborEstimationLineItem[] = [
    {
      label: 'Mejor remuneración mensual devengada del semestre (base SAC)',
      amount: computableBestSalary,
      kind: 'info',
    },
    {
      label: isProportional
        ? `SAC bruto proporcional (${daysWorkedInSemester}/${totalDaysInSemester} días)`
        : 'SAC bruto completo (50% mejor remuneración)',
      amount: sacGrossAmount,
      kind: 'remunerative',
    },
    {
      label: 'SAC neto estimado (descontando aportes legales ~17% ref.)',
      amount: estimatedSacNetAmount,
      kind: 'info',
    },
  ];

  return {
    semesterLabel: `${input.semester === 1 ? '1° Semestre' : '2° Semestre'} ${input.year}`,
    estimatedPaymentDateLabel,
    semesterStartIso,
    semesterEndIso,
    totalDaysInSemester,
    daysWorkedInSemester,
    isProportional,
    computableBestSalary,
    sacGrossAmount,
    estimatedSacNetAmount,
    lineItems,
    audit: {
      sourceUsed: 'LCT Arts. 121–123 y Ley 27.073 (fechas 30/06 y 18/12)',
      cctAndCategory: 'Régimen general SAC Argentina',
      updatedAtIso: '2026-12-01',
      validPeriod: `${semesterStartIso} al ${semesterEndIso}`,
      queriedAtIso: refIso,
      appliedFormula: `SAC = (MejorRemuneración / 2) × (${daysWorkedInSemester} / ${totalDaysInSemester})`,
      includedConcepts: ['Mayor remuneración mensual remunerativa devengada en el semestre'],
      excludedConcepts: input.includeNonRemunerativeByAgreement
        ? []
        : ['Sumas no remunerativas (salvo cláusula paritaria expresa)'],
      warnings,
      isOutdatedOrPending: false,
      disclaimer: LABOR_DISCLAIMER_TEXT,
    },
  };
}

// ============================================================
// Vacaciones y Proporcionales — LCT Arts. 150–156 & Ley 27.802
// ============================================================

export interface VacationEstimateInput {
  hireDateIso: string;
  referenceYear: number;
  monthlyComputableRemunerative: number;
  isTerminationProportional?: boolean;
  terminationDateIso?: string;
  referenceDateIso?: string;
}

export interface VacationEstimateResult {
  seniorityYearsAtDec31: number;
  annualEntitlementDays: number;
  daysEntitled: number;
  isLessThanSixMonthsRule: boolean;
  dailyVacationValueDiv25: number;
  dailyRegularValueDiv30: number;
  vacationGrossPay: number;
  vacationPlusDifferential: number;
  sacOnUnusedVacation: number;
  totalWithSacIfTermination: number;
  lineItems: StaffLaborEstimationLineItem[];
  audit: LaborCalculationAuditMeta;
}

export function getAnnualVacationDaysBySeniority(seniorityYearsAtDec31: number): number {
  if (seniorityYearsAtDec31 <= 5) return 14;
  if (seniorityYearsAtDec31 <= 10) return 21;
  if (seniorityYearsAtDec31 <= 20) return 28;
  return 35;
}

export function calculateVacationEstimate(input: VacationEstimateInput): VacationEstimateResult {
  const refIso = input.referenceDateIso || getTodayIsoDate();
  const monthlyRem = Math.max(0, Number(input.monthlyComputableRemunerative || 0));
  const yearStartIso = `${input.referenceYear}-01-01`;
  const yearEndIso = input.isTerminationProportional && input.terminationDateIso
    ? input.terminationDateIso
    : `${input.referenceYear}-12-31`;

  const seniorityAtDec31 = computeSeniorityBreakdown(input.hireDateIso, `${input.referenceYear}-12-31`);
  const effectiveStartInYear =
    input.hireDateIso > yearStartIso ? input.hireDateIso : yearStartIso;
  const workedDaysInYear =
    yearEndIso < effectiveStartInYear
      ? 0
      : diffDaysInclusive(effectiveStartInYear, yearEndIso);

  const daysToYearEndFromHire = diffDaysInclusive(input.hireDateIso, `${input.referenceYear}-12-31`);
  const isLessThanSixMonthsRule = !input.isTerminationProportional && daysToYearEndFromHire > 0 && daysToYearEndFromHire < 183;

  const annualEntitlementDays = getAnnualVacationDaysBySeniority(seniorityAtDec31.completedYears);

  let daysEntitled = annualEntitlementDays;
  if (input.isTerminationProportional) {
    daysEntitled = roundMoney((workedDaysInYear / 365) * annualEntitlementDays);
  } else if (isLessThanSixMonthsRule) {
    // LCT Art. 151/153: 1 day of rest per 20 days effectively worked (approx 5/7 calendar days)
    const approxBusinessDays = Math.round((workedDaysInYear * 5) / 7);
    daysEntitled = Math.max(0, Math.floor(approxBusinessDays / 20));
  }

  const dailyVacationValueDiv25 = roundMoney(monthlyRem / 25);
  const dailyRegularValueDiv30 = roundMoney(monthlyRem / 30);
  const vacationGrossPay = roundMoney(dailyVacationValueDiv25 * daysEntitled);
  const vacationPlusDifferential = roundMoney(
    (dailyVacationValueDiv25 - dailyRegularValueDiv30) * daysEntitled
  );
  const sacOnUnusedVacation = input.isTerminationProportional
    ? roundMoney(vacationGrossPay / 12)
    : 0;
  const totalWithSacIfTermination = roundMoney(vacationGrossPay + sacOnUnusedVacation);

  const warnings: string[] = [
    'Ley 27.802 (Modernización Laboral): las partes pueden acordar fraccionar las vacaciones en tramos mínimos (conservando descanso mínimo continuo) con notificación previa.',
  ];
  if (input.isTerminationProportional) {
    warnings.push(
      'Vacaciones no gozadas por extinción (Art. 156 LCT): tienen carácter indemnizatorio proporcional a los días trabajados del año, más su SAC proporcional (1/12).'
    );
  } else if (isLessThanSixMonthsRule) {
    warnings.push(
      'Ingreso reciente (< 6 meses al 31/12): LCT Art. 153 asigna 1 día de licencia por cada 20 días efectivamente trabajados en el año.'
    );
  }

  const lineItems: StaffLaborEstimationLineItem[] = [
    {
      label: `Días de licencia estimados (${daysEntitled} día/s corridos)`,
      amount: daysEntitled,
      kind: 'info',
      note: input.isTerminationProportional
        ? `Proporcional: ${workedDaysInYear}/365 días sobre escala de ${annualEntitlementDays} días`
        : `Escala LCT Art. 150 (${seniorityAtDec31.completedYears} años al 31/12/${input.referenceYear})`,
    },
    {
      label: `Importe licencia (${daysEntitled} × remuneración / 25)`,
      amount: vacationGrossPay,
      kind: input.isTerminationProportional ? 'indemnity' : 'remunerative',
    },
    {
      label: 'Plus vacacional diferencial (base /25 vs /30)',
      amount: vacationPlusDifferential,
      kind: 'info',
    },
  ];

  if (sacOnUnusedVacation > 0) {
    lineItems.push({
      label: 'SAC sobre vacaciones no gozadas (1/12)',
      amount: sacOnUnusedVacation,
      kind: 'indemnity',
    });
  }

  return {
    seniorityYearsAtDec31: seniorityAtDec31.completedYears,
    annualEntitlementDays,
    daysEntitled,
    isLessThanSixMonthsRule,
    dailyVacationValueDiv25,
    dailyRegularValueDiv30,
    vacationGrossPay,
    vacationPlusDifferential,
    sacOnUnusedVacation,
    totalWithSacIfTermination,
    lineItems,
    audit: {
      sourceUsed: 'LCT Arts. 150–156 y Ley 27.802 (fraccionamiento acordado)',
      cctAndCategory: `Escala antigüedad al 31/12/${input.referenceYear}`,
      updatedAtIso: '2026-12-01',
      validPeriod: `Año ${input.referenceYear}`,
      queriedAtIso: refIso,
      appliedFormula: input.isTerminationProportional
        ? 'Días = (DíasTrabajadosAño / 365) × EscalaAnual | Importe = Días × (Rem/25) + SAC (1/12)'
        : 'Importe = DíasEscala × (Rem / 25) | Plus = Días × (Rem/25 - Rem/30)',
      includedConcepts: ['Remuneración mensual computable / 25', 'SAC s/ vac. no gozadas si hay egreso'],
      excludedConcepts: ['Aportes personales (no aplican si es indemnización por egreso Art. 156)'],
      warnings,
      isOutdatedOrPending: false,
      disclaimer: LABOR_DISCLAIMER_TEXT,
    },
  };
}

// ============================================================
// Liquidación Final & Indemnización (LCT + Ley 27.802)
// ============================================================

export interface FinalSettlementInput {
  reason: LaborSeparationReason;
  hireDateIso: string;
  exitDateIso: string;
  monthlyComputableMrmnhd: number; // MRMNHD habitual (sin SAC/vac/bonos extraord.)
  bestSemesterRemuneration?: number; // for SAC prop
  cctId: string;
  categoryId?: string;
  preavisoWasGiven?: boolean;
  cctTopCapAmount?: number; // optional Art. 245 CCT cap (3x promedio CCT)
  useFondoCeseLaboralLey27802?: boolean;
  fondoCeseAccumulatedAmount?: number;
  pendingAdditionalAmount?: number;
  referenceDateIso?: string;
}

export interface FinalSettlementResult {
  ok: true;
  reason: LaborSeparationReason;
  seniority: ReturnType<typeof computeSeniorityBreakdown>;
  daysWorkedInExitMonth: number;
  daysInExitMonth: number;
  workedDaysPay: number;
  sacProportional: number;
  unusedVacationDays: number;
  unusedVacationPay: number;
  sacOnUnusedVacation: number;
  preavisoMonthsOrFraction: number;
  preavisoAmount: number;
  sacOnPreaviso: number;
  integracionMesAmount: number;
  sacOnIntegracion: number;
  indemnityBaseApplied: number;
  vizzotiFloorApplied: boolean;
  indemnizacionAntiguedad: number;
  fondoCeseLaboralAmount: number;
  pendingAdditionalAmount: number;
  totalEstimatedSettlement: number;
  requiresDisclaimerConfirmation: true;
  lineItems: StaffLaborEstimationLineItem[];
  audit: LaborCalculationAuditMeta;
}

export function calculateFinalSettlementAndSeverance(
  input: FinalSettlementInput
): FinalSettlementResult | { ok: false; error: string } {
  const refIso = input.referenceDateIso || getTodayIsoDate();
  const exitParts = parseIsoDateParts(input.exitDateIso);
  const hireParts = parseIsoDateParts(input.hireDateIso);
  if (!exitParts || !hireParts) {
    return { ok: false, error: 'Ingresá fechas válidas de ingreso y egreso (AAAA-MM-DD).' };
  }
  const seniority = computeSeniorityBreakdown(input.hireDateIso, input.exitDateIso);
  if (!seniority.valid) {
    return { ok: false, error: 'La fecha de egreso no puede ser anterior a la fecha de ingreso.' };
  }

  const mrmnhd = Math.max(0, Number(input.monthlyComputableMrmnhd || 0));
  if (mrmnhd <= 0) {
    return {
      ok: false,
      error: 'Ingresá una remuneración mensual computable mayor a cero para realizar la estimación.',
    };
  }

  const cct = getCctById(input.cctId);
  const daysInExitMonth = new Date(exitParts.y, exitParts.m, 0).getDate();
  const monthStartIso = `${exitParts.y}-${String(exitParts.m).padStart(2, '0')}-01`;
  const effectiveMonthStart =
    input.hireDateIso > monthStartIso ? input.hireDateIso : monthStartIso;
  const daysWorkedInExitMonth = diffDaysInclusive(effectiveMonthStart, input.exitDateIso);

  const workedDaysPay = roundMoney((mrmnhd / daysInExitMonth) * daysWorkedInExitMonth);

  // Proportional SAC in the exit semester
  const exitSemester: 1 | 2 = exitParts.m <= 6 ? 1 : 2;
  const sacEst = calculateSacEstimate({
    year: exitParts.y,
    semester: exitSemester,
    hireDateIso: input.hireDateIso,
    exitDateIso: input.exitDateIso,
    highestMonthlyRemunerative: Math.max(mrmnhd, Number(input.bestSemesterRemuneration || mrmnhd)),
    referenceDateIso: refIso,
  });
  const sacProportional = sacEst.sacGrossAmount;

  // Unused proportional vacation in exit year + SAC s/ vac
  const vacEst = calculateVacationEstimate({
    hireDateIso: input.hireDateIso,
    referenceYear: exitParts.y,
    monthlyComputableRemunerative: mrmnhd,
    isTerminationProportional: true,
    terminationDateIso: input.exitDateIso,
    referenceDateIso: refIso,
  });
  const unusedVacationDays = vacEst.daysEntitled;
  const unusedVacationPay = vacEst.vacationGrossPay;
  const sacOnUnusedVacation = vacEst.sacOnUnusedVacation;

  // Preaviso & Integración & Indemnización Art. 245 (ONLY when reason applies!)
  let preavisoMonthsOrFraction = 0;
  let preavisoAmount = 0;
  let sacOnPreaviso = 0;
  let integracionMesAmount = 0;
  let sacOnIntegracion = 0;
  let indemnityBaseApplied = mrmnhd;
  let vizzotiFloorApplied = false;
  let indemnizacionAntiguedad = 0;
  let fondoCeseLaboralAmount = 0;

  const warnings: string[] = [];

  if (input.reason === 'despido_sin_causa') {
    if (!input.preavisoWasGiven) {
      // LCT Art. 231: 15 days trial, 1 month <= 5y, 2 months > 5y
      preavisoMonthsOrFraction =
        seniority.totalDays <= 90 ? 0.5 : seniority.completedYears >= 5 ? 2 : 1;
      preavisoAmount = roundMoney(mrmnhd * preavisoMonthsOrFraction);
      sacOnPreaviso = roundMoney(preavisoAmount / 12);

      // Integración mes de despido (Art. 233 LCT): remaining days of month when > 90 days trial
      const remainingDays = Math.max(0, daysInExitMonth - exitParts.d);
      if (remainingDays > 0 && seniority.totalDays > 90) {
        integracionMesAmount = roundMoney((mrmnhd / daysInExitMonth) * remainingDays);
        sacOnIntegracion = roundMoney(integracionMesAmount / 12);
      }
    }

    if (input.useFondoCeseLaboralLey27802) {
      fondoCeseLaboralAmount = roundMoney(
        Math.max(0, Number(input.fondoCeseAccumulatedAmount ?? 0))
      );
      warnings.push(
        'Régimen alternativo Ley 27.802 (Fondo de Cese Laboral): sustituye la indemnización del Art. 245 únicamente si fue adoptado válidamente por el CCT aplicable.'
      );
    } else {
      // Art. 245 + Ley 27.802 cap + Vizzoti 67% floor
      if (input.cctTopCapAmount && input.cctTopCapAmount > 0 && mrmnhd > input.cctTopCapAmount) {
        const floor67 = roundMoney(mrmnhd * 0.67);
        if (input.cctTopCapAmount < floor67) {
          indemnityBaseApplied = floor67;
          vizzotiFloorApplied = true;
          warnings.push(
            `Tope Art. 245 CCT ($${input.cctTopCapAmount.toLocaleString('es-AR')}) inferior al 67% de la MRMNHD: se aplica piso Vizzoti / Ley 27.802 ($${floor67.toLocaleString('es-AR')}).`
          );
        } else {
          indemnityBaseApplied = roundMoney(input.cctTopCapAmount);
        }
      }
      const yearsMulti = Math.max(
        seniority.totalDays >= 90 ? 1 : 0,
        seniority.art245ComputableYears
      );
      indemnizacionAntiguedad = roundMoney(indemnityBaseApplied * yearsMulti);
    }
  } else if (input.reason === 'periodo_prueba') {
    if (!input.preavisoWasGiven) {
      preavisoMonthsOrFraction = 0.5; // 15 days Art. 231
      preavisoAmount = roundMoney(mrmnhd * 0.5);
      sacOnPreaviso = roundMoney(preavisoAmount / 12);
    }
    warnings.push(
      'Período de prueba (Art. 92 bis LCT / Ley Bases y 27.802): no genera indemnización por antigüedad Art. 245 ni integración del mes, pero requiere preaviso de 15 días o su sustitutiva (verificar plazo aplicable según fecha de ingreso).'
    );
  } else if (input.reason === 'despido_con_causa') {
    warnings.push(
      'Despido con justa causa: la procedencia o no de indemnizaciones depende de la prueba fehaciente de la injuria invocada y notificación escrita (Art. 242/243 LCT). Si la causa fuera impugnada judicialmente, podrían reclamarse rubros indemnizatorios.'
    );
  } else if (input.reason === 'mutuo_acuerdo') {
    warnings.push(
      'Mutuo acuerdo (Art. 241 LCT): requiere escritura pública o celebración ante autoridad administrativa/judicial; las partes pueden pactar gratificaciones adicionales por egreso.'
    );
  } else if (input.reason === 'renuncia') {
    warnings.push(
      'Renuncia (Art. 240 LCT): exige telegrama colacionado gratuito del trabajador; no corresponde indemnización Art. 245 ni preaviso a cargo del empleador.'
    );
  } else {
    warnings.push(
      'Situación especial o finalización de contrato: validar modalidad contractual exacta y eventual indemnización reducida (Art. 247 / 250 LCT) con asesor laboral.'
    );
  }

  warnings.push(
    'Ley 27.802: la base MRMNHD excluye SAC, vacaciones y bonos extraordinarios/accidentales. Esta estimación no afirma ni niega derechos en casos concretos.'
  );

  const pendingAdditionalAmount = Math.max(0, roundMoney(input.pendingAdditionalAmount ?? 0));
  const totalEstimatedSettlement = roundMoney(
    workedDaysPay +
      sacProportional +
      unusedVacationPay +
      sacOnUnusedVacation +
      preavisoAmount +
      sacOnPreaviso +
      integracionMesAmount +
      sacOnIntegracion +
      indemnizacionAntiguedad +
      fondoCeseLaboralAmount +
      pendingAdditionalAmount
  );

  const lineItems: StaffLaborEstimationLineItem[] = [
    {
      label: `Días trabajados del mes de egreso (${daysWorkedInExitMonth}/${daysInExitMonth} días)`,
      amount: workedDaysPay,
      kind: 'remunerative',
    },
    {
      label: `SAC proporcional (${sacEst.daysWorkedInSemester}/${sacEst.totalDaysInSemester} días)`,
      amount: sacProportional,
      kind: 'remunerative',
    },
    {
      label: `Vacaciones no gozadas (${unusedVacationDays} días)`,
      amount: unusedVacationPay,
      kind: 'indemnity',
    },
    {
      label: 'SAC s/ vacaciones no gozadas (1/12)',
      amount: sacOnUnusedVacation,
      kind: 'indemnity',
    },
  ];

  if (preavisoAmount > 0) {
    lineItems.push({
      label: `Indemnización sustitutiva de preaviso (${preavisoMonthsOrFraction === 0.5 ? '15 días' : `${preavisoMonthsOrFraction} mes/es`})`,
      amount: preavisoAmount,
      kind: 'indemnity',
    });
    lineItems.push({
      label: 'SAC s/ preaviso (1/12)',
      amount: sacOnPreaviso,
      kind: 'indemnity',
    });
  }
  if (integracionMesAmount > 0) {
    lineItems.push({
      label: 'Integración mes de despido (Art. 233 LCT)',
      amount: integracionMesAmount,
      kind: 'indemnity',
    });
    lineItems.push({
      label: 'SAC s/ integración (1/12)',
      amount: sacOnIntegracion,
      kind: 'indemnity',
    });
  }
  if (indemnizacionAntiguedad > 0) {
    lineItems.push({
      label: `Indemnización por antigüedad Art. 245 (${Math.max(seniority.totalDays >= 90 ? 1 : 0, seniority.art245ComputableYears)} período/s × $${indemnityBaseApplied.toLocaleString('es-AR')})`,
      amount: indemnizacionAntiguedad,
      kind: 'indemnity',
    });
  }
  if (fondoCeseLaboralAmount > 0) {
    lineItems.push({
      label: 'Fondo de Cese Laboral acumulado (Ley 27.802)',
      amount: fondoCeseLaboralAmount,
      kind: 'indemnity',
    });
  }
  if (pendingAdditionalAmount > 0) {
    lineItems.push({
      label: 'Otros conceptos pendientes ingresados',
      amount: pendingAdditionalAmount,
      kind: 'remunerative',
    });
  }

  return {
    ok: true,
    reason: input.reason,
    seniority,
    daysWorkedInExitMonth,
    daysInExitMonth,
    workedDaysPay,
    sacProportional,
    unusedVacationDays,
    unusedVacationPay,
    sacOnUnusedVacation,
    preavisoMonthsOrFraction,
    preavisoAmount,
    sacOnPreaviso,
    integracionMesAmount,
    sacOnIntegracion,
    indemnityBaseApplied,
    vizzotiFloorApplied,
    indemnizacionAntiguedad,
    fondoCeseLaboralAmount,
    pendingAdditionalAmount,
    totalEstimatedSettlement,
    requiresDisclaimerConfirmation: true,
    lineItems,
    audit: {
      sourceUsed: `LCT 20.744 (Arts. 156, 231–233, 240–245) + Ley 27.802 (${cct ? cct.number : 'Régimen General'})`,
      cctAndCategory: cct ? `${cct.number} · Antigüedad ${seniority.completedYears}a ${seniority.remainingMonths}m` : 'Régimen general',
      updatedAtIso: '2026-12-01',
      validPeriod: `Ingreso ${input.hireDateIso} → Egreso ${input.exitDateIso}`,
      queriedAtIso: refIso,
      appliedFormula:
        'Haberes devengados + SAC prop. + Vacaciones no gozadas + Preaviso/Integración/Art.245 (solo si la causal los prevé)',
      includedConcepts: lineItems.map((l) => l.label),
      excludedConcepts: ['Aportes personales s/ haberes remunerativos', 'Multas o litigios eventuales'],
      warnings,
      isOutdatedOrPending: false,
      disclaimer: LABOR_DISCLAIMER_TEXT,
    },
  };
}

// ============================================================
// Cross-Module Helper: Staff Monthly Budget Summary (Reports)
// ============================================================

export interface StaffPayrollBudgetSummary {
  activeEmployeesCount: number;
  employeesWithSalaryCount: number;
  monthlyBaseSum: number;
  estimatedEmployerContributionsSum: number;
  estimatedMonthlySacProvision: number;
  estimatedTotalMonthlyBudget: number;
  disclaimerNote: string;
}

export function computeStaffPayrollBudgetSummary(
  employees: Employee[]
): StaffPayrollBudgetSummary {
  const active = employees.filter((e) => e.status !== 'inactive');
  let withSalary = 0;
  let monthlyBaseSum = 0;

  for (const emp of active) {
    if (typeof emp.agreedBaseRemuneration === 'number' && emp.agreedBaseRemuneration > 0) {
      withSalary += 1;
      const mult =
        emp.agreedPayFrequency === 'biweekly'
          ? 2
          : emp.agreedPayFrequency === 'weekly'
            ? 4.33
            : emp.agreedPayFrequency === 'daily'
              ? 24
              : 1;
      monthlyBaseSum += emp.agreedBaseRemuneration * mult;
    }
  }

  monthlyBaseSum = roundMoney(monthlyBaseSum);
  // Orientative PyME employer contribution (~26%: 18% SUSS PyME + 6% OS + 2% ART)
  const estimatedEmployerContributionsSum = roundMoney(monthlyBaseSum * 0.26);
  const estimatedMonthlySacProvision = roundMoney(monthlyBaseSum / 12);
  const estimatedTotalMonthlyBudget = roundMoney(
    monthlyBaseSum + estimatedEmployerContributionsSum + estimatedMonthlySacProvision
  );

  return {
    activeEmployeesCount: active.length,
    employeesWithSalaryCount: withSalary,
    monthlyBaseSum,
    estimatedEmployerContributionsSum,
    estimatedMonthlySacProvision,
    estimatedTotalMonthlyBudget,
    disclaimerNote:
      'Presupuesto mensual orientativo basado en remuneraciones base cargadas en legajos activos + cargas patronales PyME est. (26%) + provisión SAC (8,33%). No reemplaza liquidación contable.',
  };
}
