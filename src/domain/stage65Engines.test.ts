import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomerActivityCsv,
  buildRevenueProfitEvolutionCsv,
  buildSalesAnalysisCsv,
  computeAdaptiveScaleMax,
  computeCommercialIntelligence,
  computeSmoothSplinePath,
  generateIsolatedTestSalesScenario,
  getPeriodDaysSpan,
} from './stage65Intelligence';
import {
  buildPurchaseDraftFromShoppingItem,
  buildPurchasesHistoryCsv,
  buildShoppingListCsv,
  buildSupplierScheduleCsv,
  computeIntelligentRestockPlan,
  computeScheduleReminders,
  computeSupplierDossier,
  getWeekDays,
  shiftWeekIso,
  validateShoppingListItemInput,
  validateSupplierScheduleInput,
  validateSupplyProfileInput,
} from './stage65Purchasing';
import type {
  Purchase,
  PurchaseItem,
  ShoppingListItem,
  Supplier,
  SupplierSchedule,
  SupplyConsumptionProfile,
} from './types';

const NOW = new Date(2026, 11, 7, 15, 0, 0);

describe('Stage 6.5 — Adaptive Scales, Splines & Commercial Intelligence Engine', () => {
  it('never clips or truncates values exceeding selected adaptive scale across 30/100/500/1250 volumes', () => {
    const scale100With150 = computeAdaptiveScaleMax([40, 88, 150, 120], '100');
    assert.equal(scale100With150.referenceFloor, 100);
    assert.equal(scale100With150.exceededReference, true);
    assert.ok(scale100With150.effectiveMax >= 150, 'Scale 100 must expand to show 150 buyers');

    const scale50With30 = computeAdaptiveScaleMax([10, 22, 30], '50');
    assert.equal(scale50With30.exceededReference, false);
    assert.equal(scale50With30.effectiveMax, 50);

    const scale500With500 = computeAdaptiveScaleMax([120, 310, 500], '500');
    assert.equal(scale500With500.exceededReference, false);
    assert.equal(scale500With500.effectiveMax, 500);

    const scaleAuto1250 = computeAdaptiveScaleMax([600, 950, 1250], 'auto');
    assert.equal(scaleAuto1250.referenceFloor, null);
    assert.ok(scaleAuto1250.effectiveMax >= 1250);

    const scale1000With1250 = computeAdaptiveScaleMax([700, 1250], '1000');
    assert.equal(scale1000With1250.exceededReference, true);
    assert.ok(scale1000With1250.effectiveMax >= 1250);
  });

  it('generates smooth organic spline SVG path preserving fluctuations without NaN', () => {
    const d = computeSmoothSplinePath(
      [
        { x: 0, y: 120 },
        { x: 60, y: 40 },
        { x: 120, y: 140 },
        { x: 180, y: 30 },
      ],
      10,
      180
    );
    assert.ok(d.startsWith('M 0.00 120.00'));
    assert.ok(d.includes(' C '));
    assert.ok(!d.includes('NaN'));
  });

  it('computes intelligence across all 6 periods and handles isolated synthetic volumes (30, 100, 500, 1250)', () => {
    for (const target of [30, 100, 500, 1250] as const) {
      const sim = generateIsolatedTestSalesScenario({
        dailyBuyersTarget: target,
        days: 14,
        now: NOW,
      });
      const report = computeCommercialIntelligence({
        sales: sim.sales,
        salesWithItems: sim.salesWithItems,
        products: sim.products,
        clients: sim.clients,
        period: 'weekly',
        modality: 'line',
        metric: 'buyers',
        now: NOW,
      });

      assert.equal(report.points.length, 7);
      const peakBuyers = Math.max(...report.points.map((p) => p.buyersCount));
      const scaleCheck = computeAdaptiveScaleMax(
        report.points.map((p) => p.buyersCount),
        target >= 100 ? '100' : '50'
      );
      assert.ok(scaleCheck.effectiveMax >= peakBuyers);
    }

    assert.equal(getPeriodDaysSpan('daily'), 1);
    assert.equal(getPeriodDaysSpan('weekly'), 7);
    assert.equal(getPeriodDaysSpan('monthly'), 30);
    assert.equal(getPeriodDaysSpan('bimonthly'), 60);
    assert.equal(getPeriodDaysSpan('quarterly'), 90);
    assert.equal(getPeriodDaysSpan('semiannual'), 180);

    const emptySim = generateIsolatedTestSalesScenario({ dailyBuyersTarget: 30, days: 2, now: NOW });
    const barMonthly = computeCommercialIntelligence({
      sales: emptySim.sales,
      products: emptySim.products,
      clients: emptySim.clients,
      period: 'monthly',
      modality: 'bar',
      metric: 'revenue',
      now: NOW,
    });
    assert.ok(barMonthly.points.length >= 4 && barMonthly.points.length <= 5);
    assert.equal(barMonthly.hasSufficientComparison, false);
    assert.ok(barMonthly.insufficientComparisonNote);
  });

  it('emits evidence-backed recommendations and builds valid UTF-8 BOM CSV exports', () => {
    const sim = generateIsolatedTestSalesScenario({ dailyBuyersTarget: 30, days: 14, now: NOW });
    const report = computeCommercialIntelligence({
      sales: sim.sales,
      salesWithItems: sim.salesWithItems,
      products: sim.products,
      clients: sim.clients,
      period: 'weekly',
      modality: 'bar',
      metric: 'revenue',
      now: NOW,
    });

    assert.ok(report.recommendations.length >= 1);
    for (const rec of report.recommendations) {
      assert.ok(rec.evidenceText.length > 10);
    }
    assert.ok(report.posLimitationNote.includes('POS'));

    const salesCsv = buildSalesAnalysisCsv(report);
    const actCsv = buildCustomerActivityCsv(report);
    const revCsv = buildRevenueProfitEvolutionCsv(report);
    for (const csv of [salesCsv, actCsv, revCsv]) {
      assert.ok(csv.startsWith('\uFEFF'));
      assert.ok(csv.includes(';'));
    }
  });
});

