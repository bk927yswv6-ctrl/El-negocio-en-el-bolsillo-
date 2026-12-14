import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessOperationalModules,
  canAccessStaffModule,
  canManageStaff,
  canViewStaffEconomics,
  type AttendanceRecord,
  type BusinessSubscription,
  type Employee,
  type Sale,
  type SaleItem,
  type StaffPayment,
  type StaffRequest,
  type StaffTask,
  type WorkSchedule,
} from './types';
import {
  appendScheduleChangeHistory,
  buildAttendanceCheckOutMetrics,
  checkStaffPaymentAccountingEligibility,
  computeEmployeePaymentSummary,
  computeEmployeePerformanceMetrics,
  computeLateMinutes,
  computeStaffDashboardOverview,
  detectScheduleOverlap,
  evaluateStaffPlanQuota,
  findOpenAttendanceForEmployee,
  formatMinutesAsHours,
  generateStaffNotificationCandidates,
  mergeTaskTemplates,
  resolveAttendanceCorrection,
  resolveEffectiveTaskStatus,
  validateEmployeeInput,
  validateStaffPaymentInput,
  validateStaffRequestInput,
  validateStaffTaskInput,
  validateWorkScheduleInput,
} from './stage9Staff';
import { STAFF_PLAN_LIMITS } from './stage7Plans';
import {
  renderCommunicationTemplate,
  STAFF_COMMUNICATION_TEMPLATES,
} from './stage7Communications';
import { SECONDARY_TABS } from './stage8Navigation';
import { answerBusinessCopilotQuestion, type CopilotContext } from './stage6Copilot';

const now = new Date('2026-08-15T12:00:00');
const todayIso = '2026-08-15';
const tomorrowIso = '2026-08-16';
const yesterdayIso = '2026-08-14';

function makeEmployee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: 'emp-1',
    fullName: 'Valeria Gómez',
    phone: '+54 9 11 4444-1001',
    email: 'valeria@comercio.test',
    jobRole: 'Encargada',
    hireDate: '2025-03-01',
    workdayType: 'full_time',
    status: 'active',
    linkedUserId: 'uid-valeria',
    agreedBaseRemuneration: 400000,
    agreedPayFrequency: 'monthly',
    createdBy: 'uid-owner',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeSub(
  planId: BusinessSubscription['planId'],
  corporateStaffLimit?: number
): BusinessSubscription {
  return {
    id: 'current',
    planId,
    status: planId === 'free' ? 'free' : 'active',
    billingCycle: planId === 'free' ? 'free' : 'monthly',
    ...(corporateStaffLimit !== undefined ? { corporateStaffLimit } : {}),
    startedAt: '2026-08-01',
    updatedBy: 'uid-owner',
  };
}

// 1. Free plan allows 1 active employee & downgrades mark excess non-destructively
test('Scenario 1: Free plan allows 1 staff member, blocks 2nd, and downgrade preserves existing records', () => {
  const existingEmps = [
    makeEmployee({ id: 'emp-1', status: 'active' }),
    makeEmployee({ id: 'emp-2', status: 'on_leave' }),
    makeEmployee({ id: 'emp-3', status: 'inactive' }),
  ];

  const freeQuotaEmpty = evaluateStaffPlanQuota({
    subscription: makeSub('free'),
    employees: [],
  });
  assert.equal(freeQuotaEmpty.maxRegisteredEmployees, 1);
  assert.equal(freeQuotaEmpty.staffModuleEnabled, true);
  assert.equal(freeQuotaEmpty.remainingSlots, 1);
  assert.equal(freeQuotaEmpty.canRegisterMore, true);
  assert.equal(freeQuotaEmpty.exceedsCurrentPlan, false);

  const freeQuotaOne = evaluateStaffPlanQuota({
    subscription: makeSub('free'),
    employees: [makeEmployee({ id: 'emp-1', status: 'active' })],
  });
  assert.equal(freeQuotaOne.registeredCount, 1);
  assert.equal(freeQuotaOne.remainingSlots, 0);
  assert.equal(freeQuotaOne.canRegisterMore, false);
  assert.equal(freeQuotaOne.exceedsCurrentPlan, false);

  const downgradeQuota = evaluateStaffPlanQuota({
    subscription: makeSub('free'),
    employees: existingEmps,
  });
  // inactive does not count as active-slot occupant, 2 active/on_leave do
  assert.equal(downgradeQuota.registeredCount, 2);
  assert.equal(downgradeQuota.inactiveCount, 1);
  assert.equal(downgradeQuota.exceedsCurrentPlan, true);
  assert.equal(downgradeQuota.canRegisterMore, false);
});

