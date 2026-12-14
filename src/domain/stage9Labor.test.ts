import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARGENTINE_CCT_CATALOG,
  getCctById,
  LABOR_DISCLAIMER_PARAGRAPHS,
  LABOR_DISCLAIMER_TEXT,
  LABOR_PDF_LEGEND,
  recommendCctByStoreActivity,
  resolveCctScale,
  searchCctCatalog,
  SMVM_MONTHLY_REFERENCE_ARS,
} from './stage9LaborCatalog';
import {
  calculateFinalSettlementAndSeverance,
  calculateGuidedSalaryEstimate,
  calculateOvertimeEstimate,
  calculateSacEstimate,
  calculateVacationEstimate,
  compareRolesOrCategories,
  computeSeniorityBreakdown,
  computeStaffPayrollBudgetSummary,
} from './stage9LaborCalculators';
import {
  answerBusinessCopilotQuestion,
  buildGuidedHiringCopilotResponse,
} from './stage6Copilot';
import { validateEmployeeInput } from './stage9Staff';
import {
  canViewStaffEconomics,
  type Business,
  type Employee,
  type LaborScaleOverride,
} from './types';

function makeBusiness(): Business {
  const now = new Date('2026-12-08T12:00:00Z');
  return {
    id: 'biz-test',
    name: 'Supermercado Norte',
    branchName: 'Casa Central',
    currency: 'ARS',
    timezone: 'America/Argentina/Buenos_Aires',
    lowStockThreshold: 5,
    ownerId: 'owner-1',
    active: true,
    createdAt: now,
    updatedAt: now,
  };
}

