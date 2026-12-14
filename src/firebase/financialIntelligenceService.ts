import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { db } from './config';
import { handleFirestoreError, OperationType } from './errors';
import { recordAuditLog } from './stage6Service';
import type {
  ArgentinaJurisdiction,
  BusinessFiscalProfile,
  IibbConditionType,
  MemberRole,
  TaxObligationCategory,
  TaxObligationRecord,
  TaxObligationStatus,
  TaxRegimeType,
} from '../domain/types';
import type { TaxObligationSeedDraft } from '../domain/financialIntelligence';
import { sanitizeText } from '../domain/validation';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as Timestamp).toDate();
  }
  return null;
}

export function subscribeFiscalProfile(
  businessId: string,
  onData: (profile: BusinessFiscalProfile | null) => void,
  onError: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/fiscalProfile/current`;
  const ref = doc(db, 'businesses', businessId, 'fiscalProfile', 'current');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      onData({
        id: snap.id,
        taxRegime: (d.taxRegime as TaxRegimeType) ?? 'monotributo',
        monotributoCategory: d.monotributoCategory as string | undefined,
        jurisdiction: (d.jurisdiction as ArgentinaJurisdiction) ?? 'buenos_aires_arba',
        iibbCondition: (d.iibbCondition as IibbConditionType) ?? 'local',
        hasEmployees: Boolean(d.hasEmployees),
        cuitLastDigit: typeof d.cuitLastDigit === 'number' ? d.cuitLastDigit : undefined,
        monthlyRecurringFixedEstimate:
          typeof d.monthlyRecurringFixedEstimate === 'number'
            ? d.monthlyRecurringFixedEstimate
            : undefined,
        initialCashReserve:
          typeof d.initialCashReserve === 'number' ? d.initialCashReserve : undefined,
        notes: d.notes as string | undefined,
        updatedBy: String(d.updatedBy ?? ''),
        createdAt: toDate(d.createdAt),
        updatedAt: toDate(d.updatedAt),
      });
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeTaxObligations(
  businessId: string,
  onData: (items: TaxObligationRecord[]) => void,
  onError: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/taxObligations`;
  const q = query(collection(db, 'businesses', businessId, 'taxObligations'), orderBy('dueDate', 'asc'));
  return onSnapshot(
    q,
    (snap) => {
      const items: TaxObligationRecord[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          title: String(d.title ?? ''),
          category: (d.category as TaxObligationCategory) ?? 'monotributo',
          periodLabel: String(d.periodLabel ?? ''),
          dueDate: String(d.dueDate ?? ''),
          estimatedAmount: Number(d.estimatedAmount ?? 0),
          status: (d.status as TaxObligationStatus) ?? 'pending',
          paidAtIso: d.paidAtIso as string | undefined,
          officialPortalUrl: d.officialPortalUrl as string | undefined,
          notes: d.notes as string | undefined,
          updatedBy: String(d.updatedBy ?? ''),
          createdAt: toDate(d.createdAt),
          updatedAt: toDate(d.updatedAt),
        };
      });
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveFiscalProfile(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  input: {
    taxRegime: TaxRegimeType;
    monotributoCategory?: string;
    jurisdiction: ArgentinaJurisdiction;
    iibbCondition: IibbConditionType;
    hasEmployees: boolean;
    cuitLastDigit?: number;
    monthlyRecurringFixedEstimate?: number;
    initialCashReserve?: number;
    notes?: string;
  }
): Promise<void> {
  const path = `businesses/${businessId}/fiscalProfile/current`;
  const ref = doc(db, 'businesses', businessId, 'fiscalProfile', 'current');
  const monoCat = sanitizeText(input.monotributoCategory, 16);
  const notes = sanitizeText(input.notes, 500);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        taxRegime: input.taxRegime,
        ...(monoCat ? { monotributoCategory: monoCat } : {}),
        jurisdiction: input.jurisdiction,
        iibbCondition: input.iibbCondition,
        hasEmployees: Boolean(input.hasEmployees),
        ...(input.cuitLastDigit !== undefined && Number.isInteger(input.cuitLastDigit)
          ? { cuitLastDigit: input.cuitLastDigit }
          : {}),
        ...(input.monthlyRecurringFixedEstimate !== undefined
          ? { monthlyRecurringFixedEstimate: input.monthlyRecurringFixedEstimate }
          : {}),
        ...(input.initialCashReserve !== undefined
          ? { initialCashReserve: input.initialCashReserve }
          : {}),
        ...(notes ? { notes } : {}),
        updatedBy: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        taxRegime: input.taxRegime,
        monotributoCategory: monoCat ? monoCat : deleteField(),
        jurisdiction: input.jurisdiction,
        iibbCondition: input.iibbCondition,
        hasEmployees: Boolean(input.hasEmployees),
        cuitLastDigit:
          input.cuitLastDigit !== undefined && Number.isInteger(input.cuitLastDigit)
            ? input.cuitLastDigit
            : deleteField(),
        monthlyRecurringFixedEstimate:
          input.monthlyRecurringFixedEstimate !== undefined
            ? input.monthlyRecurringFixedEstimate
            : deleteField(),
        initialCashReserve:
          input.initialCashReserve !== undefined ? input.initialCashReserve : deleteField(),
        notes: notes ? notes : deleteField(),
        updatedBy: userId,
        updatedAt: serverTimestamp(),
      });
    }

    await recordAuditLog(businessId, {
      action: 'fiscal_profile_updated',
      entityType: 'fiscalProfile',
      entityId: 'current',
      summary: `Perfil impositivo actualizado (${input.taxRegime} · ${input.jurisdiction})`,
      actorId: userId,
      actorRole,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertTaxObligation(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  input: {
    id?: string;
    title: string;
    category: TaxObligationCategory;
    periodLabel: string;
    dueDate: string;
    estimatedAmount: number;
    status: TaxObligationStatus;
    paidAtIso?: string;
    officialPortalUrl?: string;
    notes?: string;
  }
): Promise<string> {
  const colRef = collection(db, 'businesses', businessId, 'taxObligations');
  const ref = input.id ? doc(colRef, input.id) : doc(colRef);
  const path = `businesses/${businessId}/taxObligations/${ref.id}`;

  const title = sanitizeText(input.title, 160) || 'Obligación fiscal';
  const periodLabel = sanitizeText(input.periodLabel, 64) || input.dueDate.slice(0, 7);
  const notes = sanitizeText(input.notes, 400);
  const portalUrl =
    input.officialPortalUrl && /^https:\/\/.+/.test(input.officialPortalUrl.trim())
      ? input.officialPortalUrl.trim().slice(0, 300)
      : undefined;

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        title,
        category: input.category,
        periodLabel,
        dueDate: input.dueDate,
        estimatedAmount: Math.max(0, input.estimatedAmount),
        status: input.status,
        ...(input.paidAtIso ? { paidAtIso: input.paidAtIso } : {}),
        ...(portalUrl ? { officialPortalUrl: portalUrl } : {}),
        ...(notes ? { notes } : {}),
        updatedBy: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        title,
        category: input.category,
        periodLabel,
        dueDate: input.dueDate,
        estimatedAmount: Math.max(0, input.estimatedAmount),
        status: input.status,
        paidAtIso: input.paidAtIso ? input.paidAtIso : deleteField(),
        officialPortalUrl: portalUrl ? portalUrl : deleteField(),
        notes: notes ? notes : deleteField(),
        updatedBy: userId,
        updatedAt: serverTimestamp(),
      });
    }

    await recordAuditLog(businessId, {
      action: 'tax_obligation_updated',
      entityType: 'taxObligation',
      entityId: ref.id,
      summary: `${title} (${periodLabel}) -> ${input.status}`,
      actorId: userId,
      actorRole,
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    return ref.id;
  }
}

