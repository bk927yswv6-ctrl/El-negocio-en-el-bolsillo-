import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from './config';
import { handleFirestoreError, OperationType } from './errors';
import { buildAuditLogPayload } from './stage6Service';
import type {
  Business,
  BusinessMember,
  BusinessSettings,
  MemberRole,
  UserMembershipIndex,
} from '../domain/types';
import {
  isValidEntityId,
  sanitizeText,
  SCHEMA_LIMITS,
  type BusinessInput,
} from '../domain/validation';
import type { ValidatedTeamMemberInput } from '../domain/stage3Analytics';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as Timestamp).toDate();
  }
  return null;
}

export function subscribeUserMemberships(
  uid: string,
  onData: (memberships: UserMembershipIndex[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `users/${uid}/memberships`;
  const q = query(collection(db, 'users', uid, 'memberships'), limit(25));
  return onSnapshot(
    q,
    (snapshot) => {
      if (snapshot.metadata.hasPendingWrites) return;
      const items: UserMembershipIndex[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          businessId: String(data.businessId || d.id),
          businessName: String(data.businessName || ''),
          branchName: data.branchName ? String(data.branchName) : undefined,
          role: data.role || 'cashier',
          active: Boolean(data.active),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => a.businessName.localeCompare(b.businessName, 'es-AR'));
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

export function subscribeBusinessMemberSelf(
  businessId: string,
  uid: string,
  onData: (member: BusinessMember | null) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/members/${uid}`;
  return onSnapshot(
    doc(db, 'businesses', businessId, 'members', uid),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      const data = snapshot.data();
      onData({
        userId: String(data.userId || snapshot.id),
        businessId: String(data.businessId || businessId),
        displayName: String(data.displayName || ''),
        email: data.email ? String(data.email) : undefined,
        role: (data.role as MemberRole) || 'employee',
        active: Boolean(data.active),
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

export async function createBusiness(user: User, input: BusinessInput): Promise<string> {
  const businessRef = doc(collection(db, 'businesses'));
  const businessId = businessRef.id;
  const memberRef = doc(db, 'businesses', businessId, 'members', user.uid);
  const membershipIndexRef = doc(db, 'users', user.uid, 'memberships', businessId);
  const settingsRef = doc(db, 'businesses', businessId, 'settings', 'general');

  const displayName =
    sanitizeText(user.displayName, SCHEMA_LIMITS.DISPLAY_NAME_MAX) ||
    sanitizeText(user.email?.split('@')[0], SCHEMA_LIMITS.DISPLAY_NAME_MAX) ||
    'Titular';
  const email = sanitizeText(user.email, SCHEMA_LIMITS.EMAIL_MAX);

  const batch = writeBatch(db);

  batch.set(businessRef, {
    name: input.name,
    branchName: input.branchName ?? '',
    legalName: input.legalName ?? '',
    taxId: input.taxId ?? '',
    currency: input.currency,
    timezone: 'America/Argentina/Buenos_Aires',
    lowStockThreshold: input.lowStockThreshold,
    ownerId: user.uid,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(memberRef, {
    userId: user.uid,
    businessId,
    displayName,
    ...(email ? { email } : {}),
    role: 'owner',
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(membershipIndexRef, {
    businessId,
    businessName: input.name,
    branchName: input.branchName ?? '',
    role: 'owner',
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(settingsRef, {
    businessName: input.name,
    legalName: input.legalName ?? '',
    taxId: input.taxId ?? '',
    currency: input.currency,
    timezone: 'America/Argentina/Buenos_Aires',
    lowStockThreshold: input.lowStockThreshold,
    whatsappPhone: input.whatsappPhone ?? '',
    pricesIncludeTax: input.pricesIncludeTax,
    updatedBy: user.uid,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return businessId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `businesses/${businessId}`);
  }
}

export async function loadBusinessDetail(businessId: string): Promise<{
  business: Business | null;
  settings: BusinessSettings | null;
}> {
  const bizPath = `businesses/${businessId}`;
  const settingsPath = `businesses/${businessId}/settings/general`;
  try {
    const [bizSnap, settingsSnap] = await Promise.all([
      getDoc(doc(db, 'businesses', businessId)),
      getDoc(doc(db, 'businesses', businessId, 'settings', 'general')),
    ]);

    const business: Business | null = bizSnap.exists()
      ? {
          id: bizSnap.id,
          name: String(bizSnap.data().name || ''),
          branchName: bizSnap.data().branchName ? String(bizSnap.data().branchName) : undefined,
          legalName: bizSnap.data().legalName ? String(bizSnap.data().legalName) : undefined,
          taxId: bizSnap.data().taxId ? String(bizSnap.data().taxId) : undefined,
          currency: bizSnap.data().currency || 'ARS',
          timezone: String(bizSnap.data().timezone || 'America/Argentina/Buenos_Aires'),
          lowStockThreshold: Number(bizSnap.data().lowStockThreshold ?? 5),
          ownerId: String(bizSnap.data().ownerId || ''),
          active: Boolean(bizSnap.data().active),
          createdAt: toDate(bizSnap.data().createdAt),
          updatedAt: toDate(bizSnap.data().updatedAt),
        }
      : null;

    const settings: BusinessSettings | null = settingsSnap.exists()
      ? {
          businessName: String(settingsSnap.data().businessName || ''),
          legalName: settingsSnap.data().legalName ? String(settingsSnap.data().legalName) : undefined,
          taxId: settingsSnap.data().taxId ? String(settingsSnap.data().taxId) : undefined,
          currency: settingsSnap.data().currency || 'ARS',
          timezone: String(settingsSnap.data().timezone || 'America/Argentina/Buenos_Aires'),
          lowStockThreshold: Number(settingsSnap.data().lowStockThreshold ?? 5),
          whatsappPhone: settingsSnap.data().whatsappPhone
            ? String(settingsSnap.data().whatsappPhone)
            : undefined,
          pricesIncludeTax: Boolean(settingsSnap.data().pricesIncludeTax),
          updatedBy: String(settingsSnap.data().updatedBy || ''),
          updatedAt: toDate(settingsSnap.data().updatedAt),
        }
      : null;

    return { business, settings };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${bizPath} | ${settingsPath}`);
  }
}

export async function listBusinessMembers(businessId: string): Promise<BusinessMember[]> {
  const path = `businesses/${businessId}/members`;
  try {
    const q = query(
      collection(db, 'businesses', businessId, 'members'),
      where('businessId', '==', businessId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        userId: String(data.userId || d.id),
        businessId: String(data.businessId || businessId),
        displayName: String(data.displayName || ''),
        email: data.email ? String(data.email) : undefined,
        role: data.role || 'cashier',
        active: Boolean(data.active),
        createdAt: toDate(data.createdAt),
        updatedAt: toDate(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateBusinessSettings(
  businessId: string,
  userId: string,
  input: BusinessInput
): Promise<void> {
  const path = `businesses/${businessId}`;
  const batch = writeBatch(db);

  batch.update(doc(db, 'businesses', businessId), {
    name: input.name,
    branchName: input.branchName ?? '',
    legalName: input.legalName ?? '',
    taxId: input.taxId ?? '',
    currency: input.currency,
    lowStockThreshold: input.lowStockThreshold,
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'businesses', businessId, 'settings', 'general'), {
    businessName: input.name,
    legalName: input.legalName ?? '',
    taxId: input.taxId ?? '',
    currency: input.currency,
    lowStockThreshold: input.lowStockThreshold,
    whatsappPhone: input.whatsappPhone ?? '',
    pricesIncludeTax: input.pricesIncludeTax,
    updatedBy: userId,
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'users', userId, 'memberships', businessId), {
    businessName: input.name,
    branchName: input.branchName ?? '',
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function authorizeBusinessMember(
  businessId: string,
  input: ValidatedTeamMemberInput,
  actor?: { userId: string; role: MemberRole }
): Promise<void> {
  const path = `businesses/${businessId}/members/${input.userId}`;
  try {
    if (actor) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'businesses', businessId, 'members', input.userId), {
        userId: input.userId,
        businessId,
        displayName: input.displayName,
        ...(input.email ? { email: input.email } : {}),
        role: input.role,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(collection(db, 'businesses', businessId, 'auditLogs')),
        buildAuditLogPayload({
          action: 'member_change',
          entityType: 'member',
          entityId: input.userId,
          summary: `Autorizó a ${input.displayName} como ${input.role}`,
          actorId: actor.userId,
          actorRole: actor.role,
        })
      );
      await batch.commit();
    } else {
      await setDoc(doc(db, 'businesses', businessId, 'members', input.userId), {
        userId: input.userId,
        businessId,
        displayName: input.displayName,
        ...(input.email ? { email: input.email } : {}),
        role: input.role,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBusinessMember(
  businessId: string,
  memberId: string,
  patch: {
    displayName: string;
    role: Exclude<MemberRole, 'owner'>;
    active: boolean;
  },
  actor?: { userId: string; role: MemberRole }
): Promise<void> {
  const path = `businesses/${businessId}/members/${memberId}`;
  const cleanName = sanitizeText(patch.displayName, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'Integrante';
  try {
    if (actor) {
      const batch = writeBatch(db);
      batch.update(doc(db, 'businesses', businessId, 'members', memberId), {
        displayName: cleanName,
        role: patch.role,
        active: patch.active,
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(collection(db, 'businesses', businessId, 'auditLogs')),
        buildAuditLogPayload({
          action: 'member_change',
          entityType: 'member',
          entityId: memberId,
          summary: `Actualizó integrante ${cleanName}: rol ${patch.role}, estado ${patch.active ? 'activo' : 'suspendido'}`,
          actorId: actor.userId,
          actorRole: actor.role,
        })
      );
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'businesses', businessId, 'members', memberId), {
        displayName: cleanName,
        role: patch.role,
        active: patch.active,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function joinAuthorizedBusiness(
  user: User,
  rawBusinessId: string
): Promise<{ businessId: string; businessName: string }> {
  const businessId = rawBusinessId.trim();
  if (!isValidEntityId(businessId)) {
    throw new Error('El ID del comercio no tiene un formato válido.');
  }

  const memberPath = `businesses/${businessId}/members/${user.uid}`;
  try {
    const memberSnap = await getDoc(doc(db, 'businesses', businessId, 'members', user.uid));
    if (!memberSnap.exists() || memberSnap.data()?.active !== true) {
      throw new Error(
        'Todavía no fuiste autorizado en ese comercio. Compartí tu UID con el dueño o administrador para que te habilite.'
      );
    }

    const bizSnap = await getDoc(doc(db, 'businesses', businessId));
    if (!bizSnap.exists()) {
      throw new Error('No encontramos ese comercio en Firestore.');
    }

    const bizData = bizSnap.data();
    const businessName = String(bizData.name || 'Comercio');
    const branchName = bizData.branchName ? String(bizData.branchName) : '';
    const role = (memberSnap.data()?.role as MemberRole) || 'cashier';

    await setDoc(doc(db, 'users', user.uid, 'memberships', businessId), {
      businessId,
      businessName,
      branchName,
      role,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return { businessId, businessName };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Todavía no fuiste autorizado') ||
        error.message.includes('No encontramos ese comercio') ||
        error.message.includes('El ID del comercio'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, memberPath);
  }
}
