import {
  canManageOperations,
  PAYMENT_METHOD_LABELS,
  type CashMovement,
  type CashMovementKind,
  type CashMovementType,
  type CashReferenceType,
  type CashSession,
  type CashShiftType,
  type FinancialAccountType,
  type MemberRole,
  type PaymentMethod,
  type PaymentSettlementStatus,
  type PaymentSplitEntry,
  type Sale,
  type SaleItem,
  type ShiftAutoSummarySnapshot,
  type SupportedCurrency,
} from './types.ts';
import {
  isValidEntityId,
  parseNonNegativeNumber,
  roundMoney,
  roundQty,
  sanitizeText,
  SCHEMA_LIMITS,
  type ValidationResult,
} from './validation.ts';
import { formatMoney } from './validation.ts';

export const POS_SINGLE_PAYMENT_METHODS: ReadonlyArray<Exclude<PaymentMethod, 'split' | 'card'>> = [
  'cash',
  'mercadopago',
  'transfer',
  'debit_card',
  'credit_card',
  'digital_wallet',
  'other',
  'account',
];

export const DIRECT_PAYMENT_METHODS: ReadonlyArray<Exclude<PaymentMethod, 'account' | 'split'>> = [
  'cash',
  'mercadopago',
  'transfer',
  'debit_card',
  'credit_card',
  'digital_wallet',
  'other',
  'card',
];

export const ALL_PAYMENT_METHODS: ReadonlyArray<PaymentMethod> = [
  'cash',
  'mercadopago',
  'transfer',
  'debit_card',
  'credit_card',
  'card',
  'digital_wallet',
  'account',
  'other',
  'split',
];

export const FINANCIAL_ACCOUNT_LABELS: Record<FinancialAccountType, string> = {
  cash_drawer: 'Efectivo físico en caja',
  mercadopago: 'Mercado Pago (calculado)',
  bank_transfer: 'Banco / Transferencias (calculado)',
  debit_settlement: 'Débito / Cobros digitales (calculado)',
  credit_pending: 'Crédito pendiente de acreditación',
  other_wallet: 'Otras billeteras digitales (calculado)',
  custom: 'Otros medios configurables',
};

export const FINANCIAL_ACCOUNT_SHORT_LABELS: Record<FinancialAccountType, string> = {
  cash_drawer: 'Efectivo en caja',
  mercadopago: 'Mercado Pago',
  bank_transfer: 'Transferencia / Banco',
  debit_settlement: 'Tarjeta de débito',
  credit_pending: 'Crédito a acreditar',
  other_wallet: 'Otras billeteras',
  custom: 'Otros medios',
};

export const FINANCIAL_ACCOUNTS_ORDERED: ReadonlyArray<FinancialAccountType> = [
  'cash_drawer',
  'mercadopago',
  'bank_transfer',
  'debit_settlement',
  'other_wallet',
  'custom',
  'credit_pending',
];

export const CASH_SHIFT_LABELS: Record<CashShiftType, string> = {
  morning: 'Turno mañana',
  afternoon: 'Turno tarde',
  custom: 'Turno personalizado',
};

export const CASH_MOVEMENT_KIND_LABELS: Record<CashMovementKind, string> = {
  sale_income: 'Venta',
  additional_income: 'Ingreso adicional',
  expense: 'Gasto operativo',
  withdrawal: 'Retiro de caja / dueño',
  internal_transfer: 'Transferencia interna entre cuentas',
  return: 'Devolución / anulación',
};

export function resolveAccountTypeForMethod(method: PaymentMethod): FinancialAccountType {
  switch (method) {
    case 'cash':
      return 'cash_drawer';
    case 'mercadopago':
      return 'mercadopago';
    case 'transfer':
      return 'bank_transfer';
    case 'debit_card':
    case 'card':
      return 'debit_settlement';
    case 'credit_card':
      return 'credit_pending';
    case 'digital_wallet':
      return 'other_wallet';
    case 'other':
    case 'account':
    case 'split':
    default:
      return 'custom';
  }
}

export function resolveSettlementStatusForMethod(method: PaymentMethod): PaymentSettlementStatus {
  return method === 'credit_card' ? 'pending_settlement' : 'available';
}

