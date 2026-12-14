import {
  collection,
  getCountFromServer,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  doc,
  type Timestamp,
} from 'firebase/firestore';
import { db } from './config';
import { handleFirestoreError, OperationType } from './errors';
import { roundMoney } from '../domain/validation';
import { buildAuditLogPayload } from './stage6Service';
import { resolveAccountTypeForMethod, resolveSettlementStatusForMethod } from '../domain/paymentAccounts';
import {
  canManageSettings,
  type Client,
  type MemberRole,
  type PaymentMethod,
  type PreparedModuleCounts,
  type Supplier,
} from '../domain/types';
import type { ValidatedPartyInput } from '../domain/validation';
import type { BackupRestorePlan } from '../domain/stage5Tools';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as Timestamp).toDate();
  }
  return null;
}

function isConnectivityError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code).toLowerCase()
      : '';
  return (
    code === 'unavailable' ||
    msg.includes('connection failed') ||
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('network')
  );
}

export async function fetchPreparedModuleCounts(
  businessId: string
): Promise<PreparedModuleCounts | null> {
  const base = `businesses/${businessId}`;
  try {
    const [clientsSnap, suppliersSnap, salesSnap, cashSnap, purchasesSnap, expensesSnap, ordersSnap] =
      await Promise.all([
        getCountFromServer(collection(db, 'businesses', businessId, 'clients')),
        getCountFromServer(collection(db, 'businesses', businessId, 'suppliers')),
        getCountFromServer(collection(db, 'businesses', businessId, 'sales')),
        getCountFromServer(collection(db, 'businesses', businessId, 'cashSessions')),
        getCountFromServer(collection(db, 'businesses', businessId, 'purchases')),
        getCountFromServer(collection(db, 'businesses', businessId, 'expenses')),
        getCountFromServer(collection(db, 'businesses', businessId, 'orders')),
      ]);

    return {
      clients: clientsSnap.data().count,
      suppliers: suppliersSnap.data().count,
      sales: salesSnap.data().count,
      cashSessions: cashSnap.data().count,
      purchases: purchasesSnap.data().count,
      expenses: expensesSnap.data().count,
      orders: ordersSnap.data().count,
    };
  } catch (error) {
    if (isConnectivityError(error)) {
      console.warn('Conteos agregados no disponibles temporalmente; usando datos locales.', error);
      return null;
    }
    handleFirestoreError(error, OperationType.LIST, base);
  }
}

