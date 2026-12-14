import type {
  CashMovement,
  CashMovementKind,
  CashMovementType,
  CashReferenceType,
  CashSession,
  Expense,
  ExpenseStatus,
  FinancialAccountType,
  MemberRole,
  Order,
  OrderStatus,
  PaymentMethod,
  PaymentSettlementStatus,
  PaymentSplitEntry,
  PurchaseStatus,
  Sale,
  SaleStatus,
} from './types.ts';
import {
  ALL_PAYMENT_METHODS,
  getCashDrawerSignedDelta,
  resolveAccountTypeForMethod,
  resolveSettlementStatusForMethod,
  validateSplitPaymentsInput,
  type SplitDraftInput,
} from './paymentAccounts.ts';
import {
  isValidEntityId,
  parseNonNegativeNumber,
  roundMoney,
  roundQty,
  sanitizeText,
  SCHEMA_LIMITS,
  type ValidationResult,
} from './validation.ts';

export const STAGE2_LIMITS = {
  MAX_ATOMIC_SALE_ITEMS: 15,
  SALE_NUMBER_MAX: 40,
  CASH_DESC_MAX: 240,
  EXPENSE_DESC_MAX: 200,
  EXPENSE_CAT_MAX: 80,
  ORDER_ADDRESS_MAX: 240,
  DATE_ISO_REGEX: /^\d{4}-\d{2}-\d{2}$/,
  PAYMENT_METHODS: ALL_PAYMENT_METHODS,
  SALE_STATUSES: ['completed', 'pending', 'voided'] as const satisfies readonly SaleStatus[],
  PURCHASE_STATUSES: ['registered', 'received', 'voided'] as const satisfies readonly PurchaseStatus[],
  EXPENSE_STATUSES: ['paid', 'pending', 'voided'] as const satisfies readonly ExpenseStatus[],
  ORDER_STATUSES: [
    'pending',
    'preparing',
    'ready',
    'dispatched',
    'delivered',
    'cancelled',
  ] as const satisfies readonly OrderStatus[],
} as const;

export const EXPENSE_CATEGORIES = [
  'Alquiler',
  'Servicios (luz, gas, internet)',
  'Impuestos y tasas',
  'Sueldos y cargas',
  'Fletes y envíos',
  'Mantenimiento y limpieza',
  'Marketing',
  'Varios',
] as const;

export interface CartLineDraft {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  availableStock: number;
}

export interface ValidatedSaleItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  lineTotal: number;
}

export interface ValidatedSaleInput {
  saleNumber: string;
  clientId?: string;
  clientName?: string;
  orderId?: string;
  attributedEmployeeId?: string;
  attributedEmployeeName?: string;
  paymentMethod: PaymentMethod;
  paymentSplits?: PaymentSplitEntry[];
  cashSessionId?: string;
  creditPendingAmount?: number;
  subtotal: number;
  discount: number;
  total: number;
  loyaltyPointsEarned?: number;
  loyaltyPointsRedeemed?: number;
  status: SaleStatus;
  notes?: string;
  items: ValidatedSaleItem[];
}

export function generateSaleNumber(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  return `V-${y}${m}${d}-${suffix}`;
}

export function getTodayIsoDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeCartTotals(
  items: ReadonlyArray<{ quantity: number; unitPrice: number; unitCost: number }>,
  rawDiscount: string | number
): { subtotal: number; discount: number; total: number; estimatedCost: number; estimatedProfit: number } {
  let subtotal = 0;
  let estimatedCost = 0;
  for (const item of items) {
    const qty = Math.max(0, roundQty(item.quantity));
    const price = Math.max(0, roundMoney(item.unitPrice));
    const cost = Math.max(0, roundMoney(item.unitCost));
    subtotal += roundMoney(qty * price);
    estimatedCost += roundMoney(qty * cost);
  }
  subtotal = roundMoney(subtotal);
  estimatedCost = roundMoney(estimatedCost);
  const parsedDiscount = parseNonNegativeNumber(rawDiscount) ?? 0;
  const discount = roundMoney(Math.min(subtotal, parsedDiscount));
  const total = roundMoney(Math.max(0, subtotal - discount));
  const estimatedProfit = roundMoney(total - estimatedCost);
  return { subtotal, discount, total, estimatedCost, estimatedProfit };
}