// 2. Plan quotas across Free, Premium, Professional, Business & Corporate
test('Scenario 2: Plan quotas enforce limits for Free (1), Premium (3), Professional (7), Business (18) & Corporate (50+)', () => {
  assert.equal(STAFF_PLAN_LIMITS.free, 1);
  assert.equal(STAFF_PLAN_LIMITS.premium, 3);
  assert.equal(STAFF_PLAN_LIMITS.professional, 7);
  assert.equal(STAFF_PLAN_LIMITS.business, 18);
  assert.equal(STAFF_PLAN_LIMITS.corporate, 50);

  const threeActivePlusInactive = [
    makeEmployee({ id: 'e1' }),
    makeEmployee({ id: 'e2' }),
    makeEmployee({ id: 'e3' }),
    makeEmployee({ id: 'e4', status: 'inactive' }),
  ];

  const premFull = evaluateStaffPlanQuota({
    subscription: makeSub('premium'),
    employees: threeActivePlusInactive,
  });
  assert.equal(premFull.maxRegisteredEmployees, 3);
  assert.equal(premFull.registeredCount, 3);
  assert.equal(premFull.remainingSlots, 0);
  assert.equal(premFull.canRegisterMore, false);

  const proAvailable = evaluateStaffPlanQuota({
    subscription: makeSub('professional'),
    employees: threeActivePlusInactive,
  });
  assert.equal(proAvailable.maxRegisteredEmployees, 7);
  assert.equal(proAvailable.remainingSlots, 4);
  assert.equal(proAvailable.canRegisterMore, true);

  const busAvailable = evaluateStaffPlanQuota({
    subscription: makeSub('business'),
    employees: threeActivePlusInactive,
  });
  assert.equal(busAvailable.maxRegisteredEmployees, 18);
  assert.equal(busAvailable.remainingSlots, 15);
  assert.equal(busAvailable.canRegisterMore, true);

  const corpDefault = evaluateStaffPlanQuota({
    subscription: makeSub('corporate'),
    employees: threeActivePlusInactive,
  });
  assert.equal(corpDefault.maxRegisteredEmployees, 50);
  assert.equal(corpDefault.remainingSlots, 47);

  const corpCustom = evaluateStaffPlanQuota({
    subscription: makeSub('corporate', 80),
    employees: threeActivePlusInactive,
  });
  assert.equal(corpCustom.maxRegisteredEmployees, 80);
  assert.equal(corpCustom.remainingSlots, 77);
});

// 3. Employee validation & logical deactivation
test('Scenario 3: Employee input validation and logical deactivation keep valid state', () => {
  const invalid = validateEmployeeInput({
    fullName: '',
    jobRole: 'Cajero',
    hireDate: '2026-08-01',
    workdayType: 'full_time',
  });
  assert.equal(invalid.ok, false);

  const valid = validateEmployeeInput({
    fullName: '  Lucas Pereyra  ',
    jobRole: 'Cajero POS',
    hireDate: '2026-08-01',
    workdayType: 'full_time',
    status: 'inactive',
    agreedBaseRemuneration: '360000',
    agreedPayFrequency: 'monthly',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.fullName, 'Lucas Pereyra');
    assert.equal(valid.value.status, 'inactive');
    assert.equal(valid.value.agreedBaseRemuneration, 360000);
  }
});

// 4. Work schedule validation, overlap detection & change history
test('Scenario 4: Work schedule validation prevents shift overlap and records bounded change history', () => {
  const emp = makeEmployee();
  const existing: WorkSchedule[] = [
    {
      id: 'ws-1',
      employeeId: emp.id,
      employeeName: emp.fullName,
      dateIso: todayIso,
      startTime: '09:00',
      endTime: '17:00',
      breakMinutes: 30,
      changeHistory: [],
      createdBy: 'uid-owner',
    },
  ];

  const overlap = detectScheduleOverlap({
    existingSchedules: existing,
    employeeId: emp.id,
    dateIso: todayIso,
    startTime: '15:00',
    endTime: '20:00',
  });
  assert.ok(overlap);

  const blocked = validateWorkScheduleInput({
    employee: emp,
    dateIso: todayIso,
    startTime: '15:00',
    endTime: '20:00',
    breakMinutes: 0,
    existingSchedules: existing,
  });
  assert.equal(blocked.ok, false);

  const allowedEdit = validateWorkScheduleInput({
    employee: emp,
    dateIso: todayIso,
    startTime: '10:00',
    endTime: '18:00',
    breakMinutes: 30,
    existingSchedules: existing,
    ignoreScheduleId: 'ws-1',
  });
  assert.equal(allowedEdit.ok, true);

  const hist = appendScheduleChangeHistory(existing[0].changeHistory, {
    changedAtIso: now.toISOString(),
    changedBy: 'uid-owner',
    summary: 'Movido de 09:00-17:00 a 10:00-18:00',
  });
  assert.equal(hist.length, 1);
});

