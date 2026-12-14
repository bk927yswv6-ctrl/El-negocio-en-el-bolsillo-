import type {
  AttendanceRecord,
  AttendanceStatus,
  BusinessSubscription,
  Employee,
  EmployeeStatus,
  MemberRole,
  PaymentMethod,
  Sale,
  SaleItem,
  StaffNotification,
  StaffPayFrequency,
  StaffPayment,
  StaffPaymentConcept,
  StaffPaymentStatus,
  StaffRequest,
  StaffRequestStatus,
  StaffRequestType,
  StaffTask,
  StaffTaskChecklistItem,
  StaffTaskPriority,
  StaffTaskStatus,
  StaffTaskTemplate,
  WorkSchedule,
  WorkScheduleChangeEntry,
  WorkdayType,
} from './types.ts';
import {
  isValidEntityId,
  parseNonNegativeNumber,
  roundMoney,
  sanitizeText,
  SCHEMA_LIMITS,
  type ValidationResult,
} from './validation.ts';
import { getTodayIsoDate } from './stage2Validation.ts';
import { getSubscriptionPlanSpec, normalizeSubscriptionPlanId } from './stage7Plans.ts';

export const STAGE9_LIMITS = {
  FULL_NAME_MAX: 120,
  JOB_ROLE_MAX: 80,
  PHOTO_URL_MAX: 400,
  REGULAR_SCHEDULE_MAX: 160,
  NOTES_MAX: 600,
  TIME_REGEX: /^([01]\d|2[0-3]):([0-5]\d)$/,
  DATE_REGEX: /^\d{4}-\d{2}-\d{2}$/,
  TITLE_MAX: 140,
  INSTRUCTIONS_MAX: 800,
  DESCRIPTION_MAX: 240,
  REASON_MAX: 500,
  MAX_TASK_ASSIGNEES: 20,
  MAX_CHECKLIST_ITEMS: 30,
  MAX_SCHEDULE_HISTORY: 40,
  MAX_TEMPLATE_ITEMS: 30,
  EMPLOYEE_STATUSES: ['active', 'on_leave', 'suspended', 'inactive'] as const satisfies readonly EmployeeStatus[],
  WORKDAY_TYPES: ['full_time', 'part_time', 'shift', 'hourly', 'freelance'] as const satisfies readonly WorkdayType[],
  PAY_FREQUENCIES: ['monthly', 'biweekly', 'weekly', 'daily', 'hourly', 'per_shift'] as const satisfies readonly StaffPayFrequency[],
  REQUEST_TYPES: ['day_off', 'leave', 'vacation', 'absence', 'late_arrival', 'shift_swap', 'other'] as const satisfies readonly StaffRequestType[],
  TASK_PRIORITIES: ['low', 'medium', 'high', 'urgent'] as const satisfies readonly StaffTaskPriority[],
  TASK_STATUSES: ['pending', 'in_progress', 'completed', 'overdue', 'cancelled'] as const satisfies readonly StaffTaskStatus[],
  PAYMENT_CONCEPTS: ['advance', 'loan', 'salary', 'shift_payment', 'bonus', 'other'] as const satisfies readonly StaffPaymentConcept[],
  PAYMENT_STATUSES: ['pending', 'paid', 'settled', 'voided'] as const satisfies readonly StaffPaymentStatus[],
  PAYMENT_METHODS: ['cash', 'mercadopago', 'transfer', 'debit_card', 'credit_card', 'digital_wallet', 'other', 'card'] as const satisfies readonly Exclude<PaymentMethod, 'account' | 'split'>[],
} as const;

export const DEFAULT_STAFF_TASK_TEMPLATES: ReadonlyArray<{
  id: string;
  name: string;
  categoryTag: string;
  items: string[];
}> = [
  {
    id: 'tpl_apertura',
    name: 'Apertura del comercio',
    categoryTag: 'Apertura',
    items: [
      'Encender luces, cartelería e impresora de tickets',
      'Verificar cambio inicial y abrir sesión de caja',
      'Revisar limpieza de mostrador y vidriera',
      'Controlar productos con stock crítico o vencimiento del día',
    ],
  },
  {
    id: 'tpl_cierre',
    name: 'Cierre del comercio',
    categoryTag: 'Cierre',
    items: [
      'Realizar conteo físico y cierre de caja',
      'Guardar mercadería perecedera y revisar heladeras',
      'Dejar limpio el sector de atención y depósito',
      'Verificar trabas de accesos y apagar equipos no esenciales',
    ],
  },
  {
    id: 'tpl_generales',
    name: 'Tareas generales',
    categoryTag: 'Generales',
    items: [
      'Reposición de góndolas y exhibidores',
      'Control de etiquetas de precio actualizadas',
      'Recepción y control de remitos de proveedores',
      'Orden y limpieza de depósito',
    ],
  },
];

// ============================================================
// 1. Plan Quota Evaluation
// ============================================================

export interface StaffPlanQuota {
  planId: ReturnType<typeof normalizeSubscriptionPlanId>;
  planName: string;
  registeredCount: number; // active, on_leave, suspended (non-inactive)
  inactiveCount: number;
  linkedAccountsCount: number;
  maxRegisteredEmployees: number;
  staffModuleEnabled: boolean;
  canRegisterMore: boolean;
  remainingSlots: number;
  exceedsCurrentPlan: boolean;
}

export function evaluateStaffPlanQuota(params: {
  subscription: BusinessSubscription | null;
  employees: Employee[];
}): StaffPlanQuota {
  const planId = normalizeSubscriptionPlanId(params.subscription?.planId);
  const spec = getSubscriptionPlanSpec(planId);
  const configuredCorporateLimit =
    planId === 'corporate' &&
    typeof params.subscription?.corporateStaffLimit === 'number' &&
    params.subscription.corporateStaffLimit >= spec.maxRegisteredEmployees
      ? Math.round(params.subscription.corporateStaffLimit)
      : spec.maxRegisteredEmployees;

  const nonInactive = params.employees.filter((e) => e.status !== 'inactive');
  const inactiveCount = params.employees.length - nonInactive.length;
  const linkedAccountsCount = nonInactive.filter((e) => Boolean(e.linkedUserId)).length;
  const maxRegisteredEmployees = configuredCorporateLimit;
  const staffModuleEnabled = maxRegisteredEmployees > 0;
  const remainingSlots = Math.max(0, maxRegisteredEmployees - nonInactive.length);

  return {
    planId,
    planName: spec.name,
    registeredCount: nonInactive.length,
    inactiveCount,
    linkedAccountsCount,
    maxRegisteredEmployees,
    staffModuleEnabled,
    canRegisterMore: staffModuleEnabled && nonInactive.length < maxRegisteredEmployees,
    remainingSlots,
    exceedsCurrentPlan: nonInactive.length > maxRegisteredEmployees,
  };
}