export function resolveCashSessionShiftLabel(session: Pick<CashSession, 'shiftType' | 'shiftLabel'>): string {
  if (session.shiftLabel && session.shiftLabel.trim()) return session.shiftLabel.trim();
  if (session.shiftType) return CASH_SHIFT_LABELS[session.shiftType];
  return 'Turno único';
}

export function isInternalTransferMovement(
  movement: Pick<CashMovement, 'movementKind' | 'referenceType'>
): boolean {
  return movement.movementKind === 'internal_transfer' || movement.referenceType === 'transfer';
}

export function extractSalePaymentEntries(
  sale: Pick<Sale, 'paymentMethod' | 'total' | 'paymentSplits'>
): PaymentSplitEntry[] {
  if (sale.paymentSplits && sale.paymentSplits.length > 0) {
    return sale.paymentSplits.map((sp, idx) => ({
      id: sp.id || `sp-${idx}`,
      method: sp.method,
      ...(sp.label ? { label: sp.label } : {}),
      amount: roundMoney(Math.max(0, sp.amount)),
      accountType: sp.accountType || resolveAccountTypeForMethod(sp.method),
      settlementStatus: sp.settlementStatus || resolveSettlementStatusForMethod(sp.method),
    }));
  }
  const singleMethod: Exclude<PaymentMethod, 'split'> =
    sale.paymentMethod === 'split' ? 'cash' : sale.paymentMethod;
  return [
    {
      id: 'single',
      method: singleMethod,
      amount: roundMoney(Math.max(0, sale.total)),
      accountType: resolveAccountTypeForMethod(singleMethod),
      settlementStatus: resolveSettlementStatusForMethod(singleMethod),
    },
  ];
}

export function formatSalePaymentSummary(
  sale: Pick<Sale, 'paymentMethod' | 'total' | 'paymentSplits'>,
  currency: SupportedCurrency = 'ARS'
): string {
  if (sale.paymentSplits && sale.paymentSplits.length > 1) {
    return sale.paymentSplits
      .map((s) => `${s.label || PAYMENT_METHOD_LABELS[s.method]} (${formatMoney(s.amount, currency)})`)
      .join(' + ');
  }
  if (sale.paymentSplits && sale.paymentSplits.length === 1) {
    const only = sale.paymentSplits[0];
    return only.label || PAYMENT_METHOD_LABELS[only.method];
  }
  return PAYMENT_METHOD_LABELS[sale.paymentMethod];
}

export interface SplitDraftInput {
  id?: string;
  method: string;
  label?: string;
  amount: string | number;
}

export interface ValidatedSplitPaymentSummary {
  primaryMethod: PaymentMethod;
  splits: PaymentSplitEntry[];
  cashTotal: number;
  digitalAvailableTotal: number;
  creditPendingTotal: number;
  accountDebtTotal: number;
}