// 5. Clock-in & duplicate open shift prevention
test('Scenario 5: findOpenAttendanceForEmployee prevents duplicate concurrent open shifts', () => {
  const openRec: AttendanceRecord = {
    id: 'att-1',
    employeeId: 'emp-1',
    employeeName: 'Valeria Gómez',
    workDateIso: todayIso,
    status: 'open',
    correctionStatus: 'none',
    createdBy: 'uid-owner',
  };
  assert.equal(findOpenAttendanceForEmployee([openRec], 'emp-1')?.id, 'att-1');
  assert.equal(findOpenAttendanceForEmployee([openRec], 'emp-2'), null);
});

// 6. Late arrival calculation against scheduled start time
test('Scenario 6: computeLateMinutes respects tolerance and flags late arrival', () => {
  const onTime = computeLateMinutes({
    checkInDate: new Date('2026-08-15T09:04:00'),
    workDateIso: todayIso,
    scheduledStartTime: '09:00',
    toleranceMinutes: 5,
  });
  assert.equal(onTime, 0);

  const late = computeLateMinutes({
    checkInDate: new Date('2026-08-15T09:18:00'),
    workDateIso: todayIso,
    scheduledStartTime: '09:00',
    toleranceMinutes: 5,
  });
  assert.equal(late, 18);
});

// 7. Clock-out metrics & hour formatting
test('Scenario 7: buildAttendanceCheckOutMetrics calculates worked minutes and closes open record', () => {
  const checkInAt = new Date('2026-08-15T08:00:00');
  const checkOutAt = new Date('2026-08-15T16:30:00');
  const openRec: AttendanceRecord = {
    id: 'att-open',
    employeeId: 'emp-1',
    employeeName: 'Valeria Gómez',
    workDateIso: todayIso,
    checkInAt,
    status: 'open',
    correctionStatus: 'none',
    createdBy: 'uid-owner',
  };

  const res = buildAttendanceCheckOutMetrics({ record: openRec, checkOutAt });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.value.workedMinutes, 510);
    assert.equal(res.value.status, 'completed');
    assert.equal(formatMinutesAsHours(res.value.workedMinutes), '8h 30m');
  }

  const invalidOut = buildAttendanceCheckOutMetrics({
    record: openRec,
    checkOutAt: new Date('2026-08-15T07:00:00'),
  });
  assert.equal(invalidOut.ok, false);
});

// 8. Non-destructive attendance correction preserves original timestamps
test('Scenario 8: resolveAttendanceCorrection preserves immutable originalCheckInAt/originalCheckOutAt', () => {
  const origIn = new Date('2026-08-14T08:02:00');
  const origOut = new Date('2026-08-14T16:45:00');
  const pendingRec: AttendanceRecord = {
    id: 'att-corr',
    employeeId: 'emp-1',
    employeeName: 'Valeria Gómez',
    workDateIso: yesterdayIso,
    scheduledStartTime: '08:00',
    checkInAt: origIn,
    checkOutAt: origOut,
    originalCheckInAt: origIn,
    originalCheckOutAt: origOut,
    workedMinutes: 523,
    lateMinutes: 0,
    status: 'completed',
    correctionStatus: 'pending',
    correctionReason: 'Cerré caja a las 18:00',
    correctionRequestedCheckOut: '18:00',
    createdBy: 'uid-valeria',
  };

  const approved = resolveAttendanceCorrection({
    record: pendingRec,
    decision: 'approved',
    resolutionNote: 'Validado en arqueo',
  });
  assert.equal(approved.ok, true);
  if (approved.ok) {
    assert.equal(approved.value.correctionStatus, 'approved');
    assert.equal(approved.value.originalCheckInAt?.getTime(), origIn.getTime());
    assert.equal(approved.value.originalCheckOutAt?.getTime(), origOut.getTime());
    assert.equal(approved.value.checkOutAt?.getHours(), 18);
    assert.equal(approved.value.workedMinutes, 598);
  }

  const rejected = resolveAttendanceCorrection({
    record: pendingRec,
    decision: 'rejected',
    resolutionNote: 'No coincide con cierre',
  });
  assert.equal(rejected.ok, true);
  if (rejected.ok) {
    assert.equal(rejected.value.correctionStatus, 'rejected');
    assert.equal(rejected.value.checkOutAt?.getTime(), origOut.getTime());
    assert.equal(rejected.value.originalCheckOutAt?.getTime(), origOut.getTime());
  }
});

