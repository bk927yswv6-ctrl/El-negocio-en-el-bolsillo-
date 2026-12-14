import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Copy,
  CreditCard,
  DollarSign,
  Edit3,
  Lock,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  ATTENDANCE_STATUS_LABELS,
  canManageStaff,
  canViewStaffEconomics,
  CORRECTION_STATUS_LABELS,
  EMPLOYEE_STATUS_LABELS,
  PAY_FREQUENCY_LABELS,
  PAYMENT_METHOD_LABELS,
  STAFF_PAYMENT_CONCEPT_LABELS,
  STAFF_PAYMENT_STATUS_LABELS,
  STAFF_REQUEST_STATUS_LABELS,
  STAFF_REQUEST_TYPE_LABELS,
  STAFF_TASK_PRIORITY_LABELS,
  STAFF_TASK_STATUS_LABELS,
  WORKDAY_TYPE_LABELS,
  type AttendanceRecord,
  type Business,
  type BusinessSubscription,
  type CashSession,
  type Employee,
  type EmployeeStatus,
  type LaborScaleOverride,
  type MemberRole,
  type PaymentMethod,
  type Sale,
  type SaleItem,
  type StaffLaborEstimation,
  type StaffNotification,
  type StaffPayFrequency,
  type StaffPayment,
  type StaffPaymentConcept,
  type StaffPaymentStatus,
  type StaffRequest,
  type StaffRequestType,
  type StaffTask,
  type StaffTaskPriority,
  type StaffTaskStatus,
  type StaffTaskTemplate,
  type WorkSchedule,
  type WorkdayType,
} from '../domain/types';
import { formatMoney, SCHEMA_LIMITS } from '../domain/validation';
import { getTodayIsoDate } from '../domain/stage2Validation';
import {
  computeEmployeePaymentSummary,
  computeEmployeePerformanceMetrics,
  computeStaffDashboardOverview,
  evaluateStaffPlanQuota,
  findOpenAttendanceForEmployee,
  formatMinutesAsHours,
  getWeekDateIsos,
  mergeTaskTemplates,
  resolveEffectiveTaskStatus,
  STAGE9_LIMITS,
  validateAttendanceCorrectionRequest,
  validateEmployeeInput,
  validateStaffPaymentInput,
  validateStaffRequestInput,
  validateStaffTaskInput,
  validateWorkScheduleInput,
  type ValidatedEmployeeInput,
  type ValidatedStaffPaymentInput,
  type ValidatedStaffRequestInput,
  type ValidatedStaffTaskInput,
  type ValidatedWorkScheduleInput,
} from '../domain/stage9Staff';
import { renderCommunicationTemplate } from '../domain/stage7Communications';
import type { CopilotCommunicationDraft } from '../domain/stage6Copilot';
import {
  cancelOwnStaffRequest,
  clockInAttendance,
  clockOutAttendance,
  createEmployee,
  createStaffPaymentTransaction,
  createStaffRequest,
  createStaffTask,
  createWorkSchedule,
  deleteLaborEstimation,
  deleteLaborScaleOverride,
  deleteWorkSchedule,
  linkExistingStaffPaymentToAccounting,
  markStaffNotificationRead,
  registerAbsenceRecord,
  requestAttendanceCorrection,
  resolveAttendanceCorrectionTransaction,
  resolveStaffRequest,
  saveLaborEstimation,
  saveLaborScaleOverride,
  saveStaffTaskTemplate,
  updateEmployee,
  updateStaffPaymentStatus,
  updateStaffTaskProgress,
  updateWorkSchedule,
} from '../firebase/staffService';
import { getFriendlyErrorMessage } from '../firebase/errors';
import type { AppTab } from './AppShell';
import { useRegisterLevel3Back } from './NavigationBackContext';
import { StaffProfileModal } from './StaffProfileModal';
import { StaffLaborModuleView } from './StaffLaborModuleView';

export interface StaffIsolatedHandlers {
  onCreateEmployee: (input: ValidatedEmployeeInput) => void;
  onUpdateEmployee: (employeeId: string, input: ValidatedEmployeeInput) => void;
  onCreateSchedule: (input: ValidatedWorkScheduleInput) => void;
  onUpdateSchedule: (schedule: WorkSchedule, input: ValidatedWorkScheduleInput) => void;
  onDeleteSchedule: (scheduleId: string) => void;
  onClockIn: (employee: Employee, matchedSchedule?: WorkSchedule, incidentNote?: string) => void;
  onClockOut: (record: AttendanceRecord, incidentNote?: string) => void;
  onRegisterAbsence: (
    employee: Employee,
    params: { workDateIso: string; justified: boolean; absenceReason: string; matchedSchedule?: WorkSchedule }
  ) => void;
  onRequestCorrection: (
    recordId: string,
    input: { correctionReason: string; correctionRequestedCheckIn?: string; correctionRequestedCheckOut?: string }
  ) => void;
  onResolveCorrection: (
    record: AttendanceRecord,
    decision: 'approved' | 'rejected',
    resolutionNote?: string
  ) => void;
  onCreateRequest: (input: ValidatedStaffRequestInput) => void;
  onResolveRequest: (
    req: StaffRequest,
    decision: 'approved' | 'rejected',
    resolutionNotes?: string
  ) => void;
  onCancelRequest: (requestId: string) => void;
  onCreateTask: (input: ValidatedStaffTaskInput) => void;
  onUpdateTaskProgress: (
    taskId: string,
    patch: { status: StaffTaskStatus; checklist: StaffTask['checklist'] }
  ) => void;
  onSaveTaskTemplate: (tpl: {
    id: string;
    name: string;
    categoryTag: string;
    items: string[];
  }) => void;
  onCreatePayment: (
    input: ValidatedStaffPaymentInput,
    options: { linkCashMovement: boolean; linkExpense: boolean }
  ) => void;
  onLinkPaymentAccounting: (
    payment: StaffPayment,
    options: { linkCashMovement: boolean; linkExpense: boolean }
  ) => void;
  onUpdatePaymentStatus: (paymentId: string, status: StaffPaymentStatus) => void;
  onMarkNotificationRead: (notificationId: string) => void;
  onSaveLaborEstimation?: (
    draft: Omit<StaffLaborEstimation, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
  ) => void;
  onDeleteLaborEstimation?: (estimationId: string) => void;
  onSaveScaleOverride?: (input: {
    existingId?: string;
    cctId: string;
    categoryId: string;
    basicSalary: number;
    nonRemunerativeFixed: number;
    validFrom: string;
    validTo: string;
    sourceReference: string;
  }) => void;
  onDeleteScaleOverride?: (overrideId: string) => void;
}

interface StaffManagementViewProps {
  business: Business;
  userId: string;
  userDisplayName: string;
  role: MemberRole;
  subscription: BusinessSubscription | null;
  employees: Employee[];
  schedules: WorkSchedule[];
  attendanceRecords: AttendanceRecord[];
  requests: StaffRequest[];
  tasks: StaffTask[];
  taskTemplates: StaffTaskTemplate[];
  payments: StaffPayment[];
  laborEstimations?: StaffLaborEstimation[];
  laborScaleOverrides?: LaborScaleOverride[];
  notifications: StaffNotification[];
  sales: Sale[];
  salesWithItems?: Array<{ sale: Sale; items: SaleItem[] }>;
  openCashSession: CashSession | null;
  onNavigateTab: (tab: AppTab) => void;
  onOpenCommunicationDraft?: (draft: CopilotCommunicationDraft) => void;
  isolatedMode?: boolean;
  isolatedHandlers?: StaffIsolatedHandlers;
}

type StaffSubTab =
  | 'overview'
  | 'employees'
  | 'schedules'
  | 'attendance'
  | 'requests'
  | 'tasks'
  | 'performance'
  | 'economics'
  | 'labor';

