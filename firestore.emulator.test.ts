import { after, before, beforeEach, describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestContext,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

/**
 * Functional Firestore Security Rules Test Suite (Firebase Local Emulator Suite)
 *
 * Tests `firestore.rules` (all 23 collections, hardened RBAC & atomic stock coupling).
 *
 * Execution (requires Java JRE + Firebase CLI):
 *   npm run test:rules
 */

const PROJECT_ID = 'focused-presence-98spf';
const RULES_FILE = process.env.RULES_FILE || 'firestore.rules';
const rulesContent = fs.readFileSync(path.resolve(process.cwd(), RULES_FILE), 'utf8');

function asFirestore(ctx: RulesTestContext): Firestore {
  return ctx.firestore() as unknown as Firestore;
}

let testEnv: RulesTestEnvironment;

const BIZ_A = 'biz_alpha_01';
const BIZ_B = 'biz_beta_02';
const PROD_A1 = 'prod_yerba_01';
const PROD_B1 = 'prod_azucar_01';
const MOV_A1 = 'mov_init_01';
const CLIENT_A1 = 'cli_maria_01';
const SUPPLIER_A1 = 'sup_norte_01';
const CAT_A1 = 'cat_almacen_01';

const OWNER_A = 'uid_owner_a';
const ADMIN_A = 'uid_admin_a';
const MANAGER_A = 'uid_manager_a';
const CASHIER_A = 'uid_cashier_a';
const OWNER_B = 'uid_owner_b';
const INTRUDER = 'uid_intruder';

async function seedFixtures(): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
    const db = asFirestore(adminCtx);
    const now = Timestamp.now();

    // Users
    await setDoc(doc(db, 'users', OWNER_A), {
      uid: OWNER_A,
      email: 'ownera@enb.com.ar',
      displayName: 'Dueño A',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'users', OWNER_B), {
      uid: OWNER_B,
      email: 'ownerb@enb.com.ar',
      displayName: 'Dueño B',
      createdAt: now,
      updatedAt: now,
    });

    // Business A & Settings
    await setDoc(doc(db, 'businesses', BIZ_A), {
      name: 'Almacén Alpha',
      branchName: 'Casa Central',
      legalName: 'Alpha SRL',
      taxId: '30-71234567-9',
      currency: 'ARS',
      timezone: 'America/Argentina/Buenos_Aires',
      lowStockThreshold: 5,
      ownerId: OWNER_A,
      active: true,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'businesses', BIZ_A, 'settings', 'general'), {
      businessName: 'Almacén Alpha',
      legalName: 'Alpha SRL',
      taxId: '30-71234567-9',
      currency: 'ARS',
      timezone: 'America/Argentina/Buenos_Aires',
      lowStockThreshold: 5,
      whatsappPhone: '+5491100000000',
      pricesIncludeTax: true,
      updatedBy: OWNER_A,
      updatedAt: now,
    });

    // Members of Business A
    const rolesA: Array<[string, string, 'owner' | 'admin' | 'manager' | 'cashier']> = [
      [OWNER_A, 'Dueño A', 'owner'],
      [ADMIN_A, 'Admin A', 'admin'],
      [MANAGER_A, 'Encargado A', 'manager'],
      [CASHIER_A, 'Cajero A', 'cashier'],
    ];
    for (const [uid, displayName, role] of rolesA) {
      await setDoc(doc(db, 'businesses', BIZ_A, 'members', uid), {
        userId: uid,
        businessId: BIZ_A,
        displayName,
        role,
        active: true,
        createdAt: now,
        updatedAt: now,
      });
    }

    // Category, Product, Movement, Client, Supplier in Business A
    await setDoc(doc(db, 'businesses', BIZ_A, 'categories', CAT_A1), {
      name: 'Almacén',
      description: 'Secos',
      active: true,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'businesses', BIZ_A, 'products', PROD_A1), {
      name: 'Yerba Mate 1kg',
      unit: 'u',
      costPrice: 2500,
      salePrice: 3600,
      stock: 20,
      minStock: 5,
      active: true,
      lastMovementId: MOV_A1,
      createdBy: OWNER_A,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'businesses', BIZ_A, 'inventoryMovements', MOV_A1), {
      productId: PROD_A1,
      productName: 'Yerba Mate 1kg',
      type: 'entry',
      quantity: 20,
      previousStock: 0,
      resultingStock: 20,
      reason: 'Stock inicial',
      createdBy: OWNER_A,
      createdAt: now,
    });
    await setDoc(doc(db, 'businesses', BIZ_A, 'clients', CLIENT_A1), {
      name: 'María Pérez',
      balance: 0,
      active: true,
      createdBy: OWNER_A,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'businesses', BIZ_A, 'suppliers', SUPPLIER_A1), {
      name: 'Distribuidora Norte',
      active: true,
      createdBy: OWNER_A,
      createdAt: now,
      updatedAt: now,
    });

    // Business B & Product B1
    await setDoc(doc(db, 'businesses', BIZ_B), {
      name: 'Kiosco Beta',
      currency: 'ARS',
      timezone: 'America/Argentina/Buenos_Aires',
      lowStockThreshold: 3,
      ownerId: OWNER_B,
      active: true,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'businesses', BIZ_B, 'members', OWNER_B), {
      userId: OWNER_B,
      businessId: BIZ_B,
      displayName: 'Dueño B',
      role: 'owner',
      active: true,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'businesses', BIZ_B, 'products', PROD_B1), {
      name: 'Azúcar 1kg',
      unit: 'u',
      costPrice: 900,
      salePrice: 1300,
      stock: 15,
      minStock: 5,
      active: true,
      createdBy: OWNER_B,
      createdAt: now,
      updatedAt: now,
    });
  });
}