// ============================================================
// 2. Employee Validation
// ============================================================

export interface ValidatedEmployeeInput {
  fullName: string;
  photoUrl?: string;
  phone?: string;
  email?: string;
  jobRole: string;
  hireDate: string;
  workdayType: WorkdayType;
  regularSchedule?: string;
  status: EmployeeStatus;
  internalNotes?: string;
  linkedUserId?: string;
  linkedUserEmail?: string;
  agreedBaseRemuneration?: number;
  agreedPayFrequency?: StaffPayFrequency;
  cctId?: string;
  cctCategoryId?: string;
  weeklyHours?: number;
}

export function validateEmployeeInput(input: {
  fullName: string;
  photoUrl?: string;
  phone?: string;
  email?: string;
  jobRole: string;
  hireDate: string;
  workdayType: string;
  regularSchedule?: string;
  status?: string;
  internalNotes?: string;
  linkedUserId?: string;
  linkedUserEmail?: string;
  agreedBaseRemuneration?: string | number;
  agreedPayFrequency?: string;
  cctId?: string;
  cctCategoryId?: string;
  weeklyHours?: string | number;
}): ValidationResult<ValidatedEmployeeInput> {
  const fullName = sanitizeText(input.fullName, STAGE9_LIMITS.FULL_NAME_MAX);
  if (!fullName) {
    return { ok: false, error: 'Ingresá el nombre completo del empleado.' };
  }

  const jobRole = sanitizeText(input.jobRole, STAGE9_LIMITS.JOB_ROLE_MAX);
  if (!jobRole) {
    return { ok: false, error: 'Ingresá el puesto o función (ej. Vendedor, Cajero, Encargado).' };
  }

  const hireDate = (input.hireDate || '').trim();
  if (!STAGE9_LIMITS.DATE_REGEX.test(hireDate)) {
    return { ok: false, error: 'La fecha de ingreso debe tener formato AAAA-MM-DD.' };
  }

  const workdayType = STAGE9_LIMITS.WORKDAY_TYPES.includes(input.workdayType as WorkdayType)
    ? (input.workdayType as WorkdayType)
    : null;
  if (!workdayType) {
    return { ok: false, error: 'Seleccioná una modalidad laboral válida.' };
  }

  const rawStatus = input.status || 'active';
  const status = STAGE9_LIMITS.EMPLOYEE_STATUSES.includes(rawStatus as EmployeeStatus)
    ? (rawStatus as EmployeeStatus)
    : null;
  if (!status) {
    return { ok: false, error: 'Estado laboral inválido.' };
  }

  const photoUrl = sanitizeText(input.photoUrl, STAGE9_LIMITS.PHOTO_URL_MAX);
  if (photoUrl && !/^https:\/\/.+/i.test(photoUrl)) {
    return { ok: false, error: 'La URL de foto debe comenzar con https://.' };
  }

  const phone = sanitizeText(input.phone, SCHEMA_LIMITS.PHONE_MAX);
  const email = sanitizeText(input.email, SCHEMA_LIMITS.EMAIL_MAX);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'El correo del empleado no tiene un formato válido.' };
  }

  const regularSchedule = sanitizeText(input.regularSchedule, STAGE9_LIMITS.REGULAR_SCHEDULE_MAX);
  const internalNotes = sanitizeText(input.internalNotes, STAGE9_LIMITS.NOTES_MAX);

  const linkedUserId = sanitizeText(input.linkedUserId, SCHEMA_LIMITS.ID_MAX);
  if (linkedUserId && !isValidEntityId(linkedUserId)) {
    return { ok: false, error: 'El UID de usuario vinculado no es válido.' };
  }
  const linkedUserEmail = sanitizeText(input.linkedUserEmail, SCHEMA_LIMITS.EMAIL_MAX);

  let agreedBaseRemuneration: number | undefined;
  if (
    input.agreedBaseRemuneration !== undefined &&
    String(input.agreedBaseRemuneration).trim() !== ''
  ) {
    const parsed = parseNonNegativeNumber(input.agreedBaseRemuneration);
    if (parsed === null || parsed > SCHEMA_LIMITS.PRICE_MAX) {
      return { ok: false, error: 'La remuneración base acordada debe ser mayor o igual a 0.' };
    }
    agreedBaseRemuneration = roundMoney(parsed);
  }

  let agreedPayFrequency: StaffPayFrequency | undefined;
  if (input.agreedPayFrequency && input.agreedPayFrequency.trim() !== '') {
    if (STAGE9_LIMITS.PAY_FREQUENCIES.includes(input.agreedPayFrequency as StaffPayFrequency)) {
      agreedPayFrequency = input.agreedPayFrequency as StaffPayFrequency;
    } else {
      return { ok: false, error: 'Periodicidad de pago inválida.' };
    }
  }

  const cctId = sanitizeText(input.cctId, 64);
  const cctCategoryId = sanitizeText(input.cctCategoryId, 64);
  let weeklyHours: number | undefined;
  if (input.weeklyHours !== undefined && String(input.weeklyHours).trim() !== '') {
    const parsedHours = parseNonNegativeNumber(input.weeklyHours);
    if (parsedHours === null || parsedHours <= 0 || parsedHours > 80) {
      return { ok: false, error: 'La carga horaria semanal debe estar entre 1 y 80 horas.' };
    }
    weeklyHours = Math.round(parsedHours * 100) / 100;
  }

  return {
    ok: true,
    value: {
      fullName,
      ...(photoUrl ? { photoUrl } : {}),
      ...(phone ? { phone } : {}),
      ...(email ? { email } : {}),
      jobRole,
      hireDate,
      workdayType,
      ...(regularSchedule ? { regularSchedule } : {}),
      status,
      ...(internalNotes ? { internalNotes } : {}),
      ...(linkedUserId ? { linkedUserId } : {}),
      ...(linkedUserEmail ? { linkedUserEmail } : {}),
      ...(agreedBaseRemuneration !== undefined ? { agreedBaseRemuneration } : {}),
      ...(agreedPayFrequency ? { agreedPayFrequency } : {}),
      ...(cctId ? { cctId } : {}),
      ...(cctCategoryId ? { cctCategoryId } : {}),
      ...(weeklyHours !== undefined ? { weeklyHours } : {}),
    },
  };
}

// ============================================================
// 3. Schedules & Shift Overlap Detection
// ============================================================

