import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBusinessHealthReport } from './businessHealth';
import { answerBusinessCopilotQuestion, detectCopilotIntent } from './stage6Copilot';
import type {
  BusinessFiscalProfile,
  CashSession,
  Client,
  CompetitorPriceEntry,
  Employee,
  Expense,
  MarketCompetitor,
  Product,
  Purchase,
  Sale,
  StaffPayment,
  TaxObligationRecord,
} from './types';

const now = new Date('2026-12-08T14:00:00Z');
const business = {
  id: 'biz-health-1',
  name: 'Almacén Central',
  currency: 'ARS' as const,
  lowStockThreshold: 5,
};

const sampleProducts: Product[] = [
  {
    id: 'p1',
    name: 'Yerba Mate 1kg',
    unit: 'u',
    costPrice: 2800,
    salePrice: 4200,
    stock: 20,
    minStock: 5,
    active: true,
    createdBy: 'u1',
  },
  {
    id: 'p2',
    name: 'Aceite Girasol 1.5L',
    unit: 'u',
    costPrice: 3100,
    salePrice: 3000, // negative margin
    stock: 0, // out of stock
    minStock: 4,
    active: true,
    createdBy: 'u1',
  },
];

const sampleSales: Sale[] = [
  {
    id: 's1',
    saleNumber: 'V-1',
    paymentMethod: 'cash',
    subtotal: 25000,
    discount: 0,
    total: 25000,
    status: 'completed',
    createdBy: 'u1',
    createdAt: new Date('2026-12-07T11:00:00Z'),
  },
  {
    id: 's2',
    saleNumber: 'V-2',
    paymentMethod: 'transfer',
    subtotal: 18000,
    discount: 0,
    total: 18000,
    status: 'completed',
    createdBy: 'u1',
    createdAt: new Date('2026-11-28T11:00:00Z'),
  },
];

const sampleExpenses: Expense[] = [
  {
    id: 'e1',
    description: 'Alquiler local',
    category: 'Alquiler',
    amount: 350000,
    expenseDate: '2026-12-01',
    dueDate: '2026-12-05',
    status: 'pending',
    createdBy: 'u1',
  },
];

const samplePurchases: Purchase[] = [];

const sampleClients: Client[] = [
  {
    id: 'c1',
    name: 'Carlos Gómez',
    balance: 14500,
    active: true,
    createdBy: 'u1',
  },
];

const sampleCashSessions: CashSession[] = [
  {
    id: 'cs1',
    openedBy: 'u1',
    openingAmount: 50000,
    expectedAmount: 75000,
    status: 'open',
  },
];

const sampleFiscalProfile: BusinessFiscalProfile = {
  id: 'default',
  taxRegime: 'monotributo',
  monotributoCategory: 'D',
  jurisdiction: 'buenos_aires_arba',
  iibbCondition: 'simplificado',
  hasEmployees: true,
  monthlyRecurringFixedEstimate: 350000,
  updatedBy: 'u1',
};

const sampleTaxObligations: TaxObligationRecord[] = [
  {
    id: 'tax-1',
    title: 'Cuota Monotributo ARCA',
    category: 'monotributo',
    periodLabel: '12/2026',
    dueDate: '2026-12-20',
    estimatedAmount: 65000,
    status: 'pending',
    updatedBy: 'u1',
  },
];

const sampleEmployees: Employee[] = [
  {
    id: 'emp1',
    fullName: 'Lucía Pérez',
    jobRole: 'Cajera',
    hireDate: '2024-03-01',
    workdayType: 'full_time',
    status: 'active',
    createdBy: 'u1',
  },
];

const sampleStaffPayments: StaffPayment[] = [
  {
    id: 'sp1',
    employeeId: 'emp1',
    employeeName: 'Lucía Pérez',
    conceptType: 'salary',
    description: 'Sueldo secreto diciembre',
    amount: 950000,
    paymentDate: '2026-12-12',
    status: 'pending',
    paymentMethod: 'transfer',
    createdBy: 'u1',
  },
];

const sampleCompetitors: MarketCompetitor[] = [
  {
    id: 'comp1',
    name: 'Súper Vecino',
    active: true,
    createdBy: 'u1',
  },
];

const sampleCompetitorPrices: CompetitorPriceEntry[] = [
  {
    id: 'cp1',
    competitorId: 'comp1',
    competitorName: 'Súper Vecino',
    productId: 'p1',
    productName: 'Yerba Mate 1kg',
    competitorPrice: 3600,
    ownPriceSnapshot: 4200,
    observedDate: '2026-12-06',
    sourceType: 'manual',
    createdBy: 'u1',
  },
];

test('empty business reports sin_datos cleanly without fake scores', () => {
  const report = computeBusinessHealthReport({
    business,
    products: [],
    sales: [],
    expenses: [],
    purchases: [],
    clients: [],
    cashSessions: [],
    now,
  });

  assert.equal(report.globalScore, null);
  assert.equal(report.globalLevel, 'sin_datos');
  assert.equal(report.loadedDimensionsCount, 0);
  assert.ok(report.dimensions.every((d) => d.status === 'sin_datos' && d.score === null));
});

