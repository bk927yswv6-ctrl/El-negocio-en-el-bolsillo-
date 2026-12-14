import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { db } from './config';
import { handleFirestoreError, OperationType } from './errors';
import type {
  AlertStatus,
  AuditAction,
  AuditLogEntry,
  BillingCycle,
  BusinessAlertRecord,
  BusinessSubscription,
  ClientPayment,
  MemberRole,
  PriceHistoryEntry,
  SubscriptionPaymentProvider,
  SubscriptionPlanId,
  SubscriptionStatus,
} from '../domain/types';
import type { GeneratedAlertCandidate } from '../domain/stage6Alerts';
import { sanitizeText, SCHEMA_LIMITS } from '../domain/validation';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as Timestamp).toDate();
  }
  return null;
}

export function buildAuditLogPayload(params: {
  action: AuditAction;
  entityType: string;
  entityId: string;
  summary: string;
  actorId: string;
  actorRole: MemberRole;
  details?: string;
}): Record<string, unknown> {
  const details = sanitizeText(params.details, 400);
  return {
    action: params.action,
    entityType: sanitizeText(params.entityType, 64) || 'system',
    entityId: sanitizeText(params.entityId, 128) || 'general',
    summary: sanitizeText(params.summary, 240) || 'Operación registrada',
    actorId: params.actorId,
    actorRole: params.actorRole,
    ...(details ? { details } : {}),
    createdAt: serverTimestamp(),
  };
}