export function validateSaleInput(input: {
  saleNumber?: string;
  clientId?: string;
  clientName?: string;
  orderId?: string;
  attributedEmployeeId?: string;
  attributedEmployeeName?: string;
  paymentMethod: string;
  paymentSplits?: ReadonlyArray<SplitDraftInput>;
  cashSessionId?: string;
  actorRole?: MemberRole;
  discount: string | number;
  loyaltyPointsEarned?: number;
  loyaltyPointsRedeemed?: number;
  status?: SaleStatus;
  notes?: string;
  items: CartLineDraft[];
}): ValidationResult<ValidatedSaleInput> {
  if (input.items.length === 0) {
    return { ok: false, error: 'Agregá al menos un producto al ticket antes de cobrar.' };
  }
  if (input.items.length > STAGE2_LIMITS.MAX_ATOMIC_SALE_ITEMS) {
    return {
      ok: false,
      error: `Por seguridad transaccional podés incluir hasta ${STAGE2_LIMITS.MAX_ATOMIC_SALE_ITEMS} productos distintos por venta.`,
    };
  }

  const hasCustomSplits = Boolean(input.paymentSplits && input.paymentSplits.length > 0);
  const paymentMethod = STAGE2_LIMITS.PAYMENT_METHODS.includes(input.paymentMethod as PaymentMethod)
    ? (input.paymentMethod as PaymentMethod)
    : null;
  if (!hasCustomSplits && (!paymentMethod || paymentMethod === 'split')) {
    return { ok: false, error: 'Seleccioná un medio de pago válido.' };
  }

  const clientId = sanitizeText(input.clientId, SCHEMA_LIMITS.ID_MAX);
  const clientName = sanitizeText(input.clientName, SCHEMA_LIMITS.DISPLAY_NAME_MAX);

  if (!hasCustomSplits && paymentMethod === 'account' && !clientId) {
    return {
      ok: false,
      error: 'Para vender en cuenta corriente (fiado), seleccioná un cliente registrado.',
    };
  }
  if (clientId && !isValidEntityId(clientId)) {
    return { ok: false, error: 'El identificador del cliente no es válido.' };
  }

  const validatedItems: ValidatedSaleItem[] = [];
  const seenIds = new Set<string>();

  for (const line of input.items) {
    if (!isValidEntityId(line.productId)) {
      return { ok: false, error: 'Producto inválido en el ticket.' };
    }
    if (seenIds.has(line.productId)) {
      return { ok: false, error: 'Hay productos duplicados en el carrito.' };
    }
    seenIds.add(line.productId);

    const qty = roundQty(line.quantity);
    if (!Number.isFinite(qty) || qty <= 0 || qty > SCHEMA_LIMITS.STOCK_MAX) {
      return { ok: false, error: `Cantidad inválida para "${line.productName}".` };
    }
    if (qty > line.availableStock) {
      return {
        ok: false,
        error: `Stock insuficiente para "${line.productName}" (disponible: ${line.availableStock}).`,
      };
    }

    const unitPrice = roundMoney(line.unitPrice);
    const unitCost = roundMoney(line.unitCost);
    if (unitPrice < 0 || unitCost < 0) {
      return { ok: false, error: `Precio inválido para "${line.productName}".` };
    }

    validatedItems.push({
      productId: line.productId,
      productName: sanitizeText(line.productName, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'Producto',
      quantity: qty,
      unitPrice,
      unitCost,
      lineTotal: roundMoney(qty * unitPrice),
    });
  }

  const rawDiscount = parseNonNegativeNumber(input.discount);
  if (rawDiscount === null) {
    return { ok: false, error: 'El descuento debe ser mayor o igual a 0.' };
  }

  const totals = computeCartTotals(validatedItems, rawDiscount);
  if (rawDiscount > totals.subtotal) {
    return { ok: false, error: 'El descuento no puede superar el subtotal de la venta.' };
  }

  const saleNumber =
    sanitizeText(input.saleNumber, STAGE2_LIMITS.SALE_NUMBER_MAX) || generateSaleNumber();
  const notes = sanitizeText(input.notes, SCHEMA_LIMITS.NOTES_MAX);
  const status: SaleStatus = input.status ?? 'completed';
  const orderId = sanitizeText(input.orderId, SCHEMA_LIMITS.ID_MAX);
  if (orderId && !isValidEntityId(orderId)) {
    return { ok: false, error: 'El identificador del pedido vinculado no es válido.' };
  }
  const attributedEmployeeId = sanitizeText(input.attributedEmployeeId, SCHEMA_LIMITS.ID_MAX);
  if (attributedEmployeeId && !isValidEntityId(attributedEmployeeId)) {
    return { ok: false, error: 'El identificador del empleado vendedor no es válido.' };
  }
  const attributedEmployeeName = sanitizeText(
    input.attributedEmployeeName,
    SCHEMA_LIMITS.DISPLAY_NAME_MAX
  );

  let finalPaymentMethod: PaymentMethod = paymentMethod ?? 'cash';
  let validatedSplits: PaymentSplitEntry[] | undefined;
  let creditPendingAmount: number | undefined;

  if (hasCustomSplits && input.paymentSplits) {
    const splitRes = validateSplitPaymentsInput({
      splits: input.paymentSplits,
      expectedTotal: totals.total,
      clientId: clientId || undefined,
      actorRole: input.actorRole,
    });
    if (!splitRes.ok) {
      return splitRes;
    }
    finalPaymentMethod = splitRes.value.primaryMethod;
    validatedSplits = splitRes.value.splits;
    if (splitRes.value.accountDebtTotal > 0) {
      creditPendingAmount = splitRes.value.accountDebtTotal;
    }
  } else {
    const singleMethod = finalPaymentMethod as Exclude<PaymentMethod, 'split'>;
    validatedSplits = [
      {
        id: 'single',
        method: singleMethod,
        amount: totals.total,
        accountType: resolveAccountTypeForMethod(singleMethod),
        settlementStatus: resolveSettlementStatusForMethod(singleMethod),
      },
    ];
    if (singleMethod === 'account') {
      creditPendingAmount = totals.total;
    }
  }

  const cashSessionId = sanitizeText(input.cashSessionId, SCHEMA_LIMITS.ID_MAX);
  if (cashSessionId && !isValidEntityId(cashSessionId)) {
    return { ok: false, error: 'El identificador del turno de caja no es válido.' };
  }

  return {
    ok: true,
    value: {
      saleNumber,
      ...(clientId ? { clientId } : {}),
      ...(clientName ? { clientName } : {}),
      ...(orderId ? { orderId } : {}),
      ...(attributedEmployeeId ? { attributedEmployeeId } : {}),
      ...(attributedEmployeeName ? { attributedEmployeeName } : {}),
      paymentMethod: finalPaymentMethod,
      ...(validatedSplits ? { paymentSplits: validatedSplits } : {}),
      ...(cashSessionId ? { cashSessionId } : {}),
      ...(creditPendingAmount !== undefined ? { creditPendingAmount } : {}),
      subtotal: totals.subtotal,
      discount: totals.discount,
      total: totals.total,
      ...(input.loyaltyPointsEarned !== undefined && input.loyaltyPointsEarned >= 0
        ? { loyaltyPointsEarned: Math.round(input.loyaltyPointsEarned) }
        : {}),
      ...(input.loyaltyPointsRedeemed !== undefined && input.loyaltyPointsRedeemed >= 0
        ? { loyaltyPointsRedeemed: Math.round(input.loyaltyPointsRedeemed) }
        : {}),
      status,
      ...(notes ? { notes } : {}),
      items: validatedItems,
    },
  };
}

export interface CashSessionSummary {
  openingAmount: number;
  totalIncome: number;
  totalExpense: number;
  expectedAmount: number;
}

export function computeCashSessionSummary(
  openingAmount: number,
  movements: ReadonlyArray<
    Pick<CashMovement, 'type' | 'amount'> &
      Partial<Pick<CashMovement, 'accountType' | 'targetAccountType' | 'movementKind' | 'referenceType'>>
  >
): CashSessionSummary {
  let totalIncome = 0;
  let totalExpense = 0;
  for (const m of movements) {
    const delta = getCashDrawerSignedDelta(m as CashMovement);
    if (delta > 0) {
      totalIncome += delta;
    } else if (delta < 0) {
      totalExpense += Math.abs(delta);
    }
  }
  const safeOpening = roundMoney(Math.max(0, openingAmount));
  const safeIncome = roundMoney(totalIncome);
  const safeExpense = roundMoney(totalExpense);
  const expectedAmount = roundMoney(Math.max(0, safeOpening + safeIncome - safeExpense));

  return {
    openingAmount: safeOpening,
    totalIncome: safeIncome,
    totalExpense: safeExpense,
    expectedAmount,
  };
}

export interface ValidatedCashMovementInput {
  sessionId: string;
  type: CashMovementType;
  amount: number;
  description: string;
  referenceType: CashReferenceType;
  referenceId?: string;
  accountType?: FinancialAccountType;
  targetAccountType?: FinancialAccountType;
  paymentMethod?: PaymentMethod;
  movementKind?: CashMovementKind;
  settlementStatus?: PaymentSettlementStatus;
}

export function validateCashMovementInput(input: {
  sessionId: string;
  type: CashMovementType;
  amount: string | number;
  description: string;
  referenceType?: CashReferenceType;
  referenceId?: string;
  accountType?: FinancialAccountType;
  targetAccountType?: FinancialAccountType;
  paymentMethod?: PaymentMethod;
  movementKind?: CashMovementKind;
  settlementStatus?: PaymentSettlementStatus;
}): ValidationResult<ValidatedCashMovementInput> {
  if (!isValidEntityId(input.sessionId)) {
    return { ok: false, error: 'No hay una sesión de caja abierta válida.' };
  }
  const amount = parseNonNegativeNumber(input.amount);
  if (amount === null || amount <= 0 || amount > SCHEMA_LIMITS.PRICE_MAX) {
    return { ok: false, error: 'El monto del movimiento debe ser mayor a 0.' };
  }
  const description = sanitizeText(input.description, STAGE2_LIMITS.CASH_DESC_MAX);
  if (!description) {
    return { ok: false, error: 'Ingresá una descripción para el movimiento de caja.' };
  }
  const referenceId = sanitizeText(input.referenceId, SCHEMA_LIMITS.ID_MAX);

  return {
    ok: true,
    value: {
      sessionId: input.sessionId,
      type: input.type,
      amount: roundMoney(amount),
      description,
      referenceType: input.referenceType ?? 'manual',
      ...(referenceId && isValidEntityId(referenceId) ? { referenceId } : {}),
      ...(input.accountType ? { accountType: input.accountType } : {}),
      ...(input.targetAccountType ? { targetAccountType: input.targetAccountType } : {}),
      ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
      ...(input.movementKind ? { movementKind: input.movementKind } : {}),
      ...(input.settlementStatus ? { settlementStatus: input.settlementStatus } : {}),
    },
  };
}

export interface PurchaseLineDraft {
  productId: string;
  productName: string;
  quantity: number;
  unitCost: number;
}

export interface ValidatedPurchaseInput {
  supplierId?: string;
  supplierName?: string;
  total: number;
  status: PurchaseStatus;
  paymentStatus: 'paid' | 'pending';
  paidAmount: number;
  dueDate?: string;
  notes?: string;
  items: PurchaseLineDraft[];
}

export function validatePurchaseInput(input: {
  supplierId?: string;
  supplierName?: string;
  manualTotal?: string | number;
  status: PurchaseStatus;
  paymentStatus?: 'paid' | 'pending';
  dueDate?: string;
  notes?: string;
  items: PurchaseLineDraft[];
}): ValidationResult<ValidatedPurchaseInput> {
  const supplierId = sanitizeText(input.supplierId, SCHEMA_LIMITS.ID_MAX);
  const supplierName = sanitizeText(input.supplierName, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
  if (supplierId && !isValidEntityId(supplierId)) {
    return { ok: false, error: 'Identificador de proveedor inválido.' };
  }
  if (input.items.length > STAGE2_LIMITS.MAX_ATOMIC_SALE_ITEMS) {
    return {
      ok: false,
      error: `Podés ingresar hasta ${STAGE2_LIMITS.MAX_ATOMIC_SALE_ITEMS} productos por compra.`,
    };
  }

  let computedTotal = 0;
  const cleanItems: PurchaseLineDraft[] = [];

  for (const item of input.items) {
    if (!isValidEntityId(item.productId)) {
      return { ok: false, error: 'Producto inválido en la compra.' };
    }
    const qty = roundQty(item.quantity);
    const cost = roundMoney(item.unitCost);
    if (qty <= 0 || cost < 0) {
      return { ok: false, error: `Revisá cantidad y costo de "${item.productName}".` };
    }
    computedTotal += roundMoney(qty * cost);
    cleanItems.push({
      productId: item.productId,
      productName: sanitizeText(item.productName, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'Producto',
      quantity: qty,
      unitCost: cost,
    });
  }

  let finalTotal = roundMoney(computedTotal);
  if (cleanItems.length === 0) {
    const manual = parseNonNegativeNumber(input.manualTotal ?? '');
    if (manual === null || manual <= 0 || manual > SCHEMA_LIMITS.PRICE_MAX) {
      return {
        ok: false,
        error: 'Agregá al menos un producto para reponer stock o ingresá un monto total válido.',
      };
    }
    finalTotal = roundMoney(manual);
  }

  const dueDate = input.dueDate?.trim() || '';
  if (dueDate && !STAGE2_LIMITS.DATE_ISO_REGEX.test(dueDate)) {
    return { ok: false, error: 'La fecha de vencimiento de pago debe tener formato AAAA-MM-DD.' };
  }

  const paymentStatus: 'paid' | 'pending' = input.paymentStatus === 'pending' ? 'pending' : 'paid';
  const paidAmount = paymentStatus === 'paid' ? finalTotal : 0;

  const rawNotes = sanitizeText(input.notes, SCHEMA_LIMITS.NOTES_MAX);
  const itemsSummary =
    cleanItems.length > 0
      ? cleanItems.map((i) => `${i.productName} x${i.quantity}`).join(', ')
      : '';
  const combinedNotes = sanitizeText(
    [itemsSummary, rawNotes].filter(Boolean).join(' · '),
    SCHEMA_LIMITS.NOTES_MAX
  );

  return {
    ok: true,
    value: {
      ...(supplierId ? { supplierId } : {}),
      ...(supplierName ? { supplierName } : {}),
      total: finalTotal,
      status: input.status,
      paymentStatus,
      paidAmount,
      ...(dueDate ? { dueDate } : {}),
      ...(combinedNotes ? { notes: combinedNotes } : {}),
      items: cleanItems,
    },
  };
}

export interface ValidatedExpenseInput {
  description: string;
  category: string;
  amount: number;
  expenseDate: string;
  dueDate?: string;
  paymentMethod?: PaymentMethod;
  status: ExpenseStatus;
  notes?: string;
}

export function validateExpenseInput(input: {
  description: string;
  category: string;
  amount: string | number;
  expenseDate: string;
  dueDate?: string;
  paymentMethod?: PaymentMethod;
  status: ExpenseStatus;
  notes?: string;
}): ValidationResult<ValidatedExpenseInput> {
  const description = sanitizeText(input.description, STAGE2_LIMITS.EXPENSE_DESC_MAX);
  if (!description) {
    return { ok: false, error: 'Ingresá la descripción del gasto.' };
  }
  const category = sanitizeText(input.category, STAGE2_LIMITS.EXPENSE_CAT_MAX);
  if (!category) {
    return { ok: false, error: 'Seleccioná una categoría de gasto.' };
  }
  const amount = parseNonNegativeNumber(input.amount);
  if (amount === null || amount <= 0 || amount > SCHEMA_LIMITS.PRICE_MAX) {
    return { ok: false, error: 'El monto del gasto debe ser mayor a 0.' };
  }
  const expenseDate = input.expenseDate.trim();
  if (!STAGE2_LIMITS.DATE_ISO_REGEX.test(expenseDate)) {
    return { ok: false, error: 'La fecha del gasto debe tener formato AAAA-MM-DD.' };
  }
  const dueDate = input.dueDate?.trim() || '';
  if (dueDate && !STAGE2_LIMITS.DATE_ISO_REGEX.test(dueDate)) {
    return { ok: false, error: 'La fecha de vencimiento debe tener formato AAAA-MM-DD.' };
  }
  const notes = sanitizeText(input.notes, SCHEMA_LIMITS.NOTES_MAX);

  return {
    ok: true,
    value: {
      description,
      category,
      amount: roundMoney(amount),
      expenseDate,
      ...(dueDate ? { dueDate } : {}),
      ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
      status: input.status,
      ...(notes ? { notes } : {}),
    },
  };
}

export interface ValidatedOrderInput {
  clientId?: string;
  clientName: string;
  deliveryAddress?: string;
  status: OrderStatus;
  total: number;
  deliveryDate?: string;
  notes?: string;
}

export function validateOrderInput(input: {
  clientId?: string;
  clientName: string;
  deliveryAddress?: string;
  total: string | number;
  deliveryDate?: string;
  notes?: string;
}): ValidationResult<ValidatedOrderInput> {
  const clientId = sanitizeText(input.clientId, SCHEMA_LIMITS.ID_MAX);
  const clientName = sanitizeText(input.clientName, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
  if (!clientName) {
    return { ok: false, error: 'Ingresá el nombre del cliente para el pedido.' };
  }
  if (clientId && !isValidEntityId(clientId)) {
    return { ok: false, error: 'Identificador de cliente inválido.' };
  }
  const total = parseNonNegativeNumber(input.total);
  if (total === null || total > SCHEMA_LIMITS.PRICE_MAX) {
    return { ok: false, error: 'Ingresá un importe total válido.' };
  }
  const deliveryDate = input.deliveryDate?.trim() || '';
  if (deliveryDate && !STAGE2_LIMITS.DATE_ISO_REGEX.test(deliveryDate)) {
    return { ok: false, error: 'La fecha de entrega debe tener formato AAAA-MM-DD.' };
  }
  const deliveryAddress = sanitizeText(input.deliveryAddress, STAGE2_LIMITS.ORDER_ADDRESS_MAX);
  const notes = sanitizeText(input.notes, SCHEMA_LIMITS.NOTES_MAX);

  return {
    ok: true,
    value: {
      ...(clientId ? { clientId } : {}),
      clientName,
      ...(deliveryAddress ? { deliveryAddress } : {}),
      status: 'pending',
      total: roundMoney(total),
      ...(deliveryDate ? { deliveryDate } : {}),
      ...(notes ? { notes } : {}),
    },
  };
}

export function getNextOrderStatuses(current: OrderStatus): OrderStatus[] {
  switch (current) {
    case 'pending':
      return ['preparing', 'ready', 'dispatched', 'delivered', 'cancelled'];
    case 'preparing':
      return ['ready', 'dispatched', 'delivered', 'cancelled'];
    case 'ready':
      return ['dispatched', 'delivered', 'cancelled'];
    case 'dispatched':
      return ['delivered', 'cancelled'];
    case 'delivered':
    case 'cancelled':
    default:
      return [];
  }
}

export interface Stage2DashboardSummary {
  todaySalesCount: number;
  todaySalesTotal: number;
  recentSalesTotal: number;
  openSession: CashSession | null;
  pendingOrdersCount: number;
  paidExpensesTotal: number;
}

export function computeStage2DashboardSummary(params: {
  sales: Sale[];
  cashSessions: CashSession[];
  orders: Order[];
  expenses: Expense[];
  now?: Date;
}): Stage2DashboardSummary {
  const now = params.now ?? new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  let todaySalesCount = 0;
  let todaySalesTotal = 0;
  let recentSalesTotal = 0;

  for (const s of params.sales) {
    if (s.status === 'voided') continue;
    recentSalesTotal += s.total;
    const ts = s.createdAt?.getTime() ?? 0;
    if (ts >= startOfDay) {
      todaySalesCount += 1;
      todaySalesTotal += s.total;
    }
  }

  const openSession = params.cashSessions.find((c) => c.status === 'open') ?? null;
  const pendingOrdersCount = params.orders.filter(
    (o) => o.status !== 'delivered' && o.status !== 'cancelled'
  ).length;
  const paidExpensesTotal = params.expenses
    .filter((e) => e.status === 'paid')
    .reduce((acc, e) => acc + e.amount, 0);

  return {
    todaySalesCount,
    todaySalesTotal: roundMoney(todaySalesTotal),
    recentSalesTotal: roundMoney(recentSalesTotal),
    openSession,
    pendingOrdersCount,
    paidExpensesTotal: roundMoney(paidExpensesTotal),
  };
}