function mapClientDoc(id: string, data: Record<string, unknown>): Client {
  return {
    id,
    name: String(data.name || ''),
    phone: data.phone ? String(data.phone) : undefined,
    email: data.email ? String(data.email) : undefined,
    taxId: data.taxId ? String(data.taxId) : undefined,
    address: data.address ? String(data.address) : undefined,
    commercialInfo: data.commercialInfo ? String(data.commercialInfo) : undefined,
    notes: data.notes ? String(data.notes) : undefined,
    preferences: data.preferences ? String(data.preferences) : undefined,
    loyaltyPoints: typeof data.loyaltyPoints === 'number' ? Number(data.loyaltyPoints) : 0,
    discountPct: typeof data.discountPct === 'number' ? Number(data.discountPct) : 0,
    balance: Number(data.balance ?? 0),
    active: Boolean(data.active),
    createdBy: String(data.createdBy || ''),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

function mapSupplierDoc(id: string, data: Record<string, unknown>): Supplier {
  return {
    id,
    name: String(data.name || ''),
    phone: data.phone ? String(data.phone) : undefined,
    email: data.email ? String(data.email) : undefined,
    taxId: data.taxId ? String(data.taxId) : undefined,
    address: data.address ? String(data.address) : undefined,
    commercialInfo: data.commercialInfo ? String(data.commercialInfo) : undefined,
    notes: data.notes ? String(data.notes) : undefined,
    deliveryDays: data.deliveryDays ? String(data.deliveryDays) : undefined,
    leadTimeDays: typeof data.leadTimeDays === 'number' ? Number(data.leadTimeDays) : undefined,
    active: Boolean(data.active),
    createdBy: String(data.createdBy || ''),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export function subscribeClients(
  businessId: string,
  onData: (clients: Client[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/clients`;
  const q = query(collection(db, 'businesses', businessId, 'clients'), limit(120));

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => mapClientDoc(d.id, d.data()));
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

export function subscribeSuppliers(
  businessId: string,
  onData: (suppliers: Supplier[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `businesses/${businessId}/suppliers`;
  const q = query(collection(db, 'businesses', businessId, 'suppliers'), limit(120));

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => mapSupplierDoc(d.id, d.data()));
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

export async function listClients(businessId: string): Promise<Client[]> {
  const path = `businesses/${businessId}/clients`;
  try {
    const q = query(collection(db, 'businesses', businessId, 'clients'), limit(120));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => mapClientDoc(d.id, d.data()));
    items.sort((a, b) => a.name.localeCompare(b.name, 'es-AR'));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createClient(
  businessId: string,
  userId: string,
  input: ValidatedPartyInput
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'clients'));
  const path = `businesses/${businessId}/clients/${ref.id}`;
  try {
    await setDoc(ref, {
      name: input.name,
      phone: input.phone ?? '',
      email: input.email ?? '',
      taxId: input.taxId ?? '',
      address: input.address ?? '',
      commercialInfo: input.commercialInfo ?? '',
      notes: input.notes ?? '',
      preferences: input.preferences ?? '',
      loyaltyPoints: 0,
      ...(input.discountPct !== undefined ? { discountPct: input.discountPct } : {}),
      balance: 0,
      active: true,
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateClient(
  businessId: string,
  clientId: string,
  input: ValidatedPartyInput,
  allowDiscountEdit = false
): Promise<void> {
  const path = `businesses/${businessId}/clients/${clientId}`;
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'clients', clientId), {
      name: input.name,
      phone: input.phone ?? '',
      email: input.email ?? '',
      taxId: input.taxId ?? '',
      address: input.address ?? '',
      commercialInfo: input.commercialInfo ?? '',
      notes: input.notes ?? '',
      preferences: input.preferences ?? '',
      ...(allowDiscountEdit && input.discountPct !== undefined
        ? { discountPct: input.discountPct }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function registerClientPayment(
  businessId: string,
  userId: string,
  clientId: string,
  amount: number,
  openCashSessionId?: string | null,
  options?: {
    paymentMethod?: Exclude<PaymentMethod, 'account' | 'split'>;
    notes?: string;
    actorRole?: MemberRole;
  }
): Promise<{ nextBalance: number; cashRecorded: boolean }> {
  const cleanAmount = roundMoney(amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new Error('El importe del cobro debe ser mayor a 0.');
  }

  const paymentMethod = options?.paymentMethod ?? 'cash';
  const clientRef = doc(db, 'businesses', businessId, 'clients', clientId);
  const path = `businesses/${businessId}/clients/${clientId}`;

  try {
    return await runTransaction(db, async (tx) => {
      const clientSnap = await tx.get(clientRef);
      if (!clientSnap.exists()) {
        throw new Error('El cliente ya no existe.');
      }

      const sessionRef = openCashSessionId
        ? doc(db, 'businesses', businessId, 'cashSessions', openCashSessionId)
        : null;
      const sessionSnap = sessionRef ? await tx.get(sessionRef) : null;

      const currentBalance = Number(clientSnap.data()?.balance ?? 0);
      if (currentBalance <= 0) {
        throw new Error('Este cliente no tiene saldo pendiente en cuenta corriente.');
      }
      if (cleanAmount > currentBalance) {
        throw new Error(`El cobro supera el saldo adeudado (${currentBalance}).`);
      }

      const nextBalance = roundMoney(Math.max(0, currentBalance - cleanAmount));
      const clientName = String(clientSnap.data()?.name || 'Cliente');

      tx.update(clientRef, {
        balance: nextBalance,
        updatedAt: serverTimestamp(),
      });

      const paymentRef = doc(collection(db, 'businesses', businessId, 'clientPayments'));
      tx.set(paymentRef, {
        clientId,
        clientName: clientName.slice(0, 120),
        amount: cleanAmount,
        paymentMethod,
        previousBalance: roundMoney(currentBalance),
        resultingBalance: nextBalance,
        ...(options?.notes ? { notes: options.notes.slice(0, 240) } : {}),
        createdBy: userId,
        createdAt: serverTimestamp(),
      });

      const canCreditSession = Boolean(
        sessionRef && sessionSnap && sessionSnap.exists() && sessionSnap.data()?.status === 'open'
      );
      if (canCreditSession && openCashSessionId) {
        const cashMovRef = doc(collection(db, 'businesses', businessId, 'cashMovements'));
        tx.set(cashMovRef, {
          sessionId: openCashSessionId,
          type: 'income',
          amount: cleanAmount,
          description: `Cobro Cta. Cte. · ${clientName}`.slice(0, 240),
          referenceType: 'debt_collection',
          referenceId: clientId,
          accountType: resolveAccountTypeForMethod(paymentMethod),
          paymentMethod,
          movementKind: 'additional_income',
          settlementStatus: resolveSettlementStatusForMethod(paymentMethod),
          createdBy: userId,
          createdAt: serverTimestamp(),
        });
      }

      return { nextBalance, cashRecorded: canCreditSession && paymentMethod === 'cash' };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('saldo') ||
        error.message.includes('importe') ||
        error.message.includes('ya no existe'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listSuppliers(businessId: string): Promise<Supplier[]> {
  const path = `businesses/${businessId}/suppliers`;
  try {
    const q = query(collection(db, 'businesses', businessId, 'suppliers'), limit(120));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => mapSupplierDoc(d.id, d.data()));
    items.sort((a, b) => a.name.localeCompare(b.name, 'es-AR'));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createSupplier(
  businessId: string,
  userId: string,
  input: ValidatedPartyInput
): Promise<string> {
  const ref = doc(collection(db, 'businesses', businessId, 'suppliers'));
  const path = `businesses/${businessId}/suppliers/${ref.id}`;
  try {
    await setDoc(ref, {
      name: input.name,
      phone: input.phone ?? '',
      email: input.email ?? '',
      taxId: input.taxId ?? '',
      address: input.address ?? '',
      commercialInfo: input.commercialInfo ?? '',
      notes: input.notes ?? '',
      ...(input.deliveryDays ? { deliveryDays: input.deliveryDays } : {}),
      ...(input.leadTimeDays !== undefined ? { leadTimeDays: input.leadTimeDays } : {}),
      active: true,
      createdBy: userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSupplier(
  businessId: string,
  supplierId: string,
  input: ValidatedPartyInput
): Promise<void> {
  const path = `businesses/${businessId}/suppliers/${supplierId}`;
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'suppliers', supplierId), {
      name: input.name,
      phone: input.phone ?? '',
      email: input.email ?? '',
      taxId: input.taxId ?? '',
      address: input.address ?? '',
      commercialInfo: input.commercialInfo ?? '',
      notes: input.notes ?? '',
      deliveryDays: input.deliveryDays ?? '',
      ...(input.leadTimeDays !== undefined ? { leadTimeDays: input.leadTimeDays } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function restoreBackupEntitiesBatch(
  businessId: string,
  userId: string,
  plan: BackupRestorePlan,
  options: {
    includeCategories: boolean;
    includeProducts: boolean;
    includeClients: boolean;
    includeSuppliers: boolean;
    actorRole?: MemberRole;
  }
): Promise<{ categories: number; products: number; clients: number; suppliers: number }> {
  if (options.actorRole && !canManageSettings(options.actorRole)) {
    throw new Error('Solo el dueño o administrador puede restaurar respaldos en el comercio.');
  }
  const path = `businesses/${businessId}`;
  const MAX_OPS_PER_BATCH = 200;
  let batch = writeBatch(db);
  let opCount = 0;

  const commitIfNeeded = async (neededOps = 1) => {
    if (opCount + neededOps > MAX_OPS_PER_BATCH && opCount > 0) {
      await batch.commit();
      batch = writeBatch(db);
      opCount = 0;
    }
  };

  let restoredCategories = 0;
  let restoredProducts = 0;
  let restoredClients = 0;
  let restoredSuppliers = 0;

  try {
    const categoryIdByName = new Map<string, string>();

    if (options.includeCategories) {
      for (const cat of plan.newCategories) {
        await commitIfNeeded(1);
        const ref = doc(collection(db, 'businesses', businessId, 'categories'));
        batch.set(ref, {
          name: cat.name,
          description: cat.description ?? '',
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        categoryIdByName.set(cat.name.trim().toLowerCase(), ref.id);
        opCount += 1;
        restoredCategories += 1;
      }
    }

    if (options.includeProducts) {
      for (const prod of plan.newProducts) {
        const hasInitialStock = prod.stock > 0;
        const needed = hasInitialStock ? 2 : 1;
        await commitIfNeeded(needed);
        const prodRef = doc(collection(db, 'businesses', businessId, 'products'));
        const movRef = hasInitialStock
          ? doc(collection(db, 'businesses', businessId, 'inventoryMovements'))
          : null;
        const matchedCatId = prod.categoryName
          ? categoryIdByName.get(prod.categoryName.trim().toLowerCase()) ?? ''
          : '';

        batch.set(prodRef, {
          name: prod.name,
          sku: prod.sku ?? '',
          barcode: prod.barcode ?? '',
          categoryId: matchedCatId,
          categoryName: prod.categoryName ?? '',
          unit: prod.unit,
          costPrice: prod.costPrice,
          salePrice: prod.salePrice,
          stock: prod.stock,
          minStock: prod.minStock,
          ...(prod.expirationDate ? { expirationDate: prod.expirationDate } : {}),
          ...(movRef ? { lastMovementId: movRef.id } : {}),
          active: prod.active,
          createdBy: userId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount += 1;

        if (movRef && hasInitialStock) {
          batch.set(movRef, {
            productId: prodRef.id,
            productName: prod.name,
            type: 'entry',
            quantity: prod.stock,
            previousStock: 0,
            resultingStock: prod.stock,
            reason: 'Restauración desde respaldo JSON',
            createdBy: userId,
            createdAt: serverTimestamp(),
          });
          opCount += 1;
        }
        restoredProducts += 1;
      }
    }

    if (options.includeClients) {
      for (const cl of plan.newClients) {
        await commitIfNeeded(1);
        const ref = doc(collection(db, 'businesses', businessId, 'clients'));
        batch.set(ref, {
          name: cl.name,
          phone: cl.phone ?? '',
          email: cl.email ?? '',
          taxId: cl.taxId ?? '',
          address: cl.address ?? '',
          notes: cl.notes ?? '',
          preferences: cl.preferences ?? '',
          loyaltyPoints: 0,
          ...(cl.discountPct !== undefined ? { discountPct: cl.discountPct } : {}),
          balance: cl.initialBalance,
          active: true,
          createdBy: userId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
        restoredClients += 1;
      }
    }

    if (options.includeSuppliers) {
      for (const sup of plan.newSuppliers) {
        await commitIfNeeded(1);
        const ref = doc(collection(db, 'businesses', businessId, 'suppliers'));
        batch.set(ref, {
          name: sup.name,
          phone: sup.phone ?? '',
          email: sup.email ?? '',
          taxId: sup.taxId ?? '',
          address: sup.address ?? '',
          notes: sup.notes ?? '',
          active: true,
          createdBy: userId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
        restoredSuppliers += 1;
      }
    }

    const totalRestored =
      restoredCategories + restoredProducts + restoredClients + restoredSuppliers;
    if (options.actorRole && totalRestored > 0) {
      await commitIfNeeded(1);
      const auditRef = doc(collection(db, 'businesses', businessId, 'auditLogs'));
      batch.set(
        auditRef,
        buildAuditLogPayload({
          action: 'backup_restore',
          entityType: 'backup',
          entityId: businessId,
          summary: `Restauración JSON (${restoredCategories} cat, ${restoredProducts} prod, ${restoredClients} cli, ${restoredSuppliers} prov)`,
          actorId: userId,
          actorRole: options.actorRole,
          details: plan.sourceBusinessName ? `Origen: ${plan.sourceBusinessName}` : undefined,
        })
      );
      opCount += 1;
    }

    if (opCount > 0) {
      await batch.commit();
    }

    return {
      categories: restoredCategories,
      products: restoredProducts,
      clients: restoredClients,
      suppliers: restoredSuppliers,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

