import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  Copy,
  Lock,
  PackagePlus,
  Plus,
  Receipt,
  Trash2,
  Truck,
  Unlock,
  Wallet,
} from 'lucide-react';
import {
  canManageOperations,
  EXPENSE_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PURCHASE_STATUS_LABELS,
  type Business,
  type CashMovement,
  type CashMovementKind,
  type CashReferenceType,
  type CashSession,
  type CashShiftType,
  type Expense,
  type ExpenseStatus,
  type FinancialAccountType,
  type MemberRole,
  type PaymentMethod,
  type Product,
  type Purchase,
  type PurchaseStatus,
  type Sale,
  type SaleItem,
  type ShiftAutoSummarySnapshot,
  type Supplier,
} from '../domain/types';
import {
  formatMoney,
  formatQuantity,
  parseNonNegativeNumber,
  roundMoney,
  SCHEMA_LIMITS,
} from '../domain/validation';
import {
  EXPENSE_CATEGORIES,
  getTodayIsoDate,
  STAGE2_LIMITS,
  validateExpenseInput,
  validatePurchaseInput,
  type PurchaseLineDraft,
} from '../domain/stage2Validation';
import {
  buildShiftClosingTextSummary,
  CASH_MOVEMENT_KIND_LABELS,
  CASH_SHIFT_LABELS,
  computeDailyConsolidatedShiftsSummary,
  computeShiftFinancialSummary,
  DIRECT_PAYMENT_METHODS,
  FINANCIAL_ACCOUNT_SHORT_LABELS,
  FINANCIAL_ACCOUNTS_ORDERED,
  getPreviousClosedCashSession,
  getSuggestedContinuityOpeningAmount,
  isInternalTransferMovement,
  matchSalesToCashSession,
  resolveCashSessionShiftLabel,
  validateExtendedCashMovementInput,
  type ValidatedExtendedCashMovement,
} from '../domain/paymentAccounts';
import { buildRestockSuggestions } from '../domain/stage5Tools';
import {
  closeCashSession,
  createCashMovement,
  createExpense,
  createPurchaseTransaction,
  markPurchasePaid,
  openCashSession,
  receivePurchaseTransaction,
  subscribeCashMovements,
  updateExpenseStatus,
  updatePurchaseStatus,
} from '../firebase/financeService';
import { listSaleItems } from '../firebase/salesService';
import { getFriendlyErrorMessage } from '../firebase/errors';
import type { AppTab } from './AppShell';
import {
  isOfflineContingencyNetworkError,
  type OfflineQueuedOperation,
} from '../domain/offlineContingency';
import type {
  ValidatedCashMovementInput,
  ValidatedExpenseInput,
} from '../domain/stage2Validation';

interface CashFinanceViewProps {
  business: Business;
  userId: string;
  userDisplayName?: string;
  role: MemberRole;
  products: Product[];
  suppliers: Supplier[];
  cashSessions: CashSession[];
  purchases: Purchase[];
  expenses: Expense[];
  sales?: Sale[];
  isOnline?: boolean;
  isolatedMode?: boolean;
  isolatedMovements?: CashMovement[];
  isolatedSaleItemsBySaleId?: Record<string, SaleItem[]>;
  onIsolatedOpenSession?: (payload: {
    openingAmount: number;
    shiftType: CashShiftType;
    shiftLabel?: string;
    openedByName?: string;
    previousSessionId?: string;
    previousClosingAmount?: number;
  }) => void;
  onIsolatedCreateMovement?: (input: ValidatedExtendedCashMovement) => void;
  onIsolatedCloseSession?: (payload: {
    sessionId: string;
    expectedAmount: number;
    closingAmount: number | null;
    physicalCountProvided: boolean;
    closedByName?: string;
    closingNotes?: string;
    autoSummarySnapshot: ShiftAutoSummarySnapshot;
  }) => void;
  onQueueOfflineCashMovement?: (input: ValidatedCashMovementInput) => OfflineQueuedOperation;
  onQueueOfflineExpense?: (
    input: ValidatedExpenseInput,
    payFromCashSessionId: string | null
  ) => OfflineQueuedOperation;
  onOpenOfflineCenter?: () => void;
  onRefreshCounts: () => Promise<void>;
  onNavigateTab?: (tab: AppTab) => void;
}

type FinanceSubTab = 'cash' | 'purchases' | 'expenses';

const CASH_REF_LABELS: Record<CashReferenceType, string> = {
  manual: 'Ingreso / Manual',
  sale: 'Venta POS',
  purchase: 'Compra',
  expense: 'Gasto',
  return: 'Devolución',
  staff_payment: 'Pago a personal',
  withdrawal: 'Retiro',
  transfer: 'Transferencia interna',
  debt_collection: 'Cobro cuenta corriente',
};

const OPERABLE_ACCOUNTS: ReadonlyArray<FinancialAccountType> = FINANCIAL_ACCOUNTS_ORDERED.filter(
  (acc) => acc !== 'credit_pending'
);