export function validateSplitPaymentsInput(params: {
  splits: ReadonlyArray<SplitDraftInput>;
  expectedTotal: number;
  clientId?: string;
  actorRole?: MemberRole;
}): ValidationResult<ValidatedSplitPaymentSummary> {
  const safeExpected = roundMoney(Math.max(0, params.expectedTotal));
  if (params.splits.length === 0) {
    return { ok: false, error: 'Agregá al menos un medio de pago.' };
  }
  if (params.splits.length > 8) {
    return { ok: false, error: 'Podés combinar hasta 8 medios de pago por ticket.' };
  }

  const normalized: PaymentSplitEntry[] = [];
  let sum = 0;
  let cashTotal = 0;
  let digitalAvailableTotal = 0;
  let creditPendingTotal = 0;
  let accountDebtTotal = 0;

  for (let idx = 0; idx < params.splits.length; idx += 1) {
    const raw = params.splits[idx];
    if (
      raw.method === 'split' ||
      !ALL_PAYMENT_METHODS.includes(raw.method as PaymentMethod)
    ) {
      return { ok: false, error: 'Seleccioná un medio de pago válido en cada renglón.' };
    }
    const method = raw.method as Exclude<PaymentMethod, 'split'>;
    const parsedAmt = parseNonNegativeNumber(raw.amount);
    if (parsedAmt === null || (safeExpected > 0 && parsedAmt <= 0)) {
      return {
        ok: false,
        error: `Ingresá un importe mayor a 0 para ${PAYMENT_METHOD_LABELS[method]}.`,
      };
    }
    if (method === 'account') {
      if (!params.clientId) {
        return {
          ok: false,
          error: 'Para incluir Cuenta corriente en el cobro, seleccioná un cliente registrado.',
        };
      }
      if (params.actorRole && !canManageOperations(params.actorRole)) {
        return {
          ok: false,
          error: 'Solo propietario, administrador o encargado pueden fiar en cuenta corriente.',
        };
      }
    }

    const amount = roundMoney(parsedAmt);
    const label = sanitizeText(raw.label, 48);
    const accountType = resolveAccountTypeForMethod(method);
    const settlementStatus = resolveSettlementStatusForMethod(method);

    normalized.push({
      id: sanitizeText(raw.id, 32) || `sp-${idx + 1}`,
      method,
      ...(label ? { label } : {}),
      amount,
      accountType,
      settlementStatus,
    });

    sum = roundMoney(sum + amount);
    if (method === 'cash') {
      cashTotal = roundMoney(cashTotal + amount);
    } else if (method === 'account') {
      accountDebtTotal = roundMoney(accountDebtTotal + amount);
    } else if (method === 'credit_card') {
      creditPendingTotal = roundMoney(creditPendingTotal + amount);
    } else {
      digitalAvailableTotal = roundMoney(digitalAvailableTotal + amount);
    }
  }

  if (Math.abs(sum - safeExpected) > 0.05) {
    const diff = roundMoney(safeExpected - sum);
    return {
      ok: false,
      error:
        diff > 0
          ? `Falta asignar ${diff.toFixed(2)} para completar el total del ticket.`
          : `La suma de medios excede el total del ticket por ${Math.abs(diff).toFixed(2)}.`,
    };
  }

  const primaryMethod: PaymentMethod =
    normalized.length > 1 ? 'split' : normalized[0].method;

  return {
    ok: true,
    value: {
      primaryMethod,
      splits: normalized,
      cashTotal,
      digitalAvailableTotal,
      creditPendingTotal,
      accountDebtTotal,
    },
  };
}

export interface ExtendedCashMovementInput {
  sessionId: string;
  movementKind: Exclude<CashMovementKind, 'sale_income' | 'return'>;
  amount: string | number;
  description: string;
  accountType: FinancialAccountType;
  targetAccountType?: FinancialAccountType;
  paymentMethod?: PaymentMethod;
  referenceId?: string;
}

export interface ValidatedExtendedCashMovement {
  sessionId: string;
  type: CashMovementType;
  amount: number;
  description: string;
  referenceType: CashReferenceType;
  referenceId?: string;
  accountType: FinancialAccountType;
  targetAccountType?: FinancialAccountType;
  paymentMethod?: PaymentMethod;
  movementKind: CashMovementKind;
  settlementStatus: PaymentSettlementStatus;
}

