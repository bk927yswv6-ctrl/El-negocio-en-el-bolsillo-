import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARGENTINA_TAX_REGIME_GUIDES,
  computeBreakEvenAnalysis,
  computeCashflowProjection,
  generateArgentineTaxObligationsSchedule,
  TAX_DISCLAIMER_NOTICE,
} from './financialIntelligence';
import type {
  BusinessFiscalProfile,
  CashSession,
  Client,
  Expense,
  Product,
  Purchase,
  Sale,
  StaffPayment,
  SupplierSchedule,
  TaxObligationRecord,
} from './types';

const NOW = new Date('2026-12-08T12:00:00');

function makeSale(id: string, daysAgo: number, total: number): Sale {
  const dt = new Date(NOW.getTime() - daysAgo * 86400000);
  return {
    id,
    saleNumber: `V-${id}`,
    paymentMethod: 'cash',
    subtotal: total,
    discount: 0,
    total,
    status: 'completed',
    createdBy: 'u1',
    createdAt: dt,
    updatedAt: dt,
  };
}

test('Phase 4.1: proyección de flujo de caja 7/15/30d distingue efectivo real, compromisos, nómina RBAC y riesgo de déficit', () => {
  const openSession: CashSession = {
    id: 'cs1',
    openingAmount: 50000,
    expectedAmount: 80000,
    status: 'open',
    openedBy: 'u1',
    openedAt: NOW,
  };

  // 10 días con $20.000 por día
  const sales: Sale[] = Array.from({ length: 10 }, (_, idx) => makeSale(`s${idx}`, idx, 20000));

  const purchases: Purchase[] = [
    {
      id: 'pur1',
      supplierName: 'Distribuidora Sur',
      total: 150000,
      paidAmount: 50000,
      status: 'received',
      paymentStatus: 'pending',
      dueDate: '2026-12-10',
      createdBy: 'u1',
    },
  ];

  const expenses: Expense[] = [
    {
      id: 'exp1',
      description: 'Alquiler local',
      category: 'Alquiler',
      amount: 120000,
      expenseDate: '2026-12-05',
      dueDate: '2026-12-11',
      status: 'pending',
      createdBy: 'u1',
    },
  ];

  const schedules: SupplierSchedule[] = [
    {
      id: 'sch1',
      supplierName: 'Molino Centro',
      orderDate: '2026-12-09',
      expectedDeliveryDate: '2026-12-12',
      status: 'ordered',
      items: [{ name: 'Harina 25kg', quantity: 2, unit: 'pack', estimatedUnitCost: 15000 }],
      createdBy: 'u1',
    },
  ];

  const clients: Client[] = [
    {
      id: 'c1',
      name: 'Kiosco El Paso',
      balance: 40000,
      active: true,
      createdBy: 'u1',
    },
  ];

  const taxes: TaxObligationRecord[] = [
    {
      id: 'tax1',
      title: 'Cuota Monotributo',
      category: 'monotributo',
      periodLabel: '2026-12',
      dueDate: '2026-12-20',
      estimatedAmount: 35000,
      status: 'pending',
      updatedBy: 'u1',
    },
  ];

  const staffPayments: StaffPayment[] = [
    {
      id: 'sp1',
      employeeId: 'e1',
      employeeName: 'Valeria',
      conceptType: 'salary',
      description: 'Sueldo',
      amount: 200000,
      paymentDate: '2026-12-10',
      status: 'pending',
      paymentMethod: 'transfer',
      createdBy: 'u1',
    },
  ];

  const ownerCashflow = computeCashflowProjection({
    horizonDays: 15,
    sales,
    cashSessions: [openSession],
    purchases,
    expenses,
    supplierSchedules: schedules,
    clients,
    taxObligations: taxes,
    staffPayments,
    canViewPayroll: true,
    now: NOW,
  });

  assert.equal(ownerCashflow.cashSource, 'session_open');
  assert.equal(ownerCashflow.openingLiquidCash, 80000);
  assert.equal(ownerCashflow.pendingPurchasesDue, 100000);
  assert.equal(ownerCashflow.scheduledSupplierOrdersTotal, 30000);
  assert.equal(ownerCashflow.pendingExpensesDue, 120000);
  assert.equal(ownerCashflow.pendingTaxObligationsDue, 35000);
  assert.equal(ownerCashflow.pendingStaffPayrollDue, 200000);
  assert.equal(ownerCashflow.payrollHiddenByRole, false);
  assert.equal(ownerCashflow.timeline.length, 15);
  assert.equal(ownerCashflow.stressRiskLevel, 'deficit_risk');
  assert.ok(ownerCashflow.minimumProjectedBalance < 0);

  // Para cajero/manager sin acceso salarial, la nómina privada no se expone ni se suma
  const cashierCashflow = computeCashflowProjection({
    horizonDays: 15,
    sales,
    cashSessions: [openSession],
    purchases,
    expenses,
    supplierSchedules: schedules,
    clients,
    taxObligations: taxes,
    staffPayments,
    canViewPayroll: false,
    now: NOW,
  });

  assert.equal(cashierCashflow.payrollHiddenByRole, true);
  assert.equal(cashierCashflow.pendingStaffPayrollDue, 0);
  assert.ok(
    cashierCashflow.missingDataWarnings.some((w) => w.includes('permisos de rol'))
  );
});

