import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCartTotals,
  computeCashSessionSummary,
  computeStage2DashboardSummary,
  getNextOrderStatuses,
  validateCashMovementInput,
  validateExpenseInput,
  validateOrderInput,
  validatePurchaseInput,
  validateSaleInput,
} from './stage2Validation.ts';
import type { CashSession, Expense, Order, Sale } from './types.ts';

describe('Stage 2 POS & Sales Calculations', () => {
  it('computes cart subtotal, discount, total and profit cleanly', () => {
    const res = computeCartTotals(
      [
        { quantity: 2, unitPrice: 4500, unitCost: 3000 },
        { quantity: 1.5, unitPrice: 2000, unitCost: 1200 },
      ],
      500
    );
    assert.equal(res.subtotal, 12000);
    assert.equal(res.discount, 500);
    assert.equal(res.total, 11500);
    assert.equal(res.estimatedCost, 7800);
    assert.equal(res.estimatedProfit, 3700);
  });

  it('rejects empty cart, excessive discount, account sale without client, or insufficient stock', () => {
    assert.equal(
      validateSaleInput({ paymentMethod: 'cash', discount: 0, items: [] }).ok,
      false
    );

    assert.equal(
      validateSaleInput({
        paymentMethod: 'account',
        discount: 0,
        items: [
          {
            productId: 'p1',
            productName: 'Yerba',
            quantity: 1,
            unitPrice: 1000,
            unitCost: 600,
            availableStock: 10,
          },
        ],
      }).ok,
      false
    );

    assert.equal(
      validateSaleInput({
        paymentMethod: 'cash',
        discount: 5000,
        items: [
          {
            productId: 'p1',
            productName: 'Yerba',
            quantity: 2,
            unitPrice: 1000,
            unitCost: 600,
            availableStock: 10,
          },
        ],
      }).ok,
      false
    );

    assert.equal(
      validateSaleInput({
        paymentMethod: 'cash',
        discount: 0,
        items: [
          {
            productId: 'p1',
            productName: 'Yerba',
            quantity: 5,
            unitPrice: 1000,
            unitCost: 600,
            availableStock: 3,
          },
        ],
      }).ok,
      false
    );
  });

  it('accepts valid multi-item sale and generates line totals', () => {
    const valid = validateSaleInput({
      saleNumber: 'V-20261205-0001',
      paymentMethod: 'transfer',
      discount: 200,
      items: [
        {
          productId: 'p1',
          productName: 'Yerba Mate 1kg',
          quantity: 2,
          unitPrice: 3500,
          unitCost: 2400,
          availableStock: 8,
        },
      ],
    });
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.value.subtotal, 7000);
      assert.equal(valid.value.total, 6800);
      assert.equal(valid.value.items[0].lineTotal, 7000);
    }
  });
});

describe('Stage 2 Cash Register, Purchases, Expenses & Orders', () => {
  it('computes expected cash balance accurately from opening + income - expense', () => {
    const summary = computeCashSessionSummary(10000, [
      { type: 'income', amount: 4500 },
      { type: 'income', amount: 2500 },
      { type: 'expense', amount: 1800 },
    ]);
    assert.equal(summary.openingAmount, 10000);
    assert.equal(summary.totalIncome, 7000);
    assert.equal(summary.totalExpense, 1800);
    assert.equal(summary.expectedAmount, 15200);
  });

  it('validates cash movements, purchases, expenses (YYYY-MM-DD), and order transitions', () => {
    assert.equal(
      validateCashMovementInput({
        sessionId: 'sess_1',
        type: 'income',
        amount: 0,
        description: 'Test',
      }).ok,
      false
    );
    assert.equal(
      validateCashMovementInput({
        sessionId: 'sess_1',
        type: 'expense',
        amount: 1500,
        description: 'Pago flete',
      }).ok,
      true
    );

    const purchaseOk = validatePurchaseInput({
      supplierId: 'sup_1',
      supplierName: 'Mayorista Sur',
      status: 'received',
      items: [{ productId: 'p1', productName: 'Yerba', quantity: 10, unitCost: 2200 }],
    });
    assert.equal(purchaseOk.ok, true);
    if (purchaseOk.ok) {
      assert.equal(purchaseOk.value.total, 22000);
    }

    assert.equal(
      validateExpenseInput({
        description: 'Luz Edesur',
        category: 'Servicios',
        amount: 25000,
        expenseDate: '05/12/2026',
        status: 'paid',
      }).ok,
      false
    );
    assert.equal(
      validateExpenseInput({
        description: 'Luz Edesur',
        category: 'Servicios',
        amount: 25000,
        expenseDate: '2026-12-05',
        status: 'paid',
      }).ok,
      true
    );

    assert.equal(
      validateOrderInput({
        clientName: 'Carlos López',
        total: 8400,
        deliveryDate: '2026-12-06',
      }).ok,
      true
    );
    assert.deepEqual(getNextOrderStatuses('delivered'), []);
    assert.ok(getNextOrderStatuses('pending').includes('preparing'));
  });

  it('summarizes Stage 2 dashboard metrics excluding voided sales and completed orders', () => {
    const now = new Date('2026-12-05T15:00:00');
    const sales: Sale[] = [
      {
        id: 's1',
        saleNumber: 'V-1',
        paymentMethod: 'cash',
        subtotal: 5000,
        discount: 0,
        total: 5000,
        status: 'completed',
        createdBy: 'u1',
        createdAt: new Date('2026-12-05T10:00:00'),
      },
      {
        id: 's2',
        saleNumber: 'V-2',
        paymentMethod: 'cash',
        subtotal: 3000,
        discount: 0,
        total: 3000,
        status: 'voided',
        createdBy: 'u1',
        createdAt: new Date('2026-12-05T11:00:00'),
      },
    ];
    const cashSessions: CashSession[] = [
      { id: 'c1', openedBy: 'u1', openingAmount: 5000, status: 'open' },
    ];
    const orders: Order[] = [
      { id: 'o1', clientName: 'Ana', status: 'pending', total: 2000, createdBy: 'u1' },
      { id: 'o2', clientName: 'Luis', status: 'delivered', total: 3000, createdBy: 'u1' },
    ];
    const expenses: Expense[] = [
      {
        id: 'e1',
        description: 'Internet',
        category: 'Servicios',
        amount: 12000,
        expenseDate: '2026-12-05',
        status: 'paid',
        createdBy: 'u1',
      },
      {
        id: 'e2',
        description: 'Anulado',
        category: 'Varios',
        amount: 99999,
        expenseDate: '2026-12-05',
        status: 'voided',
        createdBy: 'u1',
      },
    ];

    const summary = computeStage2DashboardSummary({
      sales,
      cashSessions,
      orders,
      expenses,
      now,
    });

    assert.equal(summary.todaySalesCount, 1);
    assert.equal(summary.todaySalesTotal, 5000);
    assert.equal(summary.openSession?.id, 'c1');
    assert.equal(summary.pendingOrdersCount, 1);
    assert.equal(summary.paidExpensesTotal, 12000);
  });
});