export function validateExtendedCashMovementInput(
  input: ExtendedCashMovementInput
): ValidationResult<ValidatedExtendedCashMovement> {
  if (!isValidEntityId(input.sessionId)) {
    return { ok: false, error: 'Abrí un turno de caja antes de registrar movimientos.' };
  }
  const amount = parseNonNegativeNumber(input.amount);
  if (amount === null || amount <= 0 || amount > SCHEMA_LIMITS.PRICE_MAX) {
    return { ok: false, error: 'El importe debe ser mayor a 0.' };
  }
  const description = sanitizeText(input.description, 240);
  if (!description) {
    return { ok: false, error: 'Ingresá un concepto o descripción breve.' };
  }

  const referenceId = sanitizeText(input.referenceId, SCHEMA_LIMITS.ID_MAX);

  if (input.movementKind === 'internal_transfer') {
    if (!input.targetAccountType) {
      return { ok: false, error: 'Seleccioná la cuenta de destino para la transferencia interna.' };
    }
    if (input.accountType === input.targetAccountType) {
      return {
        ok: false,
        error: 'La cuenta origen y destino deben ser distintas en una transferencia interna.',
      };
    }
    const type: CashMovementType =
      input.targetAccountType === 'cash_drawer' ? 'income' : 'expense';
    return {
      ok: true,
      value: {
        sessionId: input.sessionId,
        type,
        amount: roundMoney(amount),
        description,
        referenceType: 'transfer',
        ...(referenceId && isValidEntityId(referenceId) ? { referenceId } : {}),
        accountType: input.accountType,
        targetAccountType: input.targetAccountType,
        movementKind: 'internal_transfer',
        settlementStatus: 'available',
      },
    };
  }

  let type: CashMovementType = 'expense';
  let referenceType: CashReferenceType = 'manual';
  if (input.movementKind === 'additional_income') {
    type = 'income';
    referenceType = 'manual';
  } else if (input.movementKind === 'withdrawal') {
    type = 'expense';
    referenceType = 'withdrawal';
  } else if (input.movementKind === 'expense') {
    type = 'expense';
    referenceType = 'expense';
  }

  return {
    ok: true,
    value: {
      sessionId: input.sessionId,
      type,
      amount: roundMoney(amount),
      description,
      referenceType,
      ...(referenceId && isValidEntityId(referenceId) ? { referenceId } : {}),
      accountType: input.accountType,
      ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
      movementKind: input.movementKind,
      settlementStatus:
        input.accountType === 'credit_pending' ? 'pending_settlement' : 'available',
    },
  };
}

export function getCashDrawerSignedDelta(m: CashMovement): number {
  if (isInternalTransferMovement(m)) {
    if (m.accountType === 'cash_drawer' && m.targetAccountType !== 'cash_drawer') {
      return -roundMoney(m.amount);
    }
    if (m.targetAccountType === 'cash_drawer' && m.accountType !== 'cash_drawer') {
      return roundMoney(m.amount);
    }
    return 0;
  }
  const acc = m.accountType ?? 'cash_drawer';
  if (acc !== 'cash_drawer') return 0;
  return m.type === 'income' ? roundMoney(m.amount) : -roundMoney(m.amount);
}

export interface ShiftSoldProductRow {
  productId: string;
  productName: string;
  quantity: number;
  revenue: number;
}

export interface ShiftFinancialSummary {
  sessionId: string;
  shiftType: CashShiftType;
  shiftLabel: string;
  openedByName?: string;
  closedByName?: string;
  openedAt: Date | null;
  closedAt: Date | null;
  previousSessionId?: string;
  previousClosingAmount?: number;
  salesCount: number;
  salesTotal: number;
  soldItems: ShiftSoldProductRow[];
  soldItemsCount: number;
  paymentTotalsByMethod: Partial<Record<Exclude<PaymentMethod, 'split'>, number>>;
  additionalIncomeTotal: number;
  operationalExpenseTotal: number;
  withdrawalTotal: number;
  internalTransferTotal: number;
  openingCash: number;
  cashDrawerInflow: number;
  cashDrawerOutflow: number;
  expectedClosingCash: number;
  physicalCountProvided: boolean;
  physicalClosingCash?: number;
  cashDifference?: number;
  accountBalances: Record<FinancialAccountType, number>;
  availableDigitalTotal: number;
  creditPendingTotal: number;
  accountReceivableSalesTotal: number;
  nonTransferMovementsCount: number;
  internalTransfersList: CashMovement[];
  snapshot: ShiftAutoSummarySnapshot;
}

export function matchSalesToCashSession(
  session: CashSession,
  sales: ReadonlyArray<Sale>,
  now = new Date()
): Sale[] {
  const startMs = session.openedAt ? session.openedAt.getTime() : 0;
  const endMs = session.closedAt ? session.closedAt.getTime() : now.getTime();
  return sales.filter((s) => {
    if (s.status === 'voided') return false;
    if (s.cashSessionId) {
      return s.cashSessionId === session.id;
    }
    const createdMs = s.createdAt ? s.createdAt.getTime() : 0;
    if (!startMs || !createdMs) return false;
    return createdMs >= startMs && createdMs <= endMs;
  });
}