export async function recordAuditLog(
  businessId: string,
  params: {
    action: AuditAction;
    entityType: string;
    entityId: string;
    summary: string;
    actorId: string;
    actorRole: MemberRole;
    details?: string;
  }
): Promise<void> {
  const ref = doc(collection(db, 'businesses', businessId, 'auditLogs'));
  const path = `businesses/${businessId}/auditLogs/${ref.id}`;
  try {
    await setDoc(ref, buildAuditLogPayload(params));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listAuditLogs(businessId: string, maxRows = 60): Promise<AuditLogEntry[]> {
  const path = `businesses/${businessId}/auditLogs`;
  try {
    const q = query(collection(db, 'businesses', businessId, 'auditLogs'), limit(maxRows));
    const snap = await getDocs(q);
    const items: AuditLogEntry[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        action: (data.action as AuditAction) || 'stock_adjustment',
        entityType: String(data.entityType || ''),
        entityId: String(data.entityId || ''),
        summary: String(data.summary || ''),
        actorId: String(data.actorId || ''),
        actorRole: (data.actorRole as MemberRole) || 'cashier',
        details: data.details ? String(data.details) : undefined,
        createdAt: toDate(data.createdAt),
      };
    });
    items.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listPriceHistory(
  businessId: string,
  productId?: string,
  maxRows = 50
): Promise<PriceHistoryEntry[]> {
  const path = `businesses/${businessId}/priceHistory`;
  try {
    const colRef = collection(db, 'businesses', businessId, 'priceHistory');
    const q = productId
      ? query(colRef, where('productId', '==', productId), limit(maxRows))
      : query(colRef, limit(maxRows));
    const snap = await getDocs(q);
    const items: PriceHistoryEntry[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        productId: String(data.productId || ''),
        productName: String(data.productName || ''),
        previousCost: Number(data.previousCost ?? 0),
        newCost: Number(data.newCost ?? 0),
        previousPrice: Number(data.previousPrice ?? 0),
        newPrice: Number(data.newPrice ?? 0),
        source: (data.source as PriceHistoryEntry['source']) || 'manual',
        reason: data.reason ? String(data.reason) : undefined,
        createdBy: String(data.createdBy || ''),
        createdAt: toDate(data.createdAt),
      };
    });
    items.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listClientPayments(
  businessId: string,
  clientId?: string,
  maxRows = 60
): Promise<ClientPayment[]> {
  const path = `businesses/${businessId}/clientPayments`;
  try {
    const colRef = collection(db, 'businesses', businessId, 'clientPayments');
    const q = clientId
      ? query(colRef, where('clientId', '==', clientId), limit(maxRows))
      : query(colRef, limit(maxRows));
    const snap = await getDocs(q);
    const items: ClientPayment[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        clientId: String(data.clientId || ''),
        clientName: String(data.clientName || ''),
        amount: Number(data.amount ?? 0),
        paymentMethod: (data.paymentMethod as ClientPayment['paymentMethod']) || 'cash',
        previousBalance: Number(data.previousBalance ?? 0),
        resultingBalance: Number(data.resultingBalance ?? 0),
        notes: data.notes ? String(data.notes) : undefined,
        createdBy: String(data.createdBy || ''),
        createdAt: toDate(data.createdAt),
      };
    });
    items.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeAlerts(
  businessId: string,
  onData: (alerts: BusinessAlertRecord[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/alerts`;
  const q = query(collection(db, 'businesses', businessId, 'alerts'), limit(80));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: BusinessAlertRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          dedupKey: String(data.dedupKey || d.id),
          category: (data.category as BusinessAlertRecord['category']) || 'stock',
          severity: (data.severity as BusinessAlertRecord['severity']) || 'info',
          title: String(data.title || ''),
          message: String(data.message || ''),
          status: (data.status as AlertStatus) || 'unread',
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
        if (onError) {
          onError(err instanceof Error ? err : new Error(String(err)));
        } else {
          throw err;
        }
      }
    }
  );
}

export async function saveAlertStatus(
  businessId: string,
  candidate: GeneratedAlertCandidate,
  nextStatus: AlertStatus,
  existingAlertId?: string
): Promise<string> {
  if (existingAlertId) {
    const path = `businesses/${businessId}/alerts/${existingAlertId}`;
    try {
      await updateDoc(doc(db, 'businesses', businessId, 'alerts', existingAlertId), {
        severity: candidate.severity,
        title: sanitizeText(candidate.title, 160),
        message: sanitizeText(candidate.message, 400),
        status: nextStatus,
        ...(candidate.entityType ? { entityType: candidate.entityType } : {}),
        ...(candidate.entityId ? { entityId: candidate.entityId } : {}),
        updatedAt: serverTimestamp(),
      });
      return existingAlertId;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  const ref = doc(collection(db, 'businesses', businessId, 'alerts'));
  const path = `businesses/${businessId}/alerts/${ref.id}`;
  try {
    await setDoc(ref, {
      dedupKey: sanitizeText(candidate.dedupKey, 160),
      category: candidate.category,
      severity: candidate.severity,
      title: sanitizeText(candidate.title, 160),
      message: sanitizeText(candidate.message, 400),
      status: nextStatus,
      ...(candidate.entityType ? { entityType: candidate.entityType } : {}),
      ...(candidate.entityId ? { entityId: candidate.entityId } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeBusinessSubscription(
  businessId: string,
  onData: (sub: BusinessSubscription | null) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/subscriptions/current`;
  return onSnapshot(
    doc(db, 'businesses', businessId, 'subscriptions', 'current'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        id: snap.id,
        planId: (data.planId as SubscriptionPlanId) || 'free',
        status: (data.status as SubscriptionStatus) || 'free',
        billingCycle: (data.billingCycle as BillingCycle) || 'free',
        startedAt: String(data.startedAt || ''),
        expiresAt: data.expiresAt ? String(data.expiresAt) : undefined,
        trialEndsAt: data.trialEndsAt ? String(data.trialEndsAt) : undefined,
        requestedPlanId: data.requestedPlanId
          ? (data.requestedPlanId as SubscriptionPlanId)
          : undefined,
        requestNotes: data.requestNotes ? String(data.requestNotes) : undefined,
        paymentProvider: data.paymentProvider
          ? (data.paymentProvider as SubscriptionPaymentProvider)
          : undefined,
        gatewayDiagnostic: data.gatewayDiagnostic ? String(data.gatewayDiagnostic) : undefined,
        lastPaymentAttemptAt: data.lastPaymentAttemptAt
          ? String(data.lastPaymentAttemptAt)
          : undefined,
        updatedBy: String(data.updatedBy || ''),
        createdAt: toDate(data.createdAt),
        updatedAt: toDate(data.updatedAt),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (err) {
        if (onError) {
          onError(err instanceof Error ? err : new Error(String(err)));
        } else {
          throw err;
        }
      }
    }
  );
}

export async function saveBusinessSubscription(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  existingSub: BusinessSubscription | null,
  input: {
    planId: SubscriptionPlanId;
    status: SubscriptionStatus;
    billingCycle: BillingCycle;
    startedAt: string;
    expiresAt?: string;
    trialEndsAt?: string;
    requestedPlanId?: SubscriptionPlanId;
    requestNotes?: string;
    paymentProvider?: SubscriptionPaymentProvider;
    gatewayDiagnostic?: string;
    lastPaymentAttemptAt?: string;
  }
): Promise<void> {
  const subRef = doc(db, 'businesses', businessId, 'subscriptions', 'current');
  const path = `businesses/${businessId}/subscriptions/current`;
  const notes = sanitizeText(input.requestNotes, 300);
  const diagnostic = sanitizeText(input.gatewayDiagnostic, 300);

  try {
    if (!existingSub) {
      await setDoc(subRef, {
        planId: input.planId,
        status: input.status,
        billingCycle: input.billingCycle,
        startedAt: input.startedAt,
        ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
        ...(input.trialEndsAt ? { trialEndsAt: input.trialEndsAt } : {}),
        ...(input.requestedPlanId ? { requestedPlanId: input.requestedPlanId } : {}),
        ...(notes ? { requestNotes: notes } : {}),
        ...(input.paymentProvider ? { paymentProvider: input.paymentProvider } : {}),
        ...(diagnostic ? { gatewayDiagnostic: diagnostic } : {}),
        ...(input.lastPaymentAttemptAt ? { lastPaymentAttemptAt: input.lastPaymentAttemptAt } : {}),
        updatedBy: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(subRef, {
        planId: input.planId,
        status: input.status,
        billingCycle: input.billingCycle,
        startedAt: input.startedAt,
        expiresAt: input.expiresAt ?? '',
        trialEndsAt: input.trialEndsAt ?? '',
        ...(input.requestedPlanId ? { requestedPlanId: input.requestedPlanId } : {}),
        requestNotes: notes,
        paymentProvider: input.paymentProvider ?? 'none',
        gatewayDiagnostic: diagnostic,
        lastPaymentAttemptAt: input.lastPaymentAttemptAt ?? '',
        updatedBy: userId,
        updatedAt: serverTimestamp(),
      });
    }

    await recordAuditLog(businessId, {
      action: 'subscription_change',
      entityType: 'subscription',
      entityId: 'current',
      summary: `Plan ${input.planId} (${input.status})${input.requestedPlanId ? ` · solicitud: ${input.requestedPlanId}` : ''}`,
      actorId: userId,
      actorRole,
      details: diagnostic || notes || undefined,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export { sanitizeText, SCHEMA_LIMITS };