// 9. Explicit justified vs unjustified absence
test('Scenario 9: Explicit justified and unjustified absence statuses count correctly in dashboard overview', () => {
  const emps = [
    makeEmployee({ id: 'e1', status: 'active' }),
    makeEmployee({ id: 'e2', status: 'on_leave' }),
    makeEmployee({ id: 'e3', status: 'active' }),
  ];
  const att: AttendanceRecord[] = [
    {
      id: 'a1',
      employeeId: 'e1',
      employeeName: 'Valeria Gómez',
      workDateIso: todayIso,
      status: 'open',
      correctionStatus: 'none',
      createdBy: 'uid-owner',
    },
    {
      id: 'a2',
      employeeId: 'e3',
      employeeName: 'Sofía',
      workDateIso: todayIso,
      status: 'absent_unjustified',
      absenceReason: 'Sin aviso previo',
      correctionStatus: 'none',
      createdBy: 'uid-owner',
    },
  ];
  const overview = computeStaffDashboardOverview({
    employees: emps,
    schedules: [],
    attendanceRecords: att,
    tasks: [],
    requests: [],
    todayIso,
  });
  assert.equal(overview.activeEmployeesCount, 2);
  assert.equal(overview.currentlyWorkingCount, 1);
  // e2 (on_leave) + e3 (absent_unjustified today) = 2
  assert.equal(overview.absentOrOnLeaveCount, 2);
});

// 10. Multi-assignee staff task, manual completion only, overdue status & editable templates
test('Scenario 10: Staff tasks support multi-assignee, overdue transition without auto-complete, and editable templates', () => {
  const e1 = makeEmployee({ id: 'e1', fullName: 'Valeria Gómez', linkedUserId: 'u1' });
  const e2 = makeEmployee({ id: 'e2', fullName: 'Lucas Pereyra', linkedUserId: 'u2' });

  const taskInput = validateStaffTaskInput({
    title: 'Control de apertura',
    assigneeIds: ['e1', 'e2', 'e1'], // duplicate deduped
    employees: [e1, e2],
    priority: 'high',
    dueDateIso: yesterdayIso,
    checklistLabels: ['Limpiar mostrador', 'Contar caja'],
  });
  assert.equal(taskInput.ok, true);
  if (taskInput.ok) {
    assert.deepEqual(taskInput.value.assigneeEmployeeIds, ['e1', 'e2']);
    assert.equal(taskInput.value.status, 'pending');
    assert.equal(
      resolveEffectiveTaskStatus(
        { status: taskInput.value.status, dueDateIso: taskInput.value.dueDateIso },
        todayIso
      ),
      'overdue'
    );
    assert.equal(
      resolveEffectiveTaskStatus({ status: 'completed', dueDateIso: yesterdayIso }, todayIso),
      'completed'
    );
  }

  const mergedTpls = mergeTaskTemplates([
    {
      id: 'tpl_opening',
      name: 'Apertura personalizada',
      categoryTag: 'Apertura',
      items: ['Prender cafetera', 'Revisar stock'],
      updatedBy: 'uid-owner',
    },
  ]);
  const opening = mergedTpls.find((t) => t.id === 'tpl_opening');
  assert.equal(opening?.name, 'Apertura personalizada');
  assert.equal(mergedTpls.length >= 3, true);
});