export function computeShiftFinancialSummary(params: {
  session: CashSession;
  movements: ReadonlyArray<CashMovement>;
  sales: ReadonlyArray<Sale>;
  saleItemsBySaleId?: Record<string, SaleItem[]>;
  physicalCountInput?: number | null;
  closedByName?: string;
  now?: Date;
}): ShiftFinancialSummary {
  const now = params.now ?? new Date();
  const { session, movements } = params;
  const shiftSales = matchSalesToCashSession(session, params.sales, now);

  const paymentTotalsByMethod: Partial<Record<Exclude<PaymentMethod, 'split'>, number>> = {};
  let salesTotal = 0;
  let accountReceivableSalesTotal = 0;

  const accountBalances: Record<FinancialAccountType, number> = {
    cash_drawer: roundMoney(Math.max(0, session.openingAmount)),
    mercadopago: 0,
    bank_transfer: 0,
    debit_settlement: 0,
    credit_pending: 0,
    other_wallet: 0,
    custom: 0,
  };

  // Track which sales already produced a physical cash movement to avoid double counting
  const cashMovementSaleIds = new Set<string>();
  for (const m of movements) {
    if (m.sessionId !== session.id) continue;
    if (m.referenceType === 'sale' && m.referenceId) {
      cashMovementSaleIds.add(m.referenceId);
    }
  }

  for (const sale of shiftSales) {
    salesTotal = roundMoney(salesTotal + sale.total);
    const entries = extractSalePaymentEntries(sale);
    for (const entry of entries) {
      paymentTotalsByMethod[entry.method] = roundMoney(
        (paymentTotalsByMethod[entry.method] ?? 0) + entry.amount
      );
      if (entry.method === 'account') {
        accountReceivableSalesTotal = roundMoney(accountReceivableSalesTotal + entry.amount);
        continue;
      }
      // Physical cash enters via CashMovement when present; if legacy/split sale had no movement, reflect fallback
      if (entry.accountType === 'cash_drawer') {
        if (!cashMovementSaleIds.has(sale.id) && sale.cashSessionId === session.id) {
          accountBalances.cash_drawer = roundMoney(accountBalances.cash_drawer + entry.amount);
        }
      } else {
        accountBalances[entry.accountType] = roundMoney(
          accountBalances[entry.accountType] + entry.amount
        );
      }
    }
  }

  let cashDrawerInflow = 0;
  let cashDrawerOutflow = 0;
  let additionalIncomeTotal = 0;
  let operationalExpenseTotal = 0;
  let withdrawalTotal = 0;
  let internalTransferTotal = 0;
  let nonTransferMovementsCount = 0;
  const internalTransfersList: CashMovement[] = [];

  for (const m of movements) {
    if (m.sessionId !== session.id) continue;

    if (isInternalTransferMovement(m)) {
      internalTransferTotal = roundMoney(internalTransferTotal + m.amount);
      internalTransfersList.push(m);
      const src = m.accountType ?? 'cash_drawer';
      const dst = m.targetAccountType ?? 'mercadopago';
      accountBalances[src] = roundMoney(accountBalances[src] - m.amount);
      accountBalances[dst] = roundMoney(accountBalances[dst] + m.amount);

      if (src === 'cash_drawer') {
        cashDrawerOutflow = roundMoney(cashDrawerOutflow + m.amount);
      }
      if (dst === 'cash_drawer') {
        cashDrawerInflow = roundMoney(cashDrawerInflow + m.amount);
      }
      continue;
    }

    nonTransferMovementsCount += 1;
    const acc = m.accountType ?? 'cash_drawer';
    if (m.type === 'income') {
      accountBalances[acc] = roundMoney(accountBalances[acc] + m.amount);
      if (acc === 'cash_drawer') {
        cashDrawerInflow = roundMoney(cashDrawerInflow + m.amount);
      }
      if (m.referenceType !== 'sale') {
        additionalIncomeTotal = roundMoney(additionalIncomeTotal + m.amount);
      }
    } else {
      accountBalances[acc] = roundMoney(accountBalances[acc] - m.amount);
      if (acc === 'cash_drawer') {
        cashDrawerOutflow = roundMoney(cashDrawerOutflow + m.amount);
      }
      if (m.movementKind === 'withdrawal' || m.referenceType === 'withdrawal') {
        withdrawalTotal = roundMoney(withdrawalTotal + m.amount);
      } else if (m.referenceType !== 'return') {
        operationalExpenseTotal = roundMoney(operationalExpenseTotal + m.amount);
      }
    }
  }

  // Sold items breakdown when available
  const itemMap = new Map<string, ShiftSoldProductRow>();
  let soldItemsCount = 0;
  if (params.saleItemsBySaleId) {
    for (const s of shiftSales) {
      const items = params.saleItemsBySaleId[s.id];
      if (!items) continue;
      for (const it of items) {
        soldItemsCount = roundQty(soldItemsCount + it.quantity);
        const cur = itemMap.get(it.productId) ?? {
          productId: it.productId,
          productName: it.productName,
          quantity: 0,
          revenue: 0,
        };
        cur.quantity = roundQty(cur.quantity + it.quantity);
        cur.revenue = roundMoney(cur.revenue + it.lineTotal);
        itemMap.set(it.productId, cur);
      }
    }
  }
  const soldItems = Array.from(itemMap.values()).sort((a, b) => b.revenue - a.revenue);

  const expectedClosingCash = roundMoney(Math.max(0, accountBalances.cash_drawer));
  accountBalances.cash_drawer = expectedClosingCash;

  const availableDigitalTotal = roundMoney(
    accountBalances.mercadopago +
      accountBalances.bank_transfer +
      accountBalances.debit_settlement +
      accountBalances.other_wallet +
      accountBalances.custom
  );
  const creditPendingTotal = roundMoney(Math.max(0, accountBalances.credit_pending));

  const explicitCount =
    params.physicalCountInput !== undefined
      ? params.physicalCountInput
      : session.physicalCountProvided === false
        ? null
        : typeof session.closingAmount === 'number'
          ? session.closingAmount
          : null;

  const physicalCountProvided = explicitCount !== null && Number.isFinite(explicitCount);
  const physicalClosingCash = physicalCountProvided ? roundMoney(Math.max(0, explicitCount)) : undefined;
  const cashDifference =
    physicalClosingCash !== undefined
      ? roundMoney(physicalClosingCash - expectedClosingCash)
      : undefined;

  const shiftType: CashShiftType = session.shiftType ?? 'custom';
  const shiftLabel = resolveCashSessionShiftLabel(session);

  const snapshot: ShiftAutoSummarySnapshot = {
    generatedAtIso: now.toISOString(),
    shiftType,
    shiftLabel,
    salesCount: shiftSales.length,
    salesTotal,
    paymentTotalsByMethod,
    additionalIncomeTotal,
    operationalExpenseTotal,
    withdrawalTotal,
    internalTransferTotal,
    openingCash: roundMoney(Math.max(0, session.openingAmount)),
    expectedClosingCash,
    physicalCountProvided,
    ...(physicalClosingCash !== undefined ? { physicalClosingCash } : {}),
    ...(cashDifference !== undefined ? { cashDifference } : {}),
    accountBalances: { ...accountBalances },
    creditPendingTotal,
    soldItemsCount,
    ...(session.openedByName ? { openedByName: session.openedByName } : {}),
    ...(params.closedByName || session.closedByName
      ? { closedByName: params.closedByName || session.closedByName }
      : {}),
    ...(session.previousSessionId ? { previousSessionId: session.previousSessionId } : {}),
    ...(session.previousClosingAmount !== undefined
      ? { previousClosingAmount: session.previousClosingAmount }
      : {}),
  };

  return {
    sessionId: session.id,
    shiftType,
    shiftLabel,
    openedByName: session.openedByName,
    closedByName: params.closedByName || session.closedByName,
    openedAt: session.openedAt ?? null,
    closedAt: session.closedAt ?? null,
    previousSessionId: session.previousSessionId,
    previousClosingAmount: session.previousClosingAmount,
    salesCount: shiftSales.length,
    salesTotal,
    soldItems,
    soldItemsCount,
    paymentTotalsByMethod,
    additionalIncomeTotal,
    operationalExpenseTotal,
    withdrawalTotal,
    internalTransferTotal,
    openingCash: roundMoney(Math.max(0, session.openingAmount)),
    cashDrawerInflow,
    cashDrawerOutflow,
    expectedClosingCash,
    physicalCountProvided,
    physicalClosingCash,
    cashDifference,
    accountBalances,
    availableDigitalTotal,
    creditPendingTotal,
    accountReceivableSalesTotal,
    nonTransferMovementsCount,
    internalTransfersList,
    snapshot,
  };
}