test('full business health report evaluates 6 dimensions, offline queue, and all 6 diagnostic lists', () => {
  const report = computeBusinessHealthReport({
    business,
    products: sampleProducts,
    sales: sampleSales,
    expenses: sampleExpenses,
    purchases: samplePurchases,
    clients: sampleClients,
    cashSessions: sampleCashSessions,
    taxObligations: sampleTaxObligations,
    fiscalProfile: sampleFiscalProfile,
    employees: sampleEmployees,
    staffPayments: sampleStaffPayments,
    competitors: sampleCompetitors,
    competitorPrices: sampleCompetitorPrices,
    canViewPayroll: true,
    pendingOfflineCount: 2,
    now,
  });

  assert.equal(report.loadedDimensionsCount, 6);
  assert.ok(report.globalScore !== null && report.globalScore >= 0 && report.globalScore <= 100);
  assert.ok(report.aspectosPositivos.length >= 1);
  assert.ok(report.problemasDetectados.some((x) => x.includes('stock agotado')));
  assert.ok(report.problemasDetectados.some((x) => x.includes('precio de venta igual o menor al costo')));
  assert.ok(report.problemasDetectados.some((x) => x.includes('modo contingencia')));
  assert.ok(report.riesgos.length >= 1);
  assert.ok(report.oportunidades.length >= 1);
  assert.equal(report.comparacionEvolutiva.length, 4);
  assert.ok(report.recomendacionesAccionables.length >= 1);
});

test('canViewPayroll=false excludes private staff payroll amounts from health report', () => {
  const managerReport = computeBusinessHealthReport({
    business,
    products: sampleProducts,
    sales: sampleSales,
    expenses: sampleExpenses,
    purchases: samplePurchases,
    clients: sampleClients,
    cashSessions: sampleCashSessions,
    staffPayments: sampleStaffPayments,
    canViewPayroll: false,
    now,
  });

  const ownerReport = computeBusinessHealthReport({
    business,
    products: sampleProducts,
    sales: sampleSales,
    expenses: sampleExpenses,
    purchases: samplePurchases,
    clients: sampleClients,
    cashSessions: sampleCashSessions,
    staffPayments: sampleStaffPayments,
    canViewPayroll: true,
    now,
  });

  const managerFin = managerReport.dimensions.find((d) => d.id === 'financiera');
  const ownerFin = ownerReport.dimensions.find((d) => d.id === 'financiera');
  assert.ok(managerFin && ownerFin);
  assert.notEqual(managerFin.facts[0], ownerFin.facts[0]);
});

test('Luxy Copilot resolves Phase 4-6 intents accurately and enforces RBAC', () => {
  assert.equal(detectCopilotIntent('¿Cómo viene la salud general de mi negocio?'), 'business_health_overview');
  assert.equal(detectCopilotIntent('¿Cómo viene mi flujo de caja proyectado a 15 días?'), 'cashflow_projection');
  assert.equal(detectCopilotIntent('¿Cuál es mi punto de equilibrio mensual?'), 'break_even_analysis');
  assert.equal(detectCopilotIntent('¿Qué vencimientos impositivos o Monotributo/IIBB tengo?'), 'tax_obligations_argentina');
  assert.equal(detectCopilotIntent('¿Qué productos tienen mayor riesgo de quedarse sin stock?'), 'demand_predictions');
  assert.equal(detectCopilotIntent('¿Cómo están mis precios frente a la competencia?'), 'market_price_comparison');

  const ownerHealth = answerBusinessCopilotQuestion('¿Cómo viene la salud general de mi negocio?', {
    business,
    products: sampleProducts,
    sales: sampleSales,
    expenses: sampleExpenses,
    purchases: samplePurchases,
    clients: sampleClients,
    orders: [],
    cashSessions: sampleCashSessions,
    taxObligations: sampleTaxObligations,
    fiscalProfile: sampleFiscalProfile,
    marketCompetitors: sampleCompetitors,
    competitorPrices: sampleCompetitorPrices,
    actorRole: 'owner',
    now,
  });
  assert.equal(ownerHealth.intent, 'business_health_overview');
  assert.equal(ownerHealth.suggestedAction?.tab, 'health');

  const cashierCashflow = answerBusinessCopilotQuestion(
    '¿Cómo viene mi flujo de caja proyectado a 15 días?',
    {
      business,
      products: sampleProducts,
      sales: sampleSales,
      expenses: sampleExpenses,
      purchases: samplePurchases,
      clients: sampleClients,
      orders: [],
      cashSessions: sampleCashSessions,
      actorRole: 'cashier',
      now,
    }
  );
  assert.ok(cashierCashflow.headline.includes('reservado'));

  const employeeHealth = answerBusinessCopilotQuestion(
    '¿Cómo viene la salud general de mi negocio?',
    {
      business,
      products: [],
      sales: [],
      expenses: [],
      purchases: [],
      clients: [],
      orders: [],
      cashSessions: [],
      actorRole: 'employee',
      now,
    }
  );
  assert.ok(employeeHealth.headline.includes('Empleado'));
});