test('Phase 4.1: emite advertencias explícitas cuando no hay caja abierta ni historial suficiente de ventas', () => {
  const emptyCashflow = computeCashflowProjection({
    horizonDays: 7,
    sales: [],
    cashSessions: [],
    purchases: [],
    expenses: [],
    supplierSchedules: [],
    clients: [],
    canViewPayroll: true,
    now: NOW,
  });

  assert.equal(emptyCashflow.openingLiquidCash, 0);
  assert.equal(emptyCashflow.projectedSalesInflows, 0);
  assert.ok(emptyCashflow.missingDataWarnings.length >= 3);
});

test('Phase 4.2: cálculo de punto de equilibrio y simulador What-If responde correctamente a variaciones de precio y costo fijo', () => {
  const products: Product[] = [
    {
      id: 'p1',
      name: 'Café 500g',
      unit: 'u',
      costPrice: 3000,
      salePrice: 6000,
      stock: 20,
      minStock: 5,
      active: true,
      createdBy: 'u1',
    },
    {
      id: 'p2',
      name: 'Leche',
      unit: 'u',
      costPrice: 900,
      salePrice: 1500,
      stock: 40,
      minStock: 10,
      active: true,
      createdBy: 'u1',
    },
  ];
  const expenses: Expense[] = [
    {
      id: 'e1',
      description: 'Alquiler y luz',
      category: 'Fijos',
      amount: 300000,
      expenseDate: '2026-12-02',
      status: 'paid',
      createdBy: 'u1',
    },
  ];
  const sales: Sale[] = [makeSale('1', 1, 150000), makeSale('2', 2, 150000)];

  const base = computeBreakEvenAnalysis({
    products,
    sales,
    expenses,
    canViewPayroll: true,
    openDaysPerMonth: 25,
    whatIfPriceDeltaPct: 10,
    whatIfFixedCostDeltaPct: -10,
    whatIfUnitCostDeltaPct: 0,
    now: NOW,
  });

  // Suma costos = 3900 / suma precios = 7500 -> costo variable = 52% -> margen contribución = 48%
  assert.equal(base.estimatedVariableCostPct, 52);
  assert.equal(base.contributionMarginPct, 48);
  assert.equal(base.monthlyBreakEvenRevenue, 625000); // 300000 / 0.48
  assert.equal(base.dailyBreakEvenRevenue, 25000); // 625000 / 25
  assert.equal(base.currentMonthRevenue, 300000);
  // Al subir precio +10% y bajar costo fijo -10%, el punto de equilibrio simulado baja notablemente
  assert.ok(base.simulated.monthlyBreakEvenRevenue < base.monthlyBreakEvenRevenue);
});

test('Phase 4.3: calendario tributario argentino genera vencimientos por régimen y evita duplicar existentes', () => {
  assert.match(TAX_DISCLAIMER_NOTICE, /no constituye asesoramiento impositivo/i);
  assert.ok(ARGENTINA_TAX_REGIME_GUIDES.length >= 4);

  const profile: Pick<
    BusinessFiscalProfile,
    'taxRegime' | 'monotributoCategory' | 'jurisdiction' | 'iibbCondition' | 'hasEmployees' | 'cuitLastDigit'
  > = {
    taxRegime: 'responsable_inscripto',
    jurisdiction: 'caba_agip',
    iibbCondition: 'local',
    hasEmployees: true,
    cuitLastDigit: 8,
  };

  const drafts = generateArgentineTaxObligationsSchedule({
    profile,
    baseDate: NOW,
    monthsAhead: 2,
  });

  // Por cada mes en RI + local + empleador: IVA, Autónomos, IIBB, F.931 = 4 por mes -> 8 total
  assert.equal(drafts.length, 8);
  assert.ok(drafts.some((d) => d.category === 'iva' && d.dueDate.startsWith('2026-12-20')));
  assert.ok(drafts.some((d) => d.category === 'cargas_sociales_f931'));

  // No debe duplicar uno ya persistido
  const existing: TaxObligationRecord[] = [
    {
      ...drafts[0],
      updatedBy: 'u1',
    },
  ];
  const deduped = generateArgentineTaxObligationsSchedule({
    profile,
    baseDate: NOW,
    monthsAhead: 2,
    existingObligations: existing,
  });
  assert.equal(deduped.length, 7);
});
