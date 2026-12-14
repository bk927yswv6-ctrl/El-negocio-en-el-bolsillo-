import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDailyConsolidatedShiftsSummary,
  computeShiftFinancialSummary,
  extractSalePaymentEntries,
  formatSalePaymentSummary,
  resolveAccountTypeForMethod,
  resolveSettlementStatusForMethod,
  validateExtendedCashMovementInput,
  validateSplitPaymentsInput,
} from './paymentAccounts.ts';
import { computeCashSessionSummary, validateSaleInput } from './stage2Validation.ts';
import { computeFinancialReport } from './stage3Analytics.ts';
import { computeCashVsDigitalAndDiscrepancies } from './stage6Analytics.ts';
import type { CashMovement, CashSession, Sale, SaleItem } from './types.ts';

describe('Split payments, separated financial accounts & turn-based shift cash closing', () => {
  it('validates split payments with cash + Mercado Pago + credit card pending settlement', () => {
    const res = validateSplitPaymentsInput({
      expectedTotal: 20000,
      splits: [
        { method: 'cash', amount: 10000 },
        { method: 'mercadopago', amount: 5000 },
        { method: 'credit_card', amount: 5000 },
      ],
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.value.primaryMethod, 'split');
      assert.equal(res.value.cashTotal, 10000);
      assert.equal(res.value.digitalAvailableTotal, 5000);
      assert.equal(res.value.creditPendingTotal, 5000);
      assert.equal(res.value.accountDebtTotal, 0);
      assert.equal(res.value.splits[2].accountType, 'credit_pending');
      assert.equal(res.value.splits[2].settlementStatus, 'pending_settlement');
    }
  });

  it('rejects split payments whose sum does not match ticket total or uses account without client/role', () => {
    const mismatch = validateSplitPaymentsInput({
      expectedTotal: 15000,
      splits: [
        { method: 'cash', amount: 10000 },
        { method: 'transfer', amount: 4000 },
      ],
    });
    assert.equal(mismatch.ok, false);

    const noClient = validateSplitPaymentsInput({
      expectedTotal: 10000,
      splits: [
        { method: 'cash', amount: 5000 },
        { method: 'account', amount: 5000 },
      ],
      actorRole: 'owner',
    });
    assert.equal(noClient.ok, false);

    const cashierAccount = validateSplitPaymentsInput({
      expectedTotal: 10000,
      clientId: 'cli-1',
      splits: [
        { method: 'cash', amount: 5000 },
        { method: 'account', amount: 5000 },
      ],
      actorRole: 'cashier',
    });
    assert.equal(cashierAccount.ok, false);
  });

  it('validates POS sale with paymentSplits and preserves legacy single-method formatting', () => {
    const splitSaleRes = validateSaleInput({
      paymentMethod: 'split',
      paymentSplits: [
        { method: 'cash', amount: 10000 },
        { method: 'mercadopago', amount: 5000 },
        { method: 'transfer', amount: 5000 },
      ],
      cashSessionId: 'sess-morning-1',
      discount: 0,
      items: [
        {
          productId: 'p1',
          productName: 'Café Molido 500g',
          quantity: 4,
          unitPrice: 5000,
          unitCost: 3000,
          availableStock: 20,
        },
      ],
    });
    assert.equal(splitSaleRes.ok, true);
    if (splitSaleRes.ok) {
      assert.equal(splitSaleRes.value.paymentMethod, 'split');
      assert.equal(splitSaleRes.value.paymentSplits?.length, 3);
      assert.equal(splitSaleRes.value.cashSessionId, 'sess-morning-1');
    }

    const legacySale: Sale = {
      id: 's-leg',
      saleNumber: 'V-1',
      paymentMethod: 'card',
      subtotal: 4000,
      discount: 0,
      total: 4000,
      status: 'completed',
      createdBy: 'u1',
    };
    const entries = extractSalePaymentEntries(legacySale);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].accountType, 'debit_settlement');
    assert.equal(formatSalePaymentSummary(legacySale), 'Tarjeta');
  });

  it('isolates physical cash from digital movements and handles internal transfers P&L-neutrally', () => {
    const transferRes = validateExtendedCashMovementInput({
      sessionId: 'sess-1',
      movementKind: 'internal_transfer',
      amount: 8000,
      description: 'Depósito de efectivo en Mercado Pago',
      accountType: 'cash_drawer',
      targetAccountType: 'mercadopago',
    });
    assert.equal(transferRes.ok, true);
    if (!transferRes.ok) return;

    const movements: CashMovement[] = [
      {
        id: 'm1',
        sessionId: 'sess-1',
        type: 'income',
        amount: 10000,
        description: 'Venta en efectivo',
        referenceType: 'sale',
        referenceId: 'sale-1',
        accountType: 'cash_drawer',
        movementKind: 'sale_income',
        createdBy: 'u1',
      },
      {
        id: 'm2',
        sessionId: 'sess-1',
        type: 'expense',
        amount: 2000,
        description: 'Flete pagado por Mercado Pago',
        referenceType: 'expense',
        accountType: 'mercadopago',
        movementKind: 'expense',
        createdBy: 'u1',
      },
      {
        id: 'm3',
        ...transferRes.value,
        createdBy: 'u1',
      },
    ];

    // Physical cash summary only includes opening (5000) + cash sale (10000) - transfer out (8000) = 7000
    // Digital MP expense (2000) must NOT reduce physical cash!
    const cashOnly = computeCashSessionSummary(5000, movements);
    assert.equal(cashOnly.totalIncome, 10000);
    assert.equal(cashOnly.totalExpense, 8000);
    assert.equal(cashOnly.expectedAmount, 7000);
  });

  it('computes complete 12-item automatic shift summary & optional physical count closing', () => {
    const openedAt = new Date('2026-12-10T08:00:00');
    const session: CashSession = {
      id: 'sess-m1',
      openedBy: 'u1',
      openedByName: 'Camila Rojas',
      openedAt,
      openingAmount: 15000,
      shiftType: 'morning',
      shiftLabel: 'Turno mañana',
      previousSessionId: 'sess-prev',
      previousClosingAmount: 15000,
      status: 'open',
    };

    const sales: Sale[] = [
      {
        id: 's1',
        saleNumber: 'V-101',
        paymentMethod: 'split',
        cashSessionId: 'sess-m1',
        paymentSplits: [
          {
            id: 'sp1',
            method: 'cash',
            amount: 10000,
            accountType: 'cash_drawer',
            settlementStatus: 'available',
          },
          {
            id: 'sp2',
            method: 'mercadopago',
            amount: 5000,
            accountType: 'mercadopago',
            settlementStatus: 'available',
          },
          {
            id: 'sp3',
            method: 'credit_card',
            amount: 5000,
            accountType: 'credit_pending',
            settlementStatus: 'pending_settlement',
          },
        ],
        subtotal: 20000,
        discount: 0,
        total: 20000,
        status: 'completed',
        createdBy: 'u1',
        createdAt: new Date('2026-12-10T10:15:00'),
      },
      {
        id: 's2',
        saleNumber: 'V-102',
        paymentMethod: 'transfer',
        cashSessionId: 'sess-m1',
        subtotal: 8000,
        discount: 0,
        total: 8000,
        status: 'completed',
        createdBy: 'u1',
        createdAt: new Date('2026-12-10T11:30:00'),
      },
    ];

    const saleItemsBySaleId: Record<string, SaleItem[]> = {
      s1: [{ productId: 'p1', productName: 'Yerba Mate 1kg', quantity: 4, unitPrice: 5000, unitCost: 3000, lineTotal: 20000 }],
      s2: [{ productId: 'p2', productName: 'Café 500g', quantity: 2, unitPrice: 4000, unitCost: 2400, lineTotal: 8000 }],
    };

    const movements: CashMovement[] = [
      {
        id: 'mv-s1',
        sessionId: 'sess-m1',
        type: 'income',
        amount: 10000,
        description: 'Venta V-101 (Efectivo)',
        referenceType: 'sale',
        referenceId: 's1',
        accountType: 'cash_drawer',
        movementKind: 'sale_income',
        createdBy: 'u1',
      },
      {
        id: 'mv-add',
        sessionId: 'sess-m1',
        type: 'income',
        amount: 3000,
        description: 'Cambio extra ingresado',
        referenceType: 'manual',
        accountType: 'cash_drawer',
        movementKind: 'additional_income',
        createdBy: 'u1',
      },
      {
        id: 'mv-ret',
        sessionId: 'sess-m1',
        type: 'expense',
        amount: 4000,
        description: 'Retiro parcial dueño',
        referenceType: 'withdrawal',
        accountType: 'cash_drawer',
        movementKind: 'withdrawal',
        createdBy: 'u1',
      },
      {
        id: 'mv-tr',
        sessionId: 'sess-m1',
        type: 'expense',
        amount: 6000,
        description: 'Paso de caja a Mercado Pago',
        referenceType: 'transfer',
        accountType: 'cash_drawer',
        targetAccountType: 'mercadopago',
        movementKind: 'internal_transfer',
        createdBy: 'u1',
      },
    ];

    // Automatic close WITHOUT physical cash count
    const autoNoCount = computeShiftFinancialSummary({
      session,
      movements,
      sales,
      saleItemsBySaleId,
      physicalCountInput: null,
      closedByName: 'Camila Rojas',
      now: new Date('2026-12-10T13:00:00'),
    });

    assert.equal(autoNoCount.salesCount, 2);
    assert.equal(autoNoCount.salesTotal, 28000);
    assert.equal(autoNoCount.soldItemsCount, 6);
    assert.equal(autoNoCount.soldItems.length, 2);
    assert.equal(autoNoCount.paymentTotalsByMethod.cash, 10000);
    assert.equal(autoNoCount.paymentTotalsByMethod.mercadopago, 5000);
    assert.equal(autoNoCount.paymentTotalsByMethod.credit_card, 5000);
    assert.equal(autoNoCount.paymentTotalsByMethod.transfer, 8000);
    assert.equal(autoNoCount.additionalIncomeTotal, 3000);
    assert.equal(autoNoCount.withdrawalTotal, 4000);
    assert.equal(autoNoCount.internalTransferTotal, 6000);
    assert.equal(autoNoCount.operationalExpenseTotal, 0);
    // Expected cash = 15000 + 10000 + 3000 - 4000 - 6000 = 18000
    assert.equal(autoNoCount.expectedClosingCash, 18000);
    assert.equal(autoNoCount.physicalCountProvided, false);
    assert.equal(autoNoCount.cashDifference, undefined);
    // Mercado Pago calculated = 5000 (sale) + 6000 (transfer in) = 11000
    assert.equal(autoNoCount.accountBalances.mercadopago, 11000);
    assert.equal(autoNoCount.accountBalances.bank_transfer, 8000);
    assert.equal(autoNoCount.creditPendingTotal, 5000);
    assert.equal(autoNoCount.availableDigitalTotal, 19000);

    // Optional physical count reveals sobrante/faltante cleanly
    const withCount = computeShiftFinancialSummary({
      session,
      movements,
      sales,
      physicalCountInput: 17500,
      closedByName: 'Camila Rojas',
      now: new Date('2026-12-10T13:00:00'),
    });
    assert.equal(withCount.physicalCountProvided, true);
    assert.equal(withCount.physicalClosingCash, 17500);
    assert.equal(withCount.cashDifference, -500);

    // Financial reports & Stage 6 split allocate splits accurately & skip discrepancy when no physical count
    const report = computeFinancialReport({
      sales,
      expenses: [],
      purchases: [],
      clients: [],
      products: [],
      pricesIncludeTax: true,
      vatRatePct: 21,
      period: 'all',
      now: new Date('2026-12-10T13:00:00'),
    });
    const cashRow = report.paymentBreakdown.find((r) => r.method === 'cash');
    const mpRow = report.paymentBreakdown.find((r) => r.method === 'mercadopago');
    assert.equal(cashRow?.amount, 10000);
    assert.equal(mpRow?.amount, 5000);

    const closedWithoutCount: CashSession = {
      ...session,
      status: 'closed',
      physicalCountProvided: false,
      expectedAmount: 18000,
      autoSummarySnapshot: autoNoCount.snapshot,
    };
    const stage6 = computeCashVsDigitalAndDiscrepancies(sales, [closedWithoutCount]);
    assert.equal(stage6.cashTotal, 10000);
    assert.equal(stage6.digitalTotal, 18000);
    assert.equal(stage6.sessionsWithDiscrepancyCount, 0);

    const daily = computeDailyConsolidatedShiftsSummary({
      dateIso: '2026-12-10',
      sessions: [closedWithoutCount],
      movements,
      sales,
      now: new Date('2026-12-10T21:00:00'),
    });
    assert.equal(daily.shiftsCount, 1);
    assert.equal(daily.closedShiftsCount, 1);
    assert.equal(daily.salesTotal, 28000);
    assert.equal(daily.endingCashAmount, 18000);
    assert.equal(daily.creditPendingTotal, 5000);
  });

  it('maps settlement status and accounts deterministically', () => {
    assert.equal(resolveAccountTypeForMethod('mercadopago'), 'mercadopago');
    assert.equal(resolveAccountTypeForMethod('credit_card'), 'credit_pending');
    assert.equal(resolveSettlementStatusForMethod('credit_card'), 'pending_settlement');
    assert.equal(resolveSettlementStatusForMethod('debit_card'), 'available');
  });

  it('computes continuity opening cash from most recent closed shift and builds plain-text summary', async () => {
    const {
      getPreviousClosedCashSession,
      getSuggestedContinuityOpeningAmount,
      buildShiftClosingTextSummary,
      computeShiftFinancialSummary,
    } = await import('./paymentAccounts.ts');

    const morning: CashSession = {
      id: 'sess-a',
      openedBy: 'u1',
      openedAt: new Date('2026-12-10T08:00:00'),
      closedAt: new Date('2026-12-10T13:00:00'),
      openingAmount: 10000,
      expectedAmount: 24500,
      closingAmount: 24200,
      physicalCountProvided: true,
      shiftType: 'morning',
      status: 'closed',
    };
    const afternoonNoCount: CashSession = {
      id: 'sess-b',
      openedBy: 'u2',
      openedAt: new Date('2026-12-10T14:00:00'),
      closedAt: new Date('2026-12-10T21:00:00'),
      openingAmount: 24200,
      expectedAmount: 31800,
      physicalCountProvided: false,
      shiftType: 'afternoon',
      status: 'closed',
    };

    const prev = getPreviousClosedCashSession([morning, afternoonNoCount]);
    assert.equal(prev?.id, 'sess-b');
    assert.equal(getSuggestedContinuityOpeningAmount(prev), 31800);
    assert.equal(getSuggestedContinuityOpeningAmount(morning), 24200);

    const summary = computeShiftFinancialSummary({
      session: afternoonNoCount,
      movements: [],
      sales: [],
      now: new Date('2026-12-10T21:00:00'),
    });
    const text = buildShiftClosingTextSummary(summary, 'Café ENB', 'ARS');
    assert.ok(text.includes('Turno tarde'));
    assert.ok(text.includes('Arqueo físico: omitido'));
  });
});