// 11. Staff request validation & self-swap guard
test('Scenario 11: Staff requests block swapping shift with oneself and invalid date ranges', () => {
  const e1 = makeEmployee({ id: 'e1' });
  const selfSwap = validateStaffRequestInput({
    employee: e1,
    targetEmployee: e1,
    type: 'shift_swap',
    startDateIso: tomorrowIso,
    reason: 'Cambio de turno',
  });
  assert.equal(selfSwap.ok, false);

  const badDates = validateStaffRequestInput({
    employee: e1,
    type: 'day_off',
    startDateIso: tomorrowIso,
    endDateIso: todayIso,
    reason: 'Trámite',
  });
  assert.equal(badDates.ok, false);

  const validReq = validateStaffRequestInput({
    employee: e1,
    type: 'day_off',
    startDateIso: tomorrowIso,
    endDateIso: tomorrowIso,
    reason: 'Turno médico',
  });
  assert.equal(validReq.ok, true);
});

// 12. Verifiable commercial performance attribution (no voided, no double counting multi-item tickets)
test('Scenario 12: Employee commercial metrics attribute direct POS and linkedUserId without double counting or voided sales', () => {
  const e1 = makeEmployee({ id: 'e1', fullName: 'Valeria Gómez', linkedUserId: 'u1' });
  const e2 = makeEmployee({ id: 'e2', fullName: 'Lucas Pereyra', linkedUserId: undefined });

  const saleDirect: Sale = {
    id: 's1',
    saleNumber: 'V-001',
    paymentMethod: 'cash',
    subtotal: 1000,
    discount: 0,
    total: 1000,
    status: 'completed',
    attributedEmployeeId: 'e2',
    attributedEmployeeName: 'Lucas Pereyra',
    createdBy: 'u1', // Cashier was u1, seller attributed directly to e2
    createdAt: new Date('2026-08-15T10:00:00'),
  };
  const saleLinkedFallback: Sale = {
    id: 's2',
    saleNumber: 'V-002',
    paymentMethod: 'card',
    subtotal: 500,
    discount: 0,
    total: 500,
    status: 'completed',
    createdBy: 'u1',
    createdAt: new Date('2026-08-15T11:00:00'),
  };
  const saleVoided: Sale = {
    id: 's3',
    saleNumber: 'V-003',
    paymentMethod: 'cash',
    subtotal: 9999,
    discount: 0,
    total: 9999,
    status: 'voided',
    attributedEmployeeId: 'e1',
    createdBy: 'u1',
    createdAt: new Date('2026-08-15T11:30:00'),
  };

  const multiItemsForS1: SaleItem[] = [
    {
      id: 'i1',
      productId: 'p1',
      productName: 'Café',
      quantity: 2,
      unitPrice: 300,
      unitCost: 150,
      lineTotal: 600,
    },
    {
      id: 'i2',
      productId: 'p2',
      productName: 'Medialuna',
      quantity: 4,
      unitPrice: 100,
      unitCost: 40,
      lineTotal: 400,
    },
  ];

  const metrics = computeEmployeePerformanceMetrics({
    employees: [e1, e2],
    sales: [saleDirect, saleLinkedFallback, saleVoided],
    salesWithItems: [{ sale: saleDirect, items: multiItemsForS1 }],
    tasks: [],
    attendanceRecords: [],
    periodDays: 7,
    now,
  });

  const m1 = metrics.find((m) => m.employeeId === 'e1')!;
  const m2 = metrics.find((m) => m.employeeId === 'e2')!;

  // e1 only gets fallback sale s2 (500), voided excluded, direct e2 sale excluded from e1 revenue
  assert.equal(m1.attributedSalesCount, 1);
  assert.equal(m1.revenueAttributed, 500);
  // e2 gets multi-item sale s1 ONCE (1000 revenue, 6 units, 1000 - (300 + 160) = 540 gross profit)
  assert.equal(m2.attributedSalesCount, 1);
  assert.equal(m2.revenueAttributed, 1000);
  assert.equal(m2.unitsSoldAttributed, 6);
  assert.equal(m2.grossProfitAttributed, 540);
});