function formatDateTime(date: Date | null | undefined): string {
  if (!date) return 'Recién';
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export const CashFinanceView: React.FC<CashFinanceViewProps> = ({
  business,
  userId,
  userDisplayName,
  role,
  products,
  suppliers,
  cashSessions,
  purchases,
  expenses,
  sales = [],
  isOnline = true,
  isolatedMode = false,
  isolatedMovements = [],
  isolatedSaleItemsBySaleId,
  onIsolatedOpenSession,
  onIsolatedCreateMovement,
  onIsolatedCloseSession,
  onQueueOfflineCashMovement,
  onQueueOfflineExpense,
  onOpenOfflineCenter,
  onRefreshCounts,
  onNavigateTab,
}) => {
  const [subTab, setSubTab] = useState<FinanceSubTab>('cash');
  const canOperateAdmin = canManageOperations(role);

  const openSession = useMemo(
    () => cashSessions.find((s) => s.status === 'open') ?? null,
    [cashSessions]
  );
  const closedSessions = useMemo(
    () => cashSessions.filter((s) => s.status === 'closed'),
    [cashSessions]
  );
  const previousClosedSession = useMemo(
    () => getPreviousClosedCashSession(closedSessions),
    [closedSessions]
  );
  const suggestedContinuityAmount = useMemo(
    () => getSuggestedContinuityOpeningAmount(previousClosedSession),
    [previousClosedSession]
  );

  // Cash Register State
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [fetchedSaleItemsMap, setFetchedSaleItemsMap] = useState<Record<string, SaleItem[]>>({});
  const [shiftType, setShiftType] = useState<CashShiftType>(() =>
    new Date().getHours() < 14 ? 'morning' : 'afternoon'
  );
  const [shiftLabelCustom, setShiftLabelCustom] = useState('');
  const [openedByNameInput, setOpenedByNameInput] = useState(userDisplayName || '');
  const [usePreviousContinuity, setUsePreviousContinuity] = useState(true);
  const lastContinuityRef = useRef<string | null>(null);
  const [openingInput, setOpeningInput] = useState('0');

  const [includePhysicalCount, setIncludePhysicalCount] = useState(false);
  const [closingInput, setClosingInput] = useState('');
  const [closedByNameInput, setClosedByNameInput] = useState(userDisplayName || '');
  const [closingNotes, setClosingNotes] = useState('');
  const [cashBusy, setCashBusy] = useState(false);
  const [cashError, setCashError] = useState<string | null>(null);
  const [cashOfflineNotice, setCashOfflineNotice] = useState<string | null>(null);

  // Unified Single-Entry Movement State
  const [movKind, setMovKind] =
    useState<Exclude<CashMovementKind, 'sale_income' | 'return'>>('additional_income');
  const [movAccount, setMovAccount] = useState<FinancialAccountType>('cash_drawer');
  const [movTargetAccount, setMovTargetAccount] = useState<FinancialAccountType>('mercadopago');
  const [movAmount, setMovAmount] = useState('');
  const [movDesc, setMovDesc] = useState('');
  const [copiedSummaryId, setCopiedSummaryId] = useState<string | null>(null);

  useEffect(() => {
    if (openSession || !previousClosedSession) return;
    if (lastContinuityRef.current !== previousClosedSession.id) {
      lastContinuityRef.current = previousClosedSession.id;
      if (usePreviousContinuity) {
        setOpeningInput(String(suggestedContinuityAmount));
      }
    }
  }, [openSession, previousClosedSession, suggestedContinuityAmount, usePreviousContinuity]);

  useEffect(() => {
    if (isolatedMode) {
      return;
    }
    if (!openSession) {
      setMovements([]);
      return;
    }
    const unsub = subscribeCashMovements(
      business.id,
      openSession.id,
      (list) => setMovements(list),
      (err) => setCashError(getFriendlyErrorMessage(err))
    );
    return unsub;
  }, [business.id, openSession, isolatedMode]);

  const activeMovements = useMemo(() => {
    if (!openSession) return [];
    if (isolatedMode) {
      return isolatedMovements.filter((m) => m.sessionId === openSession.id);
    }
    return movements;
  }, [isolatedMode, isolatedMovements, movements, openSession]);

  const openShiftSales = useMemo(
    () => (openSession ? matchSalesToCashSession(openSession, sales) : []),
    [openSession, sales]
  );

  useEffect(() => {
    if (!openSession || isolatedMode || !isOnline || openShiftSales.length === 0) return;
    const missing = openShiftSales
      .filter((s) => !fetchedSaleItemsMap[s.id])
      .slice(0, 30);
    if (missing.length === 0) return;

    let cancelled = false;
    void Promise.all(
      missing.map(async (s) => {
        try {
          const items = await listSaleItems(business.id, s.id);
          return [s.id, items] as const;
        } catch {
          return [s.id, [] as SaleItem[]] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      setFetchedSaleItemsMap((prev) => {
        const next = { ...prev };
        for (const [id, items] of entries) {
          next[id] = items;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [business.id, openSession, isolatedMode, isOnline, openShiftSales, fetchedSaleItemsMap]);

  const effectiveSaleItemsMap = isolatedMode
    ? isolatedSaleItemsBySaleId ?? {}
    : fetchedSaleItemsMap;

  const parsedClosing = parseNonNegativeNumber(closingInput);

  const shiftSummary = useMemo(() => {
    if (!openSession) return null;
    return computeShiftFinancialSummary({
      session: openSession,
      movements: activeMovements,
      sales,
      saleItemsBySaleId: effectiveSaleItemsMap,
      physicalCountInput: includePhysicalCount && parsedClosing !== null ? parsedClosing : null,
      closedByName: closedByNameInput.trim() || userDisplayName || undefined,
    });
  }, [
    openSession,
    activeMovements,
    sales,
    effectiveSaleItemsMap,
    includePhysicalCount,
    parsedClosing,
    closedByNameInput,
    userDisplayName,
  ]);

  const dailySummary = useMemo(() => {
    const allKnownMovements = isolatedMode ? isolatedMovements : activeMovements;
    return computeDailyConsolidatedShiftsSummary({
      dateIso: getTodayIsoDate(),
      sessions: cashSessions,
      movements: allKnownMovements,
      sales,
    });
  }, [isolatedMode, isolatedMovements, activeMovements, cashSessions, sales]);

  const closingDiff =
    includePhysicalCount && parsedClosing !== null && shiftSummary
      ? roundMoney(parsedClosing - shiftSummary.expectedClosingCash)
      : null;

  const handleOpenCash = async (e: React.FormEvent) => {
    e.preventDefault();
    setCashError(null);
    if (!isOnline && !isolatedMode) {
      setCashError('Abrir un turno de caja requiere conexión a internet verificada.');
      return;
    }
    const amount = parseNonNegativeNumber(openingInput);
    if (amount === null || amount > SCHEMA_LIMITS.PRICE_MAX) {
      setCashError('Ingresá un fondo inicial válido mayor o igual a 0.');
      return;
    }
    if (shiftType === 'custom' && !shiftLabelCustom.trim()) {
      setCashError('Ingresá un nombre para el turno personalizado (ej: Turno noche).');
      return;
    }
    const label =
      shiftType === 'custom' ? shiftLabelCustom.trim() : CASH_SHIFT_LABELS[shiftType];
    const continuityProps =
      previousClosedSession && usePreviousContinuity
        ? {
            previousSessionId: previousClosedSession.id,
            previousClosingAmount: suggestedContinuityAmount,
          }
        : {};

    if (isolatedMode && onIsolatedOpenSession) {
      onIsolatedOpenSession({
        openingAmount: amount,
        shiftType,
        shiftLabel: label,
        openedByName: openedByNameInput.trim() || userDisplayName || undefined,
        ...continuityProps,
      });
      setShiftLabelCustom('');
      setIncludePhysicalCount(false);
      setClosingInput('');
      setClosingNotes('');
      return;
    }

    setCashBusy(true);
    try {
      await openCashSession(business.id, userId, amount, role, {
        shiftType,
        shiftLabel: label,
        openedByName: openedByNameInput.trim() || userDisplayName || undefined,
        ...continuityProps,
      });
      setOpeningInput('0');
      setShiftLabelCustom('');
      setIncludePhysicalCount(false);
      setClosingInput('');
      setClosingNotes('');
      await onRefreshCounts();
    } catch (err) {
      setCashError(getFriendlyErrorMessage(err));
    } finally {
      setCashBusy(false);
    }
  };

  const handleAddCashMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openSession) return;
    setCashError(null);
    setCashOfflineNotice(null);

    const parsed = validateExtendedCashMovementInput({
      sessionId: openSession.id,
      movementKind: movKind,
      amount: movAmount,
      description: movDesc,
      accountType: movAccount,
      targetAccountType: movKind === 'internal_transfer' ? movTargetAccount : undefined,
    });
    if (!parsed.ok) {
      setCashError(parsed.error);
      return;
    }

    if (isolatedMode && onIsolatedCreateMovement) {
      onIsolatedCreateMovement(parsed.value);
      setMovAmount('');
      setMovDesc('');
      return;
    }

    if (!isOnline) {
      if (!onQueueOfflineCashMovement) {
        setCashError('Sin conexión y el modo contingencia no está disponible.');
        return;
      }
      onQueueOfflineCashMovement(parsed.value);
      setMovAmount('');
      setMovDesc('');
      setCashOfflineNotice(
        'Movimiento guardado localmente · Pendiente de sincronización con el turno abierto.'
      );
      return;
    }
    setCashBusy(true);
    try {
      await createCashMovement(business.id, userId, parsed.value, role);
      setMovAmount('');
      setMovDesc('');
    } catch (err) {
      if (isOfflineContingencyNetworkError(err) && onQueueOfflineCashMovement) {
        onQueueOfflineCashMovement(parsed.value);
        setMovAmount('');
        setMovDesc('');
        setCashOfflineNotice(
          'Movimiento guardado localmente · Pendiente de sincronización con el turno abierto.'
        );
      } else {
        setCashError(getFriendlyErrorMessage(err));
      }
    } finally {
      setCashBusy(false);
    }
  };

  const handleCloseCash = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openSession || !shiftSummary) return;
    setCashError(null);
    if (!isOnline && !isolatedMode) {
      setCashError('Cerrar el turno de caja requiere conexión a internet verificada.');
      return;
    }

    let physicalAmount: number | null = null;
    if (includePhysicalCount) {
      const amount = parseNonNegativeNumber(closingInput);
      if (amount === null || amount > SCHEMA_LIMITS.PRICE_MAX) {
        setCashError('Ingresá un efectivo contado válido o desactivá el conteo físico opcional.');
        return;
      }
      physicalAmount = amount;
    }

    const finalSummary = computeShiftFinancialSummary({
      session: openSession,
      movements: activeMovements,
      sales,
      saleItemsBySaleId: effectiveSaleItemsMap,
      physicalCountInput: physicalAmount,
      closedByName: closedByNameInput.trim() || userDisplayName || undefined,
      now: new Date(),
    });

    if (isolatedMode && onIsolatedCloseSession) {
      onIsolatedCloseSession({
        sessionId: openSession.id,
        expectedAmount: finalSummary.expectedClosingCash,
        closingAmount: physicalAmount,
        physicalCountProvided: includePhysicalCount && physicalAmount !== null,
        closedByName: closedByNameInput.trim() || userDisplayName || undefined,
        closingNotes: closingNotes.trim() || undefined,
        autoSummarySnapshot: finalSummary.snapshot,
      });
      setClosingInput('');
      setIncludePhysicalCount(false);
      setClosingNotes('');
      return;
    }

    setCashBusy(true);
    try {
      await closeCashSession(
        business.id,
        userId,
        openSession.id,
        finalSummary.expectedClosingCash,
        physicalAmount,
        role,
        {
          physicalCountProvided: includePhysicalCount && physicalAmount !== null,
          closedByName: closedByNameInput.trim() || userDisplayName || undefined,
          closingNotes: closingNotes.trim() || undefined,
          autoSummarySnapshot: finalSummary.snapshot,
        }
      );
      setClosingInput('');
      setIncludePhysicalCount(false);
      setClosingNotes('');
      await onRefreshCounts();
    } catch (err) {
      setCashError(getFriendlyErrorMessage(err));
    } finally {
      setCashBusy(false);
    }
  };

  const handleCopyShiftSummary = async (summaryText: string, id: string) => {
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopiedSummaryId(id);
      setTimeout(() => setCopiedSummaryId((cur) => (cur === id ? null : cur)), 2500);
    } catch {
      setCopiedSummaryId(null);
    }
  };

  // Purchases State
  const [supplierId, setSupplierId] = useState('');
  const [purchaseProductId, setPurchaseProductId] = useState('');
  const [purchaseQty, setPurchaseQty] = useState('1');
  const [purchaseCost, setPurchaseCost] = useState('');
  const [purchaseItems, setPurchaseItems] = useState<PurchaseLineDraft[]>([]);
  const [manualPurchaseTotal, setManualPurchaseTotal] = useState('');
  const [purchaseStatus, setPurchaseStatus] = useState<PurchaseStatus>('received');
  const [purchasePaymentStatus, setPurchasePaymentStatus] = useState<'paid' | 'pending'>('paid');
  const [purchaseDueDate, setPurchaseDueDate] = useState('');
  const [updateProductCost, setUpdateProductCost] = useState(true);
  const [purchasePayCash, setPurchasePayCash] = useState(false);
  const [purchaseNotes, setPurchaseNotes] = useState('');
  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const [purchaseActionId, setPurchaseActionId] = useState<string | null>(null);
  const [confirmVoidPurchaseId, setConfirmVoidPurchaseId] = useState<string | null>(null);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);

  const restockSuggestions = useMemo(
    () => buildRestockSuggestions(products, business.lowStockThreshold),
    [products, business.lowStockThreshold]
  );

  const handleLoadRestockSuggestions = () => {
    if (restockSuggestions.length === 0) return;
    setPurchaseError(null);
    const lines: PurchaseLineDraft[] = restockSuggestions
      .slice(0, STAGE2_LIMITS.MAX_ATOMIC_SALE_ITEMS)
      .map((s) => ({
        productId: s.productId,
        productName: s.productName,
        quantity: s.suggestedQty,
        unitCost: s.unitCost,
      }));
    setPurchaseItems(lines);
    setPurchaseNotes((prev) => prev || 'Reposición automática de stock mínimo');
  };

  const handleSelectPurchaseProduct = (pid: string) => {
    setPurchaseProductId(pid);
    const p = activeProducts.find((x) => x.id === pid);
    if (p) {
      setPurchaseCost(String(p.costPrice));
    }
  };

  const handleAddPurchaseLine = () => {
    setPurchaseError(null);
    const prod = activeProducts.find((p) => p.id === purchaseProductId);
    if (!prod) {
      setPurchaseError('Seleccioná un producto para sumar a la compra.');
      return;
    }
    const qty = parseNonNegativeNumber(purchaseQty);
    const cost = parseNonNegativeNumber(purchaseCost || String(prod.costPrice));
    if (qty === null || qty <= 0) {
      setPurchaseError('La cantidad comprada debe ser mayor a 0.');
      return;
    }
    if (cost === null) {
      setPurchaseError('El costo unitario debe ser mayor o igual a 0.');
      return;
    }
    setPurchaseItems((prev) => {
      const exists = prev.find((i) => i.productId === prod.id);
      if (exists) {
        return prev.map((i) =>
          i.productId === prod.id
            ? { ...i, quantity: i.quantity + qty, unitCost: cost }
            : i
        );
      }
      if (prev.length >= STAGE2_LIMITS.MAX_ATOMIC_SALE_ITEMS) {
        setPurchaseError(`Máximo ${STAGE2_LIMITS.MAX_ATOMIC_SALE_ITEMS} productos por compra.`);
        return prev;
      }
      return [
        ...prev,
        {
          productId: prod.id,
          productName: prod.name,
          quantity: qty,
          unitCost: cost,
        },
      ];
    });
    setPurchaseProductId('');
    setPurchaseQty('1');
    setPurchaseCost('');
  };

  const computedPurchaseTotal = useMemo(
    () =>
      purchaseItems.length > 0
        ? roundMoney(purchaseItems.reduce((acc, i) => acc + i.quantity * i.unitCost, 0))
        : parseNonNegativeNumber(manualPurchaseTotal) ?? 0,
    [purchaseItems, manualPurchaseTotal]
  );

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setPurchaseError(null);
    const sup = suppliers.find((s) => s.id === supplierId);
    const parsed = validatePurchaseInput({
      supplierId: sup?.id,
      supplierName: sup?.name,
      manualTotal: manualPurchaseTotal,
      status: purchaseStatus,
      paymentStatus: purchasePaymentStatus,
      dueDate: purchasePaymentStatus === 'pending' ? purchaseDueDate : undefined,
      notes: purchaseNotes,
      items: purchaseItems,
    });
    if (!parsed.ok) {
      setPurchaseError(parsed.error);
      return;
    }
    setPurchaseBusy(true);
    try {
      await createPurchaseTransaction(
        business.id,
        userId,
        parsed.value,
        purchasePayCash && purchasePaymentStatus === 'paid' && openSession ? openSession.id : null,
        { updateProductCost }
      );
      setSupplierId('');
      setPurchaseItems([]);
      setManualPurchaseTotal('');
      setPurchaseDueDate('');
      setPurchasePaymentStatus('paid');
      setPurchaseNotes('');
      setPurchasePayCash(false);
      await onRefreshCounts();
    } catch (err) {
      setPurchaseError(getFriendlyErrorMessage(err));
    } finally {
      setPurchaseBusy(false);
    }
  };

  const handleReceivePurchase = async (p: Purchase) => {
    setPurchaseError(null);
    setPurchaseActionId(p.id);
    try {
      await receivePurchaseTransaction(business.id, userId, p.id, { updateProductCost: true });
      await onRefreshCounts();
    } catch (err) {
      setPurchaseError(getFriendlyErrorMessage(err));
    } finally {
      setPurchaseActionId(null);
    }
  };

  const handleMarkPurchasePaid = async (p: Purchase) => {
    setPurchaseError(null);
    setPurchaseActionId(p.id);
    try {
      await markPurchasePaid(business.id, userId, p.id, openSession?.id ?? null);
      await onRefreshCounts();
    } catch (err) {
      setPurchaseError(getFriendlyErrorMessage(err));
    } finally {
      setPurchaseActionId(null);
    }
  };

  const handleVoidPurchase = async (p: Purchase) => {
    setPurchaseError(null);
    setPurchaseActionId(p.id);
    try {
      await updatePurchaseStatus(business.id, p.id, 'voided', undefined, {
        userId,
        actorRole: role,
        supplierName: p.supplierName,
        total: p.total,
      });
      setConfirmVoidPurchaseId(null);
      await onRefreshCounts();
    } catch (err) {
      setPurchaseError(getFriendlyErrorMessage(err));
    } finally {
      setPurchaseActionId(null);
    }
  };

  // Expenses State
  const [expDesc, setExpDesc] = useState('');
  const [expCategory, setExpCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(getTodayIsoDate());
  const [expDueDate, setExpDueDate] = useState('');
  const [expPaymentMethod, setExpPaymentMethod] = useState<PaymentMethod>('cash');
  const [expStatus, setExpStatus] = useState<ExpenseStatus>('paid');
  const [expPayCash, setExpPayCash] = useState(false);
  const [expNotes, setExpNotes] = useState('');
  const [expBusy, setExpBusy] = useState(false);
  const [confirmVoidExpenseId, setConfirmVoidExpenseId] = useState<string | null>(null);
  const [expError, setExpError] = useState<string | null>(null);
  const [expOfflineNotice, setExpOfflineNotice] = useState<string | null>(null);

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setExpError(null);
    setExpOfflineNotice(null);
    const parsed = validateExpenseInput({
      description: expDesc,
      category: expCategory,
      amount: expAmount,
      expenseDate: expDate,
      dueDate: expStatus === 'pending' ? expDueDate : undefined,
      paymentMethod: expPaymentMethod,
      status: expStatus,
      notes: expNotes,
    });
    if (!parsed.ok) {
      setExpError(parsed.error);
      return;
    }
    const targetCashSessionId = expPayCash && expStatus === 'paid' && openSession ? openSession.id : null;
    if (!isOnline) {
      if (!onQueueOfflineExpense) {
        setExpError('Sin conexión y el modo contingencia no está disponible.');
        return;
      }
      onQueueOfflineExpense(parsed.value, targetCashSessionId);
      setExpDesc('');
      setExpAmount('');
      setExpDueDate('');
      setExpNotes('');
      setExpPayCash(false);
      setExpOfflineNotice('Gasto guardado localmente · Pendiente de sincronización.');
      return;
    }
    setExpBusy(true);
    try {
      await createExpense(
        business.id,
        userId,
        parsed.value,
        targetCashSessionId
      );
      setExpDesc('');
      setExpAmount('');
      setExpDueDate('');
      setExpNotes('');
      setExpPayCash(false);
      await onRefreshCounts();
    } catch (err) {
      if (isOfflineContingencyNetworkError(err) && onQueueOfflineExpense) {
        onQueueOfflineExpense(parsed.value, targetCashSessionId);
        setExpDesc('');
        setExpAmount('');
        setExpDueDate('');
        setExpNotes('');
        setExpPayCash(false);
        setExpOfflineNotice('Gasto guardado localmente · Pendiente de sincronización.');
      } else {
        setExpError(getFriendlyErrorMessage(err));
      }
    } finally {
      setExpBusy(false);
    }
  };

  const handleExpenseStatus = async (exp: Expense, next: ExpenseStatus) => {
    setExpError(null);
    try {
      const shouldRecordCash =
        next === 'paid' && Boolean(openSession) && (!exp.paymentMethod || exp.paymentMethod === 'cash');
      await updateExpenseStatus(business.id, exp.id, next, {
        userId,
        actorRole: role,
        payFromCashSessionId: shouldRecordCash && openSession ? openSession.id : null,
        expenseDescription: exp.description,
        expenseAmount: exp.amount,
      });
      if (next === 'voided') {
        setConfirmVoidExpenseId(null);
      }
    } catch (err) {
      setExpError(getFriendlyErrorMessage(err));
    }
  };

  const paidExpensesTotal = useMemo(
    () =>
      roundMoney(
        expenses.filter((e) => e.status === 'paid').reduce((acc, e) => acc + e.amount, 0)
      ),
    [expenses]
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
          Caja, compras y gastos
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Arqueo de caja inmutable, reposición por compras a proveedores y control de gastos diarios.
        </p>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['cash', openSession ? 'Caja diaria (Abierta)' : 'Caja diaria', Wallet],
            ['purchases', `Compras (${purchases.length})`, Truck],
            ['expenses', `Gastos (${expenses.length})`, Receipt],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] whitespace-nowrap cursor-pointer border ${
              subTab === id
                ? 'bg-[#2563eb] text-white border-[#2563eb]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {/* SUB-TAB 1: CASH REGISTER & TURNS */}
      {subTab === 'cash' && (
        <div className="space-y-6">
          {cashError && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
              {cashError}
            </div>
          )}
          {cashOfflineNotice && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-amber-950">
              <span>{cashOfflineNotice}</span>
              {onOpenOfflineCenter && (
                <button
                  type="button"
                  onClick={onOpenOfflineCenter}
                  className="rounded-lg border border-amber-300 bg-white px-3 py-1 font-bold hover:bg-amber-100/50 cursor-pointer"
                >
                  Ver cola
                </button>
              )}
            </div>
          )}

          {!openSession ? (
            <section
              data-testid="open-cash-turn-card"
              className="rounded-2xl bg-white border border-slate-200 p-6 max-w-2xl space-y-5"
            >
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
                  <Unlock className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">Abrir turno de caja</h2>
                  <p className="text-xs text-slate-500">
                    Elegí el turno, quién abre la caja y el efectivo inicial para comenzar a registrar ventas y movimientos.
                  </p>
                </div>
              </div>

              {previousClosedSession && (
                <div
                  data-testid="shift-continuity-banner"
                  className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-[#1E3A8A]">
                      <span className="font-bold">Continuidad entre turnos:</span> último cierre (
                      {resolveCashSessionShiftLabel(previousClosedSession)}) dejó{' '}
                      <strong className="tabular-nums">
                        {formatMoney(suggestedContinuityAmount, business.currency)}
                      </strong>{' '}
                      en caja física.
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E3A8A] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={usePreviousContinuity}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setUsePreviousContinuity(checked);
                          if (checked) {
                            setOpeningInput(String(suggestedContinuityAmount));
                          }
                        }}
                        className="h-4 w-4 rounded border-blue-300 text-[#2563EB]"
                      />
                      Usar como efectivo inicial
                    </label>
                  </div>
                </div>
              )}

              <form onSubmit={handleOpenCash} className="space-y-4">
                <div>
                  <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Tipo de turno
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(['morning', 'afternoon', 'custom'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setShiftType(t)}
                        className={`rounded-xl px-3 py-2.5 text-xs font-semibold border min-h-[42px] cursor-pointer ${
                          shiftType === t
                            ? 'bg-blue-50 border-[#2563EB] text-[#1E3A8A]'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {CASH_SHIFT_LABELS[t]}
                      </button>
                    ))}
                  </div>
                </div>

                {shiftType === 'custom' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nombre del turno *
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={shiftLabelCustom}
                      onChange={(e) => setShiftLabelCustom(e.target.value)}
                      placeholder="Ej: Turno noche / Fin de semana"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Efectivo inicial ({business.currency}) *
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label="Efectivo inicial del turno"
                      value={openingInput}
                      onChange={(e) => setOpeningInput(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base font-bold tabular-nums min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Responsable del turno
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={openedByNameInput}
                      onChange={(e) => setOpenedByNameInput(e.target.value)}
                      placeholder="Nombre quien abre la caja"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={cashBusy || (!isOnline && !isolatedMode)}
                  data-testid="open-cash-submit"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-60 min-h-[44px] cursor-pointer"
                >
                  <Unlock className="h-4 w-4" />
                  {!isOnline && !isolatedMode
                    ? 'Requiere conexión a internet'
                    : cashBusy
                      ? 'Abriendo...'
                      : 'Abrir turno de caja'}
                </button>
              </form>
            </section>
          ) : (
            <>
              {/* Active Shift Banner + Separated Accounts (Efectivo vs Digital calculado vs Crédito) */}
              <section className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1 text-xs font-bold text-[#1E3A8A]">
                      {resolveCashSessionShiftLabel(openSession)} · Activo
                    </span>
                    {openSession.openedByName && (
                      <span className="text-xs font-semibold text-slate-700">
                        Resp.: {openSession.openedByName}
                      </span>
                    )}
                    {openSession.previousClosingAmount !== undefined && (
                      <span className="text-[11px] text-slate-500">
                        · Continuidad desde cierre anterior (
                        {formatMoney(openSession.previousClosingAmount, business.currency)})
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Abierto el {formatDateTime(openSession.openedAt)} · Registro único de ventas, retiros, gastos y transferencias internas.
                  </p>
                </div>
                <div className="text-xs font-bold text-slate-600 tabular-nums shrink-0">
                  {shiftSummary?.salesCount ?? 0} ventas en el turno (
                  {formatMoney(shiftSummary?.salesTotal ?? 0, business.currency)})
                </div>
              </section>

              {shiftSummary && (
                <section
                  data-testid="separated-accounts-grid"
                  className="grid grid-cols-1 md:grid-cols-3 gap-4"
                >
                  {/* 1. Physical Cash Drawer */}
                  <div className="rounded-2xl bg-white border border-blue-200 p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wide text-[#1E3A8A]">
                        Efectivo físico en caja
                      </span>
                      <span className="text-[11px] font-semibold text-emerald-700">Disponible</span>
                    </div>
                    <div
                      data-testid="cash-drawer-expected"
                      className="text-2xl font-extrabold text-slate-900 tabular-nums"
                    >
                      {formatMoney(shiftSummary.expectedClosingCash, business.currency)}
                    </div>
                    <div className="text-[11px] text-slate-500 space-y-0.5 tabular-nums">
                      <div>Inicio: {formatMoney(shiftSummary.openingCash, business.currency)}</div>
                      <div>
                        Entradas +{formatMoney(shiftSummary.cashDrawerInflow, business.currency)} · Salidas -
                        {formatMoney(shiftSummary.cashDrawerOutflow, business.currency)}
                      </div>
                    </div>
                  </div>

                  {/* 2. Digital Calculated Accounts */}
                  <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-[#0284C7]">
                        Saldos digitales calculados
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500">Estimado ENB</span>
                    </div>
                    <div
                      data-testid="digital-calculated-total"
                      className="text-2xl font-extrabold text-slate-900 tabular-nums"
                    >
                      {formatMoney(shiftSummary.availableDigitalTotal, business.currency)}
                    </div>
                    <div className="text-[11px] text-slate-600 space-y-0.5 tabular-nums">
                      {(
                        [
                          'mercadopago',
                          'bank_transfer',
                          'debit_settlement',
                          'other_wallet',
                          'custom',
                        ] as const
                      )
                        .filter((acc) => Math.abs(shiftSummary.accountBalances[acc]) > 0.01)
                        .map((acc) => (
                          <div key={acc} className="flex justify-between">
                            <span>{FINANCIAL_ACCOUNT_SHORT_LABELS[acc]}</span>
                            <span className="font-semibold">
                              {formatMoney(shiftSummary.accountBalances[acc], business.currency)}
                            </span>
                          </div>
                        ))}
                      <div className="text-[10px] text-slate-400 pt-1">
                        Calculado según operaciones en ENB · No conectado a bancos ni billeteras
                      </div>
                    </div>
                  </div>

                  {/* 3. Pending Credit & Account Receivable */}
                  <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-amber-700">
                        Crédito a acreditar / fiado
                      </span>
                      <span className="text-[11px] font-semibold text-amber-700">Pendiente</span>
                    </div>
                    <div
                      data-testid="credit-pending-total"
                      className="text-2xl font-extrabold text-slate-900 tabular-nums"
                    >
                      {formatMoney(
                        roundMoney(
                          shiftSummary.creditPendingTotal + shiftSummary.accountReceivableSalesTotal
                        ),
                        business.currency
                      )}
                    </div>
                    <div className="text-[11px] text-slate-600 space-y-0.5 tabular-nums">
                      <div className="flex justify-between">
                        <span>Tarjeta de crédito</span>
                        <span className="font-semibold">
                          {formatMoney(shiftSummary.creditPendingTotal, business.currency)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Cuenta corriente (fiado)</span>
                        <span className="font-semibold">
                          {formatMoney(shiftSummary.accountReceivableSalesTotal, business.currency)}
                        </span>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left: Unified Single-Entry Movement + Automatic Shift Closing */}
                <div className="lg:col-span-5 space-y-5">
                  <section
                    data-testid="unified-movement-form"
                    className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3.5"
                  >
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        Registrar movimiento (registro único)
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Registrá ingresos extra, gastos operativos, retiros o pases entre cuentas sin duplicar anotaciones.
                      </p>
                    </div>

                    <form onSubmit={handleAddCashMovement} className="space-y-3">
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            ['additional_income', 'Ingreso adicional'],
                            ['expense', 'Gasto operativo'],
                            ['withdrawal', 'Retiro caja / dueño'],
                            ['internal_transfer', 'Transferencia interna'],
                          ] as const
                        ).map(([kind, label]) => (
                          <button
                            key={kind}
                            type="button"
                            onClick={() => setMovKind(kind)}
                            className={`rounded-xl px-2.5 py-2 text-xs font-semibold border min-h-[40px] cursor-pointer text-center ${
                              movKind === kind
                                ? kind === 'additional_income'
                                  ? 'bg-emerald-50 border-emerald-600 text-emerald-800'
                                  : kind === 'internal_transfer'
                                    ? 'bg-blue-50 border-[#2563EB] text-[#1E3A8A]'
                                    : 'bg-red-50 border-red-600 text-red-800'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      {movKind === 'internal_transfer' ? (
                        <div className="rounded-xl bg-blue-50/60 border border-blue-200 p-3 space-y-2.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1E3A8A]">
                            <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              Neutra en resultados: mueve saldo sin sumar ganancia ni gasto operativo.
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Cuenta origen
                              </label>
                              <select
                                aria-label="Cuenta origen transferencia"
                                value={movAccount}
                                onChange={(e) => setMovAccount(e.target.value as FinancialAccountType)}
                                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold min-h-[40px]"
                              >
                                {OPERABLE_ACCOUNTS.map((acc) => (
                                  <option key={acc} value={acc}>
                                    {FINANCIAL_ACCOUNT_SHORT_LABELS[acc]}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Cuenta destino
                              </label>
                              <select
                                aria-label="Cuenta destino transferencia"
                                value={movTargetAccount}
                                onChange={(e) =>
                                  setMovTargetAccount(e.target.value as FinancialAccountType)
                                }
                                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold min-h-[40px]"
                              >
                                {OPERABLE_ACCOUNTS.map((acc) => (
                                  <option key={acc} value={acc}>
                                    {FINANCIAL_ACCOUNT_SHORT_LABELS[acc]}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Cuenta afectada
                          </label>
                          <select
                            aria-label="Cuenta afectada"
                            value={movAccount}
                            onChange={(e) => setMovAccount(e.target.value as FinancialAccountType)}
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]"
                          >
                            {OPERABLE_ACCOUNTS.map((acc) => (
                              <option key={acc} value={acc}>
                                {FINANCIAL_ACCOUNT_SHORT_LABELS[acc]}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Importe *
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label="Importe del movimiento"
                          value={movAmount}
                          onChange={(e) => setMovAmount(e.target.value)}
                          placeholder="0"
                          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums min-h-[44px]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Concepto / Descripción *
                        </label>
                        <input
                          type="text"
                          maxLength={STAGE2_LIMITS.CASH_DESC_MAX}
                          aria-label="Descripción del movimiento"
                          value={movDesc}
                          onChange={(e) => setMovDesc(e.target.value)}
                          placeholder={
                            movKind === 'internal_transfer'
                              ? 'Ej: Depósito de efectivo en cuenta bancaria'
                              : movKind === 'withdrawal'
                                ? 'Ej: Retiro del titular / proveedor'
                                : 'Ej: Ingreso de cambio o gasto menor'
                          }
                          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={cashBusy}
                        data-testid="submit-unified-movement"
                        className="w-full rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1E293B] disabled:opacity-60 min-h-[44px] cursor-pointer"
                      >
                        {movKind === 'internal_transfer'
                          ? 'Registrar transferencia interna'
                          : 'Guardar movimiento en el turno'}
                      </button>
                    </form>
                  </section>

                  {/* Automatic Shift Closing (Optional Physical Count) */}
                  {shiftSummary && (
                    <section
                      data-testid="shift-auto-summary"
                      className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Lock className="h-4 w-4 text-[#2563EB]" />
                          <h2 className="text-base font-bold text-slate-900">
                            Cierre automático del turno
                          </h2>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyShiftSummary(
                              buildShiftClosingTextSummary(
                                shiftSummary,
                                business.name,
                                business.currency
                              ),
                              'open-shift'
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          {copiedSummaryId === 'open-shift' ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                              Copiado
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Copiar resumen
                            </>
                          )}
                        </button>
                      </div>

                      {/* Structured Shift Breakdown */}
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2 text-xs tabular-nums">
                        <div className="flex justify-between font-semibold text-slate-800">
                          <span>Ventas ({shiftSummary.salesCount} op.)</span>
                          <span>{formatMoney(shiftSummary.salesTotal, business.currency)}</span>
                        </div>

                        {Object.entries(shiftSummary.paymentTotalsByMethod)
                          .filter(([, amt]) => (amt ?? 0) > 0)
                          .map(([method, amt]) => (
                            <div
                              key={method}
                              className="flex justify-between text-slate-600 pl-2"
                            >
                              <span>
                                · {PAYMENT_METHOD_LABELS[method as Exclude<PaymentMethod, 'split'>]}
                              </span>
                              <span>{formatMoney(amt ?? 0, business.currency)}</span>
                            </div>
                          ))}

                        {shiftSummary.soldItems.length > 0 && (
                          <div className="pt-1.5 border-t border-slate-200">
                            <div className="font-semibold text-slate-700 mb-1">
                              Artículos vendidos ({formatQuantity(shiftSummary.soldItemsCount)} u.)
                            </div>
                            <div className="space-y-0.5 max-h-28 overflow-y-auto pr-1">
                              {shiftSummary.soldItems.slice(0, 6).map((item) => (
                                <div
                                  key={item.productId}
                                  className="flex justify-between text-[11px] text-slate-600"
                                >
                                  <span className="truncate pr-2">
                                    {formatQuantity(item.quantity)}× {item.productName}
                                  </span>
                                  <span>{formatMoney(item.revenue, business.currency)}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="pt-1.5 border-t border-slate-200 space-y-1 text-slate-700">
                          {shiftSummary.additionalIncomeTotal > 0 && (
                            <div className="flex justify-between text-emerald-700">
                              <span>Ingresos adicionales</span>
                              <span>
                                +{formatMoney(shiftSummary.additionalIncomeTotal, business.currency)}
                              </span>
                            </div>
                          )}
                          {shiftSummary.operationalExpenseTotal > 0 && (
                            <div className="flex justify-between text-red-600">
                              <span>Gastos operativos del turno</span>
                              <span>
                                -{formatMoney(shiftSummary.operationalExpenseTotal, business.currency)}
                              </span>
                            </div>
                          )}
                          {shiftSummary.withdrawalTotal > 0 && (
                            <div className="flex justify-between text-red-600">
                              <span>Retiros de caja</span>
                              <span>
                                -{formatMoney(shiftSummary.withdrawalTotal, business.currency)}
                              </span>
                            </div>
                          )}
                          {shiftSummary.internalTransferTotal > 0 && (
                            <div className="flex justify-between text-[#0284C7]">
                              <span>Transferencias internas (neutras)</span>
                              <span>
                                {formatMoney(shiftSummary.internalTransferTotal, business.currency)}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-slate-200">
                            <span>Efectivo esperado al cierre</span>
                            <span>
                              {formatMoney(shiftSummary.expectedClosingCash, business.currency)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <form onSubmit={handleCloseCash} className="space-y-3">
                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            data-testid="toggle-optional-physical-count"
                            checked={includePhysicalCount}
                            onChange={(e) => {
                              setIncludePhysicalCount(e.target.checked);
                              if (!e.target.checked) setClosingInput('');
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                          />
                          Incluir conteo físico / arqueo (opcional)
                        </label>

                        {includePhysicalCount && (
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Efectivo contado ({business.currency})
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={closingInput}
                              onChange={(e) => setClosingInput(e.target.value)}
                              placeholder={String(shiftSummary.expectedClosingCash)}
                              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums min-h-[44px]"
                            />
                          </div>
                        )}

                        {closingDiff !== null && (
                          <div
                            className={`rounded-xl px-3.5 py-2 text-xs font-semibold tabular-nums ${
                              closingDiff === 0
                                ? 'bg-emerald-50 text-emerald-800'
                                : closingDiff > 0
                                  ? 'bg-blue-50 text-blue-800'
                                  : 'bg-amber-50 text-amber-900'
                            }`}
                          >
                            {closingDiff === 0
                              ? 'Caja cuadrada sin diferencias.'
                              : closingDiff > 0
                                ? `Sobrante de caja: +${formatMoney(closingDiff, business.currency)}`
                                : `Faltante de caja: ${formatMoney(closingDiff, business.currency)}`}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            maxLength={120}
                            value={closedByNameInput}
                            onChange={(e) => setClosedByNameInput(e.target.value)}
                            placeholder="Responsable cierre (opcional)"
                            aria-label="Responsable de cierre"
                            className="rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                          />
                          <input
                            type="text"
                            maxLength={240}
                            value={closingNotes}
                            onChange={(e) => setClosingNotes(e.target.value)}
                            placeholder="Observación opcional..."
                            aria-label="Observación de cierre"
                            className="rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={cashBusy || (!isOnline && !isolatedMode)}
                          data-testid="close-cash-submit"
                          className="w-full rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-60 min-h-[44px] cursor-pointer"
                        >
                          {!isOnline && !isolatedMode
                            ? 'Cerrar turno requiere conexión'
                            : includePhysicalCount
                              ? 'Cerrar turno con arqueo contado'
                              : 'Cerrar turno automáticamente'}
                        </button>
                      </form>
                    </section>
                  )}
                </div>

                {/* Right: Immutable Movements Ledger */}
                <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        Movimientos del turno abierto
                      </h2>
                      <p className="text-xs text-slate-500">
                        Abierta el {formatDateTime(openSession.openedAt)} · Registro unificado e inmutable
                      </p>
                    </div>
                    <span className="text-xs font-bold text-slate-500 tabular-nums">
                      {activeMovements.length} mov.
                    </span>
                  </div>

                  {activeMovements.length === 0 ? (
                    <div className="py-10 text-center text-sm text-slate-500">
                      Todavía no hay movimientos registrados en este turno. Las ventas en efectivo y los movimientos unificados aparecerán aquí.
                    </div>
                  ) : (
                    <div className="mt-4 divide-y divide-slate-100">
                      {activeMovements.map((m) => {
                        const isTransfer = isInternalTransferMovement(m);
                        const kindLabel = m.movementKind
                          ? CASH_MOVEMENT_KIND_LABELS[m.movementKind]
                          : CASH_REF_LABELS[m.referenceType];
                        const accountBadge = isTransfer
                          ? `${FINANCIAL_ACCOUNT_SHORT_LABELS[m.accountType ?? 'cash_drawer']} → ${
                              FINANCIAL_ACCOUNT_SHORT_LABELS[m.targetAccountType ?? 'mercadopago']
                            }`
                          : FINANCIAL_ACCOUNT_SHORT_LABELS[m.accountType ?? 'cash_drawer'];

                        return (
                          <div key={m.id} className="py-3 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                                  isTransfer
                                    ? 'bg-blue-50 text-[#2563EB]'
                                    : m.type === 'income'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-red-50 text-red-600'
                                }`}
                              >
                                {isTransfer ? (
                                  <ArrowLeftRight className="h-4 w-4" />
                                ) : m.type === 'income' ? (
                                  <ArrowDownLeft className="h-4 w-4" />
                                ) : (
                                  <ArrowUpRight className="h-4 w-4" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900 truncate">
                                  {m.description}
                                </div>
                                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                                  <span>{kindLabel}</span>
                                  <span>·</span>
                                  <span className="font-medium text-slate-700">{accountBadge}</span>
                                  <span>· {formatDateTime(m.createdAt)}</span>
                                </div>
                              </div>
                            </div>

                            <div
                              className={`text-sm font-extrabold tabular-nums shrink-0 ${
                                isTransfer
                                  ? 'text-[#0284C7]'
                                  : m.type === 'income'
                                    ? 'text-emerald-700'
                                    : 'text-red-600'
                              }`}
                            >
                              {isTransfer ? '' : m.type === 'income' ? '+' : '-'}
                              {formatMoney(m.amount, business.currency)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}

          {/* Daily Consolidated Summary Across Shifts */}
          {dailySummary.shiftsCount > 0 && (
            <section
              data-testid="daily-consolidated-summary"
              className="rounded-2xl bg-white border border-blue-200 p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#1E3A8A]">
                    Resumen consolidado del día ({dailySummary.dateIso})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Total combinado de {dailySummary.shiftsCount} turno(s) del día (
                    {dailySummary.closedShiftsCount} cerrado(s)).
                  </p>
                </div>
                <span className="text-xs font-bold text-[#2563EB] tabular-nums">
                  {dailySummary.salesCount} ventas ·{' '}
                  {formatMoney(dailySummary.salesTotal, business.currency)}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-slate-500">Efectivo al último cierre</div>
                  <div className="mt-1 text-base font-extrabold text-slate-900">
                    {formatMoney(dailySummary.endingCashAmount, business.currency)}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-slate-500">Digital calculado (ENB)</div>
                  <div className="mt-1 text-base font-extrabold text-[#0284C7]">
                    {formatMoney(dailySummary.availableDigitalTotal, business.currency)}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-slate-500">Gastos y retiros</div>
                  <div className="mt-1 text-base font-extrabold text-red-600">
                    -
                    {formatMoney(
                      roundMoney(dailySummary.operationalExpenseTotal + dailySummary.withdrawalTotal),
                      business.currency
                    )}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-slate-500">Crédito pendiente</div>
                  <div className="mt-1 text-base font-extrabold text-amber-700">
                    {formatMoney(dailySummary.creditPendingTotal, business.currency)}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Closed Sessions History */}
          {closedSessions.length > 0 && (
            <section className="rounded-2xl bg-white border border-slate-200 p-5">
              <h2 className="text-base font-bold text-slate-900">Historial de cierres por turno</h2>
              <div className="mt-3 divide-y divide-slate-100">
                {closedSessions.slice(0, 10).map((s) => {
                  const hasPhysical =
                    s.physicalCountProvided !== undefined
                      ? s.physicalCountProvided
                      : typeof s.closingAmount === 'number';
                  const diff =
                    hasPhysical && typeof s.closingAmount === 'number'
                      ? roundMoney(s.closingAmount - (s.expectedAmount ?? 0))
                      : null;
                  const snap = s.autoSummarySnapshot;
                  return (
                    <div
                      key={s.id}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="text-sm font-semibold text-slate-900">
                          {resolveCashSessionShiftLabel(s)} · {formatDateTime(s.openedAt)} al{' '}
                          {formatDateTime(s.closedAt)}
                        </div>
                        <div className="text-slate-500 tabular-nums">
                          Inicio {formatMoney(s.openingAmount, business.currency)} · Esperado{' '}
                          {formatMoney(s.expectedAmount ?? 0, business.currency)}
                          {s.openedByName ? ` · Resp.: ${s.openedByName}` : ''}
                          {snap
                            ? ` · Ventas: ${formatMoney(snap.salesTotal, business.currency)} (${snap.salesCount} op.)`
                            : ''}
                        </div>
                      </div>
                      <div className="text-left sm:text-right tabular-nums space-y-0.5">
                        {hasPhysical && typeof s.closingAmount === 'number' ? (
                          <>
                            <div className="text-sm font-bold text-slate-900">
                              Contado: {formatMoney(s.closingAmount, business.currency)}
                            </div>
                            {diff !== null && (
                              <div
                                className={
                                  diff === 0
                                    ? 'text-emerald-700 font-semibold'
                                    : diff > 0
                                      ? 'text-blue-700 font-semibold'
                                      : 'text-amber-700 font-semibold'
                                }
                              >
                                Diferencia: {diff > 0 ? '+' : ''}
                                {formatMoney(diff, business.currency)}
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="text-xs font-semibold text-[#2563EB]">
                            Cierre automático (sin arqueo físico)
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {/* SUB-TAB 2: SUPPLIER PURCHASES */}
      {subTab === 'purchases' && (
        <div className="space-y-4">
          {onNavigateTab && (
            <div className="rounded-2xl border border-blue-200 bg-blue-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="text-xs text-slate-700">
                <span className="font-bold text-slate-900">¿Querés organizar pedidos semanales, lista de faltantes o fichas de proveedores?</span>{' '}
                Usá el planificador sin impactar compras ni stock hasta confirmar.
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('purchasing')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white border border-blue-200 px-3.5 py-2 text-xs font-semibold text-[#2563eb] hover:bg-blue-50 shrink-0 min-h-[38px] cursor-pointer"
              >
                <CalendarDays className="h-3.5 w-3.5" />
                Ir a Plan Compras
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900">Registrar compra a proveedor</h2>

            {!canOperateAdmin ? (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900">
                Tu rol de cajero permite consultar las compras recientes, pero solo dueño, administrador o encargado pueden cargar compras y reponer stock.
              </div>
            ) : (
              <form onSubmit={handleCreatePurchase} className="space-y-3.5">
                {restockSuggestions.length > 0 && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-amber-950">
                          {restockSuggestions.length} producto(s) con stock bajo o agotado
                        </div>
                        <div className="text-[11px] text-amber-800 mt-0.5 tabular-nums">
                          Costo estimado de reposición:{' '}
                          {formatMoney(
                            restockSuggestions.reduce((acc, s) => acc + s.estimatedCost, 0),
                            business.currency
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleLoadRestockSuggestions}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100/60 min-h-[38px] cursor-pointer"
                    >
                      <PackagePlus className="h-3.5 w-3.5" />
                      Cargar faltantes en la compra ({Math.min(restockSuggestions.length, STAGE2_LIMITS.MAX_ATOMIC_SALE_ITEMS)})
                    </button>
                  </div>
                )}

                {purchaseError && (
                  <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                    {purchaseError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Proveedor
                  </label>
                  <select
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
                  >
                    <option value="">Proveedor general / sin especificar</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
                  <div className="text-xs font-bold text-slate-800">
                    Productos a ingresar al stock (opcional)
                  </div>
                  <select
                    value={purchaseProductId}
                    onChange={(e) => handleSelectPurchaseProduct(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]"
                  >
                    <option value="">Elegir producto del catálogo...</option>
                    {activeProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Stock: {formatQuantity(p.stock)})
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={purchaseQty}
                      onChange={(e) => setPurchaseQty(e.target.value)}
                      placeholder="Cantidad"
                      aria-label="Cantidad comprada"
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums min-h-[40px]"
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      value={purchaseCost}
                      onChange={(e) => setPurchaseCost(e.target.value)}
                      placeholder="Costo c/u"
                      aria-label="Costo unitario"
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums min-h-[40px]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddPurchaseLine}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 min-h-[40px] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Agregar artículo a la compra
                  </button>

                  {purchaseItems.length > 0 && (
                    <div className="divide-y divide-slate-200 pt-1">
                      {purchaseItems.map((it) => (
                        <div
                          key={it.productId}
                          className="py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              {it.productName}
                            </div>
                            <div className="text-slate-500 tabular-nums">
                              {formatQuantity(it.quantity)} ×{' '}
                              {formatMoney(it.unitCost, business.currency)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setPurchaseItems((prev) =>
                                prev.filter((x) => x.productId !== it.productId)
                              )
                            }
                            aria-label={`Quitar ${it.productName}`}
                            className="text-slate-400 hover:text-red-600 p-1 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {purchaseItems.length === 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Monto total de la compra ({business.currency}) *
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={manualPurchaseTotal}
                      onChange={(e) => setManualPurchaseTotal(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums min-h-[44px]"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Estado de recepción
                    </label>
                    <select
                      value={purchaseStatus}
                      onChange={(e) => setPurchaseStatus(e.target.value as PurchaseStatus)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
                    >
                      <option value="received">Recibida (suma stock ahora)</option>
                      <option value="registered">Registrada (en camino)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Pago al proveedor
                    </label>
                    <select
                      value={purchasePaymentStatus}
                      onChange={(e) =>
                        setPurchasePaymentStatus(e.target.value as 'paid' | 'pending')
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
                    >
                      <option value="paid">Pagada</option>
                      <option value="pending">Cuenta por pagar (pendiente)</option>
                    </select>
                  </div>
                </div>

                {purchasePaymentStatus === 'pending' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Vencimiento de pago (opcional)
                    </label>
                    <input
                      type="date"
                      value={purchaseDueDate}
                      onChange={(e) => setPurchaseDueDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                    />
                  </div>
                )}

                {purchaseItems.length > 0 && (
                  <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={updateProductCost}
                      onChange={(e) => setUpdateProductCost(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                    />
                    Actualizar costo e historial de precios al recibir stock
                  </label>
                )}

                {openSession && purchasePaymentStatus === 'paid' && (
                  <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={purchasePayCash}
                      onChange={(e) => setPurchasePayCash(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                    />
                    Descontar el pago de la caja abierta
                  </label>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Notas / Remito
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={purchaseNotes}
                    onChange={(e) => setPurchaseNotes(e.target.value)}
                    placeholder="Nro de factura o detalle opcional"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-slate-900 tabular-nums">
                  <span>Total compra</span>
                  <span>{formatMoney(computedPurchaseTotal, business.currency)}</span>
                </div>

                <button
                  type="submit"
                  disabled={purchaseBusy || !isOnline}
                  className="w-full rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
                >
                  {!isOnline
                    ? 'Registrar compra requiere conexión'
                    : purchaseBusy
                      ? 'Guardando compra...'
                      : 'Registrar compra'}
                </button>
              </form>
            )}
          </section>

          <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Historial de compras</h2>

            {purchases.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                Todavía no hay compras registradas en este comercio.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {purchases.map((p) => {
                  const isPendingPayment = p.paymentStatus === 'pending' && p.status !== 'voided';
                  const actionBusy = purchaseActionId === p.id;
                  return (
                    <div key={p.id} className="py-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900">
                            {p.supplierName || 'Proveedor general'}
                            <span
                              className={`ml-2 text-xs font-semibold ${
                                p.status === 'received'
                                  ? 'text-emerald-700'
                                  : p.status === 'voided'
                                    ? 'text-red-600'
                                    : 'text-amber-700'
                              }`}
                            >
                              · {PURCHASE_STATUS_LABELS[p.status]}
                            </span>
                            {p.status !== 'voided' && (
                              <span
                                className={`ml-2 text-xs font-semibold ${
                                  isPendingPayment ? 'text-amber-700' : 'text-slate-500'
                                }`}
                              >
                                · {isPendingPayment ? 'Pago pendiente' : 'Pagada'}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {formatDateTime(p.createdAt)}
                            {p.dueDate && isPendingPayment ? ` · Vence ${p.dueDate}` : ''}
                          </div>
                          {p.notes && (
                            <p className="text-xs text-slate-600 mt-1 break-words">{p.notes}</p>
                          )}
                        </div>
                        <div className="text-base font-extrabold text-slate-900 tabular-nums shrink-0">
                          {formatMoney(p.total, business.currency)}
                        </div>
                      </div>

                      {canOperateAdmin && p.status !== 'voided' && (
                        <div className="flex flex-wrap items-center gap-2">
                          {p.status === 'registered' && (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void handleReceivePurchase(p)}
                              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 min-h-[36px] cursor-pointer"
                            >
                              Recibir en stock
                            </button>
                          )}
                          {isPendingPayment && (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void handleMarkPurchasePaid(p)}
                              className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#2563eb] hover:bg-blue-100 disabled:opacity-50 min-h-[36px] cursor-pointer"
                            >
                              Marcar pagada{openSession ? ' (desde caja)' : ''}
                            </button>
                          )}
                          {confirmVoidPurchaseId === p.id ? (
                            <>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => setConfirmVoidPurchaseId(null)}
                                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 min-h-[36px] cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleVoidPurchase(p)}
                                className="rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 min-h-[36px] cursor-pointer"
                              >
                                Confirmar anulación
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => setConfirmVoidPurchaseId(p.id)}
                              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-red-600 min-h-[36px] cursor-pointer"
                            >
                              Anular registro
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
        </div>
      )}

      {/* SUB-TAB 3: EXPENSES */}
      {subTab === 'expenses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Cargar gasto operativo</h2>

            {!canOperateAdmin ? (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900">
                Tu rol de cajero permite visualizar gastos, pero solo dueño, administrador o encargado pueden cargar o modificar gastos.
              </div>
            ) : (
              <form onSubmit={handleCreateExpense} className="space-y-3">
                {expError && (
                  <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                    {expError}
                  </div>
                )}
                {expOfflineNotice && (
                  <div
                    data-testid="expense-offline-notice"
                    className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-amber-950"
                  >
                    <span>{expOfflineNotice}</span>
                    {onOpenOfflineCenter && (
                      <button
                        type="button"
                        onClick={onOpenOfflineCenter}
                        className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-bold hover:bg-amber-100/50 cursor-pointer"
                      >
                        Ver cola
                      </button>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Descripción *
                  </label>
                  <input
                    type="text"
                    maxLength={STAGE2_LIMITS.EXPENSE_DESC_MAX}
                    value={expDesc}
                    onChange={(e) => setExpDesc(e.target.value)}
                    placeholder="Ej: Factura de luz o alquiler mensual"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Categoría *
                  </label>
                  <select
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
                  >
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Importe ({business.currency}) *
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={expAmount}
                      onChange={(e) => setExpAmount(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Fecha *
                    </label>
                    <input
                      type="date"
                      value={expDate}
                      onChange={(e) => setExpDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Estado
                    </label>
                    <select
                      value={expStatus}
                      onChange={(e) => setExpStatus(e.target.value as ExpenseStatus)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
                    >
                      <option value="paid">Pagado</option>
                      <option value="pending">Pendiente de pago</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Medio de pago
                    </label>
                    <select
                      value={expPaymentMethod}
                      onChange={(e) => setExpPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
                    >
                      {DIRECT_PAYMENT_METHODS.filter((m) => m !== 'card').map((pm) => (
                        <option key={pm} value={pm}>
                          {PAYMENT_METHOD_LABELS[pm]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {expStatus === 'pending' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Fecha de vencimiento (opcional)
                    </label>
                    <input
                      type="date"
                      value={expDueDate}
                      onChange={(e) => setExpDueDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                    />
                  </div>
                )}

                {openSession && expStatus === 'paid' && (
                  <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={expPayCash}
                      onChange={(e) => setExpPayCash(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                    />
                    Descontar egreso de la caja abierta
                  </label>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Notas
                  </label>
                  <input
                    type="text"
                    maxLength={SCHEMA_LIMITS.NOTES_MAX}
                    value={expNotes}
                    onChange={(e) => setExpNotes(e.target.value)}
                    placeholder="Comprobante o comentario opcional"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={expBusy}
                  className="w-full rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
                >
                  {expBusy
                    ? 'Guardando gasto...'
                    : !isOnline
                      ? 'Guardar gasto offline (pendiente)'
                      : 'Guardar gasto'}
                </button>
              </form>
            )}
          </section>

          <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">Listado de gastos</h2>
              <span className="text-xs font-bold text-slate-700 tabular-nums">
                Pagados: {formatMoney(paidExpensesTotal, business.currency)}
              </span>
            </div>

            {expenses.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                Todavía no hay gastos cargados en este comercio.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {expenses.map((exp) => (
                  <div key={exp.id} className="py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {exp.description}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {exp.category} · {exp.expenseDate}
                          {exp.paymentMethod ? ` · ${PAYMENT_METHOD_LABELS[exp.paymentMethod]}` : ''}
                          {exp.dueDate && exp.status === 'pending' ? ` · Vence ${exp.dueDate}` : ''} ·{' '}
                          <span
                            className={`font-semibold ${
                              exp.status === 'paid'
                                ? 'text-emerald-700'
                                : exp.status === 'voided'
                                  ? 'text-red-600'
                                  : 'text-amber-700'
                            }`}
                          >
                            {EXPENSE_STATUS_LABELS[exp.status]}
                          </span>
                        </div>
                        {exp.notes && (
                          <p className="text-xs text-slate-600 mt-1">{exp.notes}</p>
                        )}
                      </div>
                      <div
                        className={`text-base font-extrabold tabular-nums shrink-0 ${
                          exp.status === 'voided'
                            ? 'text-slate-400 line-through'
                            : 'text-slate-900'
                        }`}
                      >
                        {formatMoney(exp.amount, business.currency)}
                      </div>
                    </div>

                    {canOperateAdmin && exp.status !== 'voided' && (
                      <div className="flex flex-wrap items-center gap-2">
                        {exp.status === 'pending' && (
                          <button
                            type="button"
                            disabled={!isOnline}
                            onClick={() => void handleExpenseStatus(exp, 'paid')}
                            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 min-h-[36px] cursor-pointer"
                          >
                            Marcar pagado
                            {openSession && (!exp.paymentMethod || exp.paymentMethod === 'cash')
                              ? ' (desde caja)'
                              : ''}
                          </button>
                        )}
                        {confirmVoidExpenseId === exp.id ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setConfirmVoidExpenseId(null)}
                              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 min-h-[36px] cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={!isOnline}
                              onClick={() => void handleExpenseStatus(exp, 'voided')}
                              className="rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 min-h-[36px] cursor-pointer"
                            >
                              Confirmar anulación
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={!isOnline}
                            onClick={() => setConfirmVoidExpenseId(exp.id)}
                            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-red-600 disabled:opacity-50 min-h-[36px] cursor-pointer"
                          >
                            Anular
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
