import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './config';
import { handleFirestoreError, OperationType } from './errors';
import { buildAuditLogPayload } from './stage6Service';
import { getTodayIsoDate } from '../domain/stage2Validation';
import {
  appendScheduleChangeHistory,
  buildAttendanceCheckOutMetrics,
  checkStaffPaymentAccountingEligibility,
  computeLateMinutes,
  resolveAttendanceCorrection,
  type ValidatedEmployeeInput,
  type ValidatedStaffPaymentInput,
  type ValidatedStaffRequestInput,
  type ValidatedStaffTaskInput,
  type ValidatedWorkScheduleInput,
} from '../domain/stage9Staff';
import {
  canManageStaff,
  canViewStaffEconomics,
  type AttendanceRecord,
  type Employee,
  type LaborCalculationKind,
  type LaborScaleOverride,
  type MemberRole,
  type StaffLaborEstimation,
  type StaffLaborEstimationLineItem,
  type StaffNotification,
  type StaffPayment,
  type StaffPaymentStatus,
  type StaffRequest,
  type StaffTask,
  type StaffTaskChecklistItem,
  type StaffTaskStatus,
  type StaffTaskTemplate,
  type StoreActivityType,
  type WorkSchedule,
} from '../domain/types';
import { resolveAccountTypeForMethod, resolveSettlementStatusForMethod } from '../domain/paymentAccounts';
import { roundMoney, sanitizeText } from '../domain/validation';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as Timestamp).toDate();
  }
  return null;
}

// ============================================================
// Role-Scoped Real-Time Subscriptions (Spark-Optimized & Rules-Aligned)
// ============================================================