// 13. Private staff payment validation & monthly summary
test('Scenario 13: Private staff payment validation and monthly summary exclude voided records', () => {
  const emp = makeEmployee({ id: 'e1', agreedBaseRemuneration: 400000 });
  const bad = validateStaffPaymentInput({
    employee: emp,
    conceptType: 'advance',
    description: 'Adelanto',
    amount: 0,
    paymentDate: todayIso,
    status: 'paid',
    paymentMethod: 'cash',
  });
  assert.equal(bad.ok, false);

  const valid = validateStaffPaymentInput({
    employee: emp,
    conceptType: 'advance',
    description: 'Adelanto quincenal',
    amount: 60000,
    paymentDate: todayIso,
    status: 'paid',
    paymentMethod: 'transfer',
  });
  assert.equal(valid.ok, true);

  const payments: StaffPayment[] = [
    {
      id: 'p1',
      employeeId: 'e1',
      employeeName: 'Valeria Gómez',
      conceptType: 'advance',
      description: 'Adelanto',
      amount: 60000,
      paymentDate: '2026-08-10',
      status: 'paid',
      paymentMethod: 'cash',
      createdBy: 'uid-owner',
    },
    {
      id: 'p2',
      employeeId: 'e1',
      employeeName: 'Valeria Gómez',
      conceptType: 'bonus',
      description: 'Anulado',
      amount: 90000,
      paymentDate: '2026-08-11',
      status: 'voided',
      paymentMethod: 'cash',
      createdBy: 'uid-owner',
    },
  ];
  const summary = computeEmployeePaymentSummary({
    employee: emp,
    payments,
    monthPrefix: '2026-08',
  });
  assert.equal(summary.paidTotal, 60000);
  assert.equal(summary.advancesAndLoansTotal, 60000);
  assert.equal(summary.remainingReferenceVsPaid, 340000);
});

// 14. Anti-duplication accounting link eligibility
test('Scenario 14: Staff payment accounting link blocks voided, closed cash, and duplicate links', () => {
  const alreadyLinkedCash = checkStaffPaymentAccountingEligibility({
    payment: { status: 'paid', amount: 1000, linkedCashMovementId: 'cm-1' },
    linkCashMovement: true,
    linkExpense: false,
    hasOpenCashSession: true,
  });
  assert.equal(alreadyLinkedCash.canLinkCash, false);

  const noCashSession = checkStaffPaymentAccountingEligibility({
    payment: { status: 'paid', amount: 1000 },
    linkCashMovement: true,
    linkExpense: false,
    hasOpenCashSession: false,
  });
  assert.equal(noCashSession.canLinkCash, false);

  const voided = checkStaffPaymentAccountingEligibility({
    payment: { status: 'voided', amount: 1000 },
    linkCashMovement: false,
    linkExpense: true,
    hasOpenCashSession: true,
  });
  assert.equal(voided.canLinkExpense, false);

  const clean = checkStaffPaymentAccountingEligibility({
    payment: { status: 'paid', amount: 1000 },
    linkCashMovement: true,
    linkExpense: true,
    hasOpenCashSession: true,
  });
  assert.equal(clean.canLinkCash, true);
  assert.equal(clean.canLinkExpense, true);
});

// 15. RBAC helpers & notification generation
test('Scenario 15: RBAC helpers enforce strict employee vs operational & private economics separation and generate staff notifications', () => {
  assert.equal(canAccessOperationalModules('owner'), true);
  assert.equal(canAccessOperationalModules('cashier'), true);
  assert.equal(canAccessOperationalModules('employee'), false);

  assert.equal(canAccessStaffModule('employee'), true);
  assert.equal(canManageStaff('manager'), true);
  assert.equal(canManageStaff('employee'), false);

  assert.equal(canViewStaffEconomics('owner'), true);
  assert.equal(canViewStaffEconomics('admin'), true);
  assert.equal(canViewStaffEconomics('manager'), false);
  assert.equal(canViewStaffEconomics('cashier'), false);
  assert.equal(canViewStaffEconomics('employee'), false);

  const candidates = generateStaffNotificationCandidates({
    employees: [makeEmployee()],
    schedules: [
      {
        id: 'ws-1',
        employeeId: 'emp-1',
        employeeName: 'Valeria Gómez',
        dateIso: tomorrowIso,
        startTime: '09:00',
        endTime: '17:00',
        breakMinutes: 30,
        changeHistory: [],
        createdBy: 'uid-owner',
      },
    ],
    attendanceRecords: [
      {
        id: 'att-old',
        employeeId: 'emp-1',
        employeeName: 'Valeria Gómez',
        workDateIso: yesterdayIso,
        status: 'open',
        correctionStatus: 'none',
        createdBy: 'uid-owner',
      },
    ],
    tasks: [],
    requests: [
      {
        id: 'req-p',
        employeeId: 'emp-1',
        employeeName: 'Valeria Gómez',
        type: 'day_off',
        startDateIso: tomorrowIso,
        reason: 'Trámite',
        status: 'pending',
        createdBy: 'uid-valeria',
      },
    ],
    todayIso,
  });
  assert.ok(candidates.some((c) => c.category === 'attendance_incomplete'));
  assert.ok(candidates.some((c) => c.category === 'shift_assigned'));
  assert.ok(candidates.some((c) => c.recipientScope === 'admin'));
});