export interface DailyConsolidatedShiftsSummary {
  dateIso: string;
  shiftsCount: number;
  closedShiftsCount: number;
  salesCount: number;
  salesTotal: number;
  paymentTotalsByMethod: Partial<Record<Exclude<PaymentMethod, 'split'>, number>>;
  additionalIncomeTotal: number;
  operationalExpenseTotal: number;
  withdrawalTotal: number;
  internalTransferTotal: number;
  endingCashAmount: number;
  availableDigitalTotal: number;
  creditPendingTotal: number;
}

function toLocalDateIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeDailyConsolidatedShiftsSummary(params: {
  dateIso: string;
  sessions: ReadonlyArray<CashSession>;
  movements: ReadonlyArray<CashMovement>;
  sales: ReadonlyArray<Sale>;
  now?: Date;
}): DailyConsolidatedShiftsSummary {
  const now = params.now ?? new Date();
  const matchingSessions = params.sessions
    .filter((s) => {
      const refDate = s.openedAt ?? s.createdAt;
      if (!refDate) return false;
      return toLocalDateIso(refDate) === params.dateIso;
    })
    .sort((a, b) => (a.openedAt?.getTime() ?? 0) - (b.openedAt?.getTime() ?? 0));

  let salesCount = 0;
  let salesTotal = 0;
  let additionalIncomeTotal = 0;
  let operationalExpenseTotal = 0;
  let withdrawalTotal = 0;
  let internalTransferTotal = 0;
  let availableDigitalTotal = 0;
  let creditPendingTotal = 0;
  let closedShiftsCount = 0;
  const paymentTotalsByMethod: Partial<Record<Exclude<PaymentMethod, 'split'>, number>> = {};

  let endingCashAmount = 0;
  for (const sess of matchingSessions) {
    if (sess.status === 'closed') closedShiftsCount += 1;
    const snap =
      sess.status === 'closed' && sess.autoSummarySnapshot
        ? sess.autoSummarySnapshot
        : computeShiftFinancialSummary({
            session: sess,
            movements: params.movements,
            sales: params.sales,
            now,
          }).snapshot;

    salesCount += snap.salesCount;
    salesTotal = roundMoney(salesTotal + snap.salesTotal);
    additionalIncomeTotal = roundMoney(additionalIncomeTotal + snap.additionalIncomeTotal);
    operationalExpenseTotal = roundMoney(operationalExpenseTotal + snap.operationalExpenseTotal);
    withdrawalTotal = roundMoney(withdrawalTotal + snap.withdrawalTotal);
    internalTransferTotal = roundMoney(internalTransferTotal + snap.internalTransferTotal);
    creditPendingTotal = roundMoney(creditPendingTotal + snap.creditPendingTotal);

    const acc = snap.accountBalances;
    availableDigitalTotal = roundMoney(
      availableDigitalTotal +
        (acc.mercadopago ?? 0) +
        (acc.bank_transfer ?? 0) +
        (acc.debit_settlement ?? 0) +
        (acc.other_wallet ?? 0) +
        (acc.custom ?? 0)
    );

    for (const [m, amt] of Object.entries(snap.paymentTotalsByMethod)) {
      const key = m as Exclude<PaymentMethod, 'split'>;
      paymentTotalsByMethod[key] = roundMoney((paymentTotalsByMethod[key] ?? 0) + (amt ?? 0));
    }

    endingCashAmount =
      snap.physicalCountProvided && typeof snap.physicalClosingCash === 'number'
        ? snap.physicalClosingCash
        : snap.expectedClosingCash;
  }

  return {
    dateIso: params.dateIso,
    shiftsCount: matchingSessions.length,
    closedShiftsCount,
    salesCount,
    salesTotal,
    paymentTotalsByMethod,
    additionalIncomeTotal,
    operationalExpenseTotal,
    withdrawalTotal,
    internalTransferTotal,
    endingCashAmount: roundMoney(endingCashAmount),
    availableDigitalTotal,
    creditPendingTotal,
  };
}

