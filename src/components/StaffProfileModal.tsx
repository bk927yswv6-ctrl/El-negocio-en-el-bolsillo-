import React from 'react';
import {
  AlertCircle,
  CalendarDays,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  DollarSign,
  Lock,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  ShieldAlert,
  TrendingUp,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import {
  ATTENDANCE_STATUS_LABELS,
  canViewStaffEconomics,
  EMPLOYEE_STATUS_LABELS,
  LABOR_CALCULATION_KIND_LABELS,
  PAY_FREQUENCY_LABELS,
  STAFF_PAYMENT_CONCEPT_LABELS,
  STAFF_PAYMENT_STATUS_LABELS,
  STAFF_REQUEST_STATUS_LABELS,
  STAFF_REQUEST_TYPE_LABELS,
  STAFF_TASK_STATUS_LABELS,
  WORKDAY_TYPE_LABELS,
  type AttendanceRecord,
  type Employee,
  type MemberRole,
  type StaffLaborEstimation,
  type StaffPayment,
  type StaffRequest,
  type StaffTask,
  type SupportedCurrency,
  type WorkSchedule,
} from '../domain/types';
import { formatMoney } from '../domain/validation';
import {
  computeEmployeePaymentSummary,
  formatMinutesAsHours,
  resolveEffectiveTaskStatus,
  type EmployeePerformanceMetric,
} from '../domain/stage9Staff';
import { computeSeniorityBreakdown } from '../domain/stage9LaborCalculators';
import { getTodayIsoDate } from '../domain/stage2Validation';
import { useRegisterLevel3Back } from './NavigationBackContext';

interface StaffProfileModalProps {
  employee: Employee | null;
  currency: SupportedCurrency;
  role: MemberRole;
  schedules: WorkSchedule[];
  attendanceRecords: AttendanceRecord[];
  tasks: StaffTask[];
  requests: StaffRequest[];
  payments: StaffPayment[];
  laborEstimations?: StaffLaborEstimation[];
  performance?: EmployeePerformanceMetric;
  onClose: () => void;
  onEdit: (emp: Employee) => void;
  onToggleInactive: (emp: Employee) => void;
  onSendWhatsApp: (emp: Employee) => void;
  onSimulateLabor?: (emp: Employee) => void;
}

const STATUS_BADGE: Record<Employee['status'], string> = {
  active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  on_leave: 'bg-amber-50 text-amber-800 border-amber-200',
  suspended: 'bg-red-50 text-red-700 border-red-200',
  inactive: 'bg-slate-100 text-slate-600 border-slate-200',
};

function formatDateTimeShort(d: Date | null | undefined): string {
  if (!d) return '—';
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export const StaffProfileModal: React.FC<StaffProfileModalProps> = ({
  employee,
  currency,
  role,
  schedules,
  attendanceRecords,
  tasks,
  requests,
  payments,
  laborEstimations = [],
  performance,
  onClose,
  onEdit,
  onToggleInactive,
  onSendWhatsApp,
  onSimulateLabor,
}) => {
  useRegisterLevel3Back(Boolean(employee), 'staff-profile-360-modal', onClose);

  if (!employee) return null;

  const todayIso = getTodayIsoDate();
  const showEconomics = canViewStaffEconomics(role);
  const seniority = computeSeniorityBreakdown(employee.hireDate, todayIso);

  const empSchedules = schedules
    .filter((s) => s.employeeId === employee.id && s.dateIso >= todayIso)
    .slice(0, 5);
  const empAttendance = attendanceRecords
    .filter((a) => a.employeeId === employee.id)
    .slice(0, 6);
  const empTasks = tasks
    .filter((t) => t.assigneeEmployeeIds.includes(employee.id))
    .slice(0, 5);
  const empRequests = requests
    .filter((r) => r.employeeId === employee.id)
    .slice(0, 5);
  const empPayments = showEconomics
    ? payments.filter((p) => p.employeeId === employee.id).slice(0, 6)
    : [];
  const empLaborEstimations = showEconomics
    ? laborEstimations.filter((est) => est.employeeId === employee.id).slice(0, 4)
    : [];
  const paySummary = showEconomics
    ? computeEmployeePaymentSummary({
        employee,
        payments,
        monthPrefix: todayIso.slice(0, 7),
      })
    : null;

  const initials = employee.fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-profile-360-title"
      data-testid="staff-profile-360-modal"
    >
      <div className="w-full sm:max-w-3xl rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-3.5 min-w-0">
            {employee.photoUrl && employee.photoUrl.startsWith('https://') ? (
              <img
                src={employee.photoUrl}
                alt={employee.fullName}
                referrerPolicy="no-referrer"
                className="h-14 w-14 rounded-2xl object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="h-14 w-14 rounded-2xl bg-sky-100 text-[#0284c7] font-extrabold text-lg flex items-center justify-center border border-sky-200 shrink-0">
                {initials || 'EM'}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="staff-profile-360-title"
                  className="text-lg font-extrabold text-slate-900 truncate"
                >
                  {employee.fullName}
                </h2>
                <span
                  className={`text-[11px] font-bold border rounded-lg px-2 py-0.5 ${STATUS_BADGE[employee.status]}`}
                >
                  {EMPLOYEE_STATUS_LABELS[employee.status]}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                {employee.jobRole} · {WORKDAY_TYPE_LABELS[employee.workdayType]} · Ingreso:{' '}
                {employee.hireDate}
                {seniority.valid
                  ? ` · Antigüedad: ${seniority.completedYears} a ${seniority.remainingMonths} m`
                  : ''}
              </p>
              {employee.linkedUserId && (
                <p className="text-[11px] text-[#0284c7] font-semibold mt-0.5 inline-flex items-center gap-1">
                  <UserCheck className="h-3.5 w-3.5" />
                  Cuenta ENB vinculada ({employee.linkedUserEmail || employee.linkedUserId})
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ficha de empleado"
            className="h-10 w-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-200/70 shrink-0 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onEdit(employee)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px] cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
              Editar ficha
            </button>
            <button
              type="button"
              onClick={() => onSendWhatsApp(employee)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 min-h-[38px] cursor-pointer"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Comunicar por WhatsApp
            </button>
            <button
              type="button"
              onClick={() => onToggleInactive(employee)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px] cursor-pointer"
            >
              <UserX className="h-3.5 w-3.5 text-amber-600" />
              {employee.status === 'inactive' ? 'Reactivar legajo' : 'Dar de baja lógica'}
            </button>
          </div>

          {/* General & Contact Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-1.5">
              <div className="font-bold text-slate-800">Contacto y jornada habitual</div>
              <div className="flex items-center gap-1.5 text-slate-600">
                <Phone className="h-3.5 w-3.5 text-slate-400" />
                <span>{employee.phone || 'Sin teléfono cargado'}</span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-600">
                <Mail className="h-3.5 w-3.5 text-slate-400" />
                <span>{employee.email || 'Sin correo cargado'}</span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-600">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                <span>{employee.regularSchedule || 'Sin horario habitual fijo'}</span>
              </div>
              {employee.internalNotes && (
                <p className="pt-1 text-slate-600 border-t border-slate-200/70">
                  <strong>Notas:</strong> {employee.internalNotes}
                </p>
              )}
            </div>

            {/* Performance Snapshot */}
            <div className="rounded-xl bg-sky-50/60 border border-sky-200/70 p-3.5 space-y-1.5">
              <div className="font-bold text-sky-900 flex items-center gap-1.5">
                <TrendingUp className="h-4 w-4 text-[#0284c7]" />
                Desempeño verificable (últimos 30 días)
              </div>
              {performance ? (
                <>
                  <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums">
                    <div>
                      <div className="text-[11px] text-slate-500">Ventas atribuidas</div>
                      <div className="text-sm font-extrabold text-slate-900">
                        {performance.attributedSalesCount} (
                        {formatMoney(performance.revenueAttributed, currency)})
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Horas registradas</div>
                      <div className="text-sm font-extrabold text-slate-900">
                        {performance.workedHoursTotal} h
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Tareas cumplidas</div>
                      <div className="text-sm font-extrabold text-slate-900">
                        {performance.tasksCompletedCount}/{performance.tasksAssignedCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Tardanzas / Ausencias</div>
                      <div className="text-sm font-extrabold text-slate-900">
                        {performance.lateArrivalsCount} / {performance.absencesCount}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500 pt-1">
                    Fuente: {performance.attributionSourceNote}
                  </div>
                </>
              ) : (
                <p className="text-slate-500">Sin movimientos comerciales recientes.</p>
              )}
            </div>
          </div>

          {/* Private Staff Economics (Strictly Owner & Admin ONLY) */}
          {showEconomics ? (
            <section
              data-testid="profile-private-economics"
              className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#1E3A8A]">
                  <Lock className="h-3.5 w-3.5 text-[#2563EB]" />
                  Economía interna del empleado (privado Dueño / Admin)
                </div>
                {paySummary?.agreedReferenceAmount !== null && paySummary && (
                  <span className="text-xs font-bold text-[#1E3A8A] tabular-nums">
                    Base acordada: {formatMoney(paySummary.agreedReferenceAmount, currency)}{' '}
                    {paySummary.agreedPayFrequency
                      ? `(${PAY_FREQUENCY_LABELS[paySummary.agreedPayFrequency]})`
                      : ''}
                  </span>
                )}
              </div>

              {paySummary && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                  <div className="rounded-lg bg-white border border-blue-100 p-2.5">
                    <div className="text-slate-500">Pagado del mes</div>
                    <div className="font-extrabold text-slate-900">
                      {formatMoney(paySummary.paidTotal, currency)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-blue-100 p-2.5">
                    <div className="text-slate-500">Anticipos / Adelantos</div>
                    <div className="font-extrabold text-amber-700">
                      {formatMoney(paySummary.advancesAndLoansTotal, currency)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-blue-100 p-2.5">
                    <div className="text-slate-500">Pendiente</div>
                    <div className="font-extrabold text-slate-800">
                      {formatMoney(paySummary.pendingTotal, currency)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-blue-100 p-2.5">
                    <div className="text-slate-500">Diferencia vs. base</div>
                    <div className="font-extrabold text-[#1E3A8A]">
                      {paySummary.remainingReferenceVsPaid !== null
                        ? formatMoney(paySummary.remainingReferenceVsPaid, currency)
                        : 'Sin base cargada'}
                    </div>
                  </div>
                </div>
              )}

              {empPayments.length > 0 ? (
                <div className="divide-y divide-blue-100 bg-white rounded-lg border border-blue-100">
                  {empPayments.map((p) => (
                    <div
                      key={p.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-900">
                          {STAFF_PAYMENT_CONCEPT_LABELS[p.conceptType]}
                        </span>{' '}
                        <span className="text-slate-500">· {p.description}</span>
                        <div className="text-[11px] text-slate-400">
                          {p.paymentDate} · {STAFF_PAYMENT_STATUS_LABELS[p.status]}
                        </div>
                      </div>
                      <div className="font-extrabold text-slate-900 tabular-nums shrink-0">
                        {formatMoney(p.amount, currency)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 flex items-center gap-1.5">
                  <DollarSign className="h-3.5 w-3.5 text-slate-400" />
                  No hay adelantos ni pagos registrados para este empleado.
                </p>
              )}

              <div className="pt-2 border-t border-blue-200/70 flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-[#1E3A8A]">
                  {empLaborEstimations.length > 0
                    ? `${empLaborEstimations.length} estimación(es) laboral(es) guardada(s)`
                    : 'Sin estimaciones laborales guardadas para este legajo.'}
                </div>
                {onSimulateLabor && (
                  <button
                    type="button"
                    data-testid="profile-simulate-labor-btn"
                    onClick={() => onSimulateLabor(employee)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 py-2 text-xs font-bold text-white hover:bg-[#1E3A8A] min-h-[38px] cursor-pointer"
                  >
                    <Calculator className="h-3.5 w-3.5" />
                    Simular salario / liquidación
                  </button>
                )}
              </div>

              {empLaborEstimations.length > 0 && (
                <div className="divide-y divide-blue-100 bg-white rounded-lg border border-blue-100">
                  {empLaborEstimations.map((est) => (
                    <div
                      key={est.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {LABOR_CALCULATION_KIND_LABELS[est.kind]} · {est.periodLabel}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {est.cctName} · Información orientativa
                        </div>
                      </div>
                      <div className="font-extrabold text-[#1E3A8A] tabular-nums shrink-0">
                        {formatMoney(est.totalEstimated, currency)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : (
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-500 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-slate-400 shrink-0" />
              <span>
                Los datos de remuneración, anticipos y pagos del personal son visibles únicamente para Dueño y Administrador.
              </span>
            </div>
          )}

          {/* Schedules, Attendance, Tasks, Requests */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <section className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                <CalendarDays className="h-4 w-4 text-[#0284c7]" />
                Próximos turnos ({empSchedules.length})
              </div>
              {empSchedules.length === 0 ? (
                <p className="text-slate-500">Sin turnos asignados a partir de hoy.</p>
              ) : (
                <div className="space-y-1.5">
                  {empSchedules.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-lg bg-slate-50 px-2.5 py-2 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">
                          {s.dateIso} · {s.startTime}–{s.endTime}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {s.shiftRole || employee.jobRole}
                          {s.replacementEmployeeName
                            ? ` · Reemplazo: ${s.replacementEmployeeName}`
                            : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-[#0284c7]" />
                Asistencias recientes ({empAttendance.length})
              </div>
              {empAttendance.length === 0 ? (
                <p className="text-slate-500">Sin marcas registradas aún.</p>
              ) : (
                <div className="space-y-1.5">
                  {empAttendance.map((a) => (
                    <div
                      key={a.id}
                      className="rounded-lg bg-slate-50 px-2.5 py-2 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">
                          {a.workDateIso} · {ATTENDANCE_STATUS_LABELS[a.status]}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Ent: {formatDateTimeShort(a.checkInAt)} · Sal:{' '}
                          {formatDateTimeShort(a.checkOutAt)}
                        </div>
                      </div>
                      <span className="font-bold tabular-nums text-slate-800">
                        {a.workedMinutes ? formatMinutesAsHours(a.workedMinutes) : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                <ClipboardCheck className="h-4 w-4 text-[#0284c7]" />
                Tareas recientes ({empTasks.length})
              </div>
              {empTasks.length === 0 ? (
                <p className="text-slate-500">Sin tareas asignadas.</p>
              ) : (
                <div className="space-y-1.5">
                  {empTasks.map((t) => {
                    const eff = resolveEffectiveTaskStatus(t, todayIso);
                    return (
                      <div
                        key={t.id}
                        className="rounded-lg bg-slate-50 px-2.5 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{t.title}</div>
                          <div className="text-[11px] text-slate-500">Vence: {t.dueDateIso}</div>
                        </div>
                        <span className="text-[11px] font-bold text-slate-700 shrink-0">
                          {STAFF_TASK_STATUS_LABELS[eff]}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                {empRequests.some((r) => r.status === 'pending') ? (
                  <AlertCircle className="h-4 w-4 text-amber-600" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                )}
                Solicitudes y licencias ({empRequests.length})
              </div>
              {empRequests.length === 0 ? (
                <p className="text-slate-500">Sin solicitudes presentadas.</p>
              ) : (
                <div className="space-y-1.5">
                  {empRequests.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-lg bg-slate-50 px-2.5 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {STAFF_REQUEST_TYPE_LABELS[r.type]} ({r.startDateIso})
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{r.reason}</div>
                      </div>
                      <span className="text-[11px] font-bold text-slate-700 shrink-0">
                        {STAFF_REQUEST_STATUS_LABELS[r.status]}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
