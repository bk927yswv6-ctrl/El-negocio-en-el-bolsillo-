import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Check,
  ClipboardList,
  Copy,
  Eye,
  Gift,
  Layers,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  Receipt,
  ScanBarcode,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import {
  canManageOperations,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  SALE_STATUS_LABELS,
  type Business,
  type CashSession,
  type Category,
  type Client,
  type Employee,
  type MemberRole,
  type Order,
  type OrderStatus,
  type PaymentMethod,
  type Product,
  type Sale,
  type SaleItem,
} from '../domain/types';
import {
  formatMoney,
  formatQuantity,
  parseNonNegativeNumber,
  roundMoney,
  roundQty,
  SCHEMA_LIMITS,
} from '../domain/validation';
import {
  computeCartTotals,
  getNextOrderStatuses,
  getTodayIsoDate,
  STAGE2_LIMITS,
  validateOrderInput,
  validateSaleInput,
  type CartLineDraft,
} from '../domain/stage2Validation';
import {
  checkOrderConvertibleToSale,
  computeLoyaltyPointsEarned,
} from '../domain/stage6Analytics';
import {
  createOrder,
  createSaleTransaction,
  listSaleItems,
  updateOrderStatus,
  voidSaleTransaction,
} from '../firebase/salesService';
import { getFriendlyErrorMessage } from '../firebase/errors';
import {
  buildOrderWhatsAppText,
  buildWhatsAppUrl,
  findProductByScanCode,
} from '../domain/stage4Tools';
import { computeCashChange, getSuggestedCashBills } from '../domain/stage5Tools';
import type { AppTab } from './AppShell';
import { useRegisterLevel3Back } from './NavigationBackContext';
import {
  formatSalePaymentSummary,
  POS_SINGLE_PAYMENT_METHODS,
} from '../domain/paymentAccounts';
import {
  isOfflineContingencyNetworkError,
  type OfflineQueuedOperation,
} from '../domain/offlineContingency';
import type { ValidatedSaleInput } from '../domain/stage2Validation';

interface SalesPosViewProps {
  business: Business;
  userId: string;
  role: MemberRole;
  products: Product[];
  categories: Category[];
  clients: Client[];
  sales: Sale[];
  orders: Order[];
  openCashSession: CashSession | null;
  employees?: Employee[];
  isOnline?: boolean;
  isolatedMode?: boolean;
  isolatedSaleItemsBySaleId?: Record<string, SaleItem[]>;
  onIsolatedCreateSale?: (
    input: ValidatedSaleInput,
    openCashSessionId: string | null
  ) => Promise<{ saleId: string; cashRecorded: boolean }>;
  onQueueOfflineSale?: (input: ValidatedSaleInput) => OfflineQueuedOperation;
  onOpenOfflineCenter?: () => void;
  onNavigateTab: (tab: AppTab) => void;
  onRefreshCounts: () => Promise<void>;
}

type SalesSubTab = 'pos' | 'history' | 'orders';