export async function seedTaxObligationsBatch(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  drafts: TaxObligationSeedDraft[]
): Promise<number> {
  let created = 0;
  for (const draft of drafts) {
    const ref = doc(db, 'businesses', businessId, 'taxObligations', draft.id);
    const snap = await getDoc(ref);
    if (snap.exists()) continue;
    await setDoc(ref, {
      title: draft.title,
      category: draft.category,
      periodLabel: draft.periodLabel,
      dueDate: draft.dueDate,
      estimatedAmount: draft.estimatedAmount,
      status: draft.status,
      officialPortalUrl: draft.officialPortalUrl,
      notes: draft.notes,
      updatedBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    created += 1;
  }
  if (created > 0) {
    await recordAuditLog(businessId, {
      action: 'tax_obligation_updated',
      entityType: 'taxObligation',
      entityId: 'batch',
      summary: `Generados ${created} vencimiento(s) orientativos de agenda fiscal`,
      actorId: userId,
      actorRole,
    });
  }
  return created;
}

export async function updateTaxObligationStatus(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  obligation: TaxObligationRecord,
  nextStatus: TaxObligationStatus,
  paidAtIso?: string
): Promise<void> {
  const path = `businesses/${businessId}/taxObligations/${obligation.id}`;
  const ref = doc(db, 'businesses', businessId, 'taxObligations', obligation.id);
  try {
    await updateDoc(ref, {
      status: nextStatus,
      paidAtIso: nextStatus === 'paid' && paidAtIso ? paidAtIso : deleteField(),
      updatedBy: userId,
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog(businessId, {
      action: 'tax_obligation_updated',
      entityType: 'taxObligation',
      entityId: obligation.id,
      summary: `${obligation.title} (${obligation.periodLabel}) marcado como ${nextStatus}`,
      actorId: userId,
      actorRole,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTaxObligation(
  businessId: string,
  obligationId: string
): Promise<void> {
  const path = `businesses/${businessId}/taxObligations/${obligationId}`;
  const ref = doc(db, 'businesses', businessId, 'taxObligations', obligationId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
