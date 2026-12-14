import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildClientsCsv,
  buildSalesCsv,
  computeFinancialReport,
  sanitizeCsvCell,
  validateAuthorizeMemberInput,
} from './stage3Analytics.ts';
import type { Client, Expense, Product, Purchase, Sale } from './types.ts';

describe('Stage 3 Financial Reports & Tax Estimation', () => {
  const now = new Date(2026, 11, 6, 15, 0, 0);
  const yesterday = new Date(2026, 11, 5, 11, 0, 0);
  const oldDate = new Date(2026, 9, 1, 10, 0, 0);

  const sales: Sale[] = [
    {
      id: 's1',
      saleNumber: 'V-1',
      paymentMethod: 'cash',
      subtotal: 12100,
      discount: 0,
      total: 12100,
      status: 'completed',
      createdBy: 'u1',
      createdAt: now,
    },
    {
      id: 's2',
      saleNumber: 'V-2',
      paymentMethod: 'transfer',
      subtotal: 15000,
      discount: 2900,
      total: 12100,
      status: 'completed',
      createdBy: 'u1',
      createdAt: yesterday,
    },
    {
      id: 's3',
      saleNumber: 'V-3',
      paymentMethod: 'cash',
      subtotal: 5000,
      discount: 0,
      total: 5000,
      status: 'voided',
      createdBy: 'u1',
      createdAt: now,
    },
    {
      id: 's4',
      saleNumber: 'V-OLD',
      paymentMethod: 'card',
      subtotal: 30000,
      discount: 0,
      total: 30000,
      status: 'completed',
      createdBy: 'u1',
      createdAt: oldDate,
    },
  ];

  const expenses: Expense[] = [
    {
      id: 'e1',
      description: 'Luz',
      category: 'Servicios',
      amount: 4000,
      expenseDate: '2026-12-06',
      status: 'paid',
      createdBy: 'u1',
      createdAt: now,
    },
    {
      id: 'e2',
      description: 'Alquiler',
      category: 'Alquiler',
      amount: 2000,
      expenseDate: '2026-12-05',
      status: 'pending',
      createdBy: 'u1',
      createdAt: yesterday,
    },
    {
      id: 'e3',
      description: 'Anulado',
      category: 'Varios',
      amount: 9999,
      expenseDate: '2026-12-06',
      status: 'voided',
      createdBy: 'u1',
      createdAt: now,
    },
  ];

  const purchases: Purchase[] = [
    {
      id: 'p1',
      total: 12100,
      status: 'received',
      createdBy: 'u1',
      createdAt: now,
    },
    {
      id: 'p2',
      total: 5000,
      status: 'registered',
      createdBy: 'u1',
      createdAt: yesterday,
    },
  ];

  const clients: Client[] = [
    { id: 'c1', name: 'Ana', balance: 4500, active: true, createdBy: 'u1' },
    { id: 'c2', name: 'Luis', balance: 0, active: true, createdBy: 'u1' },
  ];

  const products: Product[] = [];

  it('computes 7d operational cashflow, payment shares, and excludes voided documents', () => {
    const report = computeFinancialReport({
      sales,
      expenses,
      purchases,
      clients,
      products,
      pricesIncludeTax: true,
      vatRatePct: 21,
      period: '7d',
      now,
    });

    assert.equal(report.salesCount, 2);
    assert.equal(report.voidedSalesCount, 1);
    assert.equal(report.grossSales, 27100);
    assert.equal(report.totalDiscounts, 2900);
    assert.equal(report.netSales, 24200);
    assert.equal(report.averageTicket, 12100);
    assert.equal(report.paidExpenses, 4000);
    assert.equal(report.pendingExpenses, 2000);
    assert.equal(report.receivedPurchases, 12100);
    assert.equal(report.registeredPurchases, 5000);
    // 24200 - 4000 - 12100 = 8100
    assert.equal(report.netOperationalCashflow, 8100);
    assert.equal(report.accountsReceivableTotal, 4500);
    assert.equal(report.debtorsCount, 1);
    assert.equal(report.dailyTrend.length, 7);
    assert.equal(report.dailyTrend[6].salesTotal, 12100);
    assert.equal(report.dailyTrend[5].salesTotal, 12100);

    // VAT with pricesIncludeTax=true on 24200 (20000 net + 4200 VAT) minus 12100 (10000 net + 2100 VAT)
    assert.equal(report.taxEstimation.netTaxableSales, 20000);
    assert.equal(report.taxEstimation.estimatedVatDebit, 4200);
    assert.equal(report.taxEstimation.estimatedVatCredit, 2100);
    assert.equal(report.taxEstimation.estimatedVatBalance, 2100);
  });

  it('calculates VAT correctly when prices exclude tax or VAT rate is 0%', () => {
    const plusVat = computeFinancialReport({
      sales: [sales[0]],
      expenses: [],
      purchases: [],
      clients: [],
      products: [],
      pricesIncludeTax: false,
      vatRatePct: 21,
      period: 'today',
      now,
    });
    assert.equal(plusVat.taxEstimation.netTaxableSales, 12100);
    assert.equal(plusVat.taxEstimation.estimatedVatDebit, 2541);

    const exempt = computeFinancialReport({
      sales: [sales[0]],
      expenses: [],
      purchases: [],
      clients: [],
      products: [],
      pricesIncludeTax: true,
      vatRatePct: 0,
      period: 'today',
      now,
    });
    assert.equal(exempt.taxEstimation.estimatedVatDebit, 0);
    assert.equal(exempt.taxEstimation.estimatedVatBalance, 0);
  });
});

describe('Stage 3 CSV Security & Team RBAC Validation', () => {
  it('neutralizes CSV formula injection and generates valid BOM CSV', () => {
    assert.equal(sanitizeCsvCell('=CMD|calc'), '"\'=CMD|calc"');
    assert.equal(sanitizeCsvCell('+123'), '"\'+123"');
    assert.equal(sanitizeCsvCell('Hola "Comercio"'), '"Hola ""Comercio"""');

    const csv = buildSalesCsv([
      {
        id: 's1',
        saleNumber: 'V-100',
        paymentMethod: 'cash',
        subtotal: 500,
        discount: 0,
        total: 500,
        status: 'completed',
        notes: '=HYPERLINK("bad")',
        createdBy: 'u1',
      },
    ]);
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes('"\'=HYPERLINK(""bad"")"'));

    const clientsCsv = buildClientsCsv([
      { id: 'c1', name: 'Carlos', balance: 1200, active: true, createdBy: 'u1' },
    ]);
    assert.ok(clientsCsv.includes('"Carlos"'));
  });

  it('validates team member authorization and blocks owner role assignment', () => {
    const badUid = validateAuthorizeMemberInput({
      userId: 'bad uid with spaces!',
      displayName: 'Juan',
      role: 'cashier',
    });
    assert.equal(badUid.ok, false);

    const ownerEscalation = validateAuthorizeMemberInput({
      userId: 'user123abc',
      displayName: 'Juan',
      role: 'owner',
    });
    assert.equal(ownerEscalation.ok, false);

    const valid = validateAuthorizeMemberInput({
      userId: 'FER1mZrcIHMG8yuovpAfvzZKN6c2',
      displayName: '  Cajero Turno Tarde  ',
      email: 'cajero@ejemplo.com',
      role: 'cashier',
    });
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.value.role, 'cashier');
      assert.equal(valid.value.displayName, 'Cajero Turno Tarde');
    }
  });
});