function fullCopilotText(r: ReturnType<typeof answerBusinessCopilotQuestion>): string {
  return [
    r.headline,
    ...r.facts,
    ...r.estimates,
    ...r.recommendations,
    r.insufficientDataNote ?? '',
    ...(r.tableRows ?? []).map((row) => `${row.label} ${row.value}`),
  ].join('\n');
}

// 16. Copiloto Luxy 8 staff intents + private economics redaction for manager
test('Scenario 16: Copiloto Luxy answers all 8 staff questions and hides private economics from manager', () => {
  const emp1 = makeEmployee({ id: 'emp-1', fullName: 'Valeria Gómez', linkedUserId: 'uid-valeria' });
  const wsTomorrow: WorkSchedule = {
    id: 'ws-tmrw',
    employeeId: 'emp-1',
    employeeName: 'Valeria Gómez',
    dateIso: tomorrowIso,
    startTime: '09:00',
    endTime: '17:00',
    breakMinutes: 30,
    shiftRole: 'Salón',
    changeHistory: [],
    createdBy: 'uid-owner',
  };
  const taskPending: StaffTask = {
    id: 't1',
    title: 'Control de barra',
    assigneeEmployeeIds: ['emp-1'],
    assigneeNames: ['Valeria Gómez'],
    assigneeUserIds: ['uid-valeria'],
    priority: 'high',
    dueDateIso: tomorrowIso,
    status: 'pending',
    checklist: [],
    createdBy: 'uid-owner',
  };
  const reqPending: StaffRequest = {
    id: 'r1',
    employeeId: 'emp-1',
    employeeName: 'Valeria Gómez',
    type: 'day_off',
    startDateIso: tomorrowIso,
    reason: 'Trámite',
    status: 'pending',
    createdBy: 'uid-valeria',
  };
  const paymentAdv: StaffPayment = {
    id: 'sp1',
    employeeId: 'emp-1',
    employeeName: 'Valeria Gómez',
    conceptType: 'advance',
    description: 'Adelanto',
    amount: 55000,
    paymentDate: todayIso,
    status: 'paid',
    paymentMethod: 'cash',
    createdBy: 'uid-owner',
  };

  const baseCtx: CopilotContext = {
    business: { id: 'b1', name: 'Café Central', currency: 'ARS', lowStockThreshold: 5 },
    products: [],
    sales: [],
    expenses: [],
    purchases: [],
    clients: [],
    orders: [],
    cashSessions: [],
    employees: [emp1],
    workSchedules: [wsTomorrow],
    attendanceRecords: [],
    staffTasks: [taskPending],
    staffRequests: [reqPending],
    staffPayments: [paymentAdv],
    actorRole: 'owner',
    actorUserId: 'uid-owner',
    now,
  };

  const qCount = answerBusinessCopilotQuestion('¿Cuántos empleados activos tengo?', baseCtx);
  assert.equal(qCount.intent, 'staff_count');
  assert.match(fullCopilotText(qCount), /1/);

  const qTomorrow = answerBusinessCopilotQuestion('¿Quién trabaja mañana?', baseCtx);
  assert.equal(qTomorrow.intent, 'staff_tomorrow');
  assert.match(fullCopilotText(qTomorrow), /Valeria Gómez/);

  const qWeek = answerBusinessCopilotQuestion('Mostrame los turnos de esta semana', baseCtx);
  assert.equal(qWeek.intent, 'staff_week_shifts');

  const qTasks = answerBusinessCopilotQuestion('¿Qué tareas pendientes hay en el equipo?', baseCtx);
  assert.equal(qTasks.intent, 'staff_pending_tasks');
  assert.match(fullCopilotText(qTasks), /Control de barra/);

  const qHours = answerBusinessCopilotQuestion('¿Cuántas horas trabajó el equipo este mes?', baseCtx);
  assert.equal(qHours.intent, 'staff_hours_month');

  const qReqs = answerBusinessCopilotQuestion('¿Qué solicitudes de personal están pendientes?', baseCtx);
  assert.equal(qReqs.intent, 'staff_pending_requests');

  const qTop = answerBusinessCopilotQuestion('¿Quién vendió o operó más este mes?', baseCtx);
  assert.equal(qTop.intent, 'staff_top_operations');

  const qAdvOwner = answerBusinessCopilotQuestion('¿Cuánto adelantamos al personal este mes?', baseCtx);
  assert.equal(qAdvOwner.intent, 'staff_advances_month');
  assert.match(fullCopilotText(qAdvOwner), /55\.000/);

  const qAdvManager = answerBusinessCopilotQuestion('¿Cuánto adelantamos al personal este mes?', {
    ...baseCtx,
    actorRole: 'manager',
    actorUserId: 'uid-mgr',
  });
  assert.equal(qAdvManager.intent, 'staff_advances_month');
  assert.doesNotMatch(fullCopilotText(qAdvManager), /55\.000/);
  assert.match(fullCopilotText(qAdvManager), /Titular|Administrador/i);
});