export function timeStringToMinutes(hhmm: string): number | null {
  const m = STAGE9_LIMITS.TIME_REGEX.exec(hhmm.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function getWeekDateIsos(anchorDateIso: string): string[] {
  const base = STAGE9_LIMITS.DATE_REGEX.test(anchorDateIso)
    ? new Date(`${anchorDateIso}T00:00:00`)
    : new Date();
  const jsDay = base.getDay(); // 0 Sun .. 6 Sat
  const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
  const monday = new Date(base.getFullYear(), base.getMonth(), base.getDate() + mondayOffset);
  const dates: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    dates.push(getTodayIsoDate(d));
  }
  return dates;
}

export function detectScheduleOverlap(params: {
  existingSchedules: WorkSchedule[];
  employeeId: string;
  dateIso: string;
  startTime: string;
  endTime: string;
  ignoreScheduleId?: string;
}): WorkSchedule | null {
  const startMin = timeStringToMinutes(params.startTime);
  const endMin = timeStringToMinutes(params.endTime);
  if (startMin === null || endMin === null || endMin <= startMin) return null;

  for (const s of params.existingSchedules) {
    if (params.ignoreScheduleId && s.id === params.ignoreScheduleId) continue;
    if (s.employeeId !== params.employeeId || s.dateIso !== params.dateIso) continue;
    const sStart = timeStringToMinutes(s.startTime);
    const sEnd = timeStringToMinutes(s.endTime);
    if (sStart === null || sEnd === null) continue;
    if (startMin < sEnd && endMin > sStart) {
      return s;
    }
  }
  return null;
}

export interface ValidatedWorkScheduleInput {
  employeeId: string;
  employeeName: string;
  linkedUserId?: string;
  dateIso: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  shiftRole?: string;
  replacementEmployeeId?: string;
  replacementEmployeeName?: string;
  notes?: string;
}

export function validateWorkScheduleInput(params: {
  employee: Employee | undefined;
  replacementEmployee?: Employee | undefined;
  dateIso: string;
  startTime: string;
  endTime: string;
  breakMinutes: string | number;
  shiftRole?: string;
  notes?: string;
  existingSchedules: WorkSchedule[];
  ignoreScheduleId?: string;
}): ValidationResult<ValidatedWorkScheduleInput> {
  if (!params.employee || params.employee.status === 'inactive') {
    return { ok: false, error: 'Seleccioná un empleado activo para asignar el turno.' };
  }
  const dateIso = params.dateIso.trim();
  if (!STAGE9_LIMITS.DATE_REGEX.test(dateIso)) {
    return { ok: false, error: 'La fecha del turno debe tener formato AAAA-MM-DD.' };
  }
  const startMin = timeStringToMinutes(params.startTime);
  const endMin = timeStringToMinutes(params.endTime);
  if (startMin === null || endMin === null) {
    return { ok: false, error: 'Ingresá horarios válidos en formato HH:mm (ej. 09:00).' };
  }
  if (endMin <= startMin) {
    return {
      ok: false,
      error: 'La hora de salida debe ser posterior a la hora de entrada en el mismo día.',
    };
  }
  const breakParsed = parseNonNegativeNumber(params.breakMinutes);
  if (breakParsed === null || breakParsed > 480) {
    return { ok: false, error: 'El descanso debe estar entre 0 y 480 minutos.' };
  }
  if (breakParsed >= endMin - startMin) {
    return { ok: false, error: 'El tiempo de descanso no puede superar o igualar la duración del turno.' };
  }

  const overlap = detectScheduleOverlap({
    existingSchedules: params.existingSchedules,
    employeeId: params.employee.id,
    dateIso,
    startTime: params.startTime.trim(),
    endTime: params.endTime.trim(),
    ignoreScheduleId: params.ignoreScheduleId,
  });
  if (overlap) {
    return {
      ok: false,
      error: `Superposición detectada: ${params.employee.fullName} ya tiene turno el ${dateIso} de ${overlap.startTime} a ${overlap.endTime}.`,
    };
  }

  if (params.replacementEmployee && params.replacementEmployee.id === params.employee.id) {
    return { ok: false, error: 'El empleado de reemplazo debe ser distinto al titular.' };
  }

  const shiftRole = sanitizeText(params.shiftRole, STAGE9_LIMITS.JOB_ROLE_MAX);
  const notes = sanitizeText(params.notes, STAGE9_LIMITS.NOTES_MAX);

  return {
    ok: true,
    value: {
      employeeId: params.employee.id,
      employeeName: params.employee.fullName,
      ...(params.employee.linkedUserId ? { linkedUserId: params.employee.linkedUserId } : {}),
      dateIso,
      startTime: params.startTime.trim(),
      endTime: params.endTime.trim(),
      breakMinutes: Math.round(breakParsed),
      ...(shiftRole ? { shiftRole } : {}),
      ...(params.replacementEmployee
        ? {
            replacementEmployeeId: params.replacementEmployee.id,
            replacementEmployeeName: params.replacementEmployee.fullName,
          }
        : {}),
      ...(notes ? { notes } : {}),
    },
  };
}

export function appendScheduleChangeHistory(
  existing: WorkScheduleChangeEntry[] | undefined,
  entry: WorkScheduleChangeEntry
): WorkScheduleChangeEntry[] {
  const next = [...(existing ?? []), entry];
  return next.slice(-STAGE9_LIMITS.MAX_SCHEDULE_HISTORY);
}

// ============================================================
// 4. Attendance & Non-Destructive Corrections
// ============================================================

export function findOpenAttendanceForEmployee(
  records: AttendanceRecord[],
  employeeId: string
): AttendanceRecord | null {
  return records.find((r) => r.employeeId === employeeId && r.status === 'open') ?? null;
}

export function computeLateMinutes(params: {
  checkInDate: Date;
  workDateIso: string;
  scheduledStartTime?: string;
  toleranceMinutes?: number;
}): number {
  if (!params.scheduledStartTime) return 0;
  const mins = timeStringToMinutes(params.scheduledStartTime);
  if (mins === null) return 0;
  const hh = Math.floor(mins / 60);
  const mm = mins % 60;
  const scheduled = new Date(
    `${params.workDateIso}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`
  );
  if (Number.isNaN(scheduled.getTime())) return 0;
  const diffMin = Math.round((params.checkInDate.getTime() - scheduled.getTime()) / 60000);
  const tol = params.toleranceMinutes ?? 5;
  return diffMin > tol ? diffMin : 0;
}

export function computeWorkedMinutes(checkInAt: Date | null | undefined, checkOutAt: Date | null | undefined): number {
  if (!checkInAt || !checkOutAt) return 0;
  const diff = Math.round((checkOutAt.getTime() - checkInAt.getTime()) / 60000);
  return Math.max(0, diff);
}

export function formatMinutesAsHours(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function buildAttendanceCheckOutMetrics(params: {
  record: AttendanceRecord;
  checkOutAt: Date;
}): ValidationResult<{ workedMinutes: number; status: AttendanceStatus }> {
  if (params.record.status !== 'open') {
    return { ok: false, error: 'Esta jornada ya se encuentra cerrada o marcada como ausencia.' };
  }
  if (!params.record.checkInAt) {
    return { ok: false, error: 'El registro no tiene hora de entrada válida para calcular el egreso.' };
  }
  if (params.checkOutAt.getTime() < params.record.checkInAt.getTime()) {
    return { ok: false, error: 'La hora de salida no puede ser anterior a la hora de entrada.' };
  }
  return {
    ok: true,
    value: {
      workedMinutes: computeWorkedMinutes(params.record.checkInAt, params.checkOutAt),
      status: 'completed',
    },
  };
}

export function validateAttendanceCorrectionRequest(params: {
  record: AttendanceRecord;
  reason: string;
  requestedCheckIn?: string;
  requestedCheckOut?: string;
}): ValidationResult<{
  correctionReason: string;
  correctionRequestedCheckIn?: string;
  correctionRequestedCheckOut?: string;
}> {
  if (params.record.status === 'absent_justified' || params.record.status === 'absent_unjustified') {
    return { ok: false, error: 'Para justificar o revisar ausencias usá el módulo de Solicitudes.' };
  }
  const correctionReason = sanitizeText(params.reason, STAGE9_LIMITS.REASON_MAX);
  if (!correctionReason) {
    return { ok: false, error: 'Indicá el motivo de la corrección solicitada.' };
  }
  const reqIn = params.requestedCheckIn?.trim() || '';
  const reqOut = params.requestedCheckOut?.trim() || '';
  if (reqIn && !STAGE9_LIMITS.TIME_REGEX.test(reqIn)) {
    return { ok: false, error: 'La hora de entrada solicitada debe tener formato HH:mm.' };
  }
  if (reqOut && !STAGE9_LIMITS.TIME_REGEX.test(reqOut)) {
    return { ok: false, error: 'La hora de salida solicitada debe tener formato HH:mm.' };
  }
  if (!reqIn && !reqOut) {
    return { ok: false, error: 'Indicá al menos la hora de entrada o salida a corregir.' };
  }
  return {
    ok: true,
    value: {
      correctionReason,
      ...(reqIn ? { correctionRequestedCheckIn: reqIn } : {}),
      ...(reqOut ? { correctionRequestedCheckOut: reqOut } : {}),
    },
  };
}

export interface ResolvedAttendanceCorrectionUpdate {
  correctionStatus: 'approved' | 'rejected';
  originalCheckInAt: Date | null;
  originalCheckOutAt: Date | null;
  checkInAt: Date | null;
  checkOutAt: Date | null;
  workedMinutes: number;
  lateMinutes: number;
  status: AttendanceStatus;
  correctionResolutionNote?: string;
}

/**
 * Resolves an attendance correction WITHOUT overwriting the original checkIn/checkOut timestamps.
 * Original values are preserved in originalCheckInAt / originalCheckOutAt for immutable auditability.
 */
export function resolveAttendanceCorrection(params: {
  record: AttendanceRecord;
  decision: 'approved' | 'rejected';
  resolutionNote?: string;
}): ValidationResult<ResolvedAttendanceCorrectionUpdate> {
  if (params.record.correctionStatus !== 'pending') {
    return { ok: false, error: 'Esta marca no tiene una corrección pendiente de revisión.' };
  }

  const preservedOriginalIn =
    params.record.originalCheckInAt ?? params.record.checkInAt ?? null;
  const preservedOriginalOut =
    params.record.originalCheckOutAt ?? params.record.checkOutAt ?? null;

  const resolutionNote = sanitizeText(params.resolutionNote, STAGE9_LIMITS.REASON_MAX);

  if (params.decision === 'rejected') {
    return {
      ok: true,
      value: {
        correctionStatus: 'rejected',
        originalCheckInAt: preservedOriginalIn,
        originalCheckOutAt: preservedOriginalOut,
        checkInAt: params.record.checkInAt ?? null,
        checkOutAt: params.record.checkOutAt ?? null,
        workedMinutes: params.record.workedMinutes ?? computeWorkedMinutes(params.record.checkInAt, params.record.checkOutAt),
        lateMinutes: params.record.lateMinutes ?? 0,
        status: params.record.status,
        ...(resolutionNote ? { correctionResolutionNote: resolutionNote } : {}),
      },
    };
  }

  let nextIn = params.record.checkInAt ?? null;
  let nextOut = params.record.checkOutAt ?? null;

  if (
    params.record.correctionRequestedCheckIn &&
    STAGE9_LIMITS.TIME_REGEX.test(params.record.correctionRequestedCheckIn)
  ) {
    const parsedIn = new Date(
      `${params.record.workDateIso}T${params.record.correctionRequestedCheckIn}:00`
    );
    if (!Number.isNaN(parsedIn.getTime())) nextIn = parsedIn;
  }

  if (
    params.record.correctionRequestedCheckOut &&
    STAGE9_LIMITS.TIME_REGEX.test(params.record.correctionRequestedCheckOut)
  ) {
    const parsedOut = new Date(
      `${params.record.workDateIso}T${params.record.correctionRequestedCheckOut}:00`
    );
    if (!Number.isNaN(parsedOut.getTime())) nextOut = parsedOut;
  }

  if (nextIn && nextOut && nextOut.getTime() < nextIn.getTime()) {
    return {
      ok: false,
      error: 'La salida corregida queda anterior a la entrada. Verificá los horarios antes de aprobar.',
    };
  }

  const nextStatus: AttendanceStatus = nextOut ? 'completed' : 'open';
  const workedMinutes = nextIn && nextOut ? computeWorkedMinutes(nextIn, nextOut) : 0;
  const lateMinutes = nextIn
    ? computeLateMinutes({
        checkInDate: nextIn,
        workDateIso: params.record.workDateIso,
        scheduledStartTime: params.record.scheduledStartTime,
      })
    : params.record.lateMinutes ?? 0;

  return {
    ok: true,
    value: {
      correctionStatus: 'approved',
      originalCheckInAt: preservedOriginalIn,
      originalCheckOutAt: preservedOriginalOut,
      checkInAt: nextIn,
      checkOutAt: nextOut,
      workedMinutes,
      lateMinutes,
      status: nextStatus,
      ...(resolutionNote ? { correctionResolutionNote: resolutionNote } : {}),
    },
  };
}

// ============================================================
// 5. Leave, Absence & Requests
// ============================================================

export interface ValidatedStaffRequestInput {
  employeeId: string;
  employeeName: string;
  linkedUserId?: string;
  type: StaffRequestType;
  startDateIso: string;
  endDateIso?: string;
  targetEmployeeId?: string;
  targetEmployeeName?: string;
  reason: string;
}

export function validateStaffRequestInput(params: {
  employee: Employee | undefined;
  targetEmployee?: Employee | undefined;
  type: string;
  startDateIso: string;
  endDateIso?: string;
  reason: string;
}): ValidationResult<ValidatedStaffRequestInput> {
  if (!params.employee || params.employee.status === 'inactive') {
    return { ok: false, error: 'Seleccioná un empleado válido.' };
  }
  const type = STAGE9_LIMITS.REQUEST_TYPES.includes(params.type as StaffRequestType)
    ? (params.type as StaffRequestType)
    : null;
  if (!type) {
    return { ok: false, error: 'Tipo de solicitud inválido.' };
  }
  const startDateIso = params.startDateIso.trim();
  if (!STAGE9_LIMITS.DATE_REGEX.test(startDateIso)) {
    return { ok: false, error: 'La fecha de inicio debe tener formato AAAA-MM-DD.' };
  }
  const endDateIso = params.endDateIso?.trim() || '';
  if (endDateIso) {
    if (!STAGE9_LIMITS.DATE_REGEX.test(endDateIso)) {
      return { ok: false, error: 'La fecha de fin debe tener formato AAAA-MM-DD.' };
    }
    if (endDateIso < startDateIso) {
      return { ok: false, error: 'La fecha de fin no puede ser anterior a la de inicio.' };
    }
  }
  const reason = sanitizeText(params.reason, STAGE9_LIMITS.REASON_MAX);
  if (!reason) {
    return { ok: false, error: 'Explicá brevemente el motivo o detalle de la solicitud.' };
  }
  if (type === 'shift_swap' && params.targetEmployee?.id === params.employee.id) {
    return { ok: false, error: 'Para cambio de turno elegí a otro compañero de equipo.' };
  }

  return {
    ok: true,
    value: {
      employeeId: params.employee.id,
      employeeName: params.employee.fullName,
      ...(params.employee.linkedUserId ? { linkedUserId: params.employee.linkedUserId } : {}),
      type,
      startDateIso,
      ...(endDateIso ? { endDateIso } : {}),
      ...(params.targetEmployee
        ? {
            targetEmployeeId: params.targetEmployee.id,
            targetEmployeeName: params.targetEmployee.fullName,
          }
        : {}),
      reason,
    },
  };
}

// ============================================================
// 6. Tasks & Editable Checklist Templates
// ============================================================

export interface ValidatedStaffTaskInput {
  title: string;
  instructions?: string;
  assigneeEmployeeIds: string[];
  assigneeNames: string[];
  assigneeUserIds: string[];
  priority: StaffTaskPriority;
  dueDateIso: string;
  dueTime?: string;
  status: StaffTaskStatus;
  categoryTag?: string;
  checklist: StaffTaskChecklistItem[];
}

export function validateStaffTaskInput(params: {
  title: string;
  instructions?: string;
  assigneeIds: string[];
  employees: Employee[];
  priority: string;
  dueDateIso: string;
  dueTime?: string;
  categoryTag?: string;
  checklistLabels?: string[];
}): ValidationResult<ValidatedStaffTaskInput> {
  const title = sanitizeText(params.title, STAGE9_LIMITS.TITLE_MAX);
  if (!title) {
    return { ok: false, error: 'Ingresá el título de la tarea.' };
  }
  const uniqueIds = Array.from(new Set(params.assigneeIds.filter((id) => isValidEntityId(id))));
  if (uniqueIds.length === 0) {
    return { ok: false, error: 'Asigná la tarea al menos a un empleado.' };
  }
  if (uniqueIds.length > STAGE9_LIMITS.MAX_TASK_ASSIGNEES) {
    return {
      ok: false,
      error: `Podés asignar hasta ${STAGE9_LIMITS.MAX_TASK_ASSIGNEES} empleados por tarea.`,
    };
  }
  const selectedEmps = uniqueIds
    .map((id) => params.employees.find((e) => e.id === id && e.status !== 'inactive'))
    .filter((e): e is Employee => Boolean(e));

  if (selectedEmps.length === 0) {
    return { ok: false, error: 'Ninguno de los empleados seleccionados está activo.' };
  }

  const priority = STAGE9_LIMITS.TASK_PRIORITIES.includes(params.priority as StaffTaskPriority)
    ? (params.priority as StaffTaskPriority)
    : 'medium';

  const dueDateIso = params.dueDateIso.trim();
  if (!STAGE9_LIMITS.DATE_REGEX.test(dueDateIso)) {
    return { ok: false, error: 'La fecha límite debe tener formato AAAA-MM-DD.' };
  }
  const dueTime = params.dueTime?.trim() || '';
  if (dueTime && !STAGE9_LIMITS.TIME_REGEX.test(dueTime)) {
    return { ok: false, error: 'La hora límite debe tener formato HH:mm.' };
  }

  const instructions = sanitizeText(params.instructions, STAGE9_LIMITS.INSTRUCTIONS_MAX);
  const categoryTag = sanitizeText(params.categoryTag, 60);

  const checklist: StaffTaskChecklistItem[] = (params.checklistLabels ?? [])
    .map((raw) => sanitizeText(raw, 140))
    .filter(Boolean)
    .slice(0, STAGE9_LIMITS.MAX_CHECKLIST_ITEMS)
    .map((label, idx) => ({
      id: `chk_${idx + 1}`,
      label,
      done: false,
    }));

  const assigneeUserIds = Array.from(
    new Set(
      selectedEmps
        .map((e) => e.linkedUserId)
        .filter((uid): uid is string => Boolean(uid && isValidEntityId(uid)))
    )
  );

  return {
    ok: true,
    value: {
      title,
      ...(instructions ? { instructions } : {}),
      assigneeEmployeeIds: selectedEmps.map((e) => e.id),
      assigneeNames: selectedEmps.map((e) => e.fullName),
      assigneeUserIds,
      priority,
      dueDateIso,
      ...(dueTime ? { dueTime } : {}),
      status: 'pending',
      ...(categoryTag ? { categoryTag } : {}),
      checklist,
    },
  };
}

export function resolveEffectiveTaskStatus(
  task: Pick<StaffTask, 'status' | 'dueDateIso'>,
  todayIso: string
): StaffTaskStatus {
  // Never mark completed automatically without explicit user action
  if (task.status === 'completed' || task.status === 'cancelled') {
    return task.status;
  }
  if (task.dueDateIso < todayIso) {
    return 'overdue';
  }
  return task.status;
}

export function mergeTaskTemplates(
  persisted: StaffTaskTemplate[]
): Array<Pick<StaffTaskTemplate, 'id' | 'name' | 'categoryTag' | 'items'>> {
  const map = new Map<string, Pick<StaffTaskTemplate, 'id' | 'name' | 'categoryTag' | 'items'>>();
  for (const def of DEFAULT_STAFF_TASK_TEMPLATES) {
    map.set(def.id, { ...def, items: [...def.items] });
  }
  for (const p of persisted) {
    map.set(p.id, {
      id: p.id,
      name: p.name,
      categoryTag: p.categoryTag,
      items: [...p.items],
    });
  }
  return Array.from(map.values());
}

// ============================================================
// 7. Verifiable Employee Commercial Performance
// ============================================================

export interface EmployeePerformanceMetric {
  employeeId: string;
  employeeName: string;
  jobRole: string;
  linkedUserId?: string;
  attributionSourceNote: string;
  attributedSalesCount: number;
  registeredSalesCount: number;
  revenueAttributed: number;
  grossProfitAttributed: number | null;
  averageTicket: number;
  unitsSoldAttributed: number;
  previousPeriodRevenue: number;
  revenueDeltaPct: number | null;
  tasksCompletedCount: number;
  tasksAssignedCount: number;
  workedHoursTotal: number;
  lateArrivalsCount: number;
  absencesCount: number;
}

export function computeEmployeePerformanceMetrics(params: {
  employees: Employee[];
  sales: Sale[];
  salesWithItems?: Array<{ sale: Sale; items: SaleItem[] }>;
  tasks: StaffTask[];
  attendanceRecords: AttendanceRecord[];
  periodDays: number;
  now?: Date;
}): EmployeePerformanceMetric[] {
  const now = params.now ?? new Date();
  const safeDays = Math.max(1, Math.round(params.periodDays));
  const startCurrent = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - (safeDays - 1),
    0,
    0,
    0,
    0
  );
  const startPrevious = new Date(startCurrent.getTime() - safeDays * 24 * 60 * 60 * 1000);
  const startCurrentIso = getTodayIsoDate(startCurrent);

  const itemsBySaleId = new Map<string, SaleItem[]>();
  for (const entry of params.salesWithItems ?? []) {
    if (entry.sale.status === 'voided') continue;
    itemsBySaleId.set(entry.sale.id, entry.items);
  }

  const validSales = params.sales.filter((s) => s.status !== 'voided' && s.createdAt);

  return params.employees.map((emp) => {
    const matchesAttributed = (s: Sale) => {
      if (s.attributedEmployeeId) {
        return s.attributedEmployeeId === emp.id;
      }
      return Boolean(emp.linkedUserId && s.createdBy === emp.linkedUserId);
    };

    const currentAttributedSales = validSales.filter(
      (s) =>
        s.createdAt!.getTime() >= startCurrent.getTime() &&
        s.createdAt!.getTime() <= now.getTime() &&
        matchesAttributed(s)
    );
    const prevAttributedSales = validSales.filter(
      (s) =>
        s.createdAt!.getTime() >= startPrevious.getTime() &&
        s.createdAt!.getTime() < startCurrent.getTime() &&
        matchesAttributed(s)
    );

    const registeredSalesCount = emp.linkedUserId
      ? validSales.filter(
          (s) =>
            s.createdBy === emp.linkedUserId &&
            s.createdAt!.getTime() >= startCurrent.getTime() &&
            s.createdAt!.getTime() <= now.getTime()
        ).length
      : 0;

    // Aggregate revenue without double counting multi-item tickets
    const revenueAttributed = roundMoney(
      currentAttributedSales.reduce((acc, s) => acc + s.total, 0)
    );
    const previousPeriodRevenue = roundMoney(
      prevAttributedSales.reduce((acc, s) => acc + s.total, 0)
    );
    const averageTicket =
      currentAttributedSales.length > 0
        ? roundMoney(revenueAttributed / currentAttributedSales.length)
        : 0;

    let unitsSoldAttributed = 0;
    let profitSum = 0;
    let profitKnownCount = 0;
    for (const s of currentAttributedSales) {
      const items = itemsBySaleId.get(s.id);
      if (!items || items.length === 0) continue;
      profitKnownCount += 1;
      let saleCost = 0;
      for (const it of items) {
        unitsSoldAttributed += it.quantity;
        saleCost += it.quantity * it.unitCost;
      }
      profitSum += s.total - saleCost;
    }

    const revenueDeltaPct =
      previousPeriodRevenue > 0
        ? roundMoney(((revenueAttributed - previousPeriodRevenue) / previousPeriodRevenue) * 100)
        : null;

    const empTasks = params.tasks.filter(
      (t) =>
        t.assigneeEmployeeIds.includes(emp.id) &&
        t.status !== 'cancelled' &&
        t.dueDateIso >= startCurrentIso
    );
    const tasksCompletedCount = empTasks.filter((t) => t.status === 'completed').length;

    const empAtt = params.attendanceRecords.filter(
      (a) => a.employeeId === emp.id && a.workDateIso >= startCurrentIso
    );
    const workedMinutes = empAtt.reduce((acc, a) => acc + (a.workedMinutes ?? 0), 0);
    const lateArrivalsCount = empAtt.filter((a) => (a.lateMinutes ?? 0) > 0).length;
    const absencesCount = empAtt.filter(
      (a) => a.status === 'absent_justified' || a.status === 'absent_unjustified'
    ).length;

    let attributionSourceNote = 'Sin cuenta vinculada ni atribución en POS';
    if (currentAttributedSales.some((s) => s.attributedEmployeeId === emp.id) && emp.linkedUserId) {
      attributionSourceNote = 'Atribución directa en POS + operaciones con usuario vinculado';
    } else if (currentAttributedSales.some((s) => s.attributedEmployeeId === emp.id)) {
      attributionSourceNote = 'Atribución directa de vendedor en POS';
    } else if (emp.linkedUserId) {
      attributionSourceNote = 'Ventas registradas por su cuenta vinculada';
    }

    return {
      employeeId: emp.id,
      employeeName: emp.fullName,
      jobRole: emp.jobRole,
      linkedUserId: emp.linkedUserId,
      attributionSourceNote,
      attributedSalesCount: currentAttributedSales.length,
      registeredSalesCount,
      revenueAttributed,
      grossProfitAttributed: profitKnownCount > 0 ? roundMoney(profitSum) : null,
      averageTicket,
      unitsSoldAttributed: roundMoney(unitsSoldAttributed),
      previousPeriodRevenue,
      revenueDeltaPct,
      tasksCompletedCount,
      tasksAssignedCount: empTasks.length,
      workedHoursTotal: roundMoney(workedMinutes / 60),
      lateArrivalsCount,
      absencesCount,
    };
  });
}

// ============================================================
// 8. Private Staff Economics & Anti-Duplication Accounting
// ============================================================

export interface ValidatedStaffPaymentInput {
  employeeId: string;
  employeeName: string;
  conceptType: StaffPaymentConcept;
  description: string;
  amount: number;
  paymentDate: string;
  status: StaffPaymentStatus;
  paymentMethod: Exclude<PaymentMethod, 'account' | 'split'>;
  notes?: string;
}

export function validateStaffPaymentInput(params: {
  employee: Employee | undefined;
  conceptType: string;
  description: string;
  amount: string | number;
  paymentDate: string;
  status: string;
  paymentMethod: string;
  notes?: string;
}): ValidationResult<ValidatedStaffPaymentInput> {
  if (!params.employee) {
    return { ok: false, error: 'Seleccioná un empleado válido.' };
  }
  const conceptType = STAGE9_LIMITS.PAYMENT_CONCEPTS.includes(
    params.conceptType as StaffPaymentConcept
  )
    ? (params.conceptType as StaffPaymentConcept)
    : null;
  if (!conceptType) {
    return { ok: false, error: 'Concepto económico inválido.' };
  }
  const description = sanitizeText(params.description, STAGE9_LIMITS.DESCRIPTION_MAX);
  if (!description) {
    return { ok: false, error: 'Ingresá una descripción del anticipo o pago.' };
  }
  const amount = parseNonNegativeNumber(params.amount);
  if (amount === null || amount <= 0 || amount > SCHEMA_LIMITS.PRICE_MAX) {
    return { ok: false, error: 'El importe debe ser mayor a 0.' };
  }
  const paymentDate = params.paymentDate.trim();
  if (!STAGE9_LIMITS.DATE_REGEX.test(paymentDate)) {
    return { ok: false, error: 'La fecha debe tener formato AAAA-MM-DD.' };
  }
  const status = STAGE9_LIMITS.PAYMENT_STATUSES.includes(params.status as StaffPaymentStatus)
    ? (params.status as StaffPaymentStatus)
    : 'paid';
  const paymentMethod = STAGE9_LIMITS.PAYMENT_METHODS.includes(
    params.paymentMethod as Exclude<PaymentMethod, 'account' | 'split'>
  )
    ? (params.paymentMethod as Exclude<PaymentMethod, 'account' | 'split'>)
    : 'cash';

  const notes = sanitizeText(params.notes, STAGE9_LIMITS.NOTES_MAX);

  return {
    ok: true,
    value: {
      employeeId: params.employee.id,
      employeeName: params.employee.fullName,
      conceptType,
      description,
      amount: roundMoney(amount),
      paymentDate,
      status,
      paymentMethod,
      ...(notes ? { notes } : {}),
    },
  };
}

export interface StaffAccountingLinkValidation {
  canLinkCash: boolean;
  canLinkExpense: boolean;
  blockReason?: string;
}

export function checkStaffPaymentAccountingEligibility(params: {
  payment: Pick<
    StaffPayment,
    'status' | 'linkedCashMovementId' | 'linkedExpenseId' | 'amount'
  >;
  linkCashMovement: boolean;
  linkExpense: boolean;
  hasOpenCashSession: boolean;
}): StaffAccountingLinkValidation {
  if (params.payment.status === 'voided') {
    return {
      canLinkCash: false,
      canLinkExpense: false,
      blockReason: 'No se puede contabilizar un movimiento de personal anulado.',
    };
  }
  if (params.linkCashMovement && params.payment.linkedCashMovementId) {
    return {
      canLinkCash: false,
      canLinkExpense: false,
      blockReason: 'Este pago ya tiene un movimiento de Caja vinculado (anti-duplicación).',
    };
  }
  if (params.linkExpense && params.payment.linkedExpenseId) {
    return {
      canLinkCash: false,
      canLinkExpense: false,
      blockReason: 'Este pago ya tiene un Gasto operativo vinculado (anti-duplicación).',
    };
  }
  if (params.linkCashMovement && !params.hasOpenCashSession) {
    return {
      canLinkCash: false,
      canLinkExpense: false,
      blockReason: 'No hay sesión de caja abierta para registrar el egreso de efectivo.',
    };
  }
  return {
    canLinkCash: params.linkCashMovement,
    canLinkExpense: params.linkExpense,
  };
}

export interface EmployeePaymentSummary {
  employeeId: string;
  agreedReferenceAmount: number | null;
  agreedPayFrequency?: StaffPayFrequency;
  paidTotal: number;
  advancesAndLoansTotal: number;
  pendingTotal: number;
  settledTotal: number;
  /** Informational net reference = agreedBaseRemuneration - paidAdvancesOrLoans when monthly/configured */
  remainingReferenceVsPaid: number | null;
}

export function computeEmployeePaymentSummary(params: {
  employee: Employee;
  payments: StaffPayment[];
  monthPrefix?: string; // YYYY-MM
}): EmployeePaymentSummary {
  const relevant = params.payments.filter(
    (p) =>
      p.employeeId === params.employee.id &&
      p.status !== 'voided' &&
      (!params.monthPrefix || p.paymentDate.startsWith(params.monthPrefix))
  );

  let paidTotal = 0;
  let advancesAndLoansTotal = 0;
  let pendingTotal = 0;
  let settledTotal = 0;

  for (const p of relevant) {
    if (p.status === 'paid') {
      paidTotal += p.amount;
      if (p.conceptType === 'advance' || p.conceptType === 'loan') {
        advancesAndLoansTotal += p.amount;
      }
    } else if (p.status === 'pending') {
      pendingTotal += p.amount;
    } else if (p.status === 'settled') {
      settledTotal += p.amount;
    }
  }

  const agreed =
    typeof params.employee.agreedBaseRemuneration === 'number'
      ? params.employee.agreedBaseRemuneration
      : null;

  return {
    employeeId: params.employee.id,
    agreedReferenceAmount: agreed,
    agreedPayFrequency: params.employee.agreedPayFrequency,
    paidTotal: roundMoney(paidTotal),
    advancesAndLoansTotal: roundMoney(advancesAndLoansTotal),
    pendingTotal: roundMoney(pendingTotal),
    settledTotal: roundMoney(settledTotal),
    remainingReferenceVsPaid:
      agreed !== null ? roundMoney(agreed - paidTotal) : null,
  };
}

// ============================================================
// 9. Dashboard KPIs & Staff Notifications
// ============================================================

export interface StaffDashboardOverview {
  activeEmployeesCount: number;
  absentOrOnLeaveCount: number;
  suspendedCount: number;
  inactiveCount: number;
  currentlyWorkingCount: number;
  upcomingShifts: WorkSchedule[];
  pendingTasksCount: number;
  overdueTasksCount: number;
  pendingRequestsCount: number;
  pendingCorrectionsCount: number;
}

export function computeStaffDashboardOverview(params: {
  employees: Employee[];
  schedules: WorkSchedule[];
  attendanceRecords: AttendanceRecord[];
  tasks: StaffTask[];
  requests: StaffRequest[];
  todayIso?: string;
}): StaffDashboardOverview {
  const todayIso = params.todayIso ?? getTodayIsoDate();

  const activeEmployeesCount = params.employees.filter((e) => e.status === 'active').length;
  const onLeaveIds = new Set(
    params.employees.filter((e) => e.status === 'on_leave').map((e) => e.id)
  );
  const absentTodayIds = new Set(
    params.attendanceRecords
      .filter(
        (a) =>
          a.workDateIso === todayIso &&
          (a.status === 'absent_justified' || a.status === 'absent_unjustified')
      )
      .map((a) => a.employeeId)
  );
  const absentOrOnLeaveCount = new Set([...onLeaveIds, ...absentTodayIds]).size;

  const suspendedCount = params.employees.filter((e) => e.status === 'suspended').length;
  const inactiveCount = params.employees.filter((e) => e.status === 'inactive').length;

  const currentlyWorkingCount = new Set(
    params.attendanceRecords
      .filter((a) => a.status === 'open')
      .map((a) => a.employeeId)
  ).size;

  const upcomingShifts = params.schedules
    .filter((s) => s.dateIso >= todayIso)
    .sort((a, b) =>
      a.dateIso !== b.dateIso
        ? a.dateIso.localeCompare(b.dateIso)
        : a.startTime.localeCompare(b.startTime)
    )
    .slice(0, 6);

  const activeTasks = params.tasks.filter(
    (t) => t.status !== 'completed' && t.status !== 'cancelled'
  );
  const overdueTasksCount = activeTasks.filter(
    (t) => resolveEffectiveTaskStatus(t, todayIso) === 'overdue'
  ).length;
  const pendingRequestsCount = params.requests.filter((r) => r.status === 'pending').length;
  const pendingCorrectionsCount = params.attendanceRecords.filter(
    (a) => a.correctionStatus === 'pending'
  ).length;

  return {
    activeEmployeesCount,
    absentOrOnLeaveCount,
    suspendedCount,
    inactiveCount,
    currentlyWorkingCount,
    upcomingShifts,
    pendingTasksCount: activeTasks.length,
    overdueTasksCount,
    pendingRequestsCount,
    pendingCorrectionsCount,
  };
}

export interface StaffNotificationCandidate {
  dedupKey: string;
  targetEmployeeId?: string;
  targetUserId?: string;
  recipientScope: 'admin' | 'employee';
  category: StaffNotification['category'];
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
}

export function generateStaffNotificationCandidates(params: {
  employees: Employee[];
  schedules: WorkSchedule[];
  attendanceRecords: AttendanceRecord[];
  tasks: StaffTask[];
  requests: StaffRequest[];
  todayIso?: string;
}): StaffNotificationCandidate[] {
  const todayIso = params.todayIso ?? getTodayIsoDate();
  const candidates: StaffNotificationCandidate[] = [];

  for (const r of params.requests) {
    if (r.status === 'pending') {
      candidates.push({
        dedupKey: `staff_req_pending_${r.id}`,
        recipientScope: 'admin',
        category: 'staff_alert',
        title: `Solicitud pendiente de ${r.employeeName}`,
        message: `${r.startDateIso}: ${r.reason.slice(0, 90)}`,
        entityType: 'staffRequest',
        entityId: r.id,
      });
    } else if (r.status === 'approved' || r.status === 'rejected') {
      candidates.push({
        dedupKey: `staff_req_resolved_${r.id}_${r.status}`,
        targetEmployeeId: r.employeeId,
        ...(r.linkedUserId ? { targetUserId: r.linkedUserId } : {}),
        recipientScope: 'employee',
        category: 'request_update',
        title: `Solicitud ${r.status === 'approved' ? 'aprobada' : 'rechazada'}`,
        message: `${r.startDateIso}${r.resolutionNotes ? ` · ${r.resolutionNotes.slice(0, 100)}` : ''}`,
        entityType: 'staffRequest',
        entityId: r.id,
      });
    }
  }

  for (const att of params.attendanceRecords) {
    if (att.status === 'open' && att.workDateIso < todayIso) {
      candidates.push({
        dedupKey: `staff_att_incomplete_${att.id}`,
        targetEmployeeId: att.employeeId,
        ...(att.linkedUserId ? { targetUserId: att.linkedUserId } : {}),
        recipientScope: 'admin',
        category: 'attendance_incomplete',
        title: `Fichaje sin salida: ${att.employeeName}`,
        message: `La jornada del ${att.workDateIso} quedó abierta sin marcar egreso.`,
        entityType: 'attendance',
        entityId: att.id,
      });
    }
    if (att.correctionStatus === 'pending') {
      candidates.push({
        dedupKey: `staff_att_corr_${att.id}`,
        targetEmployeeId: att.employeeId,
        recipientScope: 'admin',
        category: 'staff_alert',
        title: `Corrección de asistencia pendiente`,
        message: `${att.employeeName} (${att.workDateIso}): ${att.correctionReason || 'Revisión requerida'}`,
        entityType: 'attendance',
        entityId: att.id,
      });
    }
  }

  for (const t of params.tasks) {
    if (t.status === 'completed' || t.status === 'cancelled') continue;
    const eff = resolveEffectiveTaskStatus(t, todayIso);
    if (eff === 'overdue' || t.dueDateIso === todayIso) {
      candidates.push({
        dedupKey: `staff_task_due_${t.id}_${todayIso}`,
        recipientScope: 'admin',
        category: 'task_due',
        title: eff === 'overdue' ? `Tarea vencida: ${t.title}` : `Tarea para hoy: ${t.title}`,
        message: `Responsables: ${t.assigneeNames.join(', ')} · vence ${t.dueDateIso}.`,
        entityType: 'staffTask',
        entityId: t.id,
      });
    }
    t.assigneeEmployeeIds.forEach((empId, idx) => {
      const emp = params.employees.find((e) => e.id === empId);
      candidates.push({
        dedupKey: `staff_task_assigned_${t.id}_${empId}`,
        targetEmployeeId: empId,
        ...(emp?.linkedUserId ? { targetUserId: emp.linkedUserId } : {}),
        recipientScope: 'employee',
        category: 'task_assigned',
        title: `Tarea asignada: ${t.title}`,
        message: `Vence ${t.dueDateIso}${t.dueTime ? ` ${t.dueTime}` : ''}.`,
        entityType: 'staffTask',
        entityId: t.id,
      });
    });
  }

  for (const s of params.schedules) {
    if (s.dateIso >= todayIso) {
      const emp = params.employees.find((e) => e.id === s.employeeId);
      candidates.push({
        dedupKey: `staff_shift_${s.id}_${s.dateIso}_${s.startTime}`,
        targetEmployeeId: s.employeeId,
        ...(emp?.linkedUserId ? { targetUserId: emp.linkedUserId } : {}),
        recipientScope: 'employee',
        category: s.changeHistory.length > 1 ? 'shift_changed' : 'shift_assigned',
        title:
          s.changeHistory.length > 1
            ? `Cambio en tu turno (${s.dateIso})`
            : `Turno programado (${s.dateIso})`,
        message: `${s.startTime} a ${s.endTime}${s.shiftRole ? ` · ${s.shiftRole}` : ''}.`,
        entityType: 'workSchedule',
        entityId: s.id,
      });
    }
  }

  return candidates;
}

export function canRoleViewPaymentConcept(role: MemberRole | undefined): boolean {
  return role === 'owner' || role === 'admin';
}