function formatDateTime(date: Date | null | undefined): string {
  if (!date) return 'Recién';
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export const SalesPosView: React.FC<SalesPosViewProps> = ({
  business,
  userId,
  role,
  products,
  categories,
  clients,
  sales,
  orders,
  openCashSession,
  employees = [],
  isOnline = true,
  isolatedMode = false,
  isolatedSaleItemsBySaleId,
  onIsolatedCreateSale,
  onQueueOfflineSale,
  onOpenOfflineCenter,
  onNavigateTab,
  onRefreshCounts,
}) => {
  const [subTab, setSubTab] = useState<SalesSubTab>('pos');

  // POS state
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [cart, setCart] = useState<CartLineDraft[]>([]);
  const [discountInput, setDiscountInput] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<Exclude<PaymentMethod, 'split'>>('cash');
  const [isSplitMode, setIsSplitMode] = useState(false);
  const [splitRows, setSplitRows] = useState<
    Array<{
      id: string;
      method: Exclude<PaymentMethod, 'split'>;
      label: string;
      amount: string;
    }>
  >([]);
  const [selectedClientId, setSelectedClientId] = useState('');
  const [attributedEmployeeId, setAttributedEmployeeId] = useState('');
  const [redeemLoyaltyPoints, setRedeemLoyaltyPoints] = useState(false);
  const [convertingOrder, setConvertingOrder] = useState<Order | null>(null);
  const [saleNotes, setSaleNotes] = useState('');
  const [saleBusy, setSaleBusy] = useState(false);
  const [saleError, setSaleError] = useState<string | null>(null);
  const [cashTenderedInput, setCashTenderedInput] = useState('');
  const [posScannerOpen, setPosScannerOpen] = useState(false);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<{
    saleId: string;
    saleNumber: string;
    total: number;
    paymentMethod: PaymentMethod;
    paymentSummary: string;
    clientName?: string;
    clientPhone?: string;
    cashRecorded: boolean;
    summaryText: string;
    offlinePending?: boolean;
  } | null>(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  // History & Detail Modal state
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState<string>('all');
  const [detailSale, setDetailSale] = useState<Sale | null>(null);
  useRegisterLevel3Back(posScannerOpen, 'sales-barcode-scanner', () =>
    setPosScannerOpen(false)
  );
  useRegisterLevel3Back(Boolean(detailSale), 'sales-detail-sale', () =>
    setDetailSale(null)
  );
  const [detailItems, setDetailItems] = useState<SaleItem[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [confirmVoidSaleId, setConfirmVoidSaleId] = useState<string | null>(null);
  const [voidBusy, setVoidBusy] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Orders state
  const [orderClientId, setOrderClientId] = useState('');
  const [orderClientName, setOrderClientName] = useState('');
  const [orderAddress, setOrderAddress] = useState('');
  const [orderDate, setOrderDate] = useState(getTodayIsoDate());
  const [orderTotal, setOrderTotal] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [orderBusy, setOrderBusy] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [orderFilter, setOrderFilter] = useState<'active' | 'all'>('active');
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  const allowAccountCredit = canManageOperations(role);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) ?? null,
    [clients, selectedClientId]
  );

  const activeStaffEmployees = useMemo(
    () => employees.filter((e) => e.status !== 'inactive'),
    [employees]
  );

  const attributedEmployee = useMemo(
    () => activeStaffEmployees.find((e) => e.id === attributedEmployeeId) ?? null,
    [activeStaffEmployees, attributedEmployeeId]
  );

  const activeProducts = useMemo(
    () => products.filter((p) => p.active),
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeProducts.filter((p) => {
      if (categoryFilter && p.categoryId !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    });
  }, [activeProducts, search, categoryFilter]);

  const baseCartTotals = useMemo(
    () => computeCartTotals(cart, discountInput),
    [cart, discountInput]
  );

  const availableLoyaltyPoints = selectedClient?.loyaltyPoints ?? 0;
  const maxRedeemablePoints = useMemo(() => {
    if (!selectedClient || availableLoyaltyPoints <= 0) return 0;
    const remainingAfterDiscount = Math.max(0, roundMoney(baseCartTotals.subtotal - baseCartTotals.discount));
    return Math.min(availableLoyaltyPoints, Math.floor(remainingAfterDiscount / 10));
  }, [selectedClient, availableLoyaltyPoints, baseCartTotals.subtotal, baseCartTotals.discount]);

  const loyaltyPointsRedeemed = redeemLoyaltyPoints ? maxRedeemablePoints : 0;
  const loyaltyRedeemDiscount = roundMoney(loyaltyPointsRedeemed * 10);

  const cartTotals = useMemo(() => {
    const manualDiscount = parseNonNegativeNumber(discountInput) ?? 0;
    const totalDiscount = roundMoney(manualDiscount + loyaltyRedeemDiscount);
    return computeCartTotals(cart, totalDiscount);
  }, [cart, discountInput, loyaltyRedeemDiscount]);

  const loyaltyPointsEarned = useMemo(
    () => (selectedClient ? computeLoyaltyPointsEarned(cartTotals.total) : 0),
    [selectedClient, cartTotals.total]
  );

  const splitLiveStats = useMemo(() => {
    if (!isSplitMode) {
      const cashAmt = paymentMethod === 'cash' ? cartTotals.total : 0;
      const creditPendingAmt = paymentMethod === 'credit_card' ? cartTotals.total : 0;
      return {
        assignedTotal: cartTotals.total,
        remaining: 0,
        cashPortion: cashAmt,
        creditPendingPortion: creditPendingAmt,
        needsClient: paymentMethod === 'account',
      };
    }
    let assignedTotal = 0;
    let cashPortion = 0;
    let creditPendingPortion = 0;
    let needsClient = false;
    for (const row of splitRows) {
      const amt = parseNonNegativeNumber(row.amount) ?? 0;
      assignedTotal = roundMoney(assignedTotal + amt);
      if (row.method === 'cash') {
        cashPortion = roundMoney(cashPortion + amt);
      }
      if (row.method === 'credit_card') {
        creditPendingPortion = roundMoney(creditPendingPortion + amt);
      }
      if (row.method === 'account') {
        needsClient = true;
      }
    }
    return {
      assignedTotal,
      remaining: roundMoney(cartTotals.total - assignedTotal),
      cashPortion,
      creditPendingPortion,
      needsClient,
    };
  }, [isSplitMode, paymentMethod, splitRows, cartTotals.total]);

  const cashChangeSummary = useMemo(() => {
    const clean = Number(cashTenderedInput.replace(',', '.'));
    return computeCashChange(
      splitLiveStats.cashPortion,
      Number.isFinite(clean) ? clean : 0
    );
  }, [splitLiveStats.cashPortion, cashTenderedInput]);

  const suggestedBills = useMemo(
    () => getSuggestedCashBills(splitLiveStats.cashPortion),
    [splitLiveStats.cashPortion]
  );

  const toggleSplitMode = (enable: boolean) => {
    setSaleError(null);
    setCashTenderedInput('');
    if (enable) {
      const half = roundMoney(cartTotals.total / 2);
      const rest = roundMoney(Math.max(0, cartTotals.total - half));
      const secondMethod: Exclude<PaymentMethod, 'split'> =
        paymentMethod === 'mercadopago' ? 'cash' : 'mercadopago';
      setSplitRows([
        {
          id: 'sp-1',
          method: paymentMethod,
          label: '',
          amount: cartTotals.total > 0 ? String(half) : '',
        },
        {
          id: 'sp-2',
          method: secondMethod,
          label: '',
          amount: cartTotals.total > 0 ? String(rest) : '',
        },
      ]);
      setIsSplitMode(true);
    } else {
      if (splitRows.length > 0) {
        setPaymentMethod(splitRows[0].method);
      }
      setIsSplitMode(false);
    }
  };

  const handleAddSplitRow = () => {
    if (splitRows.length >= 8) return;
    const nextIdx = splitRows.length + 1;
    const remainingPositive = Math.max(0, splitLiveStats.remaining);
    setSplitRows((prev) => [
      ...prev,
      {
        id: `sp-${Date.now()}-${nextIdx}`,
        method: 'transfer',
        label: '',
        amount: remainingPositive > 0 ? String(remainingPositive) : '0',
      },
    ]);
  };

  const handleFillRemainingOnSplit = (rowId: string) => {
    const othersSum = splitRows
      .filter((r) => r.id !== rowId)
      .reduce((acc, r) => roundMoney(acc + (parseNonNegativeNumber(r.amount) ?? 0)), 0);
    const fillAmount = roundMoney(Math.max(0, cartTotals.total - othersSum));
    setSplitRows((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, amount: String(fillAmount) } : r))
    );
  };

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cart) {
      map.set(line.productId, line.quantity);
    }
    return map;
  }, [cart]);

  const addProductToCart = (product: Product) => {
    setSaleError(null);
    setLastReceipt(null);
    if (product.stock <= 0) {
      setSaleError(`"${product.name}" no tiene stock disponible.`);
      return;
    }
    setCart((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        const nextQty = roundQty(existing.quantity + 1);
        if (nextQty > product.stock) {
          setSaleError(
            `Stock máximo alcanzado para "${product.name}" (${formatQuantity(product.stock)} ${product.unit}).`
          );
          return prev;
        }
        return prev.map((l) =>
          l.productId === product.id
            ? { ...l, quantity: nextQty, availableStock: product.stock }
            : l
        );
      }
      if (prev.length >= STAGE2_LIMITS.MAX_ATOMIC_SALE_ITEMS) {
        setSaleError(
          `Máximo ${STAGE2_LIMITS.MAX_ATOMIC_SALE_ITEMS} productos distintos por ticket.`
        );
        return prev;
      }
      return [
        ...prev,
        {
          productId: product.id,
          productName: product.name,
          quantity: Math.min(1, product.stock),
          unitPrice: product.salePrice,
          unitCost: product.costPrice,
          availableStock: product.stock,
        },
      ];
    });
  };

  const updateCartQty = (productId: string, nextQtyRaw: number) => {
    setSaleError(null);
    const nextQty = roundQty(nextQtyRaw);
    if (!Number.isFinite(nextQty) || nextQty <= 0) {
      setCart((prev) => prev.filter((l) => l.productId !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((l) => {
        if (l.productId !== productId) return l;
        if (nextQty > l.availableStock) {
          setSaleError(
            `Solo hay ${formatQuantity(l.availableStock)} unidades disponibles de "${l.productName}".`
          );
          return l;
        }
        return { ...l, quantity: nextQty };
      })
    );
  };

  const handleConfirmSale = async () => {
    setSaleError(null);
    setCopiedReceipt(false);

    if (!isSplitMode && paymentMethod === 'account' && !allowAccountCredit) {
      setSaleError('Tu rol de cajero no permite ventas fiadas en cuenta corriente.');
      return;
    }

    const parsed = validateSaleInput({
      clientId: selectedClient?.id,
      clientName: selectedClient?.name,
      orderId: convertingOrder?.id,
      attributedEmployeeId: attributedEmployee?.id,
      attributedEmployeeName: attributedEmployee?.fullName,
      paymentMethod: isSplitMode ? 'split' : paymentMethod,
      ...(isSplitMode
        ? {
            paymentSplits: splitRows.map((r) => ({
              id: r.id,
              method: r.method,
              label: r.label,
              amount: r.amount,
            })),
          }
        : {}),
      cashSessionId: openCashSession?.id,
      actorRole: role,
      discount: cartTotals.discount,
      loyaltyPointsEarned: selectedClient ? loyaltyPointsEarned : undefined,
      loyaltyPointsRedeemed: loyaltyPointsRedeemed > 0 ? loyaltyPointsRedeemed : undefined,
      status: 'completed',
      notes: saleNotes,
      items: cart,
    });

    if (!parsed.ok) {
      setSaleError(parsed.error);
      return;
    }

    if (!isOnline && convertingOrder) {
      setSaleError('Para cobrar un pedido vinculado necesitás conexión a internet.');
      return;
    }

    const paymentSummary = formatSalePaymentSummary(
      {
        paymentMethod: parsed.value.paymentMethod,
        total: parsed.value.total,
        paymentSplits: parsed.value.paymentSplits,
      },
      business.currency
    );

    const linesText = parsed.value.items
      .map(
        (i) =>
          `• ${formatQuantity(i.quantity)} x ${i.productName}: ${formatMoney(
            i.lineTotal,
            business.currency
          )}`
      )
      .join('\n');
    const buildSummaryText = (pending: boolean) =>
      [
        `*${business.name}*`,
        `Comprobante ${parsed.value.saleNumber}${pending ? ' (PENDIENTE DE SINCRONIZACIÓN)' : ''}`,
        selectedClient ? `Cliente: ${selectedClient.name}` : null,
        linesText,
        parsed.value.discount > 0
          ? `Descuento: -${formatMoney(parsed.value.discount, business.currency)}`
          : null,
        `*Total: ${formatMoney(parsed.value.total, business.currency)}* (${paymentSummary})`,
      ]
        .filter(Boolean)
        .join('\n');

    const finalizeOfflineQueue = () => {
      if (!onQueueOfflineSale) {
        setSaleError('Sin conexión y el modo contingencia no está disponible en esta sesión.');
        return;
      }
      const queuedOp = onQueueOfflineSale(parsed.value);
      setLastReceipt({
        saleId: queuedOp.targetDocId,
        saleNumber: parsed.value.saleNumber,
        total: parsed.value.total,
        paymentMethod: parsed.value.paymentMethod,
        paymentSummary,
        clientName: parsed.value.clientName,
        clientPhone: selectedClient?.phone,
        cashRecorded: false,
        summaryText: buildSummaryText(true),
        offlinePending: true,
      });
      setCart([]);
      setDiscountInput('0');
      setCashTenderedInput('');
      setSaleNotes('');
      setSelectedClientId('');
      setAttributedEmployeeId('');
      setRedeemLoyaltyPoints(false);
      setConvertingOrder(null);
      setIsSplitMode(false);
      setSplitRows([]);
    };

    if (!isOnline) {
      finalizeOfflineQueue();
      return;
    }

    setSaleBusy(true);
    try {
      const result =
        isolatedMode && onIsolatedCreateSale
          ? await onIsolatedCreateSale(parsed.value, openCashSession?.id ?? null)
          : await createSaleTransaction(
              business.id,
              userId,
              parsed.value,
              openCashSession?.id ?? null,
              role
            );

      setLastReceipt({
        saleId: result.saleId,
        saleNumber: parsed.value.saleNumber,
        total: parsed.value.total,
        paymentMethod: parsed.value.paymentMethod,
        paymentSummary,
        clientName: parsed.value.clientName,
        clientPhone: selectedClient?.phone,
        cashRecorded: result.cashRecorded,
        summaryText: buildSummaryText(false),
        offlinePending: false,
      });
      setCart([]);
      setDiscountInput('0');
      setCashTenderedInput('');
      setSaleNotes('');
      setSelectedClientId('');
      setAttributedEmployeeId('');
      setRedeemLoyaltyPoints(false);
      setConvertingOrder(null);
      setIsSplitMode(false);
      setSplitRows([]);
      await onRefreshCounts();
    } catch (err) {
      if (isOfflineContingencyNetworkError(err) && onQueueOfflineSale && !convertingOrder) {
        finalizeOfflineQueue();
      } else {
        setSaleError(getFriendlyErrorMessage(err));
      }
    } finally {
      setSaleBusy(false);
    }
  };

  const handleCopyReceipt = async () => {
    if (!lastReceipt) return;
    try {
      await navigator.clipboard.writeText(lastReceipt.summaryText);
      setCopiedReceipt(true);
    } catch {
      setCopiedReceipt(false);
    }
  };

  const openSaleDetail = async (sale: Sale) => {
    setDetailSale(sale);
    setDetailItems([]);
    setVoidReason('');
    setConfirmVoidSaleId(null);
    setDetailError(null);
    if (isolatedMode && isolatedSaleItemsBySaleId?.[sale.id]) {
      setDetailItems(isolatedSaleItemsBySaleId[sale.id]);
      return;
    }
    if (isolatedMode) {
      return;
    }
    setLoadingDetail(true);
    try {
      const items = await listSaleItems(business.id, sale.id);
      setDetailItems(items);
    } catch (err) {
      setDetailError(getFriendlyErrorMessage(err));
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleVoidSale = async () => {
    if (!detailSale) return;
    setDetailError(null);
    setVoidBusy(true);
    try {
      await voidSaleTransaction(
        business.id,
        userId,
        detailSale.id,
        voidReason,
        openCashSession?.id ?? null,
        role
      );
      setDetailSale(null);
      setConfirmVoidSaleId(null);
      await onRefreshCounts();
    } catch (err) {
      setDetailError(getFriendlyErrorMessage(err));
    } finally {
      setVoidBusy(false);
    }
  };

  const handleConvertOrderToPos = (order: Order) => {
    setOrderError(null);
    const guard = checkOrderConvertibleToSale(order);
    if (!guard.ok) {
      setOrderError(guard.reason);
      return;
    }
    setConvertingOrder(order);
    if (order.clientId && clients.some((c) => c.id === order.clientId)) {
      setSelectedClientId(order.clientId);
    } else {
      setSelectedClientId('');
    }
    setRedeemLoyaltyPoints(false);
    setSaleNotes(
      `Pedido de ${order.clientName}${order.notes ? `: ${order.notes}` : ''}`.slice(
        0,
        SCHEMA_LIMITS.NOTES_MAX
      )
    );
    setSaleError(null);
    setLastReceipt(null);
    setSubTab('pos');
  };

  const filteredSales = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return sales.filter((s) => {
      if (historyStatus !== 'all' && s.status !== historyStatus) return false;
      if (!q) return true;
      return (
        s.saleNumber.toLowerCase().includes(q) ||
        (s.clientName && s.clientName.toLowerCase().includes(q)) ||
        formatSalePaymentSummary(s, business.currency).toLowerCase().includes(q)
      );
    });
  }, [sales, historySearch, historyStatus, business.currency]);

  const handleSelectOrderClient = (cid: string) => {
    setOrderClientId(cid);
    const match = clients.find((c) => c.id === cid);
    if (match) {
      setOrderClientName(match.name);
      if (!orderAddress && match.address) {
        setOrderAddress(match.address);
      }
    }
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderError(null);
    const parsed = validateOrderInput({
      clientId: orderClientId || undefined,
      clientName: orderClientName,
      deliveryAddress: orderAddress,
      total: orderTotal,
      deliveryDate: orderDate,
      notes: orderNotes,
    });
    if (!parsed.ok) {
      setOrderError(parsed.error);
      return;
    }
    setOrderBusy(true);
    try {
      await createOrder(business.id, userId, parsed.value);
      setOrderClientId('');
      setOrderClientName('');
      setOrderAddress('');
      setOrderTotal('');
      setOrderNotes('');
      await onRefreshCounts();
    } catch (err) {
      setOrderError(getFriendlyErrorMessage(err));
    } finally {
      setOrderBusy(false);
    }
  };

  const handleAdvanceOrder = async (order: Order, nextStatus: OrderStatus) => {
    setOrderError(null);
    setUpdatingOrderId(order.id);
    try {
      await updateOrderStatus(business.id, order.id, { status: nextStatus });
    } catch (err) {
      setOrderError(getFriendlyErrorMessage(err));
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const visibleOrders = useMemo(() => {
    if (orderFilter === 'all') return orders;
    return orders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled');
  }, [orders, orderFilter]);

  const allowVoid = canManageOperations(role);

  return (
    <div className="space-y-5">
      {/* Header + Sub-tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
            Ventas, POS y pedidos
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Cobro atómico con descuento automático de stock, registro en caja y seguimiento de entregas.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Wallet className="h-4 w-4 text-[#2563eb] shrink-0" />
          {openCashSession ? (
            <span>
              Caja abierta · Inicio{' '}
              <strong className="tabular-nums text-slate-900">
                {formatMoney(openCashSession.openingAmount, business.currency)}
              </strong>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onNavigateTab('cash')}
              className="font-semibold text-amber-700 hover:underline cursor-pointer"
            >
              Caja cerrada · Abrir sesión
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['pos', 'Punto de venta', ShoppingBag],
            ['history', `Historial (${sales.length})`, Receipt],
            ['orders', `Pedidos y entregas (${orders.length})`, Truck],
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

      {/* SUB-TAB 1: POINT OF SALE */}
      {subTab === 'pos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Product Picker */}
          <section className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setScanNotice(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && search.trim()) {
                        const matched = findProductByScanCode(search, activeProducts);
                        if (matched) {
                          e.preventDefault();
                          addProductToCart(matched);
                          setSearch('');
                          setScanNotice(`Agregado al ticket: ${matched.name}`);
                        }
                      }
                    }}
                    placeholder="Buscar producto o escanear código de barras (Enter)..."
                    aria-label="Buscar producto para vender"
                    className="w-full rounded-xl border border-slate-300 pl-10 pr-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setPosScannerOpen(true)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 min-h-[44px] whitespace-nowrap cursor-pointer"
                >
                  <ScanBarcode className="h-4 w-4 text-[#2563eb]" />
                  Escanear
                </button>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="Filtrar por categoría"
                  className="sm:w-44 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
                >
                  <option value="">Todas las categorías</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              {scanNotice && (
                <div className="text-xs font-semibold text-emerald-700">{scanNotice}</div>
              )}
            </div>

            <BarcodeScannerModal
              open={posScannerOpen}
              title="Escanear producto para el POS"
              onDetected={(code) => {
                const matched = findProductByScanCode(code, activeProducts);
                if (matched) {
                  addProductToCart(matched);
                  setSearch('');
                  setScanNotice(`Agregado al ticket: ${matched.name}`);
                } else {
                  setSearch(code);
                  setScanNotice(`Código ${code}: sin coincidencia exacta; filtrado en búsqueda.`);
                }
              }}
              onClose={() => setPosScannerOpen(false)}
            />

            {activeProducts.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center">
                <p className="text-sm font-semibold text-slate-800">
                  No hay productos activos para vender
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Cargá artículos con stock desde la pestaña Productos para comenzar a facturar en el POS.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateTab('products')}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] min-h-[44px] cursor-pointer"
                >
                  Ir a Productos
                </button>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
                Ningún producto coincide con tu búsqueda.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredProducts.map((product) => {
                  const inCartQty = cartQtyMap.get(product.id) ?? 0;
                  const outOfStock = product.stock <= 0;
                  return (
                    <button
                      key={product.id}
                      type="button"
                      disabled={outOfStock}
                      onClick={() => addProductToCart(product)}
                      className={`text-left rounded-2xl border p-4 transition min-h-[88px] flex flex-col justify-between cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                        inCartQty > 0
                          ? 'bg-blue-50/50 border-[#2563eb]'
                          : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 truncate">
                            {product.name}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 truncate">
                            {product.categoryName || 'General'}
                            {product.sku ? ` · ${product.sku}` : ''}
                          </div>
                        </div>
                        {inCartQty > 0 && (
                          <span className="text-xs font-extrabold text-[#2563eb] tabular-nums shrink-0">
                            {formatQuantity(inCartQty)} en ticket
                          </span>
                        )}
                      </div>

                      <div className="mt-3 flex items-baseline justify-between gap-2">
                        <span className="text-base font-extrabold text-slate-900 tabular-nums">
                          {formatMoney(product.salePrice, business.currency)}
                        </span>
                        <span
                          className={`text-xs font-semibold tabular-nums ${
                            outOfStock ? 'text-red-600' : 'text-slate-500'
                          }`}
                        >
                          {outOfStock
                            ? 'Sin stock'
                            : `Stock: ${formatQuantity(product.stock)} ${product.unit}`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Checkout Ticket */}
          <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4 lg:sticky lg:top-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-5 w-5 text-[#2563eb]" />
                <h2 className="text-base font-bold text-slate-900">Ticket actual</h2>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCart([]);
                    setCashTenderedInput('');
                    setSaleError(null);
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-red-600 cursor-pointer"
                >
                  Vaciar
                </button>
              )}
            </div>

            {convertingOrder && (
              <div className="rounded-xl bg-blue-50 border border-blue-200 p-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-bold text-blue-950">
                    Cobro de pedido: {convertingOrder.clientName} (
                    {formatMoney(convertingOrder.total, business.currency)})
                  </div>
                  <button
                    type="button"
                    onClick={() => setConvertingOrder(null)}
                    aria-label="Desvincular pedido"
                    className="text-blue-700 hover:text-blue-950 cursor-pointer shrink-0"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <p className="text-[11px] text-blue-900">
                  Agregá los artículos al ticket. Al confirmar la venta el pedido pasará a Entregado sin duplicarse.
                </p>
              </div>
            )}

            {lastReceipt && (
              <div
                data-testid="pos-last-receipt"
                className={`rounded-xl border p-4 space-y-2.5 ${
                  lastReceipt.offlinePending
                    ? 'bg-amber-50 border-amber-300'
                    : 'bg-emerald-50 border-emerald-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div
                      className={`text-sm font-bold ${
                        lastReceipt.offlinePending ? 'text-amber-950' : 'text-emerald-900'
                      }`}
                    >
                      {lastReceipt.offlinePending
                        ? `Comprobante provisional ${lastReceipt.saleNumber}`
                        : `Venta ${lastReceipt.saleNumber} registrada`}
                    </div>
                    {lastReceipt.offlinePending && (
                      <div
                        data-testid="offline-provisional-warning"
                        className="mt-1 text-xs font-bold text-amber-900"
                      >
                        Pendiente de sincronización — Venta en modo contingencia no confirmada en servidor
                      </div>
                    )}
                    <div
                      className={`text-xs mt-0.5 tabular-nums ${
                        lastReceipt.offlinePending ? 'text-amber-800' : 'text-emerald-800'
                      }`}
                    >
                      Total {formatMoney(lastReceipt.total, business.currency)} ·{' '}
                      {lastReceipt.paymentSummary}
                      {lastReceipt.cashRecorded ? ' · Efectivo ingresado en caja' : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLastReceipt(null)}
                    aria-label="Cerrar aviso"
                    className={`p-1 cursor-pointer ${
                      lastReceipt.offlinePending
                        ? 'text-amber-800 hover:text-amber-950'
                        : 'text-emerald-700 hover:text-emerald-900'
                    }`}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyReceipt()}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border bg-white px-3 py-2 text-xs font-semibold min-h-[40px] cursor-pointer ${
                      lastReceipt.offlinePending
                        ? 'border-amber-300 text-amber-950 hover:bg-amber-100/50'
                        : 'border-emerald-300 text-emerald-900 hover:bg-emerald-100/50'
                    }`}
                  >
                    {copiedReceipt ? (
                      <>
                        <Check className="h-4 w-4" />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        Copiar texto
                      </>
                    )}
                  </button>
                  {lastReceipt.offlinePending && onOpenOfflineCenter ? (
                    <button
                      type="button"
                      onClick={onOpenOfflineCenter}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100/50 min-h-[40px] cursor-pointer"
                    >
                      Ver cola offline
                    </button>
                  ) : (
                    <>
                      <a
                        href={buildWhatsAppUrl(lastReceipt.summaryText, lastReceipt.clientPhone)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100/50 min-h-[40px]"
                      >
                        <MessageCircle className="h-4 w-4" />
                        WhatsApp
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          const createdSale = sales.find((s) => s.id === lastReceipt.saleId);
                          if (createdSale) {
                            void openSaleDetail(createdSale);
                          } else {
                            setSubTab('history');
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100/50 min-h-[40px] cursor-pointer"
                      >
                        <Printer className="h-4 w-4" />
                        Imprimir
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {saleError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
                {saleError}
              </div>
            )}

            {cart.length === 0 ? (
              <div className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-500">
                Tocá los productos de la lista para sumarlos al ticket. Podés ajustar cantidades, aplicar descuentos o fiar a cuenta corriente.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto pr-1">
                {cart.map((line) => (
                  <div key={line.productId} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {line.productName}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {formatMoney(line.unitPrice, business.currency)} c/u
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.productId, line.quantity - 1)}
                        aria-label={`Restar ${line.productName}`}
                        className="h-9 w-9 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-10 text-center text-sm font-bold tabular-nums text-slate-900">
                        {formatQuantity(line.quantity)}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.productId, line.quantity + 1)}
                        aria-label={`Sumar ${line.productName}`}
                        className="h-9 w-9 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="w-20 text-right text-sm font-bold tabular-nums text-slate-900 shrink-0">
                      {formatMoney(line.quantity * line.unitPrice, business.currency)}
                    </div>

                    <button
                      type="button"
                      onClick={() => updateCartQty(line.productId, 0)}
                      aria-label={`Quitar ${line.productName}`}
                      className="h-9 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Payment & Customer */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    {isSplitMode ? 'Cobro dividido (varios medios)' : 'Medio de pago'}
                  </span>
                  <button
                    type="button"
                    data-testid="pos-split-toggle"
                    onClick={() => toggleSplitMode(!isSplitMode)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold border cursor-pointer transition ${
                      isSplitMode
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50 hover:text-[#2563EB]'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    {isSplitMode ? 'Volver a pago único' : 'Pago dividido'}
                  </button>
                </div>

                {!isSplitMode ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {POS_SINGLE_PAYMENT_METHODS.map((pm) => {
                      const isDisabled = pm === 'account' && !allowAccountCredit;
                      return (
                        <button
                          key={pm}
                          type="button"
                          disabled={isDisabled}
                          onClick={() => setPaymentMethod(pm)}
                          title={
                            isDisabled
                              ? 'Solo dueño, admin o encargado puede vender en cuenta corriente'
                              : undefined
                          }
                          className={`rounded-xl px-2 py-2 text-[11px] font-semibold border min-h-[38px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed leading-tight ${
                            paymentMethod === pm
                              ? 'bg-blue-50 border-[#2563EB] text-[#1E3A8A]'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {PAYMENT_METHOD_LABELS[pm]}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    data-testid="pos-split-builder"
                    className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2.5"
                  >
                    {splitRows.map((row, idx) => (
                      <div
                        key={row.id}
                        className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <select
                            aria-label={`Medio de pago ${idx + 1}`}
                            value={row.method}
                            onChange={(e) => {
                              const nextMethod = e.target.value as Exclude<PaymentMethod, 'split'>;
                              setSplitRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, method: nextMethod } : r
                                )
                              );
                            }}
                            className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold min-h-[36px]"
                          >
                            {POS_SINGLE_PAYMENT_METHODS.filter(
                              (pm) => pm !== 'account' || allowAccountCredit
                            ).map((pm) => (
                              <option key={pm} value={pm}>
                                {PAYMENT_METHOD_LABELS[pm]}
                              </option>
                            ))}
                          </select>

                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Importe medio ${idx + 1}`}
                            value={row.amount}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSplitRows((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, amount: val } : r))
                              );
                            }}
                            placeholder="0"
                            className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-right text-xs font-bold tabular-nums min-h-[36px]"
                          />

                          {splitRows.length > 2 && (
                            <button
                              type="button"
                              aria-label={`Quitar medio ${idx + 1}`}
                              onClick={() =>
                                setSplitRows((prev) => prev.filter((r) => r.id !== row.id))
                              }
                              className="h-9 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            maxLength={48}
                            value={row.label}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSplitRows((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, label: val } : r))
                              );
                            }}
                            placeholder="Detalle opcional (ej. Banco Galicia)"
                            className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] text-slate-700"
                          />
                          {Math.abs(splitLiveStats.remaining) > 0.05 && (
                            <button
                              type="button"
                              onClick={() => handleFillRemainingOnSplit(row.id)}
                              className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-[#2563EB] hover:bg-blue-100 whitespace-nowrap cursor-pointer"
                            >
                              Completar restante
                            </button>
                          )}
                        </div>
                      </div>
                    ))}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      {splitRows.length < 8 ? (
                        <button
                          type="button"
                          onClick={handleAddSplitRow}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Agregar otro medio
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-500">Máximo 8 medios</span>
                      )}

                      <div
                        data-testid="split-balance-status"
                        className={`text-xs font-bold tabular-nums ${
                          Math.abs(splitLiveStats.remaining) <= 0.05
                            ? 'text-emerald-700'
                            : 'text-amber-800'
                        }`}
                      >
                        {Math.abs(splitLiveStats.remaining) <= 0.05
                          ? 'Total cubierto 100%'
                          : splitLiveStats.remaining > 0
                            ? `Falta asignar: ${formatMoney(splitLiveStats.remaining, business.currency)}`
                            : `Excedente: ${formatMoney(Math.abs(splitLiveStats.remaining), business.currency)}`}
                      </div>
                    </div>
                  </div>
                )}

                {!allowAccountCredit && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Tu rol de cajero no habilita ventas fiadas en cuenta corriente.
                  </p>
                )}
              </div>

              {splitLiveStats.cashPortion > 0 && !openCashSession && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                  No hay turno de caja abierto: la venta se registrará igual y descontará stock, pero el efectivo no sumará al arqueo hasta que{' '}
                  <button
                    type="button"
                    onClick={() => onNavigateTab('cash')}
                    className="font-bold underline cursor-pointer"
                  >
                    abras la caja
                  </button>
                  .
                </div>
              )}

              {splitLiveStats.creditPendingPortion > 0 && (
                <div className="rounded-xl bg-sky-50 border border-sky-200 px-3 py-2 text-xs text-sky-950">
                  Tarjeta de crédito ({formatMoney(splitLiveStats.creditPendingPortion, business.currency)}): se registra aparte como <strong>Crédito pendiente de acreditación</strong> hasta su cobro real.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Cliente {splitLiveStats.needsClient ? '*' : '(opcional)'}
                  </label>
                  <select
                    value={selectedClientId}
                    onChange={(e) => {
                      setSelectedClientId(e.target.value);
                      setRedeemLoyaltyPoints(false);
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
                  >
                    <option value="">
                      {splitLiveStats.needsClient ? 'Seleccioná un cliente...' : 'Consumidor final'}
                    </option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.balance > 0 ? ` (Debe ${formatMoney(c.balance, business.currency)})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Descuento ({business.currency})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tabular-nums min-h-[44px]"
                  />
                </div>
              </div>

              {selectedClient && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                      <Gift className="h-3.5 w-3.5 text-[#2563eb]" />
                      Puntos acumulados: <strong className="tabular-nums">{availableLoyaltyPoints}</strong>
                      {loyaltyPointsEarned > 0 && (
                        <span className="text-emerald-700 font-semibold">
                          (+{loyaltyPointsEarned} con esta compra)
                        </span>
                      )}
                    </span>
                    {selectedClient.discountPct && selectedClient.discountPct > 0 && cart.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDiscountInput(
                            String(roundMoney(baseCartTotals.subtotal * (selectedClient.discountPct! / 100)))
                          )
                        }
                        className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 font-semibold text-[#2563eb] hover:bg-blue-50 cursor-pointer"
                      >
                        Aplicar {selectedClient.discountPct}% habitual
                      </button>
                    )}
                  </div>
                  {availableLoyaltyPoints > 0 && cart.length > 0 && (
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={redeemLoyaltyPoints}
                        onChange={(e) => setRedeemLoyaltyPoints(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                      />
                      Canjear {maxRedeemablePoints} pts (1 pt = {formatMoney(10, business.currency)} · desc.{' '}
                      {formatMoney(maxRedeemablePoints * 10, business.currency)})
                    </label>
                  )}
                </div>
              )}

              {activeStaffEmployees.length > 0 && (
                <div>
                  <label
                    htmlFor="pos-attributed-employee"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Vendedor atribuido (opcional)
                  </label>
                  <select
                    id="pos-attributed-employee"
                    value={attributedEmployeeId}
                    onChange={(e) => setAttributedEmployeeId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs min-h-[40px]"
                  >
                    <option value="">Sin atribuir (toma usuario actual si está vinculado)</option>
                    {activeStaffEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName} ({emp.jobRole})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Notas del comprobante
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.NOTES_MAX}
                  value={saleNotes}
                  onChange={(e) => setSaleNotes(e.target.value)}
                  placeholder="Observación opcional..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]"
                />
              </div>
            </div>

            {/* Totals & Cash Change Calculator */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5">
              <div className="flex justify-between text-xs text-slate-600 tabular-nums">
                <span>Subtotal</span>
                <span>{formatMoney(cartTotals.subtotal, business.currency)}</span>
              </div>
              {cartTotals.discount > 0 && (
                <div className="flex justify-between text-xs text-emerald-700 tabular-nums">
                  <span>Descuento</span>
                  <span>-{formatMoney(cartTotals.discount, business.currency)}</span>
                </div>
              )}
              <div className="flex justify-between items-baseline pt-1.5 border-t border-slate-200">
                <span className="text-sm font-bold text-slate-900">Total a cobrar</span>
                <span className="text-2xl font-extrabold text-slate-900 tabular-nums">
                  {formatMoney(cartTotals.total, business.currency)}
                </span>
              </div>

              {splitLiveStats.cashPortion > 0 && cartTotals.total > 0 && (
                <div className="pt-2.5 border-t border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="pos-cash-tendered"
                      className="text-xs font-semibold text-slate-700"
                    >
                      {isSplitMode
                        ? `Paga efectivo (${formatMoney(splitLiveStats.cashPortion, business.currency)}) con`
                        : `Paga con (${business.currency})`}
                    </label>
                    <input
                      id="pos-cash-tendered"
                      type="text"
                      inputMode="decimal"
                      value={cashTenderedInput}
                      onChange={(e) => setCashTenderedInput(e.target.value)}
                      placeholder="Opcional..."
                      className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm font-bold tabular-nums min-h-[38px]"
                    />
                  </div>
                  {suggestedBills.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {suggestedBills.map((bill) => (
                        <button
                          key={bill}
                          type="button"
                          onClick={() => setCashTenderedInput(String(bill))}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 tabular-nums cursor-pointer"
                        >
                          {bill === splitLiveStats.cashPortion
                            ? 'Exacto'
                            : formatMoney(bill, business.currency)}
                        </button>
                      ))}
                    </div>
                  )}
                  {cashTenderedInput.trim() !== '' && (
                    <div
                      className={`flex justify-between text-xs font-bold tabular-nums rounded-lg px-2.5 py-1.5 ${
                        cashChangeSummary.isSufficient
                          ? 'bg-emerald-100/80 text-emerald-900'
                          : 'bg-amber-100/80 text-amber-950'
                      }`}
                    >
                      <span>
                        {cashChangeSummary.isSufficient ? 'Vuelto a entregar' : 'Falta cubrir'}
                      </span>
                      <span>
                        {formatMoney(
                          cashChangeSummary.isSufficient
                            ? cashChangeSummary.changeDue
                            : cashChangeSummary.missingAmount,
                          business.currency
                        )}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={saleBusy || cart.length === 0}
              onClick={() => void handleConfirmSale()}
              data-testid="pos-confirm-sale"
              className="w-full rounded-xl bg-[#2563eb] px-4 py-3 text-sm font-bold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[48px] cursor-pointer"
            >
              {saleBusy
                ? 'Registrando venta...'
                : !isOnline
                  ? 'Guardar venta offline (pendiente)'
                  : 'Confirmar y cobrar'}
            </button>
          </section>
        </div>
      )}

      {/* SUB-TAB 2: SALES HISTORY */}
      {subTab === 'history' && (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Buscar por número de comprobante, cliente o medio..."
                className="w-full rounded-xl border border-slate-300 pl-10 pr-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>
            <select
              value={historyStatus}
              onChange={(e) => setHistoryStatus(e.target.value)}
              className="sm:w-48 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
            >
              <option value="all">Todos los estados</option>
              <option value="completed">Completadas</option>
              <option value="voided">Anuladas</option>
            </select>
          </div>

          {filteredSales.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Todavía no hay ventas registradas que coincidan con este filtro.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredSales.map((s) => (
                <div
                  key={s.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 font-mono">
                        {s.saleNumber}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          s.status === 'voided' ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        · {SALE_STATUS_LABELS[s.status]}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {formatDateTime(s.createdAt)} · {formatSalePaymentSummary(s, business.currency)}
                      {s.clientName ? ` · ${s.clientName}` : ' · Consumidor final'}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-right">
                      <div
                        className={`text-base font-extrabold tabular-nums ${
                          s.status === 'voided'
                            ? 'text-slate-400 line-through'
                            : 'text-slate-900'
                        }`}
                      >
                        {formatMoney(s.total, business.currency)}
                      </div>
                      {s.discount > 0 && (
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          Desc. {formatMoney(s.discount, business.currency)}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void openSaleDetail(s)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Detalle
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SUB-TAB 3: ORDERS & DELIVERIES */}
      {subTab === 'orders' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ClipboardList className="h-5 w-5 text-[#2563eb]" />
              <h2 className="text-base font-bold text-slate-900">Nuevo pedido o envío</h2>
            </div>

            {orderError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {orderError}
              </div>
            )}

            <form onSubmit={handleCreateOrder} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Cliente registrado (opcional)
                </label>
                <select
                  value={orderClientId}
                  onChange={(e) => handleSelectOrderClient(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
                >
                  <option value="">Ingresar nombre manualmente</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombre del cliente *
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.DISPLAY_NAME_MAX}
                  value={orderClientName}
                  onChange={(e) => setOrderClientName(e.target.value)}
                  placeholder="Ej: Laura Gómez"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Importe total *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={orderTotal}
                    onChange={(e) => setOrderTotal(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Fecha de entrega
                  </label>
                  <input
                    type="date"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Dirección o punto de retiro
                </label>
                <input
                  type="text"
                  maxLength={STAGE2_LIMITS.ORDER_ADDRESS_MAX}
                  value={orderAddress}
                  onChange={(e) => setOrderAddress(e.target.value)}
                  placeholder="Ej: Av. Rivadavia 2450 / Retira en local"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Detalle del pedido
                </label>
                <textarea
                  rows={2}
                  maxLength={SCHEMA_LIMITS.NOTES_MAX}
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder="Artículos encargados, horario o indicaciones..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={orderBusy || !isOnline}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                {!isOnline
                  ? 'Pedidos requieren conexión'
                  : orderBusy
                    ? 'Guardando pedido...'
                    : 'Crear pedido'}
              </button>
            </form>
          </section>

          <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold text-slate-900">Seguimiento de pedidos</h2>
              <select
                value={orderFilter}
                onChange={(e) => setOrderFilter(e.target.value as 'active' | 'all')}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
              >
                <option value="active">En curso</option>
                <option value="all">Todos ({orders.length})</option>
              </select>
            </div>

            {visibleOrders.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                No hay pedidos en esta vista.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {visibleOrders.map((order) => {
                  const nextOptions = getNextOrderStatuses(order.status);
                  const isLocked = nextOptions.length === 0;
                  const primaryNext = nextOptions.find((s) => s !== 'cancelled');
                  return (
                    <div key={order.id} className="py-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900">
                            {order.clientName}
                            <span
                              className={`ml-2 text-xs font-semibold ${
                                order.status === 'delivered'
                                  ? 'text-emerald-700'
                                  : order.status === 'cancelled'
                                    ? 'text-red-600'
                                    : 'text-[#2563eb]'
                              }`}
                            >
                              · {ORDER_STATUS_LABELS[order.status]}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {order.deliveryAddress || 'Retiro en mostrador'}
                            {order.deliveryDate ? ` · Entrega ${order.deliveryDate}` : ''}
                          </div>
                          {order.notes && (
                            <p className="text-xs text-slate-600 mt-1">{order.notes}</p>
                          )}
                        </div>
                        <div className="text-base font-extrabold text-slate-900 tabular-nums shrink-0">
                          {formatMoney(order.total, business.currency)}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {order.linkedSaleId ? (
                          <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                            <Check className="h-3.5 w-3.5" />
                            Cobrado en POS
                          </span>
                        ) : (
                          checkOrderConvertibleToSale(order).ok && (
                            <button
                              type="button"
                              onClick={() => handleConvertOrderToPos(order)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] min-h-[38px] cursor-pointer"
                            >
                              <ShoppingCart className="h-3.5 w-3.5" />
                              Cobrar en POS
                            </button>
                          )
                        )}
                        {!isLocked && primaryNext && (
                          <button
                            type="button"
                            disabled={updatingOrderId === order.id}
                            onClick={() => void handleAdvanceOrder(order, primaryNext)}
                            className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 min-h-[38px] cursor-pointer"
                          >
                            Pasar a {ORDER_STATUS_LABELS[primaryNext]}
                          </button>
                        )}
                        {!isLocked && (
                          <select
                            value=""
                            disabled={updatingOrderId === order.id}
                            onChange={(e) => {
                              const val = e.target.value as OrderStatus;
                              if (val) void handleAdvanceOrder(order, val);
                            }}
                            aria-label={`Cambiar estado de pedido de ${order.clientName}`}
                            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 min-h-[38px]"
                          >
                            <option value="">Otro estado...</option>
                            {nextOptions.map((st) => (
                              <option key={st} value={st}>
                                {ORDER_STATUS_LABELS[st]}
                              </option>
                            ))}
                          </select>
                        )}
                        <a
                          href={buildWhatsAppUrl(
                            buildOrderWhatsAppText(business.name, order, business.currency),
                            clients.find((c) => c.id === order.clientId)?.phone
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 min-h-[38px]"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          Avisar WhatsApp
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SALE DETAIL, PRINTABLE COMPROBANTE X & VOID MODAL */}
      {detailSale && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sale-detail-title"
        >
          <div className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <BrandLogo variant="mark" className="h-11 w-11" />
                <div className="min-w-0">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500 truncate">
                    {business.legalName || business.name}
                    {business.taxId ? ` · CUIT ${business.taxId}` : ''}
                  </div>
                  <h2 id="sale-detail-title" className="text-lg font-bold text-slate-900 font-mono">
                    Comprobante X · {detailSale.saleNumber}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {formatDateTime(detailSale.createdAt)} ·{' '}
                    {formatSalePaymentSummary(detailSale, business.currency)} ·{' '}
                    {SALE_STATUS_LABELS[detailSale.status]}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailSale(null)}
                aria-label="Cerrar detalle"
                className="no-print h-10 w-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {detailSale.clientName && (
              <div className="text-xs text-slate-600">
                <strong>Cliente:</strong> {detailSale.clientName}
              </div>
            )}
            {detailSale.attributedEmployeeName && (
              <div className="text-xs text-slate-600">
                <strong>Vendedor atribuido:</strong> {detailSale.attributedEmployeeName}
              </div>
            )}

            {detailError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
                {detailError}
              </div>
            )}

            {loadingDetail ? (
              <p className="py-6 text-center text-sm text-slate-500">Cargando renglones...</p>
            ) : (
              <div className="divide-y divide-slate-100 border-y border-slate-100">
                {detailItems.map((it) => (
                  <div key={it.id || it.productId} className="py-2.5 flex justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{it.productName}</div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {formatQuantity(it.quantity)} × {formatMoney(it.unitPrice, business.currency)}
                      </div>
                    </div>
                    <div className="font-bold text-slate-900 tabular-nums shrink-0">
                      {formatMoney(it.lineTotal, business.currency)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1 text-sm tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>{formatMoney(detailSale.subtotal, business.currency)}</span>
              </div>
              {detailSale.discount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Descuento</span>
                  <span>-{formatMoney(detailSale.discount, business.currency)}</span>
                </div>
              )}
              <div className="flex justify-between font-extrabold text-slate-900 text-base pt-1 border-t border-slate-100">
                <span>Total</span>
                <span>{formatMoney(detailSale.total, business.currency)}</span>
              </div>
            </div>

            {detailSale.paymentSplits && detailSale.paymentSplits.length > 1 && (
              <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3 space-y-1 text-xs">
                <div className="font-bold text-[#1E3A8A]">Desglose de pago combinado</div>
                {detailSale.paymentSplits.map((sp) => (
                  <div key={sp.id} className="flex justify-between tabular-nums text-slate-700">
                    <span>
                      {sp.label || PAYMENT_METHOD_LABELS[sp.method]}
                      {sp.settlementStatus === 'pending_settlement' ? ' (a acreditar)' : ''}
                    </span>
                    <span className="font-semibold">
                      {formatMoney(sp.amount, business.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {detailSale.notes && (
              <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                <strong>Notas:</strong> {detailSale.notes}
              </div>
            )}

            <div className="text-[11px] text-slate-400 text-center pt-1">
              Comprobante interno no válido como factura fiscal AFIP · El Negocio en el Bolsillo
            </div>

            <div className="no-print flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={loadingDetail}
                onClick={() => window.print()}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                Imprimir / Guardar PDF
              </button>
            </div>

            {allowVoid && !isolatedMode && detailSale.status !== 'voided' && (
              <div className="no-print pt-3 border-t border-slate-200 space-y-2.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Motivo de anulación (reintegra el stock automáticamente)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Ej: Error de carga o devolución del cliente"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm min-h-[42px]"
                />
                {confirmVoidSaleId === detailSale.id ? (
                  <div className="rounded-xl bg-red-50 border border-red-200 p-3 space-y-2">
                    <div className="flex items-start gap-2 text-xs text-red-900 font-semibold">
                      <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                      <span>
                        Confirmá que querés anular la venta {detailSale.saleNumber}. Se reintegrará el stock y se dejará registro en auditoría.
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={voidBusy}
                        onClick={() => setConfirmVoidSaleId(null)}
                        className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={voidBusy || loadingDetail}
                        onClick={() => void handleVoidSale()}
                        className="flex-1 rounded-xl bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60 min-h-[40px] cursor-pointer"
                      >
                        {voidBusy ? 'Anulando...' : 'Sí, anular venta'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={voidBusy || loadingDetail || !isOnline}
                    onClick={() => setConfirmVoidSaleId(detailSale.id)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60 min-h-[44px] cursor-pointer"
                  >
                    <Ban className="h-4 w-4" />
                    {!isOnline ? 'Anular venta requiere conexión' : 'Anular venta'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