// 17. Copiloto Luxy strict commercial isolation when actorRole === 'employee'
test('Scenario 17: Copiloto Luxy blocks commercial/financial/salary data when actorRole is employee', () => {
  const emp1 = makeEmployee({ id: 'emp-1', fullName: 'Valeria Gómez', linkedUserId: 'uid-valeria' });
  const emp2 = makeEmployee({ id: 'emp-2', fullName: 'Lucas Pereyra', linkedUserId: 'uid-lucas' });

  const empCtx: CopilotContext = {
    business: { id: 'b1', name: 'Café Central', currency: 'ARS', lowStockThreshold: 5 },
    products: [],
    sales: [
      {
        id: 's1',
        saleNumber: 'V-1',
        paymentMethod: 'cash',
        subtotal: 99000,
        discount: 0,
        total: 99000,
        status: 'completed',
        createdBy: 'uid-owner',
        createdAt: now,
      },
    ],
    expenses: [],
    purchases: [],
    clients: [],
    orders: [],
    cashSessions: [],
    employees: [emp1, emp2],
    workSchedules: [
      {
        id: 'ws-2',
        employeeId: 'emp-2',
        employeeName: 'Lucas Pereyra',
        dateIso: tomorrowIso,
        startTime: '14:00',
        endTime: '22:00',
        breakMinutes: 0,
        changeHistory: [],
        createdBy: 'uid-owner',
      },
    ],
    attendanceRecords: [],
    staffTasks: [],
    staffRequests: [],
    staffPayments: [
      {
        id: 'sp1',
        employeeId: 'emp-1',
        employeeName: 'Valeria Gómez',
        conceptType: 'advance',
        description: 'Adelanto',
        amount: 55000,
        paymentDate: todayIso,
        status: 'paid',
        paymentMethod: 'cash',
        createdBy: 'uid-owner',
      },
    ],
    actorRole: 'employee',
    actorUserId: 'uid-valeria',
    now,
  };

  const salesBlocked = answerBusinessCopilotQuestion('¿Cuánto vendimos hoy?', empCtx);
  assert.doesNotMatch(fullCopilotText(salesBlocked), /99\.000/);
  assert.match(fullCopilotText(salesBlocked), /permiso|información personal|restring/i);

  // Employee asking about tomorrow must NOT see Lucas Pereyra's shift or peer data
  const shiftsSelfScoped = answerBusinessCopilotQuestion('¿Quién trabaja mañana?', empCtx);
  assert.doesNotMatch(fullCopilotText(shiftsSelfScoped), /Lucas Pereyra/);
});

// 18. Stage 7 Communications templates & Stage 8 SECONDARY_TABS integration
test('Scenario 18: Stage 7 staff WhatsApp templates and Stage 8 secondary navigation tab are wired', () => {
  assert.equal(STAFF_COMMUNICATION_TEMPLATES.length, 5);
  assert.ok(SECONDARY_TABS.includes('staff'));

  const rendered = renderCommunicationTemplate('shift_assigned', {
    businessName: 'Café Central',
    currency: 'ARS',
    staffName: 'Valeria Gómez',
    customNote: 'Lunes 09:00 a 17:00',
  });
  assert.match(rendered.message, /Valeria Gómez/);
  assert.match(rendered.message, /Lunes 09:00 a 17:00/);
});
