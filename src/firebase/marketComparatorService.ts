import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { db } from './config';
import { handleFirestoreError, OperationType } from './errors';
import { buildAuditLogPayload } from './stage6Service';
import type { CompetitorPriceEntry, MarketCompetitor, MemberRole } from '../domain/types';
import type {
  ValidatedCompetitorPriceInput,
  ValidatedMarketCompetitorInput,
} from '../domain/marketPriceComparator';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as Timestamp).toDate();
  }
  return null;
}

export function subscribeMarketCompetitors(
  businessId: string,
  onData: (competitors: MarketCompetitor[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/marketCompetitors`;
  const q = query(collection(db, 'businesses', businessId, 'marketCompetitors'), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: MarketCompetitor[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          zoneOrChannel: data.zoneOrChannel ? String(data.zoneOrChannel) : undefined,
          websiteUrl: data.websiteUrl ? String(data.websiteUrl) : undefined,
          notes: data.notes ? String(data.notes) : undefined,
          active: data.active !== false,
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => a.name.localeCompare(b.name, 'es-AR'));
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

export function subscribeCompetitorPrices(
  businessId: string,
  onData: (entries: CompetitorPriceEntry[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/competitorPrices`;
  const q = query(collection(db, 'businesses', businessId, 'competitorPrices'), limit(250));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: CompetitorPriceEntry[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          competitorId: String(data.competitorId || ''),
          competitorName: String(data.competitorName || ''),
          productId: String(data.productId || ''),
          productName: String(data.productName || ''),
          competitorPrice: Number(data.competitorPrice ?? 0),
          ownPriceSnapshot: Number(data.ownPriceSnapshot ?? 0),
          observedDate: String(data.observedDate || ''),
          sourceType: (data.sourceType as CompetitorPriceEntry['sourceType']) || 'manual',
          sourceUrl: data.sourceUrl ? String(data.sourceUrl) : undefined,
          sourceLabel: data.sourceLabel ? String(data.sourceLabel) : undefined,
          notes: data.notes ? String(data.notes) : undefined,
          createdBy: String(data.createdBy || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => b.observedDate.localeCompare(a.observedDate));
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

export async function createMarketCompetitor(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  input: ValidatedMarketCompetitorInput
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'marketCompetitors'));
  const path = `businesses/${businessId}/marketCompetitors/${ref.id}`;
  const batch = writeBatch(db);

  batch.set(ref, {
    name: input.name,
    ...(input.zoneOrChannel ? { zoneOrChannel: input.zoneOrChannel } : {}),
    ...(input.websiteUrl ? { websiteUrl: input.websiteUrl } : {}),
    ...(input.notes ? { notes: input.notes } : {}),
    active: input.active,
    createdBy: userId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const auditRef = doc(collection(db, 'businesses', businessId, 'auditLogs'));
  batch.set(
    auditRef,
    buildAuditLogPayload({
      action: 'market_competitor_saved',
      entityType: 'marketCompetitor',
      entityId: ref.id,
      summary: `Competidor registrado: ${input.name}`,
      actorId: userId,
      actorRole,
    })
  );

  try {
    await batch.commit();
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMarketCompetitor(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  competitorId: string,
  input: ValidatedMarketCompetitorInput
): Promise<void> {
  const ref = doc(db, 'businesses', businessId, 'marketCompetitors', competitorId);
  const path = `businesses/${businessId}/marketCompetitors/${competitorId}`;
  const batch = writeBatch(db);

  batch.update(ref, {
    name: input.name,
    zoneOrChannel: input.zoneOrChannel ? input.zoneOrChannel : deleteField(),
    websiteUrl: input.websiteUrl ? input.websiteUrl : deleteField(),
    notes: input.notes ? input.notes : deleteField(),
    active: input.active,
    updatedAt: serverTimestamp(),
  });

  const auditRef = doc(collection(db, 'businesses', businessId, 'auditLogs'));
  batch.set(
    auditRef,
    buildAuditLogPayload({
      action: 'market_competitor_saved',
      entityType: 'marketCompetitor',
      entityId: competitorId,
      summary: `Competidor actualizado: ${input.name}`,
      actorId: userId,
      actorRole,
    })
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function logCompetitorPrice(
  businessId: string,
  userId: string,
  actorRole: MemberRole,
  input: ValidatedCompetitorPriceInput
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'competitorPrices'));
  const path = `businesses/${businessId}/competitorPrices/${ref.id}`;
  const batch = writeBatch(db);

  batch.set(ref, {
    competitorId: input.competitorId,
    competitorName: input.competitorName,
    productId: input.productId,
    productName: input.productName,
    competitorPrice: input.competitorPrice,
    ownPriceSnapshot: input.ownPriceSnapshot,
    observedDate: input.observedDate,
    sourceType: input.sourceType,
    ...(input.sourceUrl ? { sourceUrl: input.sourceUrl } : {}),
    ...(input.sourceLabel ? { sourceLabel: input.sourceLabel } : {}),
    ...(input.notes ? { notes: input.notes } : {}),
    createdBy: userId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const auditRef = doc(collection(db, 'businesses', businessId, 'auditLogs'));
  batch.set(
    auditRef,
    buildAuditLogPayload({
      action: 'market_price_logged',
      entityType: 'competitorPrice',
      entityId: ref.id,
      summary: `${input.productName} en ${input.competitorName}: $${input.competitorPrice} (${input.observedDate})`,
      actorId: userId,
      actorRole,
    })
  );

  try {
    await batch.commit();
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCompetitorPrice(
  businessId: string,
  entryId: string
): Promise<void> {
  const path = `businesses/${businessId}/competitorPrices/${entryId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'competitorPrices', entryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