const DAY_SHORT_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function formatTimeOnly(d: Date | null | undefined): string {
  if (!d) return '—';
  return new Intl.DateTimeFormat('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function addDaysIso(baseIso: string, days: number): string {
  const base = new Date(`${baseIso}T00:00:00`);
  base.setDate(base.getDate() + days);
  return getTodayIsoDate(base);
}

export const StaffManagementView: React.FC<StaffManagementViewProps> = ({
  business,
  userId,
  userDisplayName,
  role,
  subscription,
  employees,
  schedules,
  attendanceRecords,
  requests,
  tasks,
  taskTemplates,
  payments,
  laborEstimations = [],
  laborScaleOverrides = [],
  notifications,
  sales,
  salesWithItems,
  openCashSession,
  onNavigateTab,
  onOpenCommunicationDraft,
  isolatedMode = false,
  isolatedHandlers,
}) => {
  const todayIso = getTodayIsoDate();
  const isManager = canManageStaff(role);
  const canSeeEconomics = canViewStaffEconomics(role);

  const [subTab, setSubTab] = useState<StaffSubTab>('overview');
  const [prefillLaborEmpId, setPrefillLaborEmpId] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackInfo, setFeedbackInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Employee Directory & Form Modal
  const [empSearch, setEmpSearch] = useState('');
  const [empStatusFilter, setEmpStatusFilter] = useState<EmployeeStatus | 'all_active' | 'all'>('all_active');
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [profileEmp, setProfileEmp] = useState<Employee | null>(null);

  const [formName, setFormName] = useState('');
  const [formJobRole, setFormJobRole] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhotoUrl, setFormPhotoUrl] = useState('');
  const [formHireDate, setFormHireDate] = useState(todayIso);
  const [formWorkdayType, setFormWorkdayType] = useState<WorkdayType>('full_time');
  const [formRegularSchedule, setFormRegularSchedule] = useState('');
  const [formStatus, setFormStatus] = useState<EmployeeStatus>('active');
  const [formInternalNotes, setFormInternalNotes] = useState('');
  const [formLinkedUid, setFormLinkedUid] = useState('');
  const [formLinkedEmail, setFormLinkedEmail] = useState('');
  const [formAgreedRemun, setFormAgreedRemun] = useState('');
  const [formAgreedFreq, setFormAgreedFreq] = useState<StaffPayFrequency>('monthly');

  useRegisterLevel3Back(empModalOpen, 'staff-employee-form-modal', () => {
    setEmpModalOpen(false);
    setEditingEmp(null);
  });

  // Schedules State
  const [weekAnchorIso, setWeekAnchorIso] = useState(todayIso);
  const [editingSchedule, setEditingSchedule] = useState<WorkSchedule | null>(null);
  const [schEmployeeId, setSchEmployeeId] = useState('');
  const [schDateIso, setSchDateIso] = useState(todayIso);
  const [schStartTime, setSchStartTime] = useState('09:00');
  const [schEndTime, setSchEndTime] = useState('17:00');
  const [schBreakMin, setSchBreakMin] = useState('30');
  const [schRole, setSchRole] = useState('');
  const [schReplacementId, setSchReplacementId] = useState('');
  const [schNotes, setSchNotes] = useState('');
  const [expandedScheduleHistoryId, setExpandedScheduleHistoryId] = useState<string | null>(null);

  // Attendance & Corrections State
  const [attSelectedEmpId, setAttSelectedEmpId] = useState('');
  const [attNote, setAttNote] = useState('');
  const [absDateIso, setAbsDateIso] = useState(todayIso);
  const [absJustified, setAbsJustified] = useState(true);
  const [absReason, setAbsReason] = useState('');
  const [correctingRecord, setCorrectingRecord] = useState<AttendanceRecord | null>(null);
  const [corrIn, setCorrIn] = useState('');
  const [corrOut, setCorrOut] = useState('');
  const [corrReason, setCorrReason] = useState('');
  const [reviewingRecord, setReviewingRecord] = useState<AttendanceRecord | null>(null);
  const [reviewNote, setReviewNote] = useState('');

  useRegisterLevel3Back(Boolean(correctingRecord), 'staff-attendance-corr-modal', () =>
    setCorrectingRecord(null)
  );
  useRegisterLevel3Back(Boolean(reviewingRecord), 'staff-attendance-review-modal', () =>
    setReviewingRecord(null)
  );

  // Requests State
  const [reqEmpId, setReqEmpId] = useState('');
  const [reqType, setReqType] = useState<StaffRequestType>('day_off');
  const [reqStartDate, setReqStartDate] = useState(todayIso);
  const [reqEndDate, setReqEndDate] = useState('');
  const [reqTargetEmpId, setReqTargetEmpId] = useState('');
  const [reqReason, setReqReason] = useState('');
  const [reqResolutionNoteMap, setReqResolutionNoteMap] = useState<Record<string, string>>({});

  // Tasks & Templates State
  const [taskTitle, setTaskTitle] = useState('');
  const [taskInstructions, setTaskInstructions] = useState('');
  const [taskAssignees, setTaskAssignees] = useState<string[]>([]);
  const [taskPriority, setTaskPriority] = useState<StaffTaskPriority>('medium');
  const [taskDueDate, setTaskDueDate] = useState(todayIso);
  const [taskDueTime, setTaskDueTime] = useState('18:00');
  const [taskCategoryTag, setTaskCategoryTag] = useState('');
  const [taskChecklistRaw, setTaskChecklistRaw] = useState('');
  const [taskFilter, setTaskFilter] = useState<'active' | 'completed' | 'all'>('active');
  const [templateEditorOpen, setTemplateEditorOpen] = useState(false);
  const [editingTplId, setEditingTplId] = useState('tpl_apertura');
  const [editingTplName, setEditingTplName] = useState('');
  const [editingTplCategory, setEditingTplCategory] = useState('');
  const [editingTplItemsText, setEditingTplItemsText] = useState('');

  useRegisterLevel3Back(templateEditorOpen, 'staff-task-template-modal', () =>
    setTemplateEditorOpen(false)
  );

  // Performance State
  const [perfDays, setPerfDays] = useState<7 | 30 | 90>(30);

  // Private Staff Economics State
  const [payEmpId, setPayEmpId] = useState('');
  const [payConcept, setPayConcept] = useState<StaffPaymentConcept>('advance');
  const [payDesc, setPayDesc] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayIso);
  const [payMethod, setPayMethod] = useState<Exclude<PaymentMethod, 'account' | 'split'>>('cash');
  const [payStatus, setPayStatus] = useState<StaffPaymentStatus>('paid');
  const [payNotes, setPayNotes] = useState('');
  const [payLinkCash, setPayLinkCash] = useState(false);
  const [payLinkExpense, setPayLinkExpense] = useState(true);
  const [copiedUid, setCopiedUid] = useState(false);

  const quota = useMemo(
    () => evaluateStaffPlanQuota({ subscription, employees }),
    [subscription, employees]
  );

  const overview = useMemo(
    () =>
      computeStaffDashboardOverview({
        employees,
        schedules,
        attendanceRecords,
        tasks,
        requests,
        todayIso,
      }),
    [employees, schedules, attendanceRecords, tasks, requests, todayIso]
  );

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status !== 'inactive'),
    [employees]
  );

  const ownEmployee = useMemo(
    () => employees.find((e) => e.linkedUserId === userId) ?? null,
    [employees, userId]
  );

  const mergedTemplates = useMemo(
    () => mergeTaskTemplates(taskTemplates),
    [taskTemplates]
  );

  const performanceList = useMemo(
    () =>
      computeEmployeePerformanceMetrics({
        employees: activeEmployees,
        sales,
        salesWithItems,
        tasks,
        attendanceRecords,
        periodDays: perfDays,
      }),
    [activeEmployees, sales, salesWithItems, tasks, attendanceRecords, perfDays]
  );

  const weekDateIsos = useMemo(() => getWeekDateIsos(weekAnchorIso), [weekAnchorIso]);

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    return employees.filter((e) => {
      if (empStatusFilter === 'all_active' && e.status === 'inactive') return false;
      if (
        empStatusFilter !== 'all' &&
        empStatusFilter !== 'all_active' &&
        e.status !== empStatusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        e.fullName.toLowerCase().includes(q) ||
        e.jobRole.toLowerCase().includes(q) ||
        (e.phone && e.phone.toLowerCase().includes(q))
      );
    });
  }, [employees, empSearch, empStatusFilter]);

  const visibleTabs = useMemo(() => {
    const base: Array<{ id: StaffSubTab; label: string; badge?: number }> = [
      { id: 'overview', label: 'Resumen' },
      { id: 'employees', label: 'Empleados', badge: activeEmployees.length },
      { id: 'schedules', label: 'Horarios' },
      { id: 'attendance', label: 'Asistencia', badge: overview.pendingCorrectionsCount || undefined },
      { id: 'requests', label: 'Solicitudes', badge: overview.pendingRequestsCount || undefined },
      { id: 'tasks', label: 'Tareas', badge: overview.pendingTasksCount || undefined },
      { id: 'performance', label: 'Desempeño' },
    ];
    if (canSeeEconomics) {
      base.push({ id: 'economics', label: 'Economía privada' });
      base.push({
        id: 'labor',
        label: 'Sueldos y legislación laboral',
        badge: laborEstimations.length || undefined,
      });
    }
    return base;
  }, [
    activeEmployees.length,
    overview.pendingCorrectionsCount,
    overview.pendingRequestsCount,
    overview.pendingTasksCount,
    canSeeEconomics,
    laborEstimations.length,
  ]);

  const clearFeedback = () => {
    setFeedbackError(null);
    setFeedbackInfo(null);
  };

  const openCreateEmployeeModal = () => {
    clearFeedback();
    setEditingEmp(null);
    setFormName('');
    setFormJobRole('');
    setFormPhone('');
    setFormEmail('');
    setFormPhotoUrl('');
    setFormHireDate(todayIso);
    setFormWorkdayType('full_time');
    setFormRegularSchedule('');
    setFormStatus('active');
    setFormInternalNotes('');
    setFormLinkedUid('');
    setFormLinkedEmail('');
    setFormAgreedRemun('');
    setFormAgreedFreq('monthly');
    setEmpModalOpen(true);
  };

  const openEditEmployeeModal = (emp: Employee) => {
    clearFeedback();
    setEditingEmp(emp);
    setFormName(emp.fullName);
    setFormJobRole(emp.jobRole);
    setFormPhone(emp.phone || '');
    setFormEmail(emp.email || '');
    setFormPhotoUrl(emp.photoUrl || '');
    setFormHireDate(emp.hireDate || todayIso);
    setFormWorkdayType(emp.workdayType);
    setFormRegularSchedule(emp.regularSchedule || '');
    setFormStatus(emp.status);
    setFormInternalNotes(emp.internalNotes || '');
    setFormLinkedUid(emp.linkedUserId || '');
    setFormLinkedEmail(emp.linkedUserEmail || '');
    setFormAgreedRemun(
      emp.agreedBaseRemuneration !== undefined ? String(emp.agreedBaseRemuneration) : ''
    );
    setFormAgreedFreq(emp.agreedPayFrequency || 'monthly');
    setEmpModalOpen(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    if (!editingEmp && !quota.canRegisterMore) {
      setFeedbackError(
        `Tu plan actual (${quota.planName}) permite hasta ${quota.maxRegisteredEmployees} empleado(s) registrado(s).`
      );
      return;
    }

    const parsed = validateEmployeeInput({
      fullName: formName,
      jobRole: formJobRole,
      phone: formPhone,
      email: formEmail,
      photoUrl: formPhotoUrl,
      hireDate: formHireDate,
      workdayType: formWorkdayType,
      regularSchedule: formRegularSchedule,
      status: formStatus,
      internalNotes: formInternalNotes,
      linkedUserId: formLinkedUid,
      linkedUserEmail: formLinkedEmail,
      agreedBaseRemuneration: canSeeEconomics ? formAgreedRemun : undefined,
      agreedPayFrequency: canSeeEconomics && formAgreedRemun ? formAgreedFreq : undefined,
      cctId: editingEmp?.cctId,
      cctCategoryId: editingEmp?.cctCategoryId,
      weeklyHours: editingEmp?.weeklyHours,
    });
    if (!parsed.ok) {
      setFeedbackError(parsed.error);
      return;
    }

    setBusy(true);
    try {
      if (editingEmp) {
        if (isolatedMode && isolatedHandlers) {
          isolatedHandlers.onUpdateEmployee(editingEmp.id, parsed.value);
        } else {
          await updateEmployee(business.id, userId, role, editingEmp.id, parsed.value);
        }
        setFeedbackInfo(`Legajo actualizado para ${parsed.value.fullName}.`);
      } else {
        if (isolatedMode && isolatedHandlers) {
          isolatedHandlers.onCreateEmployee(parsed.value);
        } else {
          await createEmployee(business.id, userId, role, parsed.value);
        }
        setFeedbackInfo(`Empleado ${parsed.value.fullName} registrado correctamente.`);
      }
      setEmpModalOpen(false);
      setEditingEmp(null);
    } catch (err) {
      setFeedbackError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEmployeeInactive = async (emp: Employee) => {
    clearFeedback();
    const nextStatus: EmployeeStatus = emp.status === 'inactive' ? 'active' : 'inactive';
    if (nextStatus === 'active' && !quota.canRegisterMore && emp.status === 'inactive') {
      setFeedbackError(
        `El plan ${quota.planName} alcanzó el tope de ${
          quota.maxRegisteredEmployees === 1
            ? '1 empleado activo'
            : `${quota.maxRegisteredEmployees} empleados activos`
        }.`
      );
      return;
    }
    const input: ValidatedEmployeeInput = {
      fullName: emp.fullName,
      photoUrl: emp.photoUrl,
      phone: emp.phone,
      email: emp.email,
      jobRole: emp.jobRole,
      hireDate: emp.hireDate,
      workdayType: emp.workdayType,
      regularSchedule: emp.regularSchedule,
      status: nextStatus,
      internalNotes: emp.internalNotes,
      linkedUserId: emp.linkedUserId,
      linkedUserEmail: emp.linkedUserEmail,
      agreedBaseRemuneration: emp.agreedBaseRemuneration,
      agreedPayFrequency: emp.agreedPayFrequency,
      cctId: emp.cctId,
      cctCategoryId: emp.cctCategoryId,
      weeklyHours: emp.weeklyHours,
    };
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onUpdateEmployee(emp.id, input);
      } else {
        await updateEmployee(business.id, userId, role, emp.id, input);
      }
      setProfileEmp(null);
      setFeedbackInfo(
        nextStatus === 'inactive'
          ? `${emp.fullName} pasó a baja lógica preservando todo su historial.`
          : `${emp.fullName} fue reactivado.`
      );
    } catch (err) {
      setFeedbackError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenWhatsAppStaff = (
    emp: Pick<Employee, 'id' | 'fullName' | 'phone' | 'email'>,
    templateKey: 'shift_assigned' | 'shift_change' | 'task_assigned' | 'request_update' | 'general_staff' = 'general_staff',
    expectedDate?: string,
    customNote?: string
  ) => {
    if (!onOpenCommunicationDraft) return;
    const rendered = renderCommunicationTemplate(templateKey, {
      businessName: business.name,
      currency: business.currency,
      staffName: emp.fullName,
      expectedDate,
      customNote,
    });
    onOpenCommunicationDraft({
      recipientType: 'staff',
      recipientId: emp.id,
      recipientName: emp.fullName,
      recipientPhone: emp.phone,
      recipientEmail: emp.email,
      category: rendered.category,
      templateKey,
      subject: rendered.subject,
      message: rendered.message,
    });
  };

  // Schedule handlers
  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const emp = employees.find((x) => x.id === (schEmployeeId || activeEmployees[0]?.id));
    const rep = schReplacementId ? employees.find((x) => x.id === schReplacementId) : undefined;
    const parsed = validateWorkScheduleInput({
      employee: emp,
      replacementEmployee: rep,
      dateIso: schDateIso,
      startTime: schStartTime,
      endTime: schEndTime,
      breakMinutes: schBreakMin,
      shiftRole: schRole,
      notes: schNotes,
      existingSchedules: schedules,
      ignoreScheduleId: editingSchedule?.id,
    });
    if (!parsed.ok) {
      setFeedbackError(parsed.error);
      return;
    }

    setBusy(true);
    try {
      if (editingSchedule) {
        if (isolatedMode && isolatedHandlers) {
          isolatedHandlers.onUpdateSchedule(editingSchedule, parsed.value);
        } else {
          await updateWorkSchedule(business.id, userId, role, editingSchedule, parsed.value);
        }
        setFeedbackInfo(`Turno actualizado para ${parsed.value.employeeName} (${parsed.value.dateIso}).`);
      } else {
        if (isolatedMode && isolatedHandlers) {
          isolatedHandlers.onCreateSchedule(parsed.value);
        } else {
          await createWorkSchedule(business.id, userId, role, parsed.value);
        }
        setFeedbackInfo(`Turno asignado a ${parsed.value.employeeName} el ${parsed.value.dateIso}.`);
      }
      setEditingSchedule(null);
      setSchNotes('');
      setSchRole('');
      setSchReplacementId('');
    } catch (err) {
      setFeedbackError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSchedule = async (sch: WorkSchedule) => {
    clearFeedback();
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onDeleteSchedule(sch.id);
      } else {
        await deleteWorkSchedule(business.id, sch.id);
      }
      setFeedbackInfo(`Turno de ${sch.employeeName} (${sch.dateIso}) eliminado.`);
    } catch (err) {
      setFeedbackError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // Attendance handlers
  const handleClockIn = async (targetEmp: Employee, note?: string) => {
    clearFeedback();
    const existingOpen = findOpenAttendanceForEmployee(attendanceRecords, targetEmp.id);
    if (existingOpen) {
      setFeedbackError(
        `${targetEmp.fullName} ya tiene una jornada abierta (${existingOpen.workDateIso}). Cerrá la salida primero.`
      );
      return;
    }
    const matchedSchedule = schedules.find(
      (s) => s.employeeId === targetEmp.id && s.dateIso === todayIso
    );
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onClockIn(targetEmp, matchedSchedule, note);
      } else {
        await clockInAttendance(business.id, userId, targetEmp, {
          matchedSchedule,
          incidentNote: note,
          hasExistingOpenShift: false,
        });
      }
      setAttNote('');
      setFeedbackInfo(`Entrada registrada para ${targetEmp.fullName}.`);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleClockOut = async (rec: AttendanceRecord, note?: string) => {
    clearFeedback();
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onClockOut(rec, note);
      } else {
        await clockOutAttendance(business.id, rec, note);
      }
      setAttNote('');
      setFeedbackInfo(`Salida registrada para ${rec.employeeName}.`);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterAbsence = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const targetEmp = employees.find((x) => x.id === (attSelectedEmpId || activeEmployees[0]?.id));
    if (!targetEmp) {
      setFeedbackError('Seleccioná un empleado.');
      return;
    }
    if (!absReason.trim()) {
      setFeedbackError('Indicá el motivo o constancia de la ausencia.');
      return;
    }
    const matchedSchedule = schedules.find(
      (s) => s.employeeId === targetEmp.id && s.dateIso === absDateIso
    );
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onRegisterAbsence(targetEmp, {
          workDateIso: absDateIso,
          justified: absJustified,
          absenceReason: absReason.trim(),
          matchedSchedule,
        });
      } else {
        await registerAbsenceRecord(business.id, userId, targetEmp, {
          workDateIso: absDateIso,
          justified: absJustified,
          absenceReason: absReason.trim(),
          matchedSchedule,
        });
      }
      setAbsReason('');
      setFeedbackInfo(
        `Ausencia ${absJustified ? 'justificada' : 'sin justificación'} registrada para ${targetEmp.fullName}.`
      );
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctingRecord) return;
    clearFeedback();
    const parsed = validateAttendanceCorrectionRequest({
      record: correctingRecord,
      reason: corrReason,
      requestedCheckIn: corrIn,
      requestedCheckOut: corrOut,
    });
    if (!parsed.ok) {
      setFeedbackError(parsed.error);
      return;
    }
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onRequestCorrection(correctingRecord.id, parsed.value);
      } else {
        await requestAttendanceCorrection(business.id, correctingRecord.id, parsed.value);
      }
      setCorrectingRecord(null);
      setCorrIn('');
      setCorrOut('');
      setCorrReason('');
      setFeedbackInfo('Solicitud de corrección enviada. La marca original permanece intacta.');
    } catch (err) {
      setFeedbackError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResolveCorrection = async (decision: 'approved' | 'rejected') => {
    if (!reviewingRecord) return;
    clearFeedback();
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onResolveCorrection(reviewingRecord, decision, reviewNote);
      } else {
        await resolveAttendanceCorrectionTransaction(
          business.id,
          userId,
          role,
          reviewingRecord,
          decision,
          reviewNote
        );
      }
      setReviewingRecord(null);
      setReviewNote('');
      setFeedbackInfo(
        `Corrección ${decision === 'approved' ? 'aprobada (original preservado)' : 'rechazada'}.`
      );
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // Request handlers
  const handleCreateRequest = async (e: React.FormEvent, selfEmployee?: Employee) => {
    e.preventDefault();
    clearFeedback();
    const emp = selfEmployee ?? employees.find((x) => x.id === (reqEmpId || activeEmployees[0]?.id));
    const target = reqTargetEmpId ? employees.find((x) => x.id === reqTargetEmpId) : undefined;
    const parsed = validateStaffRequestInput({
      employee: emp,
      targetEmployee: target,
      type: reqType,
      startDateIso: reqStartDate,
      endDateIso: reqEndDate,
      reason: reqReason,
    });
    if (!parsed.ok) {
      setFeedbackError(parsed.error);
      return;
    }
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onCreateRequest(parsed.value);
      } else {
        await createStaffRequest(business.id, userId, parsed.value);
      }
      setReqReason('');
      setReqEndDate('');
      setReqTargetEmpId('');
      setFeedbackInfo('Solicitud registrada correctamente.');
    } catch (err) {
      setFeedbackError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResolveRequest = async (req: StaffRequest, decision: 'approved' | 'rejected') => {
    clearFeedback();
    setBusy(true);
    try {
      const note = reqResolutionNoteMap[req.id] || '';
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onResolveRequest(req, decision, note);
      } else {
        await resolveStaffRequest(
          business.id,
          userId,
          userDisplayName,
          role,
          req,
          decision,
          note
        );
      }
      setFeedbackInfo(
        `Solicitud de ${req.employeeName} ${decision === 'approved' ? 'aprobada' : 'rechazada'}.`
      );
    } catch (err) {
      setFeedbackError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCancelRequest = async (requestId: string) => {
    clearFeedback();
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onCancelRequest(requestId);
      } else {
        await cancelOwnStaffRequest(business.id, requestId);
      }
      setFeedbackInfo('Solicitud cancelada.');
    } catch (err) {
      setFeedbackError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // Tasks & Templates handlers
  const applyTemplateToTaskForm = (tplId: string) => {
    const tpl = mergedTemplates.find((t) => t.id === tplId);
    if (!tpl) return;
    if (!taskTitle.trim()) setTaskTitle(tpl.name);
    setTaskCategoryTag(tpl.categoryTag);
    setTaskChecklistRaw(tpl.items.join('\n'));
  };

  const openTemplateEditor = (tplId: string) => {
    const tpl = mergedTemplates.find((t) => t.id === tplId) ?? mergedTemplates[0];
    if (!tpl) return;
    setEditingTplId(tpl.id);
    setEditingTplName(tpl.name);
    setEditingTplCategory(tpl.categoryTag);
    setEditingTplItemsText(tpl.items.join('\n'));
    setTemplateEditorOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const items = editingTplItemsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length === 0) {
      setFeedbackError('Ingresá al menos un ítem de checklist (uno por línea).');
      return;
    }
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onSaveTaskTemplate({
          id: editingTplId,
          name: editingTplName,
          categoryTag: editingTplCategory,
          items,
        });
      } else {
        await saveStaffTaskTemplate(business.id, userId, {
          id: editingTplId,
          name: editingTplName,
          categoryTag: editingTplCategory,
          items,
          existsInFirestore: taskTemplates.some((t) => t.id === editingTplId),
        });
      }
      setTemplateEditorOpen(false);
      setFeedbackInfo(`Plantilla "${editingTplName}" guardada.`);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const parsed = validateStaffTaskInput({
      title: taskTitle,
      instructions: taskInstructions,
      assigneeIds: taskAssignees,
      employees,
      priority: taskPriority,
      dueDateIso: taskDueDate,
      dueTime: taskDueTime,
      categoryTag: taskCategoryTag,
      checklistLabels: taskChecklistRaw
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    });
    if (!parsed.ok) {
      setFeedbackError(parsed.error);
      return;
    }
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onCreateTask(parsed.value);
      } else {
        await createStaffTask(business.id, userId, parsed.value);
      }
      setTaskTitle('');
      setTaskInstructions('');
      setTaskAssignees([]);
      setTaskChecklistRaw('');
      setFeedbackInfo(`Tarea "${parsed.value.title}" creada.`);
    } catch (err) {
      setFeedbackError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleChecklistItem = async (task: StaffTask, itemId: string) => {
    clearFeedback();
    const nextChecklist = task.checklist.map((c) =>
      c.id === itemId ? { ...c, done: !c.done } : c
    );
    // Notice: Never mark 'completed' automatically — manual user confirmation only!
    const nextStatus: StaffTaskStatus =
      task.status === 'pending' ? 'in_progress' : task.status;
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onUpdateTaskProgress(task.id, {
          status: nextStatus,
          checklist: nextChecklist,
        });
      } else {
        await updateStaffTaskProgress(business.id, userId, userDisplayName, task.id, {
          status: nextStatus,
          checklist: nextChecklist,
        });
      }
    } catch (err) {
      setFeedbackError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleChangeTaskStatus = async (task: StaffTask, nextStatus: StaffTaskStatus) => {
    clearFeedback();
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onUpdateTaskProgress(task.id, {
          status: nextStatus,
          checklist: task.checklist,
        });
      } else {
        await updateStaffTaskProgress(business.id, userId, userDisplayName, task.id, {
          status: nextStatus,
          checklist: task.checklist,
        });
      }
    } catch (err) {
      setFeedbackError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // Economics handlers (Owner / Admin ONLY)
  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSeeEconomics) return;
    clearFeedback();
    const emp = employees.find((x) => x.id === (payEmpId || activeEmployees[0]?.id));
    const parsed = validateStaffPaymentInput({
      employee: emp,
      conceptType: payConcept,
      description: payDesc,
      amount: payAmount,
      paymentDate: payDate,
      status: payStatus,
      paymentMethod: payMethod,
      notes: payNotes,
    });
    if (!parsed.ok) {
      setFeedbackError(parsed.error);
      return;
    }

    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onCreatePayment(parsed.value, {
          linkCashMovement: payLinkCash,
          linkExpense: payLinkExpense,
        });
      } else {
        await createStaffPaymentTransaction(business.id, userId, role, parsed.value, {
          linkCashMovement: payLinkCash,
          linkExpense: payLinkExpense,
          openCashSessionId: openCashSession?.id ?? null,
        });
      }
      setPayDesc('');
      setPayAmount('');
      setPayNotes('');
      setFeedbackInfo(`Movimiento privado registrado para ${parsed.value.employeeName}.`);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLinkExistingAccounting = async (
    payment: StaffPayment,
    linkCashMovement: boolean,
    linkExpense: boolean
  ) => {
    clearFeedback();
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onLinkPaymentAccounting(payment, { linkCashMovement, linkExpense });
      } else {
        await linkExistingStaffPaymentToAccounting(business.id, userId, payment, {
          linkCashMovement,
          linkExpense,
          openCashSessionId: openCashSession?.id ?? null,
        });
      }
      setFeedbackInfo('Movimiento imputado sin duplicación.');
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePaymentStatus = async (paymentId: string, status: StaffPaymentStatus) => {
    clearFeedback();
    setBusy(true);
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onUpdatePaymentStatus(paymentId, status);
      } else {
        await updateStaffPaymentStatus(business.id, paymentId, status);
      }
      setFeedbackInfo(`Estado actualizado a "${STAFF_PAYMENT_STATUS_LABELS[status]}".`);
    } catch (err) {
      setFeedbackError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleMarkNotifRead = async (notifId: string) => {
    try {
      if (isolatedMode && isolatedHandlers) {
        isolatedHandlers.onMarkNotificationRead(notifId);
      } else {
        await markStaffNotificationRead(business.id, notifId);
      }
    } catch {
      // non-fatal
    }
  };

  const copyUid = async () => {
    try {
      await navigator.clipboard.writeText(userId);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      // ignore
    }
  };

  // ============================================================
  // PLAN GATE (only if maxRegisteredEmployees === 0)
  // ============================================================
  if (!quota.staffModuleEnabled && activeEmployees.length === 0 && employees.length === 0) {
    return (
      <div className="space-y-5" data-testid="staff-plan-gate">
        <div className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 text-center max-w-2xl mx-auto space-y-4">
          <div className="mx-auto h-14 w-14 rounded-2xl bg-sky-50 border border-sky-200 flex items-center justify-center text-[#0284c7]">
            <Users className="h-7 w-7" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            Módulo Personal y Organización del Equipo
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Tu comercio está en <strong>Plan {quota.planName}</strong> (límite: {quota.maxRegisteredEmployees} empleados registrados).
            Los cupos vigentes son <strong>Gratis (hasta 1)</strong>, <strong>Premium (hasta 3)</strong>,{' '}
            <strong>Profesional (hasta 7)</strong>, <strong>Business (hasta 18)</strong> y <strong>Corporativo (+50)</strong>.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigateTab('plans')}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] min-h-[44px] cursor-pointer"
            >
              <CreditCard className="h-4 w-4" />
              Ver planes y cupos de equipo
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================
  // STRICT SELF-SERVICE PORTAL FOR 'employee' (or non-manager)
  // ============================================================
  if (!isManager) {
    const myOpenAtt = ownEmployee ? findOpenAttendanceForEmployee(attendanceRecords, ownEmployee.id) : null;
    const mySchedules = schedules.filter(
      (s) =>
        (ownEmployee && s.employeeId === ownEmployee.id) || s.linkedUserId === userId
    );
    const myTasks = tasks.filter(
      (t) =>
        t.assigneeUserIds.includes(userId) ||
        (ownEmployee && t.assigneeEmployeeIds.includes(ownEmployee.id))
    );
    const myRequests = requests.filter(
      (r) =>
        (ownEmployee && r.employeeId === ownEmployee.id) || r.linkedUserId === userId
    );
    const myAtt = attendanceRecords.filter(
      (a) =>
        (ownEmployee && a.employeeId === ownEmployee.id) || a.linkedUserId === userId
    );
    const myNotifications = notifications.filter(
      (n) =>
        n.targetUserId === userId ||
        (ownEmployee && n.targetEmployeeId === ownEmployee.id)
    );

    return (
      <div className="space-y-6" data-testid="staff-employee-portal">
        <div className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0284c7] mb-1">
              <UserCheck className="h-4 w-4" />
              Portal individual de Personal · {business.name}
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
              {ownEmployee ? ownEmployee.fullName : userDisplayName || 'Mi Espacio de Trabajo'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {ownEmployee
                ? `${ownEmployee.jobRole} · ${WORKDAY_TYPE_LABELS[ownEmployee.workdayType]} · ${
                    ownEmployee.regularSchedule || 'Horario asignado por turnos'
                  }`
                : 'Acceso limitado a tu propia jornada, turnos, tareas y solicitudes.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('copilot')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-[#1E3A8A] hover:bg-sky-100 min-h-[40px] cursor-pointer"
            >
              <Sparkles className="h-4 w-4 text-[#0284c7]" />
              Consultar a Luxy
            </button>
          </div>
        </div>

        {feedbackError && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
            {feedbackError}
          </div>
        )}
        {feedbackInfo && (
          <div role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs text-emerald-800">
            {feedbackInfo}
          </div>
        )}

        {!ownEmployee ? (
          <div className="rounded-2xl bg-white border border-amber-200 p-6 space-y-3">
            <div className="flex items-start gap-2.5 text-sm font-bold text-amber-950">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <span>Tu cuenta aún no está vinculada a un legajo de empleado</span>
            </div>
            <p className="text-xs text-slate-600">
              Compartí tu identificador (UID) con el Dueño o Administrador de <strong>{business.name}</strong> para que lo cargue en tu ficha y puedas fichar entrada/salida y ver tus turnos asignados.
            </p>
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2">
              <code className="text-xs font-mono text-slate-800 break-all">{userId}</code>
              <button
                type="button"
                onClick={() => void copyUid()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                {copiedUid ? 'Copiado' : 'Copiar UID'}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Honest Non-Legal Clock Notice */}
            <div className="rounded-xl bg-blue-50/70 border border-blue-200 px-4 py-2.5 text-xs text-slate-700 flex items-start gap-2">
              <Clock className="h-4 w-4 text-[#0284c7] shrink-0 mt-0.5" />
              <span>
                <strong>Control operativo interno:</strong> El fichaje en ENB registra tus entradas y salidas dentro del comercio y no constituye reloj homologado legalmente ni seguimiento GPS.
              </span>
            </div>

            {/* Self-service Clock In/Out + Notifications */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900">Mi asistencia hoy</h2>
                  <span className="text-xs font-semibold text-slate-500">{todayIso}</span>
                </div>

                {myOpenAtt ? (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-emerald-900">Turno abierto</div>
                        <div className="text-sm font-extrabold text-slate-900">
                          Entrada marcada a las {formatTimeOnly(myOpenAtt.checkInAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleClockOut(myOpenAtt, attNote)}
                        className="rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 min-h-[42px] cursor-pointer"
                      >
                        Marcar salida
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-slate-900">Sin jornada abierta</div>
                      <div className="text-xs text-slate-500">
                        Tocá el botón al iniciar tu turno de hoy.
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy || ownEmployee.status !== 'active'}
                      onClick={() => void handleClockIn(ownEmployee, attNote)}
                      className="rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[42px] cursor-pointer"
                    >
                      Marcar entrada ahora
                    </button>
                  </div>
                )}

                <input
                  type="text"
                  maxLength={240}
                  value={attNote}
                  onChange={(e) => setAttNote(e.target.value)}
                  placeholder="Nota u observación opcional del fichaje..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[38px]"
                />

                <div className="divide-y divide-slate-100">
                  {myAtt.slice(0, 5).map((a) => (
                    <div key={a.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900">
                          {a.workDateIso} · {ATTENDANCE_STATUS_LABELS[a.status]}
                        </div>
                        <div className="text-slate-500">
                          {formatTimeOnly(a.checkInAt)} → {formatTimeOnly(a.checkOutAt)}
                          {a.workedMinutes ? ` · ${formatMinutesAsHours(a.workedMinutes)}` : ''}
                          {a.correctionStatus !== 'none'
                            ? ` · ${CORRECTION_STATUS_LABELS[a.correctionStatus]}`
                            : ''}
                        </div>
                      </div>
                      {a.correctionStatus === 'none' &&
                        a.status !== 'absent_justified' &&
                        a.status !== 'absent_unjustified' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCorrectingRecord(a);
                              setCorrIn('');
                              setCorrOut('');
                              setCorrReason('');
                            }}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                          >
                            Solicitar corrección
                          </button>
                        )}
                    </div>
                  ))}
                </div>
              </section>

              <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-[#0284c7]" />
                  <h2 className="text-base font-bold text-slate-900">
                    Mis notificaciones ({myNotifications.filter((n) => !n.read).length})
                  </h2>
                </div>
                {myNotifications.length === 0 ? (
                  <p className="text-xs text-slate-500">No tenés avisos pendientes.</p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {myNotifications.slice(0, 8).map((n) => (
                      <div
                        key={n.id}
                        className={`rounded-xl border p-3 text-xs flex items-start justify-between gap-2 ${
                          n.read
                            ? 'bg-slate-50 border-slate-200 text-slate-600'
                            : 'bg-sky-50/70 border-sky-200 text-slate-900'
                        }`}
                      >
                        <div>
                          <div className="font-bold">{n.title}</div>
                          <div className="text-[11px] mt-0.5">{n.message}</div>
                        </div>
                        {!n.read && (
                          <button
                            type="button"
                            onClick={() => void handleMarkNotifRead(n.id)}
                            className="text-[11px] font-bold text-[#0284c7] shrink-0 cursor-pointer"
                          >
                            Leída
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Own Shifts & Assigned Tasks */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <CalendarDays className="h-4 w-4 text-[#0284c7]" />
                  <h2 className="text-base font-bold text-slate-900">
                    Mis turnos ({mySchedules.length})
                  </h2>
                </div>
                {mySchedules.length === 0 ? (
                  <p className="text-xs text-slate-500">No hay turnos cargados todavía.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {mySchedules.slice(0, 10).map((s) => (
                      <div key={s.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold text-slate-900">
                            {s.dateIso} · {s.startTime} a {s.endTime}
                          </div>
                          <div className="text-slate-500">
                            Descanso {s.breakMinutes} min · {s.shiftRole || ownEmployee.jobRole}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 text-[#0284c7]" />
                  <h2 className="text-base font-bold text-slate-900">
                    Mis tareas asignadas ({myTasks.length})
                  </h2>
                </div>
                {myTasks.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin tareas asignadas.</p>
                ) : (
                  <div className="space-y-3">
                    {myTasks.map((t) => {
                      const eff = resolveEffectiveTaskStatus(t, todayIso);
                      return (
                        <div key={t.id} className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-bold text-slate-900">{t.title}</div>
                              <div className="text-[11px] text-slate-500">
                                Vence {t.dueDateIso}
                                {t.dueTime ? ` ${t.dueTime}` : ''} · {STAFF_TASK_STATUS_LABELS[eff]}
                              </div>
                            </div>
                            {eff !== 'completed' && eff !== 'cancelled' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleChangeTaskStatus(t, 'completed')}
                                className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer shrink-0"
                              >
                                Marcar completada
                              </button>
                            )}
                          </div>
                          {t.checklist.length > 0 && (
                            <div className="space-y-1 pt-1">
                              {t.checklist.map((item) => (
                                <label
                                  key={item.id}
                                  className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={item.done}
                                    disabled={eff === 'completed' || eff === 'cancelled'}
                                    onChange={() => void handleToggleChecklistItem(t, item.id)}
                                    className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                                  />
                                  <span className={item.done ? 'line-through text-slate-400' : ''}>
                                    {item.label}
                                  </span>
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* Own Requests */}
            <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900">Mis solicitudes y avisos</h2>
              <form
                onSubmit={(e) => void handleCreateRequest(e, ownEmployee)}
                className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tipo</label>
                  <select
                    value={reqType}
                    onChange={(e) => setReqType(e.target.value as StaffRequestType)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs min-h-[40px]"
                  >
                    {STAGE9_LIMITS.REQUEST_TYPES.map((rt) => (
                      <option key={rt} value={rt}>
                        {STAFF_REQUEST_TYPE_LABELS[rt]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Desde *</label>
                  <input
                    type="date"
                    value={reqStartDate}
                    onChange={(e) => setReqStartDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Hasta (opc.)</label>
                  <input
                    type="date"
                    value={reqEndDate}
                    onChange={(e) => setReqEndDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-bold text-white hover:bg-[#1d4ed8] min-h-[40px] cursor-pointer"
                >
                  Enviar solicitud
                </button>
                <div className="sm:col-span-4">
                  <input
                    type="text"
                    maxLength={500}
                    value={reqReason}
                    onChange={(e) => setReqReason(e.target.value)}
                    placeholder="Motivo o detalle de la solicitud..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                  />
                </div>
              </form>

              <div className="divide-y divide-slate-100">
                {myRequests.map((r) => (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {STAFF_REQUEST_TYPE_LABELS[r.type]} · {r.startDateIso}
                        {r.endDateIso ? ` al ${r.endDateIso}` : ''} ·{' '}
                        <span className="text-[#0284c7]">{STAFF_REQUEST_STATUS_LABELS[r.status]}</span>
                      </div>
                      <div className="text-slate-500">{r.reason}</div>
                      {r.resolutionNotes && (
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          Respuesta: {r.resolutionNotes}
                        </div>
                      )}
                    </div>
                    {r.status === 'pending' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCancelRequest(r.id)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                      >
                        Cancelar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {/* Correction Request Modal for Employee */}
        {correctingRecord && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          >
            <form
              onSubmit={handleSubmitCorrection}
              className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  Solicitar corrección ({correctingRecord.workDateIso})
                </h3>
                <button
                  type="button"
                  onClick={() => setCorrectingRecord(null)}
                  className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-slate-500">
                La marca original queda preservada para auditoría; el encargado revisará tu solicitud.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Entrada real (HH:mm)
                  </label>
                  <input
                    type="time"
                    value={corrIn}
                    onChange={(e) => setCorrIn(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Salida real (HH:mm)
                  </label>
                  <input
                    type="time"
                    value={corrOut}
                    onChange={(e) => setCorrOut(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[40px]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Motivo *</label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={corrReason}
                  onChange={(e) => setCorrReason(e.target.value)}
                  placeholder="Ej: Olvidé marcar egreso al cerrar caja..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCorrectingRecord(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  Enviar corrección
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // ============================================================
  // MANAGEMENT VIEW (owner | admin | manager)
  // ============================================================
  const filteredTasks = tasks.filter((t) => {
    const eff = resolveEffectiveTaskStatus(t, todayIso);
    if (taskFilter === 'active') return eff !== 'completed' && eff !== 'cancelled';
    if (taskFilter === 'completed') return eff === 'completed';
    return true;
  });

  return (
    <div className="space-y-6" data-testid="staff-management-view">
      {/* Header + Plan Quota + Primary CTA */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
              Personal y equipo
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 border border-sky-200 px-2.5 py-1 text-xs font-bold text-[#0284c7] tabular-nums">
              <Users className="h-3.5 w-3.5" />
              Plan {quota.planName}: {quota.registeredCount}/{quota.maxRegisteredEmployees} empleados
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-slate-500">
            Legajos, turnos semanales, control de asistencia, tareas operativas, desempeño comercial y economía privada.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigateTab('copilot')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-semibold text-[#1E3A8A] hover:bg-sky-100 min-h-[42px] cursor-pointer"
          >
            <Sparkles className="h-4 w-4 text-[#0284c7]" />
            Preguntar a Luxy
          </button>
          <button
            type="button"
            data-testid="staff-register-employee-btn"
            disabled={!quota.canRegisterMore}
            onClick={openCreateEmployeeModal}
            title={
              quota.canRegisterMore
                ? 'Registrar un nuevo empleado'
                : `Cupo alcanzado en Plan ${quota.planName}`
            }
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[42px] cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            Registrar empleado
          </button>
        </div>
      </div>

      {quota.exceedsCurrentPlan && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <span>
            <strong>Límite de plan superado:</strong> Tenés {quota.registeredCount} empleados registrados y tu plan {quota.planName} habilita {quota.maxRegisteredEmployees}. Se conserva todo tu historial sin pérdidas.
          </span>
          <button
            type="button"
            onClick={() => onNavigateTab('plans')}
            className="rounded-lg bg-amber-900 text-white px-3 py-1.5 text-xs font-bold shrink-0 cursor-pointer"
          >
            Ampliar plan
          </button>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2">
        {visibleTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`staff-tab-${t.id}`}
            onClick={() => {
              clearFeedback();
              setSubTab(t.id);
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold border min-h-[40px] cursor-pointer whitespace-nowrap ${
              subTab === t.id
                ? 'bg-[#2563eb] text-white border-[#2563eb]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {(t.id === 'economics' || t.id === 'labor') && <Lock className="h-3.5 w-3.5" />}
            <span>{t.label}</span>
            {t.badge !== undefined && t.badge > 0 && (
              <span
                className={`rounded-lg px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                  subTab === t.id
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {feedbackError && (
        <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
          {feedbackError}
        </div>
      )}
      {feedbackInfo && (
        <div role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs text-emerald-800">
          {feedbackInfo}
        </div>
      )}

      {/* ============================================================ */}
      {/* 1. OVERVIEW */}
      {/* ============================================================ */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="text-xs font-semibold text-slate-500">Empleados activos</div>
              <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                {overview.activeEmployeesCount}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {quota.remainingSlots} lugar(es) disponible(s)
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="text-xs font-semibold text-slate-500">Ausentes / Licencia</div>
              <div className="mt-1 text-2xl font-extrabold text-amber-700 tabular-nums">
                {overview.absentOrOnLeaveCount}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {overview.suspendedCount} suspendido(s)
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="text-xs font-semibold text-slate-500">Trabajando ahora</div>
              <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
                {overview.currentlyWorkingCount}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Según fichaje abierto</div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="text-xs font-semibold text-slate-500">Tareas pendientes</div>
              <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                {overview.pendingTasksCount}
              </div>
              <div className="text-[11px] text-red-600 mt-0.5">
                {overview.overdueTasksCount} vencida(s)
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-4 col-span-2 lg:col-span-1">
              <div className="text-xs font-semibold text-slate-500">Por revisar</div>
              <div className="mt-1 text-2xl font-extrabold text-[#0284c7] tabular-nums">
                {overview.pendingRequestsCount + overview.pendingCorrectionsCount}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {overview.pendingRequestsCount} solic. · {overview.pendingCorrectionsCount} corr.
              </div>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => setSubTab('schedules')}
              className="rounded-xl bg-white border border-slate-200 p-3.5 text-left hover:border-[#0284c7] transition cursor-pointer"
            >
              <CalendarDays className="h-5 w-5 text-[#0284c7] mb-1.5" />
              <div className="text-sm font-bold text-slate-900">Asignar turno</div>
              <div className="text-xs text-slate-500">Grilla semanal sin choques</div>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('attendance')}
              className="rounded-xl bg-white border border-slate-200 p-3.5 text-left hover:border-[#0284c7] transition cursor-pointer"
            >
              <Clock className="h-5 w-5 text-emerald-600 mb-1.5" />
              <div className="text-sm font-bold text-slate-900">Control de asistencia</div>
              <div className="text-xs text-slate-500">Entradas, salidas y ausencias</div>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('tasks')}
              className="rounded-xl bg-white border border-slate-200 p-3.5 text-left hover:border-[#0284c7] transition cursor-pointer"
            >
              <ClipboardCheck className="h-5 w-5 text-[#0284c7] mb-1.5" />
              <div className="text-sm font-bold text-slate-900">Tareas y checklists</div>
              <div className="text-xs text-slate-500">Apertura, cierre y pendientes</div>
            </button>
            {canSeeEconomics ? (
              <>
                <button
                  type="button"
                  onClick={() => setSubTab('economics')}
                  className="rounded-xl bg-white border border-slate-200 p-3.5 text-left hover:border-[#0284c7] transition cursor-pointer"
                >
                  <DollarSign className="h-5 w-5 text-[#2563EB] mb-1.5" />
                  <div className="text-sm font-bold text-slate-900">Anticipos y pagos</div>
                  <div className="text-xs text-slate-500">Privado Dueño / Admin</div>
                </button>
                <button
                  type="button"
                  data-testid="staff-quick-labor-btn"
                  onClick={() => setSubTab('labor')}
                  className="rounded-xl bg-white border border-blue-200 p-3.5 text-left hover:border-[#2563EB] transition cursor-pointer col-span-2 sm:col-span-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <BookOpen className="h-5 w-5 text-[#1E3A8A] shrink-0" />
                      <div>
                        <div className="text-sm font-bold text-slate-900">
                          Convenios colectivos, asistente de contratación y estimaciones laborales (AR)
                        </div>
                        <div className="text-xs text-slate-500">
                          Escalas referenciales, horas extras, aguinaldo, vacaciones, liquidación orientativa y PDF. Exclusivo Dueño / Admin.
                        </div>
                      </div>
                    </div>
                  </div>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setSubTab('performance')}
                className="rounded-xl bg-white border border-slate-200 p-3.5 text-left hover:border-[#0284c7] transition cursor-pointer"
              >
                <Award className="h-5 w-5 text-[#0284c7] mb-1.5" />
                <div className="text-sm font-bold text-slate-900">Desempeño del equipo</div>
                <div className="text-xs text-slate-500">Operaciones y cumplimiento</div>
              </button>
            )}
          </div>

          {/* Upcoming Shifts + Pending Tasks + Notifications */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-slate-900">Próximos turnos</h2>
              {overview.upcomingShifts.length === 0 ? (
                <p className="text-xs text-slate-500">No hay turnos futuros cargados.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {overview.upcomingShifts.map((s) => (
                    <div key={s.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-bold text-slate-900">{s.employeeName}</div>
                        <div className="text-slate-500">
                          {s.dateIso} · {s.startTime}–{s.endTime}
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-[#0284c7]">
                        {s.shiftRole || 'Turno'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-slate-900">Tareas prioritarias</h2>
              {tasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled').length === 0 ? (
                <p className="text-xs text-slate-500">Sin tareas operativas pendientes.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {tasks
                    .filter((t) => t.status !== 'completed' && t.status !== 'cancelled')
                    .slice(0, 5)
                    .map((t) => {
                      const eff = resolveEffectiveTaskStatus(t, todayIso);
                      return (
                        <div key={t.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{t.title}</div>
                            <div className="text-slate-500 truncate">
                              {t.assigneeNames.join(', ')} · {t.dueDateIso}
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-bold shrink-0 ${
                              eff === 'overdue' ? 'text-red-600' : 'text-slate-600'
                            }`}
                          >
                            {STAFF_TASK_STATUS_LABELS[eff]}
                          </span>
                        </div>
                      );
                    })}
                </div>
              )}
            </section>

            <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-slate-900">Actividad y avisos internos</h2>
              {notifications.length === 0 ? (
                <p className="text-xs text-slate-500">Sin avisos recientes del equipo.</p>
              ) : (
                <div className="space-y-2">
                  {notifications.slice(0, 5).map((n) => (
                    <div
                      key={n.id}
                      className={`rounded-xl border p-3 text-xs flex items-start justify-between gap-2 ${
                        n.read
                          ? 'bg-slate-50 border-slate-200 text-slate-600'
                          : 'bg-sky-50/70 border-sky-200 text-slate-900'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{n.title}</div>
                        <div className="text-[11px] text-slate-600">{n.message}</div>
                      </div>
                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => void handleMarkNotifRead(n.id)}
                          className="text-[11px] font-bold text-[#0284c7] shrink-0 cursor-pointer"
                        >
                          Ok
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* 2. EMPLOYEES REGISTRY */}
      {/* ============================================================ */}
      {subTab === 'employees' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={empSearch}
                onChange={(e) => setEmpSearch(e.target.value)}
                placeholder="Buscar por nombre, puesto o teléfono..."
                className="w-full rounded-xl border border-slate-300 pl-10 pr-3.5 py-2 text-sm min-h-[42px]"
              />
            </div>
            <select
              value={empStatusFilter}
              onChange={(e) => setEmpStatusFilter(e.target.value as EmployeeStatus | 'all_active' | 'all')}
              className="sm:w-56 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]"
            >
              <option value="all_active">Activos y licencias</option>
              <option value="active">Solo activos</option>
              <option value="on_leave">Con licencia</option>
              <option value="suspended">Suspendidos</option>
              <option value="inactive">Inactivos (baja lógica)</option>
              <option value="all">Todos ({employees.length})</option>
            </select>
          </div>

          {filteredEmployees.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
              No hay empleados que coincidan con el filtro actual.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredEmployees.map((emp) => (
                <article
                  key={emp.id}
                  data-testid={`employee-card-${emp.id}`}
                  className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-base font-extrabold text-slate-900 truncate">
                          {emp.fullName}
                        </h3>
                        <p className="text-xs font-semibold text-[#0284c7]">{emp.jobRole}</p>
                      </div>
                      <span
                        className={`text-[11px] font-bold border rounded-lg px-2 py-0.5 shrink-0 ${
                          emp.status === 'active'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : emp.status === 'on_leave'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : emp.status === 'suspended'
                                ? 'bg-red-50 text-red-700 border-red-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {EMPLOYEE_STATUS_LABELS[emp.status]}
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 space-y-1">
                      <div>
                        Modalidad: <strong>{WORKDAY_TYPE_LABELS[emp.workdayType]}</strong>
                      </div>
                      <div>Ingreso: {emp.hireDate}</div>
                      {emp.regularSchedule && <div>Horario: {emp.regularSchedule}</div>}
                      {emp.linkedUserId && (
                        <div className="text-[#0284c7] font-semibold flex items-center gap-1">
                          <UserCheck className="h-3.5 w-3.5" />
                          Cuenta ENB vinculada
                        </div>
                      )}
                      {canSeeEconomics && typeof emp.agreedBaseRemuneration === 'number' && (
                        <div className="text-[#1E3A8A] font-semibold tabular-nums">
                          Base ref.: {formatMoney(emp.agreedBaseRemuneration, business.currency)}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      data-testid={`open-profile-${emp.id}`}
                      onClick={() => setProfileEmp(emp)}
                      className="flex-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 min-h-[38px] cursor-pointer"
                    >
                      Ver ficha 360°
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditEmployeeModal(emp)}
                      aria-label={`Editar ${emp.fullName}`}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenWhatsAppStaff(emp, 'general_staff')}
                      aria-label={`WhatsApp a ${emp.fullName}`}
                      className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 min-h-[38px] cursor-pointer"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* 3. SCHEDULES & WEEKLY GRID */}
      {/* ============================================================ */}
      {subTab === 'schedules' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Assign/Edit Form */}
          <section className="xl:col-span-4 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {editingSchedule ? 'Editar turno' : 'Asignar turno'}
              </h2>
              {editingSchedule && (
                <button
                  type="button"
                  onClick={() => setEditingSchedule(null)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Cancelar
                </button>
              )}
            </div>

            <form onSubmit={handleSaveSchedule} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Empleado *</label>
                <select
                  value={schEmployeeId || activeEmployees[0]?.id || ''}
                  onChange={(e) => setSchEmployeeId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]"
                >
                  {activeEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName} ({emp.jobRole})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha *</label>
                  <input
                    type="date"
                    value={schDateIso}
                    onChange={(e) => setSchDateIso(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Descanso (min)</label>
                  <input
                    type="number"
                    min={0}
                    max={480}
                    value={schBreakMin}
                    onChange={(e) => setSchBreakMin(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Entrada *</label>
                  <input
                    type="time"
                    value={schStartTime}
                    onChange={(e) => setSchStartTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Salida *</label>
                  <input
                    type="time"
                    value={schEndTime}
                    onChange={(e) => setSchEndTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Puesto del turno</label>
                <input
                  type="text"
                  maxLength={80}
                  value={schRole}
                  onChange={(e) => setSchRole(e.target.value)}
                  placeholder="Ej: Caja mañana, Reposición..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Reemplazo asignado (opcional)</label>
                <select
                  value={schReplacementId}
                  onChange={(e) => setSchReplacementId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[40px]"
                >
                  <option value="">Sin reemplazo</option>
                  {activeEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={busy || activeEmployees.length === 0}
                className="w-full rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[44px] cursor-pointer"
              >
                {editingSchedule ? 'Guardar cambios del turno' : 'Asignar turno'}
              </button>
            </form>
          </section>

          {/* Weekly Grid */}
          <section className="xl:col-span-8 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Grilla semanal del equipo</h2>
                <p className="text-xs text-slate-500">
                  Semana del {weekDateIsos[0]} al {weekDateIsos[6]}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWeekAnchorIso(addDaysIso(weekAnchorIso, -7))}
                  className="h-9 w-9 rounded-xl border border-slate-200 flex items-center justify-center hover:bg-slate-50 cursor-pointer"
                  aria-label="Semana anterior"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setWeekAnchorIso(todayIso)}
                  className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Hoy
                </button>
                <button
                  type="button"
                  onClick={() => setWeekAnchorIso(addDaysIso(weekAnchorIso, 7))}
                  className="h-9 w-9 rounded-xl border border-slate-200 flex items-center justify-center hover:bg-slate-50 cursor-pointer"
                  aria-label="Semana siguiente"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[680px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 text-left font-bold">Empleado</th>
                    {weekDateIsos.map((dIso, idx) => (
                      <th key={dIso} className="py-2 px-1.5 text-center font-bold">
                        <div>{DAY_SHORT_NAMES[idx]}</div>
                        <div className="text-[11px] font-normal tabular-nums">{dIso.slice(5)}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeEmployees.map((emp) => (
                    <tr key={emp.id}>
                      <td className="py-2.5 pr-3 font-bold text-slate-900 whitespace-nowrap">
                        {emp.fullName}
                      </td>
                      {weekDateIsos.map((dIso) => {
                        const cellShifts = schedules.filter(
                          (s) => s.employeeId === emp.id && s.dateIso === dIso
                        );
                        return (
                          <td key={dIso} className="py-2 px-1 align-top">
                            {cellShifts.length === 0 ? (
                              <span className="block text-center text-slate-300">—</span>
                            ) : (
                              <div className="space-y-1">
                                {cellShifts.map((s) => (
                                  <div
                                    key={s.id}
                                    className="rounded-lg bg-sky-50 border border-sky-200 p-1.5 text-[11px] text-slate-800"
                                  >
                                    <div className="font-bold tabular-nums text-[#0284c7]">
                                      {s.startTime}–{s.endTime}
                                    </div>
                                    {s.shiftRole && (
                                      <div className="truncate text-slate-600">{s.shiftRole}</div>
                                    )}
                                    <div className="flex items-center gap-1 mt-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingSchedule(s);
                                          setSchEmployeeId(s.employeeId);
                                          setSchDateIso(s.dateIso);
                                          setSchStartTime(s.startTime);
                                          setSchEndTime(s.endTime);
                                          setSchBreakMin(String(s.breakMinutes));
                                          setSchRole(s.shiftRole || '');
                                          setSchReplacementId(s.replacementEmployeeId || '');
                                          setSchNotes(s.notes || '');
                                        }}
                                        className="text-[10px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                                      >
                                        Editar
                                      </button>
                                      <span>·</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleOpenWhatsAppStaff(
                                            emp,
                                            s.changeHistory.length > 1 ? 'shift_change' : 'shift_assigned',
                                            s.dateIso,
                                            `Turno ${s.dateIso} de ${s.startTime} a ${s.endTime}${s.shiftRole ? ` (${s.shiftRole})` : ''}.`
                                          )
                                        }
                                        className="text-[10px] font-semibold text-emerald-700 cursor-pointer"
                                      >
                                        WA
                                      </button>
                                      <span>·</span>
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteSchedule(s)}
                                        className="text-[10px] font-semibold text-red-600 cursor-pointer"
                                      >
                                        <Trash2 className="h-3 w-3 inline" />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Schedule Change History Audit List */}
            {schedules.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="text-xs font-bold text-slate-700">
                  Trazabilidad de cambios recientes en turnos
                </div>
                {schedules.slice(0, 5).map((s) => (
                  <div key={s.id} className="rounded-xl bg-slate-50 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {s.employeeName} · {s.dateIso} ({s.startTime}–{s.endTime})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedScheduleHistoryId(
                            expandedScheduleHistoryId === s.id ? null : s.id
                          )
                        }
                        className="text-[11px] font-semibold text-[#0284c7] cursor-pointer"
                      >
                        {expandedScheduleHistoryId === s.id
                          ? 'Ocultar historial'
                          : `Ver historial (${s.changeHistory.length})`}
                      </button>
                    </div>
                    {expandedScheduleHistoryId === s.id && (
                      <ul className="mt-1.5 space-y-1 text-[11px] text-slate-600 pl-2 border-l-2 border-sky-200">
                        {s.changeHistory.map((h, idx) => (
                          <li key={idx}>
                            {h.changedAtIso.slice(0, 16).replace('T', ' ')} — {h.summary}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ============================================================ */}
      {/* 4. ATTENDANCE & NON-DESTRUCTIVE CORRECTIONS */}
      {/* ============================================================ */}
      {subTab === 'attendance' && (
        <div className="space-y-5">
          <div className="rounded-xl bg-blue-50/70 border border-blue-200 px-4 py-2.5 text-xs text-slate-700 flex items-start gap-2">
            <Clock className="h-4 w-4 text-[#0284c7] shrink-0 mt-0.5" />
            <span>
              <strong>Registro operativo interno (no homologado):</strong> Los fichajes reflejan control horario interno del comercio. Las correcciones aprobadas conservan las marcas originales inmutables en <code>originalCheckInAt</code> / <code>originalCheckOutAt</code>.
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Clock-in / Out & Absence Panel */}
            <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900">Fichaje rápido y ausencias</h2>

              <div className="space-y-2.5">
                <label className="block text-xs font-semibold text-slate-700">Empleado activo</label>
                <select
                  value={attSelectedEmpId || activeEmployees[0]?.id || ''}
                  onChange={(e) => setAttSelectedEmpId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]"
                >
                  {activeEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName} ({emp.jobRole})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  maxLength={240}
                  value={attNote}
                  onChange={(e) => setAttNote(e.target.value)}
                  placeholder="Nota de novedad o incidencia..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[38px]"
                />
                {(() => {
                  const target = activeEmployees.find(
                    (e) => e.id === (attSelectedEmpId || activeEmployees[0]?.id)
                  );
                  if (!target) return null;
                  const openRec = findOpenAttendanceForEmployee(attendanceRecords, target.id);
                  return openRec ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleClockOut(openRec, attNote)}
                      className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 min-h-[42px] cursor-pointer"
                    >
                      Marcar salida de {target.fullName} (entró {formatTimeOnly(openRec.checkInAt)})
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleClockIn(target, attNote)}
                      className="w-full rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1d4ed8] min-h-[42px] cursor-pointer"
                    >
                      Marcar entrada de {target.fullName}
                    </button>
                  );
                })()}
              </div>

              <form onSubmit={handleRegisterAbsence} className="pt-4 border-t border-slate-100 space-y-2.5">
                <div className="text-xs font-bold text-slate-900">Registrar ausencia explícita</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={absDateIso}
                    onChange={(e) => setAbsDateIso(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[38px]"
                  />
                  <select
                    value={absJustified ? 'justified' : 'unjustified'}
                    onChange={(e) => setAbsJustified(e.target.value === 'justified')}
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs min-h-[38px]"
                  >
                    <option value="justified">Ausencia justificada</option>
                    <option value="unjustified">Sin justificación</option>
                  </select>
                </div>
                <input
                  type="text"
                  maxLength={300}
                  value={absReason}
                  onChange={(e) => setAbsReason(e.target.value)}
                  placeholder="Motivo o certificado..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[38px]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[38px] cursor-pointer"
                >
                  Guardar registro de ausencia
                </button>
              </form>
            </section>

            {/* Attendance Records List */}
            <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-slate-900">
                Historial de marcas y correcciones ({attendanceRecords.length})
              </h2>
              {attendanceRecords.length === 0 ? (
                <p className="text-xs text-slate-500">Todavía no hay registros de asistencia.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {attendanceRecords.map((rec) => (
                    <div key={rec.id} className="py-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">
                            {rec.employeeName} · {rec.workDateIso}
                          </div>
                          <div className="text-slate-600 mt-0.5">
                            {ATTENDANCE_STATUS_LABELS[rec.status]}
                            {rec.checkInAt ? ` · Ent: ${formatTimeOnly(rec.checkInAt)}` : ''}
                            {rec.checkOutAt ? ` · Sal: ${formatTimeOnly(rec.checkOutAt)}` : ''}
                            {rec.workedMinutes ? ` · ${formatMinutesAsHours(rec.workedMinutes)}` : ''}
                            {(rec.lateMinutes ?? 0) > 0 ? (
                              <span className="ml-1.5 text-amber-700 font-bold">
                                · +{rec.lateMinutes}m tarde
                              </span>
                            ) : null}
                          </div>
                          {rec.originalCheckInAt &&
                            rec.correctionStatus === 'approved' && (
                              <div className="text-[11px] text-[#1E3A8A] mt-0.5">
                                Marca original preservada: {formatTimeOnly(rec.originalCheckInAt)}
                                {rec.originalCheckOutAt
                                  ? ` → ${formatTimeOnly(rec.originalCheckOutAt)}`
                                  : ''}
                              </div>
                            )}
                          {rec.absenceReason && (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Motivo ausencia: {rec.absenceReason}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {rec.correctionStatus === 'pending' && (
                            <button
                              type="button"
                              data-testid={`review-correction-${rec.id}`}
                              onClick={() => {
                                setReviewingRecord(rec);
                                setReviewNote('');
                              }}
                              className="rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
                            >
                              Revisar corrección
                            </button>
                          )}
                          {rec.correctionStatus === 'none' &&
                            rec.status !== 'absent_justified' &&
                            rec.status !== 'absent_unjustified' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCorrectingRecord(rec);
                                  setCorrIn('');
                                  setCorrOut('');
                                  setCorrReason('');
                                }}
                                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                Solicitar corrección
                              </button>
                            )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* 5. REQUESTS */}
      {/* ============================================================ */}
      {subTab === 'requests' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section className="lg:col-span-4 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">Nueva solicitud</h2>
            <form onSubmit={(e) => void handleCreateRequest(e)} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Empleado *</label>
                <select
                  value={reqEmpId || activeEmployees[0]?.id || ''}
                  onChange={(e) => setReqEmpId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[40px]"
                >
                  {activeEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tipo *</label>
                <select
                  value={reqType}
                  onChange={(e) => setReqType(e.target.value as StaffRequestType)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[40px]"
                >
                  {STAGE9_LIMITS.REQUEST_TYPES.map((rt) => (
                    <option key={rt} value={rt}>
                      {STAFF_REQUEST_TYPE_LABELS[rt]}
                    </option>
                  ))}
                </select>
              </div>
              {reqType === 'shift_swap' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Compañero de reemplazo
                  </label>
                  <select
                    value={reqTargetEmpId}
                    onChange={(e) => setReqTargetEmpId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[40px]"
                  >
                    <option value="">Seleccionar...</option>
                    {activeEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Desde *</label>
                  <input
                    type="date"
                    value={reqStartDate}
                    onChange={(e) => setReqStartDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Hasta</label>
                  <input
                    type="date"
                    value={reqEndDate}
                    onChange={(e) => setReqEndDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Motivo *</label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={reqReason}
                  onChange={(e) => setReqReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1d4ed8] min-h-[42px] cursor-pointer"
              >
                Registrar solicitud
              </button>
            </form>
          </section>

          <section className="lg:col-span-8 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Solicitudes del equipo ({requests.length})
            </h2>
            {requests.length === 0 ? (
              <p className="text-xs text-slate-500">No hay solicitudes registradas.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {requests.map((r) => (
                  <div key={r.id} className="py-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">
                          {r.employeeName} · {STAFF_REQUEST_TYPE_LABELS[r.type]}
                        </div>
                        <div className="text-slate-500">
                          {r.startDateIso}
                          {r.endDateIso ? ` al ${r.endDateIso}` : ''}
                          {r.targetEmployeeName ? ` · Reemplazo: ${r.targetEmployeeName}` : ''}
                        </div>
                        <p className="text-slate-700 mt-1">{r.reason}</p>
                        {r.resolutionNotes && (
                          <div className="text-[11px] text-slate-500 mt-1">
                            Resolución ({r.reviewedByName || 'Admin'}): {r.resolutionNotes}
                          </div>
                        )}
                      </div>
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-bold border ${
                          r.status === 'approved'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : r.status === 'rejected'
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : r.status === 'pending'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {STAFF_REQUEST_STATUS_LABELS[r.status]}
                      </span>
                    </div>

                    {r.status === 'pending' && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          maxLength={300}
                          value={reqResolutionNoteMap[r.id] || ''}
                          onChange={(e) =>
                            setReqResolutionNoteMap((prev) => ({
                              ...prev,
                              [r.id]: e.target.value,
                            }))
                          }
                          placeholder="Nota de resolución (opcional)..."
                          className="flex-1 min-w-[180px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleResolveRequest(r, 'approved')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Aprobar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleResolveRequest(r, 'rejected')}
                          className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Rechazar
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ============================================================ */}
      {/* 6. TASKS & EDITABLE CHECKLIST TEMPLATES */}
      {/* ============================================================ */}
      {subTab === 'tasks' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <section className="xl:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">Nueva tarea operativa</h2>
              <button
                type="button"
                onClick={() => openTemplateEditor(mergedTemplates[0].id)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284c7] hover:underline cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Editar plantillas
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {mergedTemplates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplateToTaskForm(tpl.id)}
                  className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-[#0284c7] hover:bg-sky-100 cursor-pointer"
                >
                  + {tpl.name}
                </button>
              ))}
            </div>

            <form onSubmit={handleCreateTask} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Título *</label>
                <input
                  type="text"
                  maxLength={140}
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Ej: Control de góndolas y vencimientos"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Responsables * (selección múltiple)
                </label>
                <div className="rounded-xl border border-slate-200 p-2.5 max-h-32 overflow-y-auto space-y-1.5">
                  {activeEmployees.map((emp) => {
                    const checked = taskAssignees.includes(emp.id);
                    return (
                      <label
                        key={emp.id}
                        className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setTaskAssignees((prev) =>
                              checked ? prev.filter((x) => x !== emp.id) : [...prev, emp.id]
                            )
                          }
                          className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                        />
                        <span>
                          {emp.fullName} ({emp.jobRole})
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Prioridad</label>
                  <select
                    value={taskPriority}
                    onChange={(e) => setTaskPriority(e.target.value as StaffTaskPriority)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs min-h-[40px]"
                  >
                    {STAGE9_LIMITS.TASK_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {STAFF_TASK_PRIORITY_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha límite *</label>
                  <input
                    type="date"
                    value={taskDueDate}
                    onChange={(e) => setTaskDueDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Hora</label>
                  <input
                    type="time"
                    value={taskDueTime}
                    onChange={(e) => setTaskDueTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs min-h-[40px]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Checklist (un paso por línea)
                </label>
                <textarea
                  rows={3}
                  value={taskChecklistRaw}
                  onChange={(e) => setTaskChecklistRaw(e.target.value)}
                  placeholder="Paso 1&#10;Paso 2&#10;Paso 3"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Instrucciones</label>
                <textarea
                  rows={2}
                  maxLength={800}
                  value={taskInstructions}
                  onChange={(e) => setTaskInstructions(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1d4ed8] min-h-[42px] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Crear tarea
              </button>
            </form>
          </section>

          <section className="xl:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                Lista de tareas ({filteredTasks.length})
              </h2>
              <div className="flex gap-1.5">
                {(
                  [
                    ['active', 'Pendientes / en curso'],
                    ['completed', 'Completadas'],
                    ['all', 'Todas'],
                  ] as const
                ).map(([fId, lbl]) => (
                  <button
                    key={fId}
                    type="button"
                    onClick={() => setTaskFilter(fId)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold border cursor-pointer ${
                      taskFilter === fId
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {filteredTasks.length === 0 ? (
              <p className="text-xs text-slate-500">No hay tareas en esta vista.</p>
            ) : (
              <div className="space-y-3">
                {filteredTasks.map((t) => {
                  const eff = resolveEffectiveTaskStatus(t, todayIso);
                  return (
                    <article key={t.id} className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">{t.title}</span>
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border ${
                                eff === 'overdue'
                                  ? 'bg-red-50 text-red-700 border-red-200'
                                  : eff === 'completed'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-slate-50 text-slate-700 border-slate-200'
                              }`}
                            >
                              {STAFF_TASK_STATUS_LABELS[eff]}
                            </span>
                            <span className="text-[11px] font-semibold text-slate-500">
                              Prioridad: {STAFF_TASK_PRIORITY_LABELS[t.priority]}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            Asignada a: <strong>{t.assigneeNames.join(', ')}</strong> · Vence{' '}
                            {t.dueDateIso}
                            {t.dueTime ? ` ${t.dueTime}` : ''}
                          </div>
                          {t.instructions && (
                            <p className="text-xs text-slate-600 mt-1">{t.instructions}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {eff !== 'completed' && eff !== 'cancelled' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleChangeTaskStatus(t, 'completed')}
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              Completar
                            </button>
                          )}
                          {eff !== 'cancelled' && eff !== 'completed' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleChangeTaskStatus(t, 'cancelled')}
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                              Cancelar
                            </button>
                          )}
                        </div>
                      </div>

                      {t.checklist.length > 0 && (
                        <div className="space-y-1 pt-2 border-t border-slate-100">
                          {t.checklist.map((item) => (
                            <label
                              key={item.id}
                              className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={item.done}
                                disabled={eff === 'completed' || eff === 'cancelled'}
                                onChange={() => void handleToggleChecklistItem(t, item.id)}
                                className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                              />
                              <span className={item.done ? 'line-through text-slate-400' : ''}>
                                {item.label}
                              </span>
                            </label>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ============================================================ */}
      {/* 7. VERIFIABLE COMMERCIAL PERFORMANCE */}
      {/* ============================================================ */}
      {subTab === 'performance' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Desempeño verificable por empleado
              </h2>
              <p className="text-xs text-slate-500">
                Excluye ventas anuladas, separa facturación de ganancia bruta y muestra explícitamente la fuente de atribución.
              </p>
            </div>
            <div className="flex gap-1.5">
              {([7, 30, 90] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setPerfDays(d)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                    perfDays === d
                      ? 'bg-[#2563eb] text-white border-[#2563eb]'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {d} días
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {performanceList.map((m) => (
              <div
                key={m.employeeId}
                className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">{m.employeeName}</h3>
                    <p className="text-xs text-slate-500">{m.jobRole}</p>
                  </div>
                  <span className="text-[11px] font-semibold text-[#0284c7] bg-sky-50 border border-sky-200 rounded-lg px-2 py-0.5">
                    {m.attributedSalesCount} venta(s)
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs tabular-nums">
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-slate-500">Facturación</div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {formatMoney(m.revenueAttributed, business.currency)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-slate-500">Ticket promedio</div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {formatMoney(m.averageTicket, business.currency)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-slate-500">Ganancia bruta</div>
                    <div className="text-sm font-extrabold text-emerald-700">
                      {m.grossProfitAttributed !== null
                        ? formatMoney(m.grossProfitAttributed, business.currency)
                        : 'Sin detalle ítems'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-slate-500">Horas trabajadas</div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {m.workedHoursTotal} h
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-slate-500">Tareas cumplidas</div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {m.tasksCompletedCount}/{m.tasksAssignedCount}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-slate-500">Tardanzas / Aus.</div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {m.lateArrivalsCount} / {m.absencesCount}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                  Criterio: {m.attributionSourceNote}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* 8. PRIVATE STAFF ECONOMICS (OWNER & ADMIN ONLY) */}
      {/* ============================================================ */}
      {subTab === 'economics' && canSeeEconomics && (
        <div className="space-y-5" data-testid="staff-economics-panel">
          <div className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 text-xs text-[#1E3A8A] flex items-start gap-2.5">
            <Lock className="h-4 w-4 text-[#1E3A8A] shrink-0 mt-0.5" />
            <span>
              <strong>Área económica privada (exclusiva Dueño y Administrador):</strong> Los sueldos base de referencia, anticipos, adelantos y pagos nunca se muestran a encargados, cajeros ni empleados. No reemplaza liquidación legal ni recibos oficiales.
            </span>
          </div>

          {/* Per-employee summary */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {activeEmployees.map((emp) => {
              const summary = computeEmployeePaymentSummary({
                employee: emp,
                payments,
                monthPrefix: todayIso.slice(0, 7),
              });
              return (
                <div key={emp.id} className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-slate-900">{emp.fullName}</span>
                    <span className="text-[11px] font-semibold text-[#1E3A8A]">
                      {summary.agreedReferenceAmount !== null
                        ? `Base ${formatMoney(summary.agreedReferenceAmount, business.currency)}`
                        : 'Sin base acordada'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 tabular-nums">
                    <div>
                      <div className="text-slate-500">Pagado mes</div>
                      <div className="font-bold text-slate-900">
                        {formatMoney(summary.paidTotal, business.currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Anticipos</div>
                      <div className="font-bold text-amber-700">
                        {formatMoney(summary.advancesAndLoansTotal, business.currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Diferencia</div>
                      <div className="font-bold text-[#1E3A8A]">
                        {summary.remainingReferenceVsPaid !== null
                          ? formatMoney(summary.remainingReferenceVsPaid, business.currency)
                          : '—'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <section className="xl:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-slate-900">
                Registrar adelanto, pago o premio
              </h2>
              <form onSubmit={handleCreatePayment} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Empleado *</label>
                  <select
                    value={payEmpId || activeEmployees[0]?.id || ''}
                    onChange={(e) => setPayEmpId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[40px]"
                  >
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Concepto</label>
                    <select
                      value={payConcept}
                      onChange={(e) => setPayConcept(e.target.value as StaffPaymentConcept)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs min-h-[40px]"
                    >
                      {STAGE9_LIMITS.PAYMENT_CONCEPTS.map((c) => (
                        <option key={c} value={c}>
                          {STAFF_PAYMENT_CONCEPT_LABELS[c]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Estado</label>
                    <select
                      value={payStatus}
                      onChange={(e) => setPayStatus(e.target.value as StaffPaymentStatus)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs min-h-[40px]"
                    >
                      <option value="paid">Pagado</option>
                      <option value="pending">Pendiente</option>
                      <option value="settled">Descontado / Saldado</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Importe ({business.currency}) *</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums min-h-[40px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha *</label>
                    <input
                      type="date"
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Descripción *</label>
                  <input
                    type="text"
                    maxLength={240}
                    value={payDesc}
                    onChange={(e) => setPayDesc(e.target.value)}
                    placeholder="Ej: Adelanto primera quincena"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Medio</label>
                  <select
                    value={payMethod}
                    onChange={(e) =>
                      setPayMethod(e.target.value as Exclude<PaymentMethod, 'account' | 'split'>)
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs min-h-[40px]"
                  >
                    {STAGE9_LIMITS.PAYMENT_METHODS.filter((pm) => pm !== 'card').map((pm) => (
                      <option key={pm} value={pm}>
                        {PAYMENT_METHOD_LABELS[pm]}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Explicit Anti-Duplication Accounting Confirmation */}
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
                  <div className="font-bold text-slate-800">
                    Impacto contable opcional (anti-duplicación)
                  </div>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={payLinkCash}
                      disabled={!openCashSession}
                      onChange={(e) => setPayLinkCash(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb] mt-0.5"
                    />
                    <span>
                      Registrar egreso en Caja abierta{' '}
                      {openCashSession
                        ? '(arqueo del día)'
                        : '(requiere abrir sesión de caja primero)'}
                    </span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={payLinkExpense}
                      onChange={(e) => setPayLinkExpense(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb] mt-0.5"
                    />
                    <span>Registrar también en Gastos operativos (categoría "Sueldos y cargas")</span>
                  </label>
                </div>

                <input
                  type="text"
                  maxLength={600}
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Nota privada opcional..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[38px]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-[#2563EB] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1E3A8A] min-h-[42px] cursor-pointer"
                >
                  Guardar movimiento privado
                </button>
              </form>
            </section>

            <section className="xl:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-slate-900">
                Historial económico del personal ({payments.length})
              </h2>
              {payments.length === 0 ? (
                <p className="text-xs text-slate-500">Todavía no hay movimientos económicos cargados.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <div key={p.id} className="py-3 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">
                            {p.employeeName} · {STAFF_PAYMENT_CONCEPT_LABELS[p.conceptType]}
                          </div>
                          <div className="text-slate-600">{p.description}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {p.paymentDate} · {PAYMENT_METHOD_LABELS[p.paymentMethod]} ·{' '}
                            <strong>{STAFF_PAYMENT_STATUS_LABELS[p.status]}</strong>
                            {p.linkedCashMovementId ? ' · En Caja ✓' : ''}
                            {p.linkedExpenseId ? ' · En Gastos ✓' : ''}
                          </div>
                        </div>
                        <div className="text-sm font-extrabold text-slate-900 tabular-nums shrink-0">
                          {formatMoney(p.amount, business.currency)}
                        </div>
                      </div>

                      {p.status !== 'voided' && (
                        <div className="flex flex-wrap gap-1.5">
                          {!p.linkedExpenseId && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleLinkExistingAccounting(p, false, true)}
                              className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] cursor-pointer"
                            >
                              Imputar a Gastos
                            </button>
                          )}
                          {!p.linkedCashMovementId && openCashSession && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleLinkExistingAccounting(p, true, false)}
                              className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-900 cursor-pointer"
                            >
                              Imputar a Caja
                            </button>
                          )}
                          {p.status === 'pending' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdatePaymentStatus(p.id, 'paid')}
                              className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 cursor-pointer"
                            >
                              Marcar pagado
                            </button>
                          )}
                          {p.status !== 'settled' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdatePaymentStatus(p.id, 'settled')}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              Marcar saldado
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUpdatePaymentStatus(p.id, 'voided')}
                            className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 cursor-pointer"
                          >
                            Anular
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* 9. ARGENTINE LABOR MODULE (OWNER & ADMIN ONLY) */}
      {/* ============================================================ */}
      {subTab === 'labor' && canSeeEconomics && (
        <StaffLaborModuleView
          business={business}
          role={role}
          employees={employees}
          attendanceRecords={attendanceRecords}
          laborEstimations={laborEstimations}
          laborScaleOverrides={laborScaleOverrides}
          prefillEmployeeId={prefillLaborEmpId}
          onClearPrefillEmployee={() => setPrefillLaborEmpId(null)}
          onSaveEstimation={async (draft) => {
            if (isolatedMode && isolatedHandlers?.onSaveLaborEstimation) {
              isolatedHandlers.onSaveLaborEstimation(draft);
            } else {
              await saveLaborEstimation(business.id, userId, role, draft);
            }
          }}
          onDeleteEstimation={async (estimationId) => {
            if (isolatedMode && isolatedHandlers?.onDeleteLaborEstimation) {
              isolatedHandlers.onDeleteLaborEstimation(estimationId);
            } else {
              await deleteLaborEstimation(business.id, estimationId);
            }
          }}
          onSaveScaleOverride={async (input) => {
            if (isolatedMode && isolatedHandlers?.onSaveScaleOverride) {
              isolatedHandlers.onSaveScaleOverride(input);
            } else {
              await saveLaborScaleOverride(business.id, userId, role, input);
            }
          }}
          onDeleteScaleOverride={async (overrideId) => {
            if (isolatedMode && isolatedHandlers?.onDeleteScaleOverride) {
              isolatedHandlers.onDeleteScaleOverride(overrideId);
            } else {
              await deleteLaborScaleOverride(business.id, overrideId);
            }
          }}
        />
      )}

      {/* ============================================================ */}
      {/* MODALS (LEVEL 3 OVERLAYS) */}
      {/* ============================================================ */}
      <StaffProfileModal
        employee={profileEmp}
        currency={business.currency}
        role={role}
        schedules={schedules}
        attendanceRecords={attendanceRecords}
        tasks={tasks}
        requests={requests}
        payments={payments}
        laborEstimations={canSeeEconomics ? laborEstimations : []}
        performance={
          profileEmp ? performanceList.find((m) => m.employeeId === profileEmp.id) : undefined
        }
        onClose={() => setProfileEmp(null)}
        onEdit={(emp) => {
          setProfileEmp(null);
          openEditEmployeeModal(emp);
        }}
        onToggleInactive={(emp) => void handleToggleEmployeeInactive(emp)}
        onSendWhatsApp={(emp) => handleOpenWhatsAppStaff(emp, 'general_staff')}
        onSimulateLabor={
          canSeeEconomics
            ? (emp) => {
                setProfileEmp(null);
                setPrefillLaborEmpId(emp.id);
                setSubTab('labor');
              }
            : undefined
        }
      />

      {/* Create/Edit Employee Modal */}
      {empModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="emp-form-title"
        >
          <form
            onSubmit={handleSaveEmployee}
            className="w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[90vh] overflow-y-auto space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h2 id="emp-form-title" className="text-lg font-extrabold text-slate-900">
                {editingEmp ? `Editar a ${editingEmp.fullName}` : 'Registrar nuevo empleado'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setEmpModalOpen(false);
                  setEditingEmp(null);
                }}
                className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombre completo *
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Puesto / función *
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={formJobRole}
                  onChange={(e) => setFormJobRole(e.target.value)}
                  placeholder="Ej: Cajero, Vendedor, Repositor"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Teléfono</label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.PHONE_MAX}
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Correo</label>
                <input
                  type="email"
                  maxLength={SCHEMA_LIMITS.EMAIL_MAX}
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha ingreso *</label>
                <input
                  type="date"
                  value={formHireDate}
                  onChange={(e) => setFormHireDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Modalidad *</label>
                <select
                  value={formWorkdayType}
                  onChange={(e) => setFormWorkdayType(e.target.value as WorkdayType)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[40px]"
                >
                  {STAGE9_LIMITS.WORKDAY_TYPES.map((w) => (
                    <option key={w} value={w}>
                      {WORKDAY_TYPE_LABELS[w]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Estado laboral</label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as EmployeeStatus)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[40px]"
                >
                  {STAGE9_LIMITS.EMPLOYEE_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {EMPLOYEE_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Horario habitual</label>
                <input
                  type="text"
                  maxLength={160}
                  value={formRegularSchedule}
                  onChange={(e) => setFormRegularSchedule(e.target.value)}
                  placeholder="Ej: Lun a Sáb 09:00 a 17:00"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[40px]"
                />
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
              <div className="text-xs font-bold text-slate-800">
                Vinculación opcional con cuenta de acceso ENB
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.ID_MAX}
                  value={formLinkedUid}
                  onChange={(e) => setFormLinkedUid(e.target.value)}
                  placeholder="UID de usuario ENB (opcional)"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
                />
                <input
                  type="email"
                  maxLength={SCHEMA_LIMITS.EMAIL_MAX}
                  value={formLinkedEmail}
                  onChange={(e) => setFormLinkedEmail(e.target.value)}
                  placeholder="Correo cuenta vinculada (opcional)"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>

            {canSeeEconomics && (
              <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3 space-y-2">
                <div className="text-xs font-bold text-[#1E3A8A] flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-[#1E3A8A]" />
                  Referencia económica base (solo Dueño / Admin)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={formAgreedRemun}
                    onChange={(e) => setFormAgreedRemun(e.target.value)}
                    placeholder={`Monto base (${business.currency})`}
                    className="rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs tabular-nums"
                  />
                  <select
                    value={formAgreedFreq}
                    onChange={(e) => setFormAgreedFreq(e.target.value as StaffPayFrequency)}
                    className="rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs"
                  >
                    {STAGE9_LIMITS.PAY_FREQUENCIES.map((f) => (
                      <option key={f} value={f}>
                        {PAY_FREQUENCY_LABELS[f]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Observaciones internas</label>
              <textarea
                rows={2}
                maxLength={600}
                value={formInternalNotes}
                onChange={(e) => setFormInternalNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setEmpModalOpen(false);
                  setEditingEmp(null);
                }}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-[#2563eb] px-5 py-2 text-xs font-bold text-white hover:bg-[#1d4ed8] cursor-pointer"
              >
                {busy ? 'Guardando...' : editingEmp ? 'Guardar cambios' : 'Crear empleado'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Attendance Correction Request Modal (Manager/Owner view) */}
      {correctingRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmitCorrection}
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Solicitar corrección · {correctingRecord.employeeName}
              </h3>
              <button
                type="button"
                onClick={() => setCorrectingRecord(null)}
                className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Entrada (HH:mm)</label>
                <input
                  type="time"
                  value={corrIn}
                  onChange={(e) => setCorrIn(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Salida (HH:mm)</label>
                <input
                  type="time"
                  value={corrOut}
                  onChange={(e) => setCorrOut(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Motivo *</label>
              <textarea
                rows={2}
                maxLength={500}
                value={corrReason}
                onChange={(e) => setCorrReason(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCorrectingRecord(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                Enviar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Attendance Correction Review Modal (Non-Destructive) */}
      {reviewingRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Revisar corrección ({reviewingRecord.workDateIso})
              </h3>
              <button
                type="button"
                onClick={() => setReviewingRecord(null)}
                className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
              <div>
                <strong>Empleado:</strong> {reviewingRecord.employeeName}
              </div>
              <div>
                <strong>Marca original (preservada):</strong> {formatTimeOnly(reviewingRecord.checkInAt)} →{' '}
                {formatTimeOnly(reviewingRecord.checkOutAt)}
              </div>
              <div className="text-[#0284c7] font-bold">
                <strong>Solicitado:</strong>{' '}
                {reviewingRecord.correctionRequestedCheckIn || 'Sin cambio'} →{' '}
                {reviewingRecord.correctionRequestedCheckOut || 'Sin cambio'}
              </div>
              <div>
                <strong>Motivo:</strong> {reviewingRecord.correctionReason}
              </div>
            </div>
            <input
              type="text"
              maxLength={400}
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="Nota de revisión (opcional)..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleResolveCorrection('rejected')}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                Rechazar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleResolveCorrection('approved')}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                Aprobar preservando original
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Editable Checklist Template Modal */}
      {templateEditorOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveTemplate}
            className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Editar plantilla de checklist</h3>
              <button
                type="button"
                onClick={() => setTemplateEditorOpen(false)}
                className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {mergedTemplates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setEditingTplId(tpl.id);
                    setEditingTplName(tpl.name);
                    setEditingTplCategory(tpl.categoryTag);
                    setEditingTplItemsText(tpl.items.join('\n'));
                  }}
                  className={`rounded-lg px-2.5 py-1 font-semibold border cursor-pointer ${
                    editingTplId === tpl.id
                      ? 'bg-[#2563eb] text-white border-[#2563eb]'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  {tpl.name}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                maxLength={120}
                value={editingTplName}
                onChange={(e) => setEditingTplName(e.target.value)}
                placeholder="Nombre plantilla"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                maxLength={60}
                value={editingTplCategory}
                onChange={(e) => setEditingTplCategory(e.target.value)}
                placeholder="Etiqueta"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <textarea
              rows={5}
              value={editingTplItemsText}
              onChange={(e) => setEditingTplItemsText(e.target.value)}
              placeholder="Un ítem por línea..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTemplateEditorOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700 cursor-pointer"
              >
                Cerrar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-[#2563eb] px-4 py-2 font-bold text-white cursor-pointer"
              >
                Guardar plantilla
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