function makeEmployees(): Employee[] {
  const now = new Date('2026-12-08T12:00:00Z');
  return [
    {
      id: 'emp-cajero',
      fullName: 'Marcos Díaz',
      jobRole: 'Cajero POS',
      hireDate: '2024-01-10',
      workdayType: 'full_time',
      status: 'active',
      agreedBaseRemuneration: 1296126,
      agreedPayFrequency: 'monthly',
      cctId: 'cct-130-75',
      cctCategoryId: '130-cajero-a',
      weeklyHours: 48,
      createdBy: 'owner-1',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'emp-part',
      fullName: 'Lucía Herrera',
      jobRole: 'Reposición',
      hireDate: '2026-08-01',
      workdayType: 'part_time',
      status: 'active',
      agreedBaseRemuneration: 650000,
      agreedPayFrequency: 'monthly',
      createdBy: 'owner-1',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'emp-baja',
      fullName: 'Ex Empleado',
      jobRole: 'Cadete',
      hireDate: '2022-01-01',
      workdayType: 'full_time',
      status: 'inactive',
      agreedBaseRemuneration: 1000000,
      agreedPayFrequency: 'monthly',
      createdBy: 'owner-1',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

// ============================================================
// 1. Buscador de convenios por actividad y no suposición por puesto
// ============================================================
test('searchCctCatalog and recommendCctByStoreActivity map activity properly without assuming solely by job title', () => {
  const superCcts = searchCctCatalog({ activity: 'supermercado' });
  assert.ok(superCcts.some((c) => c.id === 'cct-130-75'));

  const farmaciaCcts = searchCctCatalog({ activity: 'farmacia' });
  assert.ok(farmaciaCcts.some((c) => c.id === 'cct-659-13'));

  const queryMatch = searchCctCatalog({ query: 'cajero' });
  assert.ok(queryMatch.length >= 2);

  // "cajero" in supermercado -> CCT 130/75; "cajero" in gastronomia -> UTHGRA CCT 389/04
  const recSuper = recommendCctByStoreActivity({ activity: 'supermercado', jobTitleHint: 'cajero' });
  assert.equal(recSuper.primaryCctId, 'cct-130-75');
  assert.equal(recSuper.suggestedCategoryId, '130-cajero-a');

  const recGastro = recommendCctByStoreActivity({ activity: 'gastronomia', jobTitleHint: 'cajero' });
  assert.equal(recGastro.primaryCctId, 'cct-389-04');
  assert.match(recGastro.professionalWarning, /NO tributa automáticamente por Comercio/i);

  const recUncertain = recommendCctByStoreActivity({ activity: 'otra', jobTitleHint: 'cajero' });
  assert.equal(recUncertain.confidence, 'uncertain');
  assert.equal(recUncertain.primaryCctId, 'lct-smvm-base');
});

// ============================================================
// 2. Categorías y escalas vigentes CCT 130/75 (Diciembre 2026)
// ============================================================
test('CCT 130/75 December 2026 scale exposes updated basic, NR fixed sum and additionals', () => {
  const cct130 = getCctById('cct-130-75');
  assert.ok(cct130);
  const { scale, isExpired } = resolveCctScale(cct130, { referenceDateIso: '2026-12-08' });
  assert.equal(scale.id, 'cct-130-2026-12');
  assert.equal(isExpired, false);

  const cajeroA = scale.categories.find((c) => c.id === '130-cajero-a');
  assert.ok(cajeroA);
  assert.ok(cajeroA.basicSalary > 1200000);
  assert.equal(cajeroA.nonRemunerativeFixed, 100000);
  assert.ok(ARGENTINE_CCT_CATALOG.length >= 5);
});

// ============================================================
// 3. Flujo guiado completo cajero en supermercado
// ============================================================
test('Guided salary simulation for supermarket cashier computes basic, seniority, presentismo, NR, deductions, net, and employer cost', () => {
  const res = calculateGuidedSalaryEstimate({
    storeActivity: 'supermercado',
    cctId: 'cct-130-75',
    categoryId: '130-cajero-a',
    workdayMode: 'full_time',
    weeklyHours: 48,
    seniorityYears: 2,
    includePresentismo: true,
    includeFalloDeCaja: true,
    isPymeEmployer: true,
    referenceDateIso: '2026-12-08',
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.proportionalRatio, 1);
  assert.ok(res.seniorityAmount > 0);
  assert.ok(res.presentismoAmount > 0);
  assert.ok(res.falloDeCajaAmount > 0);
  assert.equal(res.nonRemunerativeSubtotal, 100000);
  assert.equal(res.grossTotal, res.remunerativeSubtotal + res.nonRemunerativeSubtotal);
  assert.ok(res.deductions.totalDeductions > 0);
  assert.equal(
    Math.round(res.estimatedNetSalary),
    Math.round(res.grossTotal - res.deductions.totalDeductions)
  );
  assert.ok(res.estimatedEmployerTotalCost > res.grossTotal);
  assert.equal(LABOR_DISCLAIMER_PARAGRAPHS.length, 4);
  assert.equal(res.audit.disclaimer, LABOR_DISCLAIMER_TEXT);
  assert.ok(LABOR_PDF_LEGEND.includes('NO CONSTITUYE RECIBO DE SUELDO'));
});

// ============================================================
// 4 & 5. Jornada completa vs media jornada + alerta Art. 92 ter (>= 2/3)
// ============================================================
test('Part-time calculation proportions salary and warns when weekly hours reach 2/3 threshold (LCT Art. 92 ter)', () => {
  const cmp = compareRolesOrCategories({
    optionA: {
      storeActivity: 'supermercado',
      cctId: 'cct-130-75',
      categoryId: '130-cajero-a',
      workdayMode: 'full_time',
      weeklyHours: 48,
      seniorityYears: 0,
      includePresentismo: true,
      referenceDateIso: '2026-12-08',
    },
    optionB: {
      storeActivity: 'supermercado',
      cctId: 'cct-130-75',
      categoryId: '130-cajero-a',
      workdayMode: 'part_time',
      weeklyHours: 24,
      seniorityYears: 0,
      includePresentismo: true,
      referenceDateIso: '2026-12-08',
    },
  });

  assert.equal(cmp.ok, true);
  if (!cmp.ok) return;

  assert.equal(cmp.value.optionB.proportionalRatio, 0.5);
  assert.ok(cmp.value.employerCostDiff < 0);
  assert.ok(cmp.value.optionB.basicProportional < cmp.value.optionA.basicProportional);

  // 34h/week is >= 32h (2/3 of 48h) -> MUST emit Art. 92 ter full-salary warning
  const twoThirdsRes = calculateGuidedSalaryEstimate({
    storeActivity: 'supermercado',
    cctId: 'cct-130-75',
    categoryId: '130-cajero-a',
    workdayMode: 'part_time',
    weeklyHours: 34,
    seniorityYears: 0,
    includePresentismo: true,
    referenceDateIso: '2026-12-08',
  });
  assert.equal(twoThirdsRes.ok, true);
  if (twoThirdsRes.ok) {
    assert.ok(
      twoThirdsRes.audit.warnings.some((w) => w.includes('92 ter') && w.includes('2/3'))
    );
  }
});

// ============================================================
// 6. Horas extras 50%, 100%, nocturnidad y Banco de Horas Ley 27.802
// ============================================================
test('Overtime calculates 50%, 100%, night surcharge (8/52) and Ley 27.802 Banco de Horas', () => {
  const standard = calculateOvertimeEstimate({
    monthlyComputableRemunerative: 1000000,
    hourlyDivisor: 200,
    overtime50Hours: 10,
    overtime100Hours: 4,
    nightHours: 10,
    useBancoDeHorasLey27802: false,
  });

  assert.equal(standard.hourlyRate, 5000);
  assert.equal(standard.overtime50Pay, 75000); // 10 * 5000 * 1.5
  assert.equal(standard.overtime100Pay, 40000); // 4 * 5000 * 2.0
  assert.ok(standard.nightSurchargePay > 7000); // 10 * 5000 * (8/52) = ~7692.31
  assert.equal(standard.bancoDeHorasActive, false);
  assert.equal(standard.bancoDeHorasCompensatoryHours, 0);

  const banco = calculateOvertimeEstimate({
    monthlyComputableRemunerative: 1000000,
    hourlyDivisor: 200,
    overtime50Hours: 10,
    overtime100Hours: 4,
    nightHours: 0,
    useBancoDeHorasLey27802: true,
  });
  assert.equal(banco.bancoDeHorasActive, true);
  assert.equal(banco.overtime50Pay, 0);
  assert.equal(banco.overtime100Pay, 0);
  assert.equal(banco.bancoDeHorasCompensatoryHours, 14);
  assert.ok(banco.audit.warnings.some((w) => w.includes('27.802')));

  const overCap = calculateOvertimeEstimate({
    monthlyComputableRemunerative: 1000000,
    hourlyDivisor: 200,
    overtime50Hours: 24,
    overtime100Hours: 10,
    nightHours: 0,
  });
  assert.ok(overCap.audit.warnings.some((w) => w.includes('30 horas') && w.includes('200 horas')));
});

// ============================================================
// 7. Aguinaldo (SAC) completo y proporcional (Ley 27.073)
// ============================================================
test('SAC calculates full semester, proportional days, Ley 27.073 dates and NR exclusion by default', () => {
  const fullSac = calculateSacEstimate({
    year: 2026,
    semester: 2,
    hireDateIso: '2024-01-10',
    highestMonthlyRemunerative: 1400000,
    nonRemunerativeInBestMonth: 100000,
    includeNonRemunerativeByAgreement: false,
  });

  assert.equal(fullSac.isProportional, false);
  assert.equal(fullSac.estimatedPaymentDateLabel, '18/12/2026');
  assert.equal(fullSac.sacGrossAmount, 700000);
  assert.ok(fullSac.audit.warnings.some((w) => w.includes('no remunerativos')));

  const propSac = calculateSacEstimate({
    year: 2026,
    semester: 1,
    hireDateIso: '2026-04-01',
    highestMonthlyRemunerative: 1200000,
  });
  assert.equal(propSac.isProportional, true);
  assert.equal(propSac.estimatedPaymentDateLabel, '30/06/2026');
  assert.ok(propSac.daysWorkedInSemester < propSac.totalDaysInSemester);
  assert.ok(propSac.sacGrossAmount > 250000 && propSac.sacGrossAmount < 350000);
});

// ============================================================
// 8. Vacaciones por antigüedad (14/21/28/35 + <6m) y proporcional Art. 156
// ============================================================
test('Vacations apply LCT Art. 150 tiers, <6 months 1d/20d rule, /25 plus, and Art. 156 termination proportional + SAC', () => {
  const vac2y = calculateVacationEstimate({
    hireDateIso: '2024-03-01',
    referenceYear: 2026,
    monthlyComputableRemunerative: 1000000,
  });
  assert.equal(vac2y.annualEntitlementDays, 14);
  assert.equal(vac2y.daysEntitled, 14);
  assert.equal(vac2y.dailyVacationValueDiv25, 40000);
  assert.equal(vac2y.vacationGrossPay, 560000);
  assert.ok(vac2y.vacationPlusDifferential > 0);

  const vac12y = calculateVacationEstimate({
    hireDateIso: '2014-01-15',
    referenceYear: 2026,
    monthlyComputableRemunerative: 1000000,
  });
  assert.equal(vac12y.annualEntitlementDays, 28);

  const vac22y = calculateVacationEstimate({
    hireDateIso: '2004-01-15',
    referenceYear: 2026,
    monthlyComputableRemunerative: 1000000,
  });
  assert.equal(vac22y.annualEntitlementDays, 35);

  const vacLt6m = calculateVacationEstimate({
    hireDateIso: '2026-10-01',
    referenceYear: 2026,
    monthlyComputableRemunerative: 1000000,
  });
  assert.equal(vacLt6m.isLessThanSixMonthsRule, true);
  assert.ok(vacLt6m.daysEntitled >= 2 && vacLt6m.daysEntitled <= 4);

  const vacExit = calculateVacationEstimate({
    hireDateIso: '2024-01-15',
    referenceYear: 2026,
    monthlyComputableRemunerative: 1000000,
    isTerminationProportional: true,
    terminationDateIso: '2026-07-02',
  });
  assert.ok(vacExit.daysEntitled > 6 && vacExit.daysEntitled < 8);
  assert.equal(vacExit.sacOnUnusedVacation, Math.round((vacExit.vacationGrossPay / 12) * 100) / 100);
});

// ============================================================
// 9. Liquidación final (renuncia vs despido sin causa, Vizzoti & Fondo de Cese)
// ============================================================
test('Final settlement differentiates resignation vs dismissal without cause, applies Vizzoti floor, and requires disclaimer confirmation', () => {
  const renuncia = calculateFinalSettlementAndSeverance({
    reason: 'renuncia',
    hireDateIso: '2022-01-10',
    exitDateIso: '2026-12-15',
    monthlyComputableMrmnhd: 1400000,
    cctId: 'cct-130-75',
    preavisoWasGiven: false,
  });
  assert.equal(renuncia.ok, true);
  if (!renuncia.ok) return;
  assert.equal(renuncia.requiresDisclaimerConfirmation, true);
  assert.equal(renuncia.indemnizacionAntiguedad, 0);
  assert.equal(renuncia.preavisoAmount, 0);
  assert.equal(renuncia.integracionMesAmount, 0);
  assert.ok(renuncia.workedDaysPay > 0);
  assert.ok(renuncia.unusedVacationPay > 0);

  // Dismissal without cause with low CCT cap -> triggers Vizzoti 67% floor
  const despido = calculateFinalSettlementAndSeverance({
    reason: 'despido_sin_causa',
    hireDateIso: '2020-01-10',
    exitDateIso: '2026-12-15',
    monthlyComputableMrmnhd: 3000000,
    cctId: 'cct-130-75',
    preavisoWasGiven: false,
    cctTopCapAmount: 1500000, // 50% of 3M < 67% -> Vizzoti floor 2.01M must apply!
  });
  assert.equal(despido.ok, true);
  if (!despido.ok) return;
  assert.equal(despido.requiresDisclaimerConfirmation, true);
  assert.equal(despido.vizzotiFloorApplied, true);
  assert.equal(despido.indemnityBaseApplied, 2010000);
  assert.equal(despido.preavisoMonthsOrFraction, 2); // > 5 years = 2 months
  assert.ok(despido.indemnizacionAntiguedad > 10000000);
  assert.ok(despido.integracionMesAmount > 0);

  // Ley 27.802 Fondo de Cese Laboral replacement option
  const fondoCese = calculateFinalSettlementAndSeverance({
    reason: 'despido_sin_causa',
    hireDateIso: '2020-01-10',
    exitDateIso: '2026-12-15',
    monthlyComputableMrmnhd: 1500000,
    cctId: 'cct-130-75',
    preavisoWasGiven: true,
    useFondoCeseLaboralLey27802: true,
    fondoCeseAccumulatedAmount: 4500000,
  });
  assert.equal(fondoCese.ok, true);
  if (!fondoCese.ok) return;
  assert.equal(fondoCese.indemnizacionAntiguedad, 0);
  assert.equal(fondoCese.fondoCeseLaboralAmount, 4500000);
});

// ============================================================
// 10. Bloqueo de básico por debajo del mínimo legal/convencional
// ============================================================
test('Salary calculation blocks basic salary below SMVM or applicable CCT category floor', () => {
  const belowCct = calculateGuidedSalaryEstimate({
    storeActivity: 'supermercado',
    cctId: 'cct-130-75',
    categoryId: '130-cajero-a',
    workdayMode: 'full_time',
    weeklyHours: 48,
    seniorityYears: 0,
    includePresentismo: true,
    customBasicOverride: 400000, // well below CCT 130/75 Cajero A
    referenceDateIso: '2026-12-08',
  });
  assert.equal(belowCct.ok, false);
  if (!belowCct.ok) {
    assert.match(belowCct.error, /inferior al mínimo legal\/convencional/i);
  }

  const belowSmvm = calculateGuidedSalaryEstimate({
    storeActivity: 'otra',
    cctId: 'lct-smvm-base',
    categoryId: 'lct-base-general',
    workdayMode: 'full_time',
    weeklyHours: 48,
    seniorityYears: 0,
    includePresentismo: false,
    customBasicOverride: SMVM_MONTHLY_REFERENCE_ARS - 50000,
    referenceDateIso: '2026-12-08',
  });
  assert.equal(belowSmvm.ok, false);
});

// ============================================================
// 11. Detección de escala vencida y actualización controlada local
// ============================================================
test('Expired scale detection flags November 2026 scale in December 2026 and local override updates values cleanly', () => {
  const cct130 = getCctById('cct-130-75')!;
  const novResolution = resolveCctScale(cct130, {
    scaleId: 'cct-130-2026-11',
    referenceDateIso: '2026-12-08',
  });
  assert.equal(novResolution.isExpired, true);
  assert.equal(novResolution.hasCustomOverride, false);

  const overrides: LaborScaleOverride[] = [
    {
      id: 'ovr-1',
      cctId: 'cct-130-75',
      categoryId: '130-cajero-a',
      basicSalary: 1450000,
      nonRemunerativeFixed: 0,
      validFrom: '2026-12-01',
      validTo: '2027-02-28',
      sourceReference: 'Paritaria local cargada por estudio',
      updatedBy: 'owner-1',
    },
  ];
  const patchedResolution = resolveCctScale(cct130, {
    scaleId: 'cct-130-2026-11',
    referenceDateIso: '2026-12-08',
    overrides,
  });
  assert.equal(patchedResolution.hasCustomOverride, true);
  assert.equal(patchedResolution.isExpired, false);
  const patchedCajero = patchedResolution.scale.categories.find((c) => c.id === '130-cajero-a');
  assert.equal(patchedCajero?.basicSalary, 1450000);
});

// ============================================================
// 12 & 13. Copiloto Luxy laboral + RBAC estricto + Presupuesto y Legajo
// ============================================================
test('Copilot answers Argentine labor questions for Owner/Admin and enforces strict RBAC denial for non-privileged roles', () => {
  const business = makeBusiness();
  const employees = makeEmployees();

  // Owner guided cashier simulation via Luxy
  const luxyGuided = buildGuidedHiringCopilotResponse(
    {
      storeActivity: 'supermercado',
      cctId: 'cct-130-75',
      categoryId: '130-cajero-a',
      workdayMode: 'full_time',
      weeklyHours: 48,
      seniorityYears: 0,
      includePresentismo: true,
      includeFalloDeCaja: true,
    },
    { business, actorRole: 'owner', now: new Date('2026-12-08T12:00:00Z') }
  );
  assert.match(luxyGuided.headline, /CCT 130\/75/);
  assert.ok(luxyGuided.facts.some((f) => f.includes('Costo Laboral Total Empleador')));

  // Manager/Cashier/Employee MUST be denied labor details in Copilot
  for (const deniedRole of ['manager', 'cashier', 'employee'] as const) {
    assert.equal(canViewStaffEconomics(deniedRole), false);

    const deniedGuided = buildGuidedHiringCopilotResponse(
      {
        storeActivity: 'supermercado',
        cctId: 'cct-130-75',
        categoryId: '130-cajero-a',
        workdayMode: 'full_time',
        weeklyHours: 48,
        seniorityYears: 0,
        includePresentismo: true,
      },
      { business, actorRole: deniedRole }
    );
    assert.match(deniedGuided.headline, /restringida/i);

    const deniedOvertime = answerBusinessCopilotQuestion(
      '¿Cuánto sale pagar 8 horas extras al 50%?',
      {
        business,
        products: [],
        sales: [],
        expenses: [],
        purchases: [],
        clients: [],
        orders: [],
        cashSessions: [],
        alerts: [],
        actorRole: deniedRole,
        employees,
      }
    );
    assert.match(deniedOvertime.headline, /restringid/i);
  }

  // Owner SAC query uses active employees only
  assert.equal(canViewStaffEconomics('owner'), true);
  assert.equal(canViewStaffEconomics('admin'), true);
  const ownerSac = answerBusinessCopilotQuestion('¿Cuánto tengo que calcular de aguinaldo este semestre?', {
    business,
    products: [],
    sales: [],
    expenses: [],
    purchases: [],
    clients: [],
    orders: [],
    cashSessions: [],
    alerts: [],
    actorRole: 'owner',
    employees,
    now: new Date('2026-12-08T12:00:00Z'),
  });
  assert.equal(ownerSac.intent, 'labor_sac_budget');
  assert.match(ownerSac.headline, /SAC/);

  // Budget helper excludes inactive employee
  const budget = computeStaffPayrollBudgetSummary(employees);
  assert.equal(budget.activeEmployeesCount, 2);
  assert.equal(budget.employeesWithSalaryCount, 2);
  assert.equal(budget.monthlyBaseSum, 1296126 + 650000);

  // Employee optional CCT validation + seniority calculation
  const sen = computeSeniorityBreakdown('2024-01-10', '2026-12-08');
  assert.equal(sen.valid, true);
  assert.equal(sen.completedYears, 2);
  assert.equal(sen.remainingMonths, 10);

  const empParsed = validateEmployeeInput({
    fullName: 'Ana López',
    jobRole: 'Cajera',
    hireDate: '2025-05-01',
    workdayType: 'full_time',
    status: 'active',
    cctId: 'cct-130-75',
    cctCategoryId: '130-cajero-a',
    weeklyHours: 48,
  });
  assert.equal(empParsed.ok, true);
  if (empParsed.ok) {
    assert.equal(empParsed.value.cctId, 'cct-130-75');
    assert.equal(empParsed.value.weeklyHours, 48);
  }
});
