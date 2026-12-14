import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { db } from './config';
import { handleFirestoreError, OperationType } from './errors';
import type {
  CommunicationChannel,
  CommunicationRecord,
  CommunicationStatus,
  MemberRole,
} from '../domain/types';
import { sanitizeText } from '../domain/validation';
import type { ValidatedCommunicationInput } from '../domain/stage7Communications';
import { recordAuditLog } from './stage6Service';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as Timestamp).toDate();
  }
  return null;
}

export function subscribeCommunications(
  businessId: string,
  onData: (records: CommunicationRecord[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/communications`;
  const q = query(collection(db, 'businesses', businessId, 'communications'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: CommunicationRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          recipientType: (data.recipientType as CommunicationRecord['recipientType']) || 'client',
          recipientId: data.recipientId ? String(data.recipientId) : undefined,
          recipientName: String(data.recipientName || ''),
          recipientPhone: data.recipientPhone ? String(data.recipientPhone) : undefined,
          recipientEmail: data.recipientEmail ? String(data.recipientEmail) : undefined,
          category: (data.category as CommunicationRecord['category']) || 'general',
          templateKey: data.templateKey ? String(data.templateKey) : undefined,
          channel: (data.channel as CommunicationChannel) || 'whatsapp',
          subject: String(data.subject || ''),
          message: String(data.message || ''),
          status: (data.status as CommunicationStatus) || 'prepared',
          dedupSignature: data.dedupSignature ? String(data.dedupSignature) : undefined,
          notes: data.notes ? String(data.notes) : undefined,
          confirmedSentBy: data.confirmedSentBy ? String(data.confirmedSentBy) : undefined,
          confirmedSentAt: toDate(data.confirmedSentAt),
          createdBy: String(data.createdBy || ''),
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

/**
 * Persists a communication as 'draft' or 'prepared' (NEVER 'sent' on initial WhatsApp link generation).
 * Users must explicitly confirm dispatch via confirmCommunicationSent().
 */
export async function createCommunication(
  businessId: string,
  userId: string,
  input: ValidatedCommunicationInput,
  initialStatus: 'draft' | 'prepared' = 'prepared'
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'communications'));
  const path = `businesses/${businessId}/communications/${ref.id}`;
  try {
    await setDoc(ref, {
      recipientType: input.recipientType,
      ...(input.recipientId ? { recipientId: input.recipientId } : {}),
      recipientName: input.recipientName,
      ...(input.recipientPhone ? { recipientPhone: input.recipientPhone } : {}),
      ...(input.recipientEmail ? { recipientEmail: input.recipientEmail } : {}),
      category: input.category,
      ...(input.templateKey ? { templateKey: input.templateKey } : {}),
      channel: input.channel,
      subject: input.subject,
      message: input.message,
      status: initialStatus,
      dedupSignature: input.dedupSignature,
      ...(input.notes ? { notes: input.notes } : {}),
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCommunicationContent(
  businessId: string,
  commId: string,
  input: {
    subject: string;
    message: string;
    status: Exclude<CommunicationStatus, 'sent'>;
    notes?: string;
  }
): Promise<void> {
  const path = `businesses/${businessId}/communications/${commId}`;
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'communications', commId), {
      subject: sanitizeText(input.subject, 160),
      message: sanitizeText(input.message, 1500),
      status: input.status,
      ...(input.notes !== undefined ? { notes: sanitizeText(input.notes, 400) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Marks a prepared/pending communication as 'sent' ONLY after explicit user confirmation.
 */
export async function confirmCommunicationSent(
  businessId: string,
  commId: string,
  userId: string,
  actorRole: MemberRole,
  recipientName: string,
  subject: string
): Promise<void> {
  const path = `businesses/${businessId}/communications/${commId}`;
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'communications', commId), {
      status: 'sent',
      confirmedSentBy: userId,
      confirmedSentAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await recordAuditLog(businessId, {
      action: 'communication_logged',
      entityType: 'communication',
      entityId: commId,
      summary: `Envío confirmado a ${sanitizeText(recipientName, 80)} (${sanitizeText(subject, 80)})`,
      actorId: userId,
      actorRole,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