describe('Stage 6.5 — Weekly Supplier Calendar, Dossiers, Shopping List & Restock Intelligence', () => {
  const sampleSuppliers: Supplier[] = [
    {
      id: 'sup-1',
      name: 'Distribuidora Central',
      phone: '+54 11 4000-1111',
      deliveryDays: 'Lunes y Jueves',
      leadTimeDays: 3,
      active: true,
      createdBy: 'u1',
    },
  ];

  const samplePurchases: Purchase[] = [
    {
      id: 'pur-1',
      supplierId: 'sup-1',
      supplierName: 'Distribuidora Central',
      total: 32000,
      status: 'received',
      paymentStatus: 'paid',
      createdBy: 'u1',
      createdAt: new Date(2026, 10, 20, 10, 0, 0),
    },
    {
      id: 'pur-2',
      supplierId: 'sup-1',
      supplierName: 'Distribuidora Central',
      total: 40000,
      status: 'registered',
      paymentStatus: 'pending',
      createdBy: 'u1',
      createdAt: new Date(2026, 11, 4, 10, 0, 0),
    },
  ];

  const purchaseItemsMap = new Map<string, PurchaseItem[]>([
    [
      'pur-1',
      [{ productId: 'prod-1', productName: 'Café 500g', quantity: 10, unitCost: 3200, lineTotal: 32000 }],
    ],
    [
      'pur-2',
      [{ productId: 'prod-1', productName: 'Café 500g', quantity: 10, unitCost: 3400, lineTotal: 34000 }],
    ],
  ]);

  const sampleSchedules: SupplierSchedule[] = [
    {
      id: 'sch-1',
      supplierId: 'sup-1',
      supplierName: 'Distribuidora Central',
      items: [{ name: 'Café 500g', productId: 'prod-1', quantity: 8, unit: 'u', estimatedUnitCost: 3300 }],
      orderDate: '2026-12-01',
      expectedDeliveryDate: '2026-12-04',
      receivedDate: '2026-12-04',
      status: 'received',
      createdBy: 'u1',
    },
    {
      id: 'sch-2',
      supplierId: 'sup-1',
      supplierName: 'Distribuidora Central',
      items: [{ name: 'Leche 1L', productId: 'prod-2', quantity: 12, unit: 'u', estimatedUnitCost: 1100 }],
      orderDate: '2026-12-07',
      expectedDeliveryDate: '2026-12-09',
      status: 'in_transit',
      reminderText: 'Confirmar remito al recibir',
      createdBy: 'u1',
    },
  ];

  it('builds Lunes-Domingo calendar weeks, validates schedules, and computes reminders', () => {
    const week = getWeekDays('2026-12-07', NOW);
    assert.equal(week.length, 7);
    assert.equal(week[0].dayName, 'Lunes');
    assert.equal(week[0].dateIso, '2026-12-07');
    assert.equal(week[6].dayName, 'Domingo');
    assert.equal(shiftWeekIso('2026-12-07', 1), '2026-12-14');

    const valid = validateSupplierScheduleInput({
      supplierId: 'sup-1',
      supplierName: 'Distribuidora Central',
      items: [{ name: 'Leche 1L', productId: 'prod-2', quantity: '12', unit: 'u', estimatedUnitCost: '1100' }],
      orderDate: '2026-12-07',
      expectedDeliveryDate: '2026-12-09',
      status: 'ordered',
    });
    assert.equal(valid.ok, true);

    const reminders = computeScheduleReminders(sampleSchedules, '2026-12-09');
    assert.equal(reminders.dueDeliveriesToday.length, 1);
  });

  it('computes honest supplier dossier metrics only with sufficient historical records', () => {
    const dossier = computeSupplierDossier({
      supplier: sampleSuppliers[0],
      purchases: samplePurchases,
      purchaseItemsByPurchaseId: purchaseItemsMap,
      schedules: sampleSchedules,
    });
    assert.equal(dossier.purchasesCount, 2);
    assert.equal(dossier.totalPurchasedAmount, 72000);
    assert.equal(dossier.avgPurchaseFrequencyDays, 14);
    assert.equal(dossier.avgRealDeliveryDays, 3);
    assert.equal(dossier.upcomingSchedules.length, 1);
    assert.ok(dossier.suppliedItems.some((i) => i.name === 'Café 500g'));
  });

  it('keeps smart shopping list independent and prevents duplicate real purchase conversion', () => {
    const parsed = validateShoppingListItemInput({
      name: 'Harina 000 25kg',
      category: 'Panadería',
      acquisitionType: 'production',
      quantity: '4',
      unit: 'pack',
      supplierId: 'sup-1',
      supplierName: 'Distribuidora Central',
      estimatedCost: '52000',
      plannedDate: '2026-12-10',
    });
    assert.equal(parsed.ok, true);

    const item: ShoppingListItem = {
      id: 'sl-1',
      name: 'Harina 000 25kg',
      category: 'Panadería',
      acquisitionType: 'production',
      quantity: 4,
      unit: 'pack',
      supplierId: 'sup-1',
      supplierName: 'Distribuidora Central',
      estimatedCost: 52000,
      status: 'pending',
      createdBy: 'u1',
    };
    const draftRes = buildPurchaseDraftFromShoppingItem(item, {
      status: 'received',
      paymentStatus: 'paid',
      finalTotal: 54000,
    });
    assert.equal(draftRes.ok, true);
    if (draftRes.ok) {
      assert.equal(draftRes.value.total, 54000);
      assert.equal(draftRes.value.items.length, 0); // production input without catalog productId
    }

    const dup = buildPurchaseDraftFromShoppingItem(
      { ...item, status: 'purchased', linkedPurchaseId: 'pur-99' },
      { status: 'received', paymentStatus: 'paid' }
    );
    assert.equal(dup.ok, false);
  });

  it('computes intelligent restock plan combining pending orders, in-transit schedules & missing data honesty', () => {
    const profRes = validateSupplyProfileInput({
      itemName: 'Azúcar impalpable',
      acquisitionType: 'production',
      unit: 'kg',
      dailyConsumption: '2.5',
      preferredSupplierId: 'sup-1',
      preferredSupplierName: 'Distribuidora Central',
      leadTimeDays: '3',
    });
    assert.equal(profRes.ok, true);

    const profiles: SupplyConsumptionProfile[] = [
      {
        id: 'prof-1',
        itemName: 'Leche 1L',
        productId: 'prod-2',
        acquisitionType: 'resale',
        unit: 'u',
        dailyConsumption: 10,
        preferredSupplierId: 'sup-1',
        preferredSupplierName: 'Distribuidora Central',
        leadTimeDays: 3,
        updatedBy: 'u1',
      },
      {
        id: 'prof-2',
        itemName: 'Azúcar impalpable',
        acquisitionType: 'production',
        unit: 'kg',
        dailyConsumption: 2.5,
        preferredSupplierId: 'sup-1',
        preferredSupplierName: 'Distribuidora Central',
        leadTimeDays: 3,
        updatedBy: 'u1',
      },
    ];

    const plan = computeIntelligentRestockPlan({
      products: [
        {
          id: 'prod-1',
          name: 'Café 500g',
          unit: 'u',
          costPrice: 3200,
          salePrice: 5400,
          stock: 4,
          minStock: 10,
          active: true,
          createdBy: 'u1',
        },
        {
          id: 'prod-2',
          name: 'Leche 1L',
          unit: 'u',
          costPrice: 1100,
          salePrice: 1750,
          stock: 5,
          minStock: 12,
          active: true,
          createdBy: 'u1',
        },
      ],
      suppliers: sampleSuppliers,
      sales: [],
      purchases: samplePurchases,
      purchaseItemsByPurchaseId: purchaseItemsMap,
      schedules: sampleSchedules,
      supplyProfiles: profiles,
      shoppingList: [],
      lowStockThreshold: 5,
    });

    const cafe = plan.items.find((i) => i.productId === 'prod-1');
    const leche = plan.items.find((i) => i.productId === 'prod-2');
    const azucar = plan.items.find((i) => i.itemName === 'Azúcar impalpable');
    assert.ok(cafe);
    assert.equal(cafe.pendingPurchaseQty, 10);
    assert.equal(cafe.consumptionSource, 'missing');
    assert.ok(leche);
    assert.equal(leche.inTransitScheduleQty, 12);
    assert.equal(leche.willStockOutBeforeDelivery, true); // 5 + 12 - (10 * 3) = -13 <= 0
    assert.ok(azucar);
    assert.equal(azucar.acquisitionType, 'production');

    // CSV exports check
    assert.ok(buildShoppingListCsv([]).startsWith('\uFEFF'));
    assert.ok(buildSupplierScheduleCsv(sampleSchedules).includes('Distribuidora Central'));
    assert.ok(buildPurchasesHistoryCsv(samplePurchases).includes('Distribuidora Central'));
  });
});