export function getPreviousClosedCashSession(
  sessions: ReadonlyArray<CashSession>
): CashSession | null {
  const closed = sessions.filter((s) => s.status === 'closed');
  if (closed.length === 0) return null;
  const sorted = [...closed].sort((a, b) => {
    const aMs = (a.closedAt ?? a.openedAt ?? a.createdAt)?.getTime() ?? 0;
    const bMs = (b.closedAt ?? b.openedAt ?? b.createdAt)?.getTime() ?? 0;
    return bMs - aMs;
  });
  return sorted[0] ?? null;
}

export function getSuggestedContinuityOpeningAmount(session: CashSession | null): number {
  if (!session) return 0;
  if (session.physicalCountProvided && typeof session.closingAmount === 'number') {
    return roundMoney(Math.max(0, session.closingAmount));
  }
  if (typeof session.expectedAmount === 'number') {
    return roundMoney(Math.max(0, session.expectedAmount));
  }
  return roundMoney(Math.max(0, session.openingAmount));
}

export function buildShiftClosingTextSummary(
  summary: ShiftFinancialSummary,
  businessName: string,
  currency: SupportedCurrency = 'ARS'
): string {
  const formatDt = (d: Date | null) =>
    d
      ? new Intl.DateTimeFormat('es-AR', {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        }).format(d)
      : 'Sin registro';

  const methodLines = Object.entries(summary.paymentTotalsByMethod)
    .filter(([, amt]) => (amt ?? 0) > 0)
    .map(
      ([method, amt]) =>
        `  • ${PAYMENT_METHOD_LABELS[method as Exclude<PaymentMethod, 'split'>]}: ${formatMoney(
          amt ?? 0,
          currency
        )}`
    );

  const lines = [
    `*${businessName} — Cierre de turno (${summary.shiftLabel})*`,
    `Apertura: ${formatDt(summary.openedAt)}${summary.openedByName ? ` · Resp.: ${summary.openedByName}` : ''}`,
    summary.closedAt
      ? `Cierre: ${formatDt(summary.closedAt)}${summary.closedByName ? ` · Cerró: ${summary.closedByName}` : ''}`
      : null,
    `Ventas (${summary.salesCount} op.): ${formatMoney(summary.salesTotal, currency)}`,
    methodLines.length > 0 ? 'Por medio de pago:' : null,
    ...methodLines,
    summary.additionalIncomeTotal > 0
      ? `Ingresos adicionales: +${formatMoney(summary.additionalIncomeTotal, currency)}`
      : null,
    summary.operationalExpenseTotal > 0
      ? `Gastos operativos del turno: -${formatMoney(summary.operationalExpenseTotal, currency)}`
      : null,
    summary.withdrawalTotal > 0
      ? `Retiros de caja: -${formatMoney(summary.withdrawalTotal, currency)}`
      : null,
    summary.internalTransferTotal > 0
      ? `Transferencias internas entre cuentas: ${formatMoney(summary.internalTransferTotal, currency)} (neutra)`
      : null,
    `Efectivo inicial: ${formatMoney(summary.openingCash, currency)}`,
    `Efectivo esperado al cierre: ${formatMoney(summary.expectedClosingCash, currency)}`,
    summary.physicalCountProvided && summary.physicalClosingCash !== undefined
      ? `Efectivo contado: ${formatMoney(summary.physicalClosingCash, currency)} (Dif: ${
          (summary.cashDifference ?? 0) > 0 ? '+' : ''
        }${formatMoney(summary.cashDifference ?? 0, currency)})`
      : 'Arqueo físico: omitido (cierre automático)',
    `Saldos digitales calculados (ENB): ${formatMoney(summary.availableDigitalTotal, currency)}`,
    summary.creditPendingTotal > 0
      ? `Crédito pendiente de acreditación: ${formatMoney(summary.creditPendingTotal, currency)}`
      : null,
  ];
  return lines.filter((l): l is string => Boolean(l)).join('\n');
}

