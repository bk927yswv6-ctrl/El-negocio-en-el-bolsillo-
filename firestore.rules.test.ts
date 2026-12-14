import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Security Rule & Dirty Dozen Payload Contract Tests
 * Verifies that firestore.rules contains all Eight Pillars guards,
 * matches firebase-blueprint.json collections (36 collections), and enforces
 * Stage 7/9 RBAC, strict 'employee' isolation, atomic stock movements,
 * non-destructive attendance corrections, staffPayments owner/admin locks,
 * order/schedule/shopping locks, communications send-confirmation locks,
 * paid-plan self-activation lock, and immutable ledgers.
 */

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));

describe('Firestore Security Rules — Eight Pillars & Dirty Dozen Verification', () => {
  it('uses rules_version = 2 and global default-deny catch-all', () => {
    assert.match(rulesText, /^rules_version\s*=\s*'2';/m);
    assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;\s*\}/);
  });

  it('enforces match blocks for every collection defined in firebase-blueprint.json (42 collections)', () => {
    const requiredMatches = [
      'match /users/\\{userId\\}',
      'match /memberships/\\{businessId\\}',
      'match /businesses/\\{businessId\\}',
      'match /members/\\{memberId\\}',
      'match /categories/\\{categoryId\\}',
      'match /products/\\{productId\\}',
      'match /inventoryMovements/\\{movementId\\}',
      'match /clients/\\{clientId\\}',
      'match /clientPayments/\\{paymentId\\}',
      'match /suppliers/\\{supplierId\\}',
      'match /sales/\\{saleId\\}',
      'match /items/\\{itemId\\}',
      'match /cashSessions/\\{sessionId\\}',
      'match /cashMovements/\\{movementId\\}',
      'match /purchases/\\{purchaseId\\}',
      'match /expenses/\\{expenseId\\}',
      'match /orders/\\{orderId\\}',
      'match /settings/\\{settingId\\}',
      'match /priceHistory/\\{historyId\\}',
      'match /alerts/\\{alertId\\}',
      'match /auditLogs/\\{logId\\}',
      'match /subscriptions/\\{subId\\}',
      'match /analyticsPreferences/\\{prefId\\}',
      'match /supplierSchedules/\\{scheduleId\\}',
      'match /shoppingList/\\{itemId\\}',
      'match /supplyProfiles/\\{profileId\\}',
      'match /communications/\\{commId\\}',
      'match /employees/\\{employeeId\\}',
      'match /workSchedules/\\{scheduleId\\}',
      'match /attendanceRecords/\\{recordId\\}',
      'match /staffRequests/\\{requestId\\}',
      'match /staffTasks/\\{taskId\\}',
      'match /staffTaskTemplates/\\{templateId\\}',
      'match /staffPayments/\\{paymentId\\}',
      'match /staffNotifications/\\{notifId\\}',
      'match /staffLaborEstimations/\\{estimationId\\}',
      'match /laborScaleOverrides/\\{overrideId\\}',
      'match /fiscalProfile/\\{profileId\\}',
      'match /taxObligations/\\{obligationId\\}',
      'match /marketCompetitors/\\{competitorId\\}',
      'match /competitorPrices/\\{entryId\\}',
    ];

    for (const pattern of requiredMatches) {
      assert.match(rulesText, new RegExp(pattern), `Missing match block: ${pattern}`);
    }
    assert.equal(Object.keys(blueprint.firestore).length, 42);
  });

  it('blocks unauthenticated reads/writes and unverified emails (Dirty Dozen #1 & #2)', () => {
    assert.match(rulesText, /function isVerifiedUser\(\)\s*\{\s*return isSignedIn\(\) && request\.auth\.token\.email_verified == true;\s*\}/);
    assert.doesNotMatch(rulesText, /allow\s+(read|list|write)\s*:\s*if\s+isSignedIn\(\)\s*;/);
  });

  it('enforces multi-tenant Master Gate isolation & prevents self-join / RBAC escalation (Dirty Dozen #3-#6, #11)', () => {
    assert.match(rulesText, /function isActiveMember\(businessId\)/);
    assert.match(rulesText, /function isOperationalMember\(businessId\)/);
    assert.match(rulesText, /function hasBusinessRole\(businessId, allowedRoles\)/);
    assert.match(rulesText, /incoming\(\)\.role != 'owner'/);
    assert.match(rulesText, /memberId != request\.auth\.uid/);
    assert.match(rulesText, /existing\(\)\.role != 'owner'/);
    // Subscriptions reserved strictly for owner writes & paid plans cannot self-activate from client SDK
    assert.match(rulesText, /match \/subscriptions\/\{subId\}[\s\S]*?hasBusinessRole\(businessId, \['owner'\]\)/);
    assert.match(rulesText, /match \/subscriptions\/\{subId\}[\s\S]*?incoming\(\)\.planId in \['free', 'spark_free'\]\s*\|\|\s*\(incoming\(\)\.status != 'active' && incoming\(\)\.status != 'trial'\)/);
    assert.match(rulesText, /match \/subscriptions\/\{subId\}[\s\S]*?incoming\(\)\.expiresAt == existing\(\)\.expiresAt/);
    assert.match(rulesText, /match \/subscriptions\/\{subId\}[\s\S]*?incoming\(\)\.trialEndsAt == existing\(\)\.trialEndsAt/);
    // Audit logs cannot be listed/read by cashier or employee and actorRole must match caller's live role
    assert.match(rulesText, /match \/auditLogs\/\{logId\}[\s\S]*?hasBusinessRole\(businessId, \['owner', 'admin', 'manager'\]\)/);
    assert.match(rulesText, /incoming\(\)\.actorRole == memberRole\(businessId\)/);
    // Communications require explicit confirmedSentBy == request.auth.uid when marked sent
    assert.match(rulesText, /match \/communications\/\{commId\}[\s\S]*?confirmedSentBy == request\.auth\.uid/);
  });

  it('enforces Stage 9 employee isolation, non-destructive attendance corrections, and private staffPayments lock', () => {
    // Commercial/financial collections require isOperationalMember (excludes 'employee')
    for (const col of ['sales', 'cashSessions', 'cashMovements', 'purchases', 'expenses', 'clients', 'suppliers', 'products', 'communications']) {
      assert.match(
        rulesText,
        new RegExp(`match /${col}/\\{[^}]+\\}[\\s\\S]*?isOperationalMember\\(businessId\\)`),
        `Collection ${col} must isolate 'employee' via isOperationalMember`
      );
    }
    // Staff private economics strictly owner/admin only & prevents linked accounting ID overwrite
    assert.match(rulesText, /match \/staffPayments\/\{paymentId\}[\s\S]*?allow get:[\s\S]*?hasBusinessRole\(businessId, \['owner', 'admin'\]\)/);
    assert.match(rulesText, /match \/staffPayments\/\{paymentId\}[\s\S]*?allow list:[\s\S]*?hasBusinessRole\(businessId, \['owner', 'admin'\]\)/);
    assert.match(rulesText, /match \/staffPayments\/\{paymentId\}[\s\S]*?linkedCashMovementId/);
    assert.match(rulesText, /match \/staffPayments\/\{paymentId\}[\s\S]*?linkedExpenseId/);
    assert.match(rulesText, /match \/staffPayments\/\{paymentId\}[\s\S]*?allow delete: if false;/);
    // Attendance preserves originalCheckInAt & originalCheckOutAt on correction/review
    assert.match(rulesText, /match \/attendanceRecords\/\{recordId\}[\s\S]*?incoming\(\)\.originalCheckInAt == existing\(\)\.originalCheckInAt/);
    assert.match(rulesText, /match \/attendanceRecords\/\{recordId\}[\s\S]*?incoming\(\)\.originalCheckOutAt == existing\(\)\.originalCheckOutAt/);
    // Employees / requests / notifications / tasks / schedules scope 'employee' to own records
    assert.match(rulesText, /match \/employees\/\{employeeId\}[\s\S]*?existing\(\)\.linkedUserId == request\.auth\.uid/);
    assert.match(rulesText, /match \/staffTasks\/\{taskId\}[\s\S]*?request\.auth\.uid in existing\(\)\.assigneeUserIds/);
    assert.match(rulesText, /match \/staffNotifications\/\{notifId\}[\s\S]*?existing\(\)\.targetUserId == request\.auth\.uid/);
    // Stage 9.5 Labor estimations & CCT scale overrides strictly owner/admin only
    assert.match(rulesText, /match \/staffLaborEstimations\/\{estimationId\}[\s\S]*?allow get:[\s\S]*?hasBusinessRole\(businessId, \['owner', 'admin'\]\)/);
    assert.match(rulesText, /match \/staffLaborEstimations\/\{estimationId\}[\s\S]*?allow list:[\s\S]*?hasBusinessRole\(businessId, \['owner', 'admin'\]\)/);
    assert.match(rulesText, /match \/laborScaleOverrides\/\{overrideId\}[\s\S]*?hasBusinessRole\(businessId, \['owner', 'admin'\]\)/);
    // Phase 1 Cybersecurity hardening invariants
    assert.match(rulesText, /function isActiveMember\(businessId\)\s*\{\s*return isVerifiedUser\(\)/);
    assert.match(rulesText, /match \/users\/\{userId\}[\s\S]*?allow get:\s*if isVerifiedUser\(\) && isOwner\(userId\)/);
    assert.match(rulesText, /match \/attendanceRecords\/\{recordId\}[\s\S]*?incoming\(\)\.correctionStatus in \['none', 'pending'\]/);
    assert.match(rulesText, /match \/staffNotifications\/\{notifId\}[\s\S]*?!\('targetUserId' in incoming\(\)\)/);
    assert.match(rulesText, /data\.photoUrl\.matches\('\^https:\/\/\.\*'\)/);
    assert.match(rulesText, /data\.discount <= data\.subtotal && isNonNegNumber\(data\.total\) && data\.total <= 1000000000|data\.discount <= data\.subtotal[\s\S]*?data\.total <= data\.subtotal/);
  });

  it('prevents shadow field injection and ID poisoning across all 42 entity validators', () => {
    assert.match(rulesText, /function isValidId\(id\)\s*\{\s*return id is string && id\.size\(\) >= 1 && id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\);\s*\}/);
    const entities = [
      'isValidUserProfile',
      'isValidUserMembershipIndex',
      'isValidBusiness',
      'isValidBusinessMember',
      'isValidCategory',
      'isValidProduct',
      'isValidInventoryMovement',
      'isValidClient',
      'isValidClientPayment',
      'isValidSupplier',
      'isValidSale',
      'isValidSaleItem',
      'isValidCashSession',
      'isValidCashMovement',
      'isValidPurchase',
      'isValidPurchaseItem',
      'isValidExpense',
      'isValidOrder',
      'isValidBusinessSettings',
      'isValidPriceHistoryEntry',
      'isValidBusinessAlert',
      'isValidAuditLog',
      'isValidBusinessSubscription',
      'isValidAnalyticsPreference',
      'isValidSupplierSchedule',
      'isValidShoppingListItem',
      'isValidSupplyProfile',
      'isValidCommunication',
      'isValidEmployee',
      'isValidWorkSchedule',
      'isValidAttendanceRecord',
      'isValidStaffRequest',
      'isValidStaffTask',
      'isValidStaffTaskTemplate',
      'isValidStaffPayment',
      'isValidStaffNotification',
      'isValidStaffLaborEstimation',
      'isValidLaborScaleOverride',
      'isValidFiscalProfile',
      'isValidTaxObligation',
      'isValidMarketCompetitor',
      'isValidCompetitorPrice',
    ];
    for (const fn of entities) {
      assert.match(rulesText, new RegExp(`function ${fn}\\(data\\)`), `Missing validator: ${fn}`);
    }
    const hasOnlyCount = (rulesText.match(/data\.keys\(\)\.hasOnly\(/g) || []).length;
    assert.ok(hasOnlyCount >= 42, `Expected >= 42 hasOnly() checks, found ${hasOnlyCount}`);
  });

  it('enforces server timestamp integrity & numeric bounds', () => {
    assert.match(rulesText, /incoming\(\)\.createdAt == request\.time/);
    assert.match(rulesText, /incoming\(\)\.updatedAt == request\.time/);
    assert.match(rulesText, /isNonNegNumber\(data\.costPrice\)/);
    assert.match(rulesText, /isNonNegNumber\(data\.salePrice\)/);
    assert.match(rulesText, /isNonNegNumber\(data\.stock\)/);
  });

  it('locks append-only ledgers, atomic stock synchronization, and order dedup lock', () => {
    assert.match(rulesText, /match \/inventoryMovements\/\{movementId\}[\s\S]*?allow update: if false;[\s\S]*?allow delete: if false;/);
    assert.match(rulesText, /match \/cashMovements\/\{movementId\}[\s\S]*?allow update: if false;[\s\S]*?allow delete: if false;/);
    assert.match(rulesText, /match \/clientPayments\/\{paymentId\}[\s\S]*?allow update: if false;[\s\S]*?allow delete: if false;/);
    assert.match(rulesText, /match \/priceHistory\/\{historyId\}[\s\S]*?allow update: if false;[\s\S]*?allow delete: if false;/);
    assert.match(rulesText, /match \/auditLogs\/\{logId\}[\s\S]*?allow update: if false;[\s\S]*?allow delete: if false;/);
    // Atomic lastMovementId check on inventoryMovements + products
    assert.match(rulesText, /getAfter\(productPath\(businessId, incoming\(\)\.productId\)\)\.data\.stock == incoming\(\)\.resultingStock/);
    assert.match(rulesText, /getAfter\(productPath\(businessId, incoming\(\)\.productId\)\)\.data\.lastMovementId == movementId/);
    // Prevent duplicate sale conversion on orders
    assert.match(rulesText, /!\('linkedSaleId' in existing\(\)\) \|\| existing\(\)\.linkedSaleId == '' \|\| incoming\(\)\.linkedSaleId == existing\(\)\.linkedSaleId/);
    assert.match(rulesText, /incoming\(\)\.total == existing\(\)\.total/);
  });

  it('synchronizes maxLength constraints with firebase-blueprint.json', () => {
    assert.equal(blueprint.entities.Product.properties.name.maxLength, 120);
    assert.match(rulesText, /data\.name is string && data\.name\.size\(\) >= 1 && data\.name\.size\(\) <= 120/);
    assert.equal(blueprint.entities.Business.properties.name.maxLength, 120);
    assert.equal(blueprint.entities.Category.properties.name.maxLength, 80);
    assert.match(rulesText, /data\.name is string && data\.name\.size\(\) >= 1 && data\.name\.size\(\) <= 80/);
    // Stage 6.5 array guard & analyticsPreferences user isolation
    assert.match(rulesText, /data\.items is list[\s\S]*?data\.items\.size\(\) <= 25[\s\S]*?data\.items\[0\] is map/);
    assert.match(rulesText, /match \/analyticsPreferences\/\{prefId\}[\s\S]*?allow list: if false;/);
    assert.match(rulesText, /match \/shoppingList\/\{itemId\}[\s\S]*?linkedPurchaseId/);
    assert.match(rulesText, /isOptionalText\(data, 'commercialInfo', 400\)/);
  });
});