export function subscribeEmployees(
  businessId: string,
  role: MemberRole,
  userId: string,
  onData: (employees: Employee[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/employees`;
  const colRef = collection(db, 'businesses', businessId, 'employees');
  const q = canManageStaff(role)
    ? query(colRef, limit(150))
    : query(colRef, where('linkedUserId', '==', userId), limit(5));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Employee[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          fullName: String(data.fullName || ''),
          photoUrl: data.photoUrl ? String(data.photoUrl) : undefined,
          phone: data.phone ? String(data.phone) : undefined,
          email: data.email ? String(data.email) : undefined,
          jobRole: String(data.jobRole || ''),
          hireDate: String(data.hireDate || ''),
          workdayType: data.workdayType || 'full_time',
          regularSchedule: data.regularSchedule ? String(data.regularSchedule) : undefined,
          status: data.status || 'active',
          internalNotes: data.internalNotes ? String(data.internalNotes) : undefined,
          linkedUserId: data.linkedUserId ? String(data.linkedUserId) : undefined,
          linkedUserEmail: data.linkedUserEmail ? String(data.linkedUserEmail) : undefined,
          agreedBaseRemuneration:
            canViewStaffEconomics(role) && typeof data.agreedBaseRemuneration === 'number'
              ? Number(data.agreedBaseRemuneration)
              : undefined,
          agreedPayFrequency:
            canViewStaffEconomics(role) && data.agreedPayFrequency
              ? data.agreedPayFrequency
              : undefined,
          cctId:
            canViewStaffEconomics(role) && data.cctId ? String(data.cctId) : undefined,
          cctCategoryId:
            canViewStaffEconomics(role) && data.cctCategoryId
              ? String(data.cctCategoryId)
              : undefined,
          weeklyHours:
            canViewStaffEconomics(role) && typeof data.weeklyHours === 'number'
              ? Number(data.weeklyHours)
              : undefined,
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => a.fullName.localeCompare(b.fullName, 'es-AR'));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export function subscribeWorkSchedules(
  businessId: string,
  role: MemberRole,
  userId: string,
  onData: (schedules: WorkSchedule[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/workSchedules`;
  const colRef = collection(db, 'businesses', businessId, 'workSchedules');
  const q = canManageStaff(role)
    ? query(colRef, limit(150))
    : query(colRef, where('linkedUserId', '==', userId), limit(80));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: WorkSchedule[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          employeeId: String(data.employeeId || ''),
          employeeName: String(data.employeeName || ''),
          linkedUserId: data.linkedUserId ? String(data.linkedUserId) : undefined,
          dateIso: String(data.dateIso || ''),
          startTime: String(data.startTime || ''),
          endTime: String(data.endTime || ''),
          breakMinutes: Number(data.breakMinutes ?? 0),
          shiftRole: data.shiftRole ? String(data.shiftRole) : undefined,
          replacementEmployeeId: data.replacementEmployeeId ? String(data.replacementEmployeeId) : undefined,
          replacementEmployeeName: data.replacementEmployeeName
            ? String(data.replacementEmployeeName)
            : undefined,
          notes: data.notes ? String(data.notes) : undefined,
          changeHistory: Array.isArray(data.changeHistory) ? data.changeHistory : [],
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) =>
        a.dateIso !== b.dateIso
          ? a.dateIso.localeCompare(b.dateIso)
          : a.startTime.localeCompare(b.startTime)
      );
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export function subscribeAttendanceRecords(
  businessId: string,
  role: MemberRole,
  userId: string,
  onData: (records: AttendanceRecord[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/attendanceRecords`;
  const colRef = collection(db, 'businesses', businessId, 'attendanceRecords');
  const q = canManageStaff(role)
    ? query(colRef, limit(150))
    : query(colRef, where('linkedUserId', '==', userId), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: AttendanceRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          employeeId: String(data.employeeId || ''),
          employeeName: String(data.employeeName || ''),
          linkedUserId: data.linkedUserId ? String(data.linkedUserId) : undefined,
          workDateIso: String(data.workDateIso || ''),
          scheduleId: data.scheduleId ? String(data.scheduleId) : undefined,
          scheduledStartTime: data.scheduledStartTime ? String(data.scheduledStartTime) : undefined,
          checkInAt: toDate(data.checkInAt),
          checkOutAt: toDate(data.checkOutAt),
          originalCheckInAt: toDate(data.originalCheckInAt),
          originalCheckOutAt: toDate(data.originalCheckOutAt),
          workedMinutes:
            typeof data.workedMinutes === 'number' ? Number(data.workedMinutes) : undefined,
          lateMinutes: typeof data.lateMinutes === 'number' ? Number(data.lateMinutes) : undefined,
          status: data.status || 'completed',
          incidentNote: data.incidentNote ? String(data.incidentNote) : undefined,
          absenceReason: data.absenceReason ? String(data.absenceReason) : undefined,
          correctionRequestedAt: toDate(data.correctionRequestedAt),
          correctionReason: data.correctionReason ? String(data.correctionReason) : undefined,
          correctionRequestedCheckIn: data.correctionRequestedCheckIn
            ? String(data.correctionRequestedCheckIn)
            : undefined,
          correctionRequestedCheckOut: data.correctionRequestedCheckOut
            ? String(data.correctionRequestedCheckOut)
            : undefined,
          correctionStatus: data.correctionStatus || 'none',
          reviewedBy: data.reviewedBy ? String(data.reviewedBy) : undefined,
          reviewedAt: toDate(data.reviewedAt),
          correctionResolutionNote: data.correctionResolutionNote
            ? String(data.correctionResolutionNote)
            : undefined,
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) =>
        b.workDateIso !== a.workDateIso
          ? b.workDateIso.localeCompare(a.workDateIso)
          : (b.checkInAt?.getTime() ?? 0) - (a.checkInAt?.getTime() ?? 0)
      );
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export function subscribeStaffRequests(
  businessId: string,
  role: MemberRole,
  userId: string,
  onData: (requests: StaffRequest[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/staffRequests`;
  const colRef = collection(db, 'businesses', businessId, 'staffRequests');
  const q = canManageStaff(role)
    ? query(colRef, limit(120))
    : query(colRef, where('linkedUserId', '==', userId), limit(60));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: StaffRequest[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          employeeId: String(data.employeeId || ''),
          employeeName: String(data.employeeName || ''),
          linkedUserId: data.linkedUserId ? String(data.linkedUserId) : undefined,
          type: data.type || 'other',
          startDateIso: String(data.startDateIso || ''),
          endDateIso: data.endDateIso ? String(data.endDateIso) : undefined,
          targetEmployeeId: data.targetEmployeeId ? String(data.targetEmployeeId) : undefined,
          targetEmployeeName: data.targetEmployeeName ? String(data.targetEmployeeName) : undefined,
          reason: String(data.reason || ''),
          status: data.status || 'pending',
          reviewedBy: data.reviewedBy ? String(data.reviewedBy) : undefined,
          reviewedByName: data.reviewedByName ? String(data.reviewedByName) : undefined,
          reviewedAt: toDate(data.reviewedAt),
          resolutionNotes: data.resolutionNotes ? String(data.resolutionNotes) : undefined,
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export function subscribeStaffTasks(
  businessId: string,
  role: MemberRole,
  userId: string,
  onData: (tasks: StaffTask[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/staffTasks`;
  const colRef = collection(db, 'businesses', businessId, 'staffTasks');
  const q = canManageStaff(role)
    ? query(colRef, limit(120))
    : query(colRef, where('assigneeUserIds', 'array-contains', userId), limit(80));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: StaffTask[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title || ''),
          instructions: data.instructions ? String(data.instructions) : undefined,
          assigneeEmployeeIds: Array.isArray(data.assigneeEmployeeIds)
            ? data.assigneeEmployeeIds.map(String)
            : [],
          assigneeNames: Array.isArray(data.assigneeNames) ? data.assigneeNames.map(String) : [],
          assigneeUserIds: Array.isArray(data.assigneeUserIds)
            ? data.assigneeUserIds.map(String)
            : [],
          priority: data.priority || 'medium',
          dueDateIso: String(data.dueDateIso || ''),
          dueTime: data.dueTime ? String(data.dueTime) : undefined,
          status: data.status || 'pending',
          categoryTag: data.categoryTag ? String(data.categoryTag) : undefined,
          checklist: Array.isArray(data.checklist) ? data.checklist : [],
          completedBy: data.completedBy ? String(data.completedBy) : undefined,
          completedByName: data.completedByName ? String(data.completedByName) : undefined,
          completedAt: toDate(data.completedAt),
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => a.dueDateIso.localeCompare(b.dueDateIso));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export function subscribeStaffTaskTemplates(
  businessId: string,
  role: MemberRole,
  onData: (templates: StaffTaskTemplate[]) => void,
  onError?: (error: Error) => void
): () => void {
  if (!canManageStaff(role)) {
    onData([]);
    return () => {};
  }
  const path = `businesses/${businessId}/staffTaskTemplates`;
  const q = query(collection(db, 'businesses', businessId, 'staffTaskTemplates'), limit(40));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: StaffTaskTemplate[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          categoryTag: String(data.categoryTag || ''),
          items: Array.isArray(data.items) ? data.items.map(String) : [],
          updatedBy: String(data.updatedBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export function subscribeStaffPayments(
  businessId: string,
  role: MemberRole,
  onData: (payments: StaffPayment[]) => void,
  onError?: (error: Error) => void
): () => void {
  if (!canViewStaffEconomics(role)) {
    onData([]);
    return () => {};
  }
  const path = `businesses/${businessId}/staffPayments`;
  const q = query(collection(db, 'businesses', businessId, 'staffPayments'), limit(150));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: StaffPayment[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          employeeId: String(data.employeeId || ''),
          employeeName: String(data.employeeName || ''),
          conceptType: data.conceptType || 'advance',
          description: String(data.description || ''),
          amount: Number(data.amount ?? 0),
          paymentDate: String(data.paymentDate || ''),
          status: data.status || 'paid',
          paymentMethod: data.paymentMethod || 'cash',
          notes: data.notes ? String(data.notes) : undefined,
          linkedCashMovementId: data.linkedCashMovementId
            ? String(data.linkedCashMovementId)
            : undefined,
          linkedExpenseId: data.linkedExpenseId ? String(data.linkedExpenseId) : undefined,
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export function subscribeStaffNotifications(
  businessId: string,
  role: MemberRole,
  userId: string,
  onData: (notifications: StaffNotification[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/staffNotifications`;
  const colRef = collection(db, 'businesses', businessId, 'staffNotifications');
  const q = canManageStaff(role)
    ? query(colRef, limit(100))
    : query(colRef, where('targetUserId', '==', userId), limit(60));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: StaffNotification[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          dedupKey: String(data.dedupKey || d.id),
          targetEmployeeId: data.targetEmployeeId ? String(data.targetEmployeeId) : undefined,
          targetUserId: data.targetUserId ? String(data.targetUserId) : undefined,
          recipientScope: data.recipientScope === 'employee' ? 'employee' : 'admin',
          category: data.category || 'staff_alert',
          title: String(data.title || ''),
          message: String(data.message || ''),
          read: Boolean(data.read),
          entityType: data.entityType ? String(data.entityType) : undefined,
          entityId: data.entityId ? String(data.entityId) : undefined,
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

// ============================================================
// Employee Registry CRUD (Logical Deactivation Preserves History)
// ============================================================

export async function createEmployee(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  input: ValidatedEmployeeInput
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'employees'));
  const path = `businesses/${businessId}/employees/${ref.id}`;
  const includeEcon = canViewStaffEconomics(actorRole);

  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      fullName: input.fullName,
      ...(input.photoUrl ? { photoUrl: input.photoUrl } : {}),
      ...(input.phone ? { phone: input.phone } : {}),
      ...(input.email ? { email: input.email } : {}),
      jobRole: input.jobRole,
      hireDate: input.hireDate,
      workdayType: input.workdayType,
      ...(input.regularSchedule ? { regularSchedule: input.regularSchedule } : {}),
      status: input.status,
      ...(input.internalNotes ? { internalNotes: input.internalNotes } : {}),
      ...(input.linkedUserId ? { linkedUserId: input.linkedUserId } : {}),
      ...(input.linkedUserEmail ? { linkedUserEmail: input.linkedUserEmail } : {}),
      ...(includeEcon && input.agreedBaseRemuneration !== undefined
        ? { agreedBaseRemuneration: input.agreedBaseRemuneration }
        : {}),
      ...(includeEcon && input.agreedPayFrequency
        ? { agreedPayFrequency: input.agreedPayFrequency }
        : {}),
      ...(includeEcon && input.cctId ? { cctId: input.cctId } : {}),
      ...(includeEcon && input.cctCategoryId ? { cctCategoryId: input.cctCategoryId } : {}),
      ...(includeEcon && input.weeklyHours !== undefined
        ? { weeklyHours: input.weeklyHours }
        : {}),
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(collection(db, 'businesses', businessId, 'auditLogs')),
      buildAuditLogPayload({
        action: 'staff_change',
        entityType: 'employee',
        entityId: ref.id,
        summary: `Alta de empleado: ${input.fullName} (${input.jobRole})`,
        actorId: userId,
        actorRole,
      })
    );
    await batch.commit();
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateEmployee(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  employeeId: string,
  input: ValidatedEmployeeInput
): Promise<void> {
  const ref = doc(db, 'businesses', businessId, 'employees', employeeId);
  const path = `businesses/${businessId}/employees/${employeeId}`;
  const includeEcon = canViewStaffEconomics(actorRole);

  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      fullName: input.fullName,
      photoUrl: input.photoUrl ?? '',
      phone: input.phone ?? '',
      email: input.email ?? '',
      jobRole: input.jobRole,
      hireDate: input.hireDate,
      workdayType: input.workdayType,
      regularSchedule: input.regularSchedule ?? '',
      status: input.status,
      internalNotes: input.internalNotes ?? '',
      linkedUserId: input.linkedUserId ?? '',
      linkedUserEmail: input.linkedUserEmail ?? '',
      ...(includeEcon && input.agreedBaseRemuneration !== undefined
        ? { agreedBaseRemuneration: input.agreedBaseRemuneration }
        : {}),
      ...(includeEcon && input.agreedPayFrequency
        ? { agreedPayFrequency: input.agreedPayFrequency }
        : {}),
      ...(includeEcon && input.cctId !== undefined ? { cctId: input.cctId } : {}),
      ...(includeEcon && input.cctCategoryId !== undefined
        ? { cctCategoryId: input.cctCategoryId }
        : {}),
      ...(includeEcon && input.weeklyHours !== undefined && input.weeklyHours > 0
        ? { weeklyHours: input.weeklyHours }
        : {}),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(collection(db, 'businesses', businessId, 'auditLogs')),
      buildAuditLogPayload({
        action: 'staff_change',
        entityType: 'employee',
        entityId: employeeId,
        summary: `Actualización de legajo: ${input.fullName} (estado: ${input.status})`,
        actorId: userId,
        actorRole,
      })
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================
// Work Schedules & Shift Management
// ============================================================

export async function createWorkSchedule(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  input: ValidatedWorkScheduleInput
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'workSchedules'));
  const path = `businesses/${businessId}/workSchedules/${ref.id}`;
  const initialHistory = appendScheduleChangeHistory([], {
    changedAtIso: new Date().toISOString(),
    changedBy: userId,
    summary: `Turno asignado: ${input.dateIso} ${input.startTime}-${input.endTime}`,
  });

  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      employeeId: input.employeeId,
      employeeName: input.employeeName,
      ...(input.linkedUserId ? { linkedUserId: input.linkedUserId } : {}),
      dateIso: input.dateIso,
      startTime: input.startTime,
      endTime: input.endTime,
      breakMinutes: input.breakMinutes,
      ...(input.shiftRole ? { shiftRole: input.shiftRole } : {}),
      ...(input.replacementEmployeeId ? { replacementEmployeeId: input.replacementEmployeeId } : {}),
      ...(input.replacementEmployeeName
        ? { replacementEmployeeName: input.replacementEmployeeName }
        : {}),
      ...(input.notes ? { notes: input.notes } : {}),
      changeHistory: initialHistory,
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (input.linkedUserId) {
      batch.set(doc(collection(db, 'businesses', businessId, 'staffNotifications')), {
        dedupKey: `shift_assigned_${ref.id}`,
        targetEmployeeId: input.employeeId,
        targetUserId: input.linkedUserId,
        recipientScope: 'employee',
        category: 'shift_assigned',
        title: `Nuevo turno asignado (${input.dateIso})`,
        message: `${input.startTime} a ${input.endTime}${input.shiftRole ? ` · ${input.shiftRole}` : ''}`,
        read: false,
        entityType: 'workSchedule',
        entityId: ref.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(
      doc(collection(db, 'businesses', businessId, 'auditLogs')),
      buildAuditLogPayload({
        action: 'staff_schedule_change',
        entityType: 'workSchedule',
        entityId: ref.id,
        summary: `Turno para ${input.employeeName}: ${input.dateIso} ${input.startTime}-${input.endTime}`,
        actorId: userId,
        actorRole,
      })
    );
    await batch.commit();
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWorkSchedule(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  schedule: WorkSchedule,
  input: ValidatedWorkScheduleInput
): Promise<void> {
  const ref = doc(db, 'businesses', businessId, 'workSchedules', schedule.id);
  const path = `businesses/${businessId}/workSchedules/${schedule.id}`;
  const nextHistory = appendScheduleChangeHistory(schedule.changeHistory, {
    changedAtIso: new Date().toISOString(),
    changedBy: userId,
    summary: `Actualizado a ${input.dateIso} ${input.startTime}-${input.endTime}${input.replacementEmployeeName ? ` (reemplazo: ${input.replacementEmployeeName})` : ''}`,
  });

  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      employeeId: input.employeeId,
      employeeName: input.employeeName,
      linkedUserId: input.linkedUserId ?? '',
      dateIso: input.dateIso,
      startTime: input.startTime,
      endTime: input.endTime,
      breakMinutes: input.breakMinutes,
      shiftRole: input.shiftRole ?? '',
      replacementEmployeeId: input.replacementEmployeeId ?? '',
      replacementEmployeeName: input.replacementEmployeeName ?? '',
      notes: input.notes ?? '',
      changeHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });
    if (input.linkedUserId) {
      batch.set(doc(collection(db, 'businesses', businessId, 'staffNotifications')), {
        dedupKey: `shift_changed_${schedule.id}_${Date.now()}`,
        targetEmployeeId: input.employeeId,
        targetUserId: input.linkedUserId,
        recipientScope: 'employee',
        category: 'shift_changed',
        title: `Cambio de turno (${input.dateIso})`,
        message: `Nuevo horario: ${input.startTime} a ${input.endTime}${input.replacementEmployeeName ? ` · reemplazo ${input.replacementEmployeeName}` : ''}`,
        read: false,
        entityType: 'workSchedule',
        entityId: schedule.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(
      doc(collection(db, 'businesses', businessId, 'auditLogs')),
      buildAuditLogPayload({
        action: 'staff_schedule_change',
        entityType: 'workSchedule',
        entityId: schedule.id,
        summary: `Cambio de turno ${input.employeeName}: ${input.dateIso} ${input.startTime}-${input.endTime}`,
        actorId: userId,
        actorRole,
      })
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWorkSchedule(businessId: string, scheduleId: string): Promise<void> {
  const path = `businesses/${businessId}/workSchedules/${scheduleId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'workSchedules', scheduleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================
// Attendance & Non-Destructive Corrections
// ============================================================

export async function clockInAttendance(
  businessId: string,
  userId: string,
  employee: Employee,
  options?: {
    matchedSchedule?: WorkSchedule;
    incidentNote?: string;
    hasExistingOpenShift?: boolean;
  }
): Promise<string> {
  if (options?.hasExistingOpenShift) {
    throw new Error(`${employee.fullName} ya tiene una jornada abierta. Cerrá la salida antes de fichar una nueva entrada.`);
  }
  const ref = doc(collection(db, 'businesses', businessId, 'attendanceRecords'));
  const path = `businesses/${businessId}/attendanceRecords/${ref.id}`;
  const now = new Date();
  const workDateIso = getTodayIsoDate(now);
  const scheduledStartTime = options?.matchedSchedule?.startTime;
  const lateMinutes = computeLateMinutes({
    checkInDate: now,
    workDateIso,
    scheduledStartTime,
  });
  const incidentNote = sanitizeText(options?.incidentNote, 500);

  try {
    await setDoc(ref, {
      employeeId: employee.id,
      employeeName: employee.fullName,
      ...(employee.linkedUserId ? { linkedUserId: employee.linkedUserId } : {}),
      workDateIso,
      ...(options?.matchedSchedule ? { scheduleId: options.matchedSchedule.id } : {}),
      ...(scheduledStartTime ? { scheduledStartTime } : {}),
      checkInAt: serverTimestamp(),
      originalCheckInAt: serverTimestamp(),
      lateMinutes,
      status: 'open',
      ...(incidentNote ? { incidentNote } : {}),
      correctionStatus: 'none',
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clockOutAttendance(
  businessId: string,
  record: AttendanceRecord,
  incidentNote?: string
): Promise<number> {
  const ref = doc(db, 'businesses', businessId, 'attendanceRecords', record.id);
  const path = `businesses/${businessId}/attendanceRecords/${record.id}`;
  const now = new Date();
  const check = buildAttendanceCheckOutMetrics({ record, checkOutAt: now });
  if (!check.ok) {
    throw new Error(check.error);
  }
  const cleanNote = sanitizeText(incidentNote, 500);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        throw new Error('El registro de asistencia ya no existe.');
      }
      const data = snap.data();
      if (data.status !== 'open') {
        throw new Error('Esta jornada ya fue cerrada.');
      }
      const liveCheckIn = toDate(data.checkInAt) ?? record.checkInAt ?? now;
      const workedMinutes = Math.min(
        1440,
        Math.max(0, Math.round((now.getTime() - liveCheckIn.getTime()) / 60000))
      );

      tx.update(ref, {
        checkOutAt: serverTimestamp(),
        ...(!('originalCheckOutAt' in data) ? { originalCheckOutAt: serverTimestamp() } : {}),
        workedMinutes,
        status: 'completed',
        ...(cleanNote ? { incidentNote: cleanNote } : {}),
        updatedAt: serverTimestamp(),
      });
      return workedMinutes;
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('cerrada') || error.message.includes('existe'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function registerAbsenceRecord(
  businessId: string,
  userId: string,
  employee: Employee,
  params: {
    workDateIso: string;
    justified: boolean;
    absenceReason: string;
    matchedSchedule?: WorkSchedule;
  }
): Promise<string> {
  const reason = sanitizeText(params.absenceReason, 500);
  if (!reason) {
    throw new Error('Indicá el motivo o constancia de la ausencia.');
  }
  const ref = doc(collection(db, 'businesses', businessId, 'attendanceRecords'));
  const path = `businesses/${businessId}/attendanceRecords/${ref.id}`;

  try {
    await setDoc(ref, {
      employeeId: employee.id,
      employeeName: employee.fullName,
      ...(employee.linkedUserId ? { linkedUserId: employee.linkedUserId } : {}),
      workDateIso: params.workDateIso,
      ...(params.matchedSchedule ? { scheduleId: params.matchedSchedule.id } : {}),
      ...(params.matchedSchedule ? { scheduledStartTime: params.matchedSchedule.startTime } : {}),
      status: params.justified ? 'absent_justified' : 'absent_unjustified',
      absenceReason: reason,
      workedMinutes: 0,
      lateMinutes: 0,
      correctionStatus: 'none',
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function requestAttendanceCorrection(
  businessId: string,
  recordId: string,
  input: {
    correctionReason: string;
    correctionRequestedCheckIn?: string;
    correctionRequestedCheckOut?: string;
  }
): Promise<void> {
  const path = `businesses/${businessId}/attendanceRecords/${recordId}`;
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'attendanceRecords', recordId), {
      correctionRequestedAt: serverTimestamp(),
      correctionReason: input.correctionReason,
      ...(input.correctionRequestedCheckIn
        ? { correctionRequestedCheckIn: input.correctionRequestedCheckIn }
        : {}),
      ...(input.correctionRequestedCheckOut
        ? { correctionRequestedCheckOut: input.correctionRequestedCheckOut }
        : {}),
      correctionStatus: 'pending',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resolveAttendanceCorrectionTransaction(
  businessId: string,
  reviewerId: string,
  reviewerRole: MemberRole,
  record: AttendanceRecord,
  decision: 'approved' | 'rejected',
  resolutionNote?: string
): Promise<void> {
  const resolved = resolveAttendanceCorrection({ record, decision, resolutionNote });
  if (!resolved.ok) {
    throw new Error(resolved.error);
  }
  const ref = doc(db, 'businesses', businessId, 'attendanceRecords', record.id);
  const path = `businesses/${businessId}/attendanceRecords/${record.id}`;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        throw new Error('El registro de asistencia ya no existe.');
      }
      const existingData = snap.data();

      // Preserve raw Firestore Timestamp references so Rules equality (`incoming().originalCheckInAt == existing().originalCheckInAt`) is exact
      const origInValue = existingData.originalCheckInAt ?? existingData.checkInAt;
      const origOutValue = existingData.originalCheckOutAt ?? existingData.checkOutAt;

      const patch: Record<string, unknown> = {
        correctionStatus: resolved.value.correctionStatus,
        reviewedBy: reviewerId,
        reviewedAt: serverTimestamp(),
        correctionResolutionNote: resolved.value.correctionResolutionNote ?? '',
        updatedAt: serverTimestamp(),
      };

      if (origInValue) {
        patch.originalCheckInAt = origInValue;
      }
      if (origOutValue) {
        patch.originalCheckOutAt = origOutValue;
      }

      if (decision === 'approved') {
        if (resolved.value.checkInAt) {
          patch.checkInAt = Timestamp.fromDate(resolved.value.checkInAt);
        }
        if (resolved.value.checkOutAt) {
          patch.checkOutAt = Timestamp.fromDate(resolved.value.checkOutAt);
        }
        patch.workedMinutes = resolved.value.workedMinutes;
        patch.lateMinutes = resolved.value.lateMinutes;
        patch.status = resolved.value.status;
      }

      tx.update(ref, patch);

      tx.set(
        doc(collection(db, 'businesses', businessId, 'auditLogs')),
        buildAuditLogPayload({
          action: 'attendance_correction',
          entityType: 'attendanceRecord',
          entityId: record.id,
          summary: `Corrección de asistencia ${decision === 'approved' ? 'aprobada' : 'rechazada'}: ${record.employeeName} (${record.workDateIso})`,
          actorId: reviewerId,
          actorRole: reviewerRole,
          details: resolved.value.correctionResolutionNote,
        })
      );
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('ya no existe')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================
// Staff Requests (Leave, Day Off, Absence, Shift Swap)
// ============================================================

export async function createStaffRequest(
  businessId: string,
  userId: string,
  input: ValidatedStaffRequestInput
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'staffRequests'));
  const path = `businesses/${businessId}/staffRequests/${ref.id}`;

  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      employeeId: input.employeeId,
      employeeName: input.employeeName,
      ...(input.linkedUserId ? { linkedUserId: input.linkedUserId } : {}),
      type: input.type,
      startDateIso: input.startDateIso,
      ...(input.endDateIso ? { endDateIso: input.endDateIso } : {}),
      ...(input.targetEmployeeId ? { targetEmployeeId: input.targetEmployeeId } : {}),
      ...(input.targetEmployeeName ? { targetEmployeeName: input.targetEmployeeName } : {}),
      reason: input.reason,
      status: 'pending',
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(collection(db, 'businesses', businessId, 'staffNotifications')), {
      dedupKey: `staff_req_${ref.id}`,
      targetEmployeeId: input.employeeId,
      recipientScope: 'admin',
      category: 'staff_alert',
      title: `Nueva solicitud de ${input.employeeName}`,
      message: `${input.startDateIso}: ${input.reason.slice(0, 120)}`,
      read: false,
      entityType: 'staffRequest',
      entityId: ref.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function resolveStaffRequest(
  businessId: string,
  reviewerId: string,
  reviewerName: string,
  reviewerRole: MemberRole,
  req: StaffRequest,
  decision: 'approved' | 'rejected',
  resolutionNotes?: string
): Promise<void> {
  const ref = doc(db, 'businesses', businessId, 'staffRequests', req.id);
  const path = `businesses/${businessId}/staffRequests/${req.id}`;
  const cleanNotes = sanitizeText(resolutionNotes, 500);

  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      status: decision,
      reviewedBy: reviewerId,
      reviewedByName: sanitizeText(reviewerName, 120) || 'Administración',
      reviewedAt: serverTimestamp(),
      resolutionNotes: cleanNotes,
      updatedAt: serverTimestamp(),
    });
    if (req.linkedUserId) {
      batch.set(doc(collection(db, 'businesses', businessId, 'staffNotifications')), {
        dedupKey: `req_resolved_${req.id}_${decision}`,
        targetEmployeeId: req.employeeId,
        targetUserId: req.linkedUserId,
        recipientScope: 'employee',
        category: 'request_update',
        title: `Tu solicitud fue ${decision === 'approved' ? 'aprobada' : 'rechazada'}`,
        message: `${req.startDateIso}${cleanNotes ? ` · ${cleanNotes.slice(0, 100)}` : ''}`,
        read: false,
        entityType: 'staffRequest',
        entityId: req.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(
      doc(collection(db, 'businesses', businessId, 'auditLogs')),
      buildAuditLogPayload({
        action: 'staff_request_resolution',
        entityType: 'staffRequest',
        entityId: req.id,
        summary: `Solicitud ${decision === 'approved' ? 'aprobada' : 'rechazada'} de ${req.employeeName} (${req.startDateIso})`,
        actorId: reviewerId,
        actorRole: reviewerRole,
        details: cleanNotes || undefined,
      })
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelOwnStaffRequest(businessId: string, requestId: string): Promise<void> {
  const path = `businesses/${businessId}/staffRequests/${requestId}`;
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'staffRequests', requestId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================
// Tasks & Editable Templates
// ============================================================

export async function createStaffTask(
  businessId: string,
  userId: string,
  input: ValidatedStaffTaskInput
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'staffTasks'));
  const path = `businesses/${businessId}/staffTasks/${ref.id}`;

  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      title: input.title,
      ...(input.instructions ? { instructions: input.instructions } : {}),
      assigneeEmployeeIds: input.assigneeEmployeeIds,
      assigneeNames: input.assigneeNames,
      assigneeUserIds: input.assigneeUserIds,
      priority: input.priority,
      dueDateIso: input.dueDateIso,
      ...(input.dueTime ? { dueTime: input.dueTime } : {}),
      status: input.status,
      ...(input.categoryTag ? { categoryTag: input.categoryTag } : {}),
      checklist: input.checklist,
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (let i = 0; i < input.assigneeUserIds.length; i += 1) {
      const targetUid = input.assigneeUserIds[i];
      batch.set(doc(collection(db, 'businesses', businessId, 'staffNotifications')), {
        dedupKey: `task_assigned_${ref.id}_${targetUid}`,
        targetEmployeeId: input.assigneeEmployeeIds[i] ?? '',
        targetUserId: targetUid,
        recipientScope: 'employee',
        category: 'task_assigned',
        title: `Nueva tarea asignada: ${input.title}`,
        message: `Vence ${input.dueDateIso}${input.dueTime ? ` ${input.dueTime}` : ''}`,
        read: false,
        entityType: 'staffTask',
        entityId: ref.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStaffTaskProgress(
  businessId: string,
  userId: string,
  userName: string,
  taskId: string,
  patch: {
    status: StaffTaskStatus;
    checklist: StaffTaskChecklistItem[];
  }
): Promise<void> {
  const path = `businesses/${businessId}/staffTasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'staffTasks', taskId), {
      status: patch.status,
      checklist: patch.checklist,
      ...(patch.status === 'completed'
        ? {
            completedBy: userId,
            completedByName: sanitizeText(userName, 120) || 'Equipo',
            completedAt: serverTimestamp(),
          }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveStaffTaskTemplate(
  businessId: string,
  userId: string,
  template: {
    id: string;
    name: string;
    categoryTag: string;
    items: string[];
    existsInFirestore: boolean;
  }
): Promise<void> {
  const ref = doc(db, 'businesses', businessId, 'staffTaskTemplates', template.id);
  const path = `businesses/${businessId}/staffTaskTemplates/${template.id}`;
  const cleanItems = template.items.map((i) => sanitizeText(i, 140)).filter(Boolean).slice(0, 30);
  if (cleanItems.length === 0) {
    throw new Error('La plantilla debe incluir al menos un ítem de checklist.');
  }

  try {
    if (template.existsInFirestore) {
      await updateDoc(ref, {
        name: sanitizeText(template.name, 120) || 'Plantilla',
        categoryTag: sanitizeText(template.categoryTag, 60) || 'General',
        items: cleanItems,
        updatedBy: userId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        name: sanitizeText(template.name, 120) || 'Plantilla',
        categoryTag: sanitizeText(template.categoryTag, 60) || 'General',
        items: cleanItems,
        updatedBy: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================
// Private Staff Economics (Owner & Admin Only + Atomic Anti-Dup Cash/Expense Link)
// ============================================================

export async function createStaffPaymentTransaction(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  input: ValidatedStaffPaymentInput,
  options: {
    linkCashMovement: boolean;
    linkExpense: boolean;
    openCashSessionId?: string | null;
  }
): Promise<{ paymentId: string; cashMovementId?: string; expenseId?: string }> {
  const eligibility = checkStaffPaymentAccountingEligibility({
    payment: {
      status: input.status,
      amount: input.amount,
    },
    linkCashMovement: options.linkCashMovement,
    linkExpense: options.linkExpense,
    hasOpenCashSession: Boolean(options.openCashSessionId),
  });
  if (eligibility.blockReason) {
    throw new Error(eligibility.blockReason);
  }

  const paymentRef = doc(collection(db, 'businesses', businessId, 'staffPayments'));
  const path = `businesses/${businessId}/staffPayments/${paymentRef.id}`;

  try {
    return await runTransaction(db, async (tx) => {
      const cashSessionRef =
        eligibility.canLinkCash && options.openCashSessionId
          ? doc(db, 'businesses', businessId, 'cashSessions', options.openCashSessionId)
          : null;
      const cashSessionSnap = cashSessionRef ? await tx.get(cashSessionRef) : null;

      if (eligibility.canLinkCash) {
        if (!cashSessionSnap || !cashSessionSnap.exists() || cashSessionSnap.data()?.status !== 'open') {
          throw new Error('La sesión de caja ya no está abierta para registrar el egreso.');
        }
      }

      const cashMovRef = eligibility.canLinkCash
        ? doc(collection(db, 'businesses', businessId, 'cashMovements'))
        : null;
      const expenseRef = eligibility.canLinkExpense
        ? doc(collection(db, 'businesses', businessId, 'expenses'))
        : null;

      tx.set(paymentRef, {
        employeeId: input.employeeId,
        employeeName: input.employeeName,
        conceptType: input.conceptType,
        description: input.description,
        amount: input.amount,
        paymentDate: input.paymentDate,
        status: input.status,
        paymentMethod: input.paymentMethod,
        ...(input.notes ? { notes: input.notes } : {}),
        ...(cashMovRef ? { linkedCashMovementId: cashMovRef.id } : {}),
        ...(expenseRef ? { linkedExpenseId: expenseRef.id } : {}),
        createdBy: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (cashMovRef && options.openCashSessionId) {
        tx.set(cashMovRef, {
          sessionId: options.openCashSessionId,
          type: 'expense',
          amount: input.amount,
          description: `Personal (${input.employeeName}): ${input.description}`.slice(0, 240),
          referenceType: 'staff_payment',
          referenceId: paymentRef.id,
          accountType: resolveAccountTypeForMethod(input.paymentMethod),
          paymentMethod: input.paymentMethod,
          movementKind: 'expense',
          settlementStatus: resolveSettlementStatusForMethod(input.paymentMethod),
          createdBy: userId,
          createdAt: serverTimestamp(),
        });
      }

      if (expenseRef) {
        tx.set(expenseRef, {
          description: `${input.employeeName}: ${input.description}`.slice(0, 200),
          category: 'Sueldos y cargas',
          amount: input.amount,
          expenseDate: input.paymentDate,
          paymentMethod: input.paymentMethod,
          status: input.status === 'pending' ? 'pending' : 'paid',
          notes: `Movimiento privado de Personal (${paymentRef.id})`.slice(0, 500),
          createdBy: userId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(
        doc(collection(db, 'businesses', businessId, 'auditLogs')),
        buildAuditLogPayload({
          action: 'staff_payment_created',
          entityType: 'staffPayment',
          entityId: paymentRef.id,
          summary: `Movimiento privado de personal: ${input.employeeName} ($${input.amount})`,
          actorId: userId,
          actorRole,
          details: `${input.conceptType}${cashMovRef ? ' · vinculado a Caja' : ''}${expenseRef ? ' · vinculado a Gastos' : ''}`,
        })
      );

      return {
        paymentId: paymentRef.id,
        cashMovementId: cashMovRef?.id,
        expenseId: expenseRef?.id,
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('caja')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function linkExistingStaffPaymentToAccounting(
  businessId: string,
  userId: string,
  payment: StaffPayment,
  options: {
    linkCashMovement: boolean;
    linkExpense: boolean;
    openCashSessionId?: string | null;
  }
): Promise<void> {
  const eligibility = checkStaffPaymentAccountingEligibility({
    payment,
    linkCashMovement: options.linkCashMovement,
    linkExpense: options.linkExpense,
    hasOpenCashSession: Boolean(options.openCashSessionId),
  });
  if (eligibility.blockReason) {
    throw new Error(eligibility.blockReason);
  }
  if (!eligibility.canLinkCash && !eligibility.canLinkExpense) return;

  const paymentRef = doc(db, 'businesses', businessId, 'staffPayments', payment.id);
  const path = `businesses/${businessId}/staffPayments/${payment.id}`;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(paymentRef);
      if (!snap.exists()) {
        throw new Error('El movimiento de personal ya no existe.');
      }
      const data = snap.data();
      if (data.status === 'voided') {
        throw new Error('No se puede contabilizar un registro anulado.');
      }
      if (eligibility.canLinkCash && data.linkedCashMovementId) {
        throw new Error('Este pago ya fue imputado en Caja.');
      }
      if (eligibility.canLinkExpense && data.linkedExpenseId) {
        throw new Error('Este pago ya fue imputado en Gastos.');
      }

      const cashSessionRef =
        eligibility.canLinkCash && options.openCashSessionId
          ? doc(db, 'businesses', businessId, 'cashSessions', options.openCashSessionId)
          : null;
      const cashSessionSnap = cashSessionRef ? await tx.get(cashSessionRef) : null;
      if (eligibility.canLinkCash) {
        if (!cashSessionSnap || !cashSessionSnap.exists() || cashSessionSnap.data()?.status !== 'open') {
          throw new Error('No hay sesión de caja abierta para imputar el egreso.');
        }
      }

      const cashMovRef = eligibility.canLinkCash
        ? doc(collection(db, 'businesses', businessId, 'cashMovements'))
        : null;
      const expenseRef = eligibility.canLinkExpense
        ? doc(collection(db, 'businesses', businessId, 'expenses'))
        : null;

      tx.update(paymentRef, {
        ...(cashMovRef ? { linkedCashMovementId: cashMovRef.id } : {}),
        ...(expenseRef ? { linkedExpenseId: expenseRef.id } : {}),
        updatedAt: serverTimestamp(),
      });

      if (cashMovRef && options.openCashSessionId) {
        tx.set(cashMovRef, {
          sessionId: options.openCashSessionId,
          type: 'expense',
          amount: Number(data.amount ?? payment.amount),
          description: `Personal (${payment.employeeName}): ${payment.description}`.slice(0, 240),
          referenceType: 'staff_payment',
          referenceId: payment.id,
          accountType: resolveAccountTypeForMethod(payment.paymentMethod),
          paymentMethod: payment.paymentMethod,
          movementKind: 'expense',
          settlementStatus: resolveSettlementStatusForMethod(payment.paymentMethod),
          createdBy: userId,
          createdAt: serverTimestamp(),
        });
      }

      if (expenseRef) {
        tx.set(expenseRef, {
          description: `${payment.employeeName}: ${payment.description}`.slice(0, 200),
          category: 'Sueldos y cargas',
          amount: Number(data.amount ?? payment.amount),
          expenseDate: payment.paymentDate,
          paymentMethod: payment.paymentMethod,
          status: payment.status === 'pending' ? 'pending' : 'paid',
          notes: `Movimiento privado de Personal (${payment.id})`.slice(0, 500),
          createdBy: userId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('imputado') || error.message.includes('caja') || error.message.includes('anulado'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateStaffPaymentStatus(
  businessId: string,
  paymentId: string,
  status: StaffPaymentStatus,
  notes?: string
): Promise<void> {
  const path = `businesses/${businessId}/staffPayments/${paymentId}`;
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'staffPayments', paymentId), {
      status,
      ...(notes !== undefined ? { notes: sanitizeText(notes, 600) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markStaffNotificationRead(
  businessId: string,
  notificationId: string
): Promise<void> {
  const path = `businesses/${businessId}/staffNotifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'staffNotifications', notificationId), {
      read: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================
// Stage 9.5 — Labor Estimations & Scale Overrides (Owner & Admin ONLY)
// ============================================================

export function subscribeLaborEstimations(
  businessId: string,
  role: MemberRole,
  onData: (estimations: StaffLaborEstimation[]) => void,
  onError?: (error: Error) => void
): () => void {
  if (!canViewStaffEconomics(role)) {
    onData([]);
    return () => {};
  }
  const path = `businesses/${businessId}/staffLaborEstimations`;
  const q = query(collection(db, 'businesses', businessId, 'staffLaborEstimations'), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: StaffLaborEstimation[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          kind: (data.kind as LaborCalculationKind) || 'salary',
          employeeId: data.employeeId ? String(data.employeeId) : undefined,
          employeeName: data.employeeName ? String(data.employeeName) : undefined,
          storeActivity: (data.storeActivity as StoreActivityType) || 'otra',
          cctId: String(data.cctId || ''),
          cctName: String(data.cctName || ''),
          categoryId: data.categoryId ? String(data.categoryId) : undefined,
          categoryName: data.categoryName ? String(data.categoryName) : undefined,
          periodLabel: String(data.periodLabel || ''),
          grossTotal: Number(data.grossTotal ?? 0),
          netTotal: Number(data.netTotal ?? 0),
          employerCostTotal: Number(data.employerCostTotal ?? 0),
          totalEstimated: Number(data.totalEstimated ?? 0),
          formulaSummary: String(data.formulaSummary || ''),
          sourceUsed: String(data.sourceUsed || ''),
          scaleValidFrom: data.scaleValidFrom ? String(data.scaleValidFrom) : undefined,
          scaleValidTo: data.scaleValidTo ? String(data.scaleValidTo) : undefined,
          scaleUpdatedAt: String(data.scaleUpdatedAt || ''),
          queriedAtIso: String(data.queriedAtIso || ''),
          isOutdatedScale: Boolean(data.isOutdatedScale),
          warnings: Array.isArray(data.warnings) ? data.warnings.map(String) : [],
          lineItems: Array.isArray(data.lineItems)
            ? (data.lineItems as StaffLaborEstimationLineItem[])
            : [],
          notes: data.notes ? String(data.notes) : undefined,
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export async function saveLaborEstimation(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  input: Omit<StaffLaborEstimation, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  if (!canViewStaffEconomics(actorRole)) {
    throw new Error('Solo Dueño y Administrador pueden guardar estimaciones laborales.');
  }
  const ref = doc(collection(db, 'businesses', businessId, 'staffLaborEstimations'));
  const path = `businesses/${businessId}/staffLaborEstimations/${ref.id}`;

  const cleanWarnings = input.warnings
    .map((w) => sanitizeText(w, 300))
    .filter(Boolean)
    .slice(0, 15);
  const cleanItems = input.lineItems.slice(0, 30).map((li) => ({
    label: sanitizeText(li.label, 180) || 'Concepto',
    amount: roundMoney(Number(li.amount || 0)),
    kind: li.kind,
    ...(li.note ? { note: sanitizeText(li.note, 240) } : {}),
  }));
  const cleanNotes = sanitizeText(input.notes, 600);
  const cleanEmployeeId = sanitizeText(input.employeeId, 128);
  const cleanEmployeeName = sanitizeText(input.employeeName, 120);
  const cleanCategoryId = sanitizeText(input.categoryId, 64);
  const cleanCategoryName = sanitizeText(input.categoryName, 160);

  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      kind: input.kind,
      ...(cleanEmployeeId ? { employeeId: cleanEmployeeId } : {}),
      ...(cleanEmployeeName ? { employeeName: cleanEmployeeName } : {}),
      storeActivity: input.storeActivity,
      cctId: sanitizeText(input.cctId, 64) || 'lct-smvm-base',
      cctName: sanitizeText(input.cctName, 160) || 'Referencia LCT',
      ...(cleanCategoryId ? { categoryId: cleanCategoryId } : {}),
      ...(cleanCategoryName ? { categoryName: cleanCategoryName } : {}),
      periodLabel: sanitizeText(input.periodLabel, 120) || getTodayIsoDate(),
      grossTotal: Math.max(0, roundMoney(input.grossTotal)),
      netTotal: Math.max(0, roundMoney(input.netTotal)),
      employerCostTotal: Math.max(0, roundMoney(input.employerCostTotal)),
      totalEstimated: Math.max(0, roundMoney(input.totalEstimated)),
      formulaSummary: sanitizeText(input.formulaSummary, 400) || 'Estimación orientativa',
      sourceUsed: sanitizeText(input.sourceUsed, 300) || 'Catálogo referencial ENB',
      ...(input.scaleValidFrom && /^\d{4}-\d{2}-\d{2}$/.test(input.scaleValidFrom)
        ? { scaleValidFrom: input.scaleValidFrom }
        : {}),
      ...(input.scaleValidTo && /^\d{4}-\d{2}-\d{2}$/.test(input.scaleValidTo)
        ? { scaleValidTo: input.scaleValidTo }
        : {}),
      scaleUpdatedAt: /^\d{4}-\d{2}-\d{2}$/.test(input.scaleUpdatedAt)
        ? input.scaleUpdatedAt
        : getTodayIsoDate(),
      queriedAtIso: /^\d{4}-\d{2}-\d{2}$/.test(input.queriedAtIso)
        ? input.queriedAtIso
        : getTodayIsoDate(),
      isOutdatedScale: Boolean(input.isOutdatedScale),
      warnings: cleanWarnings,
      lineItems: cleanItems,
      ...(cleanNotes ? { notes: cleanNotes } : {}),
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(collection(db, 'businesses', businessId, 'auditLogs')),
      buildAuditLogPayload({
        action: 'labor_estimation_saved',
        entityType: 'staffLaborEstimation',
        entityId: ref.id,
        summary: `Estimación laboral (${input.kind}): ${cleanEmployeeName || input.cctName} · $${roundMoney(input.totalEstimated)}`,
        actorId: userId,
        actorRole,
        details: `${input.periodLabel} · ${input.cctId}`,
      })
    );
    await batch.commit();
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteLaborEstimation(
  businessId: string,
  estimationId: string
): Promise<void> {
  const path = `businesses/${businessId}/staffLaborEstimations/${estimationId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'staffLaborEstimations', estimationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeLaborScaleOverrides(
  businessId: string,
  role: MemberRole,
  onData: (overrides: LaborScaleOverride[]) => void,
  onError?: (error: Error) => void
): () => void {
  if (!canViewStaffEconomics(role)) {
    onData([]);
    return () => {};
  }
  const path = `businesses/${businessId}/laborScaleOverrides`;
  const q = query(collection(db, 'businesses', businessId, 'laborScaleOverrides'), limit(80));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: LaborScaleOverride[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          cctId: String(data.cctId || ''),
          categoryId: String(data.categoryId || ''),
          basicSalary: Number(data.basicSalary ?? 0),
          nonRemunerativeFixed: Number(data.nonRemunerativeFixed ?? 0),
          validFrom: String(data.validFrom || ''),
          validTo: String(data.validTo || ''),
          sourceReference: String(data.sourceReference || ''),
          updatedBy: String(data.updatedBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export async function saveLaborScaleOverride(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  input: {
    existingId?: string;
    cctId: string;
    categoryId: string;
    basicSalary: number;
    nonRemunerativeFixed: number;
    validFrom: string;
    validTo: string;
    sourceReference: string;
  }
): Promise<string> {
  if (!canViewStaffEconomics(actorRole)) {
    throw new Error('Solo Dueño y Administrador pueden actualizar escalas locales.');
  }
  const ref = input.existingId
    ? doc(db, 'businesses', businessId, 'laborScaleOverrides', input.existingId)
    : doc(collection(db, 'businesses', businessId, 'laborScaleOverrides'));
  const path = `businesses/${businessId}/laborScaleOverrides/${ref.id}`;

  const cleanBasic = roundMoney(Number(input.basicSalary || 0));
  if (cleanBasic <= 0) {
    throw new Error('El básico de la escala debe ser mayor a cero.');
  }
  const cleanNr = Math.max(0, roundMoney(Number(input.nonRemunerativeFixed || 0)));
  const cleanRef = sanitizeText(input.sourceReference, 240) || 'Escala paritaria local cargada por el comercio';

  try {
    if (input.existingId) {
      await updateDoc(ref, {
        basicSalary: cleanBasic,
        nonRemunerativeFixed: cleanNr,
        validFrom: input.validFrom,
        validTo: input.validTo,
        sourceReference: cleanRef,
        updatedBy: userId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        cctId: sanitizeText(input.cctId, 64),
        categoryId: sanitizeText(input.categoryId, 64),
        basicSalary: cleanBasic,
        nonRemunerativeFixed: cleanNr,
        validFrom: input.validFrom,
        validTo: input.validTo,
        sourceReference: cleanRef,
        updatedBy: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, input.existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteLaborScaleOverride(
  businessId: string,
  overrideId: string
): Promise<void> {
  const path = `businesses/${businessId}/laborScaleOverrides/${overrideId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'laborScaleOverrides', overrideId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