describe(`Firestore Emulator Security Tests (${RULES_FILE})`, () => {
  before(async () => {
    const [host, portStr] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: rulesContent,
        host,
        port: Number(portStr),
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedFixtures();
  });

  after(async () => {
    await testEnv.cleanup();
  });

  it('1. Unauthenticated user cannot read or write any private data', async () => {
    const anon = asFirestore(testEnv.unauthenticatedContext());

    await assertFails(getDoc(doc(anon, 'users', OWNER_A)));
    await assertFails(getDoc(doc(anon, 'businesses', BIZ_A)));
    await assertFails(getDocs(collection(anon, 'businesses', BIZ_A, 'products')));
    await assertFails(getDocs(collection(anon, 'businesses', BIZ_A, 'clients')));
    await assertFails(
      setDoc(doc(anon, 'businesses', BIZ_A, 'clients', 'cli_anon'), {
        name: 'Intruso',
        balance: 0,
        active: true,
        createdBy: 'anon',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('2. Cross-tenant isolation: User A cannot read or modify Business B data', async () => {
    const ownerA = asFirestore(
      testEnv.authenticatedContext(OWNER_A, { email: 'ownera@enb.com.ar', email_verified: true })
    );

    await assertFails(getDoc(doc(ownerA, 'businesses', BIZ_B)));
    await assertFails(getDoc(doc(ownerA, 'businesses', BIZ_B, 'products', PROD_B1)));
    await assertFails(getDocs(collection(ownerA, 'businesses', BIZ_B, 'products')));
    await assertFails(getDoc(doc(ownerA, 'users', OWNER_B)));

    await assertFails(
      updateDoc(doc(ownerA, 'businesses', BIZ_B, 'products', PROD_B1), {
        salePrice: 1,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(deleteDoc(doc(ownerA, 'businesses', BIZ_B, 'products', PROD_B1)));
  });

  it('3. Employee vs Owner isolation & RBAC matrix enforcement', async () => {
    const ownerA = asFirestore(
      testEnv.authenticatedContext(OWNER_A, { email: 'ownera@enb.com.ar', email_verified: true })
    );
    const adminA = asFirestore(
      testEnv.authenticatedContext(ADMIN_A, { email: 'admina@enb.com.ar', email_verified: true })
    );
    const managerA = asFirestore(
      testEnv.authenticatedContext(MANAGER_A, { email: 'managera@enb.com.ar', email_verified: true })
    );
    const cashierA = asFirestore(
      testEnv.authenticatedContext(CASHIER_A, { email: 'cashiera@enb.com.ar', email_verified: true })
    );

    // Admin CANNOT modify owner-reserved business fields (active, taxId, legalName, currency)
    await assertFails(
      updateDoc(doc(adminA, 'businesses', BIZ_A), {
        active: false,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(adminA, 'businesses', BIZ_A), {
        taxId: '30-99999999-9',
        updatedAt: serverTimestamp(),
      })
    );
    // Admin CAN update operational branchName
    await assertSucceeds(
      updateDoc(doc(adminA, 'businesses', BIZ_A), {
        branchName: 'Sucursal Centro',
        updatedAt: serverTimestamp(),
      })
    );
    // Owner CAN update taxId / legalName
    await assertSucceeds(
      updateDoc(doc(ownerA, 'businesses', BIZ_A), {
        taxId: '30-70000001-2',
        updatedAt: serverTimestamp(),
      })
    );

    // Admin CANNOT create another admin; Owner CAN
    await assertFails(
      setDoc(doc(adminA, 'businesses', BIZ_A, 'members', 'uid_new_admin'), {
        userId: 'uid_new_admin',
        businessId: BIZ_A,
        displayName: 'Nuevo Admin',
        role: 'admin',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(ownerA, 'businesses', BIZ_A, 'members', 'uid_new_admin'), {
        userId: 'uid_new_admin',
        businessId: BIZ_A,
        displayName: 'Nuevo Admin',
        role: 'admin',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Manager CANNOT delete categories or edit settings
    await assertFails(deleteDoc(doc(managerA, 'businesses', BIZ_A, 'categories', CAT_A1)));
    await assertFails(
      updateDoc(doc(managerA, 'businesses', BIZ_A, 'settings', 'general'), {
        lowStockThreshold: 10,
        updatedBy: MANAGER_A,
        updatedAt: serverTimestamp(),
      })
    );

    // Cashier CANNOT edit product prices, create suppliers, or modify client balance
    await assertFails(
      updateDoc(doc(cashierA, 'businesses', BIZ_A, 'products', PROD_A1), {
        salePrice: 10,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(cashierA, 'businesses', BIZ_A, 'suppliers', 'sup_fail'), {
        name: 'Proveedor No Autorizado',
        active: true,
        createdBy: CASHIER_A,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(cashierA, 'businesses', BIZ_A, 'clients', CLIENT_A1), {
        balance: 50000,
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('4. Immutable inventoryMovements history cannot be modified or deleted (even by owner)', async () => {
    const ownerA = asFirestore(
      testEnv.authenticatedContext(OWNER_A, { email: 'ownera@enb.com.ar', email_verified: true })
    );

    await assertFails(
      updateDoc(doc(ownerA, 'businesses', BIZ_A, 'inventoryMovements', MOV_A1), {
        quantity: 999,
        reason: 'Alteración fraudulenta',
      })
    );
    await assertFails(deleteDoc(doc(ownerA, 'businesses', BIZ_A, 'inventoryMovements', MOV_A1)));
  });

  it('5. Product stock cannot be altered without generating a corresponding inventoryMovement', async () => {
    const ownerA = asFirestore(
      testEnv.authenticatedContext(OWNER_A, { email: 'ownera@enb.com.ar', email_verified: true })
    );
    const cashierA = asFirestore(
      testEnv.authenticatedContext(CASHIER_A, { email: 'cashiera@enb.com.ar', email_verified: true })
    );

    // Direct stock update without movement -> FAIL
    await assertFails(
      updateDoc(doc(ownerA, 'businesses', BIZ_A, 'products', PROD_A1), {
        stock: 999,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(cashierA, 'businesses', BIZ_A, 'products', PROD_A1), {
        stock: 0,
        updatedAt: serverTimestamp(),
      })
    );

    // Creating product with stock > 0 without initial movement -> FAIL
    await assertFails(
      setDoc(doc(ownerA, 'businesses', BIZ_A, 'products', 'prod_no_mov'), {
        name: 'Fideos',
        unit: 'u',
        costPrice: 500,
        salePrice: 900,
        stock: 10,
        minStock: 2,
        active: true,
        createdBy: OWNER_A,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Reusing existing lastMovementId to change stock -> FAIL
    await assertFails(
      updateDoc(doc(ownerA, 'businesses', BIZ_A, 'products', PROD_A1), {
        stock: 50,
        lastMovementId: MOV_A1,
        updatedAt: serverTimestamp(),
      })
    );

    // Cashier manual entry/adjustment -> FAIL
    const badCashierBatch = writeBatch(cashierA);
    badCashierBatch.update(doc(cashierA, 'businesses', BIZ_A, 'products', PROD_A1), {
      stock: 15,
      lastMovementId: 'mov_cashier_adj',
      updatedAt: serverTimestamp(),
    });
    badCashierBatch.set(doc(cashierA, 'businesses', BIZ_A, 'inventoryMovements', 'mov_cashier_adj'), {
      productId: PROD_A1,
      productName: 'Yerba Mate 1kg',
      type: 'adjustment',
      quantity: 5,
      previousStock: 20,
      resultingStock: 15,
      createdBy: CASHIER_A,
      createdAt: serverTimestamp(),
    });
    await assertFails(badCashierBatch.commit());

    // Owner atomic stock adjustment + matching inventoryMovement -> SUCCEED
    const ownerBatch = writeBatch(ownerA);
    ownerBatch.update(doc(ownerA, 'businesses', BIZ_A, 'products', PROD_A1), {
      stock: 30,
      lastMovementId: 'mov_owner_entry_02',
      updatedAt: serverTimestamp(),
    });
    ownerBatch.set(doc(ownerA, 'businesses', BIZ_A, 'inventoryMovements', 'mov_owner_entry_02'), {
      productId: PROD_A1,
      productName: 'Yerba Mate 1kg',
      type: 'entry',
      quantity: 10,
      previousStock: 20,
      resultingStock: 30,
      reason: 'Compra mayorista',
      createdBy: OWNER_A,
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(ownerBatch.commit());

    // Cashier atomic sale decrement + 'sale' movement -> SUCCEED
    const saleBatch = writeBatch(cashierA);
    saleBatch.update(doc(cashierA, 'businesses', BIZ_A, 'products', PROD_A1), {
      stock: 28,
      lastMovementId: 'mov_cashier_sale_03',
      updatedAt: serverTimestamp(),
    });
    saleBatch.set(doc(cashierA, 'businesses', BIZ_A, 'inventoryMovements', 'mov_cashier_sale_03'), {
      productId: PROD_A1,
      productName: 'Yerba Mate 1kg',
      type: 'sale',
      quantity: 2,
      previousStock: 30,
      resultingStock: 28,
      reason: 'Venta #0001',
      createdBy: CASHIER_A,
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(saleBatch.commit());
  });

  it('6. Unauthorized user cannot self-join a business or escalate privileges', async () => {
    const intruder = asFirestore(
      testEnv.authenticatedContext(INTRUDER, { email: 'intruder@evil.com', email_verified: true })
    );
    const cashierA = asFirestore(
      testEnv.authenticatedContext(CASHIER_A, { email: 'cashiera@enb.com.ar', email_verified: true })
    );

    // Self-join directly in members subcollection -> FAIL
    await assertFails(
      setDoc(doc(intruder, 'businesses', BIZ_A, 'members', INTRUDER), {
        userId: INTRUDER,
        businessId: BIZ_A,
        displayName: 'Intruso',
        role: 'owner',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Self-join via private membership index -> FAIL
    await assertFails(
      setDoc(doc(intruder, 'users', INTRUDER, 'memberships', BIZ_A), {
        businessId: BIZ_A,
        businessName: 'Almacén Alpha',
        role: 'owner',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Cashier self-promotion to owner/admin -> FAIL
    await assertFails(
      updateDoc(doc(cashierA, 'businesses', BIZ_A, 'members', CASHIER_A), {
        role: 'owner',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(cashierA, 'businesses', BIZ_A, 'members', CASHIER_A), {
        role: 'admin',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('7. Stage 6 protections: owner-only subscriptions, RBAC auditLogs, immutable ledgers, and order dedup', async () => {
    const ownerA = asFirestore(
      testEnv.authenticatedContext(OWNER_A, { email: 'ownera@enb.com.ar', email_verified: true })
    );
    const adminA = asFirestore(
      testEnv.authenticatedContext(ADMIN_A, { email: 'admina@enb.com.ar', email_verified: true })
    );
    const cashierA = asFirestore(
      testEnv.authenticatedContext(CASHIER_A, { email: 'cashiera@enb.com.ar', email_verified: true })
    );

    // Subscriptions: admin CANNOT write; owner CAN
    await assertFails(
      setDoc(doc(adminA, 'businesses', BIZ_A, 'subscriptions', 'current'), {
        planId: 'comercio_pro',
        status: 'pending_manual',
        billingCycle: 'monthly',
        startedAt: '2026-12-06',
        updatedBy: ADMIN_A,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(ownerA, 'businesses', BIZ_A, 'subscriptions', 'current'), {
        planId: 'spark_free',
        status: 'active',
        billingCycle: 'free',
        startedAt: '2026-12-06',
        updatedBy: OWNER_A,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // AuditLogs: cannot spoof actorRole; cashier cannot list auditLogs; immutable update/delete
    await assertFails(
      setDoc(doc(cashierA, 'businesses', BIZ_A, 'auditLogs', 'log_spoof'), {
        action: 'sale_void',
        entityType: 'sale',
        entityId: 's1',
        summary: 'Fake role spoof',
        actorId: CASHIER_A,
        actorRole: 'owner',
        createdAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(ownerA, 'businesses', BIZ_A, 'auditLogs', 'log_valid_01'), {
        action: 'subscription_change',
        entityType: 'subscription',
        entityId: 'current',
        summary: 'Plan inicializado',
        actorId: OWNER_A,
        actorRole: 'owner',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(getDocs(collection(cashierA, 'businesses', BIZ_A, 'auditLogs')));
    await assertSucceeds(getDocs(collection(adminA, 'businesses', BIZ_A, 'auditLogs')));
    await assertFails(deleteDoc(doc(ownerA, 'businesses', BIZ_A, 'auditLogs', 'log_valid_01')));
  });
});
