import React, { useMemo, useState } from 'react';
import { useRegisterLevel3Back } from './NavigationBackContext';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Info,
  PackageCheck,
  Pencil,
  Plus,
  ShoppingCart,
  Trash2,
  TrendingUp,
  Truck,
  X,
} from 'lucide-react';
import {
  ACQUISITION_TYPE_LABELS,
  canManageOperations,
  canManageSettings,
  SHOPPING_STATUS_LABELS,
  SUPPLIER_SCHEDULE_STATUS_LABELS,
  UNIT_LABELS,
  type Business,
  type CashSession,
  type MemberRole,
  type Product,
  type ProductUnit,
  type Purchase,
  type PurchaseItem,
  type Sale,
  type SaleItem,
  type ShoppingAcquisitionType,
  type ShoppingListItem,
  type Supplier,
  type SupplierSchedule,
  type SupplierScheduleStatus,
  type SupplyConsumptionProfile,
} from '../domain/types';
import { formatMoney, formatQuantity, parseNonNegativeNumber, roundMoney, SCHEMA_LIMITS } from '../domain/validation';
import {
  buildPurchaseDraftFromShoppingItem,
  buildPurchasesHistoryCsv,
  buildShoppingListCsv,
  buildSupplierScheduleCsv,
  computeIntelligentRestockPlan,
  computeScheduleReminders,
  computeSupplierDossier,
  formatIsoDateLocal,
  getMondayIso,
  getWeekDays,
  shiftWeekIso,
  validateShoppingListItemInput,
  validateSupplierScheduleInput,
  validateSupplyProfileInput,
} from '../domain/stage65Purchasing';
import { listPurchaseItems } from '../firebase/financeService';
import { fetchProductRankingFromRecentSales } from '../firebase/salesService';
import {
  convertShoppingListItemToPurchaseTransaction,
  createShoppingListItem,
  createSupplierSchedule,
  deleteShoppingListItem,
  deleteSupplierSchedule,
  deleteSupplyProfile,
  saveSupplyProfile,
  scheduleShoppingListItemBatch,
  updateShoppingListItem,
  updateSupplierSchedule,
} from '../firebase/stage65Service';
import { getFriendlyErrorMessage } from '../firebase/errors';

interface PurchasingPlannerViewProps {
  business: Business;
  userId: string;
  role: MemberRole;
  products: Product[];
  suppliers: Supplier[];
  purchases: Purchase[];
  sales: Sale[];
  schedules: SupplierSchedule[];
  shoppingList: ShoppingListItem[];
  supplyProfiles: SupplyConsumptionProfile[];
  openCashSession: CashSession | null;
  onRefreshCounts: () => Promise<void>;
  isolatedMode?: boolean;
  onIsolatedAddShoppingItem?: (item: ShoppingListItem) => void;
  onIsolatedDeleteShoppingItem?: (id: string) => void;
  onIsolatedAddSchedule?: (schedule: SupplierSchedule) => void;
}

type PlannerSubTab = 'calendar' | 'shopping' | 'restock' | 'dossiers';

const SCHEDULE_STATUS_OPTIONS: readonly SupplierScheduleStatus[] = [
  'pending_prep',
  'ready_to_order',
  'ordered',
  'in_transit',
  'received',
  'cancelled',
];

function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const PurchasingPlannerView: React.FC<PurchasingPlannerViewProps> = ({
  business,
  userId,
  role,
  products,
  suppliers,
  purchases,
  sales,
  schedules,
  shoppingList,
  supplyProfiles,
  openCashSession,
  onRefreshCounts,
  isolatedMode = false,
  onIsolatedAddShoppingItem,
  onIsolatedDeleteShoppingItem,
  onIsolatedAddSchedule,
}) => {
  const canOperate = canManageOperations(role);
  const canDeleteAdmin = canManageSettings(role);
  const todayIso = useMemo(() => formatIsoDateLocal(new Date()), []);

  const [subTab, setSubTab] = useState<PlannerSubTab>('calendar');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // ==========================================================
  // 1. Weekly Supplier Calendar State
  // ==========================================================
  const [weekAnchorIso, setWeekAnchorIso] = useState<string>(() => getMondayIso());
  const [supplierFilterId, setSupplierFilterId] = useState<string>('all');
  const weekDays = useMemo(() => getWeekDays(weekAnchorIso), [weekAnchorIso]);

  const reminders = useMemo(
    () => computeScheduleReminders(schedules, todayIso),
    [schedules, todayIso]
  );

  // Create / Edit Schedule Modal State
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  useRegisterLevel3Back(scheduleModalOpen, 'purchasing-schedule-modal', () =>
    setScheduleModalOpen(false)
  );
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [schSupplierId, setSchSupplierId] = useState('');
  const [schSupplierName, setSchSupplierName] = useState('');
  const [schOrderDate, setSchOrderDate] = useState(todayIso);
  const [schExpectedDate, setSchExpectedDate] = useState(todayIso);
  const [schStatus, setSchStatus] = useState<SupplierScheduleStatus>('pending_prep');
  const [schReminder, setSchReminder] = useState('');
  const [schNotes, setSchNotes] = useState('');
  const [schItemName, setSchItemName] = useState('');
  const [schItemProductId, setSchItemProductId] = useState('');
  const [schItemQty, setSchItemQty] = useState('1');
  const [schItemUnit, setSchItemUnit] = useState<ProductUnit>('u');
  const [schItemCost, setSchItemCost] = useState('');
  const [schItems, setSchItems] = useState<
    Array<{
      name: string;
      productId?: string;
      quantity: number;
      unit: ProductUnit;
      estimatedUnitCost?: number;
    }>
  >([]);
  const [schBusy, setSchBusy] = useState(false);

  const openNewScheduleModal = (presetDateIso?: string) => {
    setActionError(null);
    setEditingScheduleId(null);
    setSchSupplierId('');
    setSchSupplierName('');
    setSchOrderDate(presetDateIso ?? todayIso);
    setSchExpectedDate(presetDateIso ?? todayIso);
    setSchStatus('pending_prep');
    setSchReminder('');
    setSchNotes('');
    setSchItems([]);
    setSchItemName('');
    setSchItemProductId('');
    setSchItemQty('1');
    setSchItemUnit('u');
    setSchItemCost('');
    setScheduleModalOpen(true);
  };

  const openEditScheduleModal = (sch: SupplierSchedule) => {
    setActionError(null);
    setEditingScheduleId(sch.id);
    setSchSupplierId(sch.supplierId ?? '');
    setSchSupplierName(sch.supplierName);
    setSchOrderDate(sch.orderDate);
    setSchExpectedDate(sch.expectedDeliveryDate);
    setSchStatus(sch.status);
    setSchReminder(sch.reminderText ?? '');
    setSchNotes(sch.notes ?? '');
    setSchItems(sch.items.map((it) => ({ ...it })));
    setScheduleModalOpen(true);
  };

  const handleAddSchLine = () => {
    const qty = parseNonNegativeNumber(schItemQty);
    if (!schItemName.trim() || qty === null || qty <= 0) {
      setActionError('Ingresá nombre y cantidad mayor a 0 para el artículo programado.');
      return;
    }
    const cost = schItemCost.trim() ? parseNonNegativeNumber(schItemCost) : undefined;
    if (schItemCost.trim() && cost === null) {
      setActionError('El costo estimado debe ser un número válido.');
      return;
    }
    setSchItems((prev) => [
      ...prev,
      {
        name: schItemName.trim(),
        ...(schItemProductId ? { productId: schItemProductId } : {}),
        quantity: qty,
        unit: schItemUnit,
        ...(cost !== undefined && cost !== null ? { estimatedUnitCost: cost } : {}),
      },
    ]);
    setSchItemName('');
    setSchItemProductId('');
    setSchItemQty('1');
    setSchItemCost('');
    setActionError(null);
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const parsed = validateSupplierScheduleInput({
      supplierId: schSupplierId || undefined,
      supplierName: schSupplierName,
      items: schItems,
      orderDate: schOrderDate,
      expectedDeliveryDate: schExpectedDate,
      receivedDate: schStatus === 'received' ? todayIso : undefined,
      status: schStatus,
      reminderText: schReminder,
      notes: schNotes,
    });
    if (!parsed.ok) {
      setActionError(parsed.error);
      return;
    }

    if (isolatedMode) {
      onIsolatedAddSchedule?.({
        id: `iso-sch-${Date.now()}`,
        ...parsed.value,
        createdBy: userId,
      });
      setScheduleModalOpen(false);
      setActionMsg('Programación agregada en entorno aislado (sin escritura en Firestore).');
      return;
    }

    setSchBusy(true);
    try {
      if (editingScheduleId) {
        await updateSupplierSchedule(
          business.id,
          userId,
          editingScheduleId,
          parsed.value,
          role,
          `Actualización programación ${parsed.value.supplierName} (${SUPPLIER_SCHEDULE_STATUS_LABELS[parsed.value.status]})`
        );
        setActionMsg('Programación semanal actualizada.');
      } else {
        await createSupplierSchedule(business.id, userId, parsed.value, role);
        setActionMsg('Programación semanal guardada en el calendario.');
      }
      setScheduleModalOpen(false);
    } catch (err) {
      setActionError(getFriendlyErrorMessage(err));
    } finally {
      setSchBusy(false);
    }
  };

  const handleQuickScheduleStatus = async (
    sch: SupplierSchedule,
    nextStatus: SupplierScheduleStatus
  ) => {
    if (isolatedMode) return;
    setActionError(null);
    try {
      await updateSupplierSchedule(
        business.id,
        userId,
        sch.id,
        {
          status: nextStatus,
          ...(nextStatus === 'received' ? { receivedDate: todayIso } : {}),
        },
        role,
        `Estado calendario ${sch.supplierName} → ${SUPPLIER_SCHEDULE_STATUS_LABELS[nextStatus]}`
      );
      setActionMsg(
        `Entrega de ${sch.supplierName} actualizada a "${SUPPLIER_SCHEDULE_STATUS_LABELS[nextStatus]}".`
      );
    } catch (err) {
      setActionError(getFriendlyErrorMessage(err));
    }
  };

  const handleQuickRescheduleDate = async (sch: SupplierSchedule, nextDate: string) => {
    if (isolatedMode || !nextDate) return;
    setActionError(null);
    try {
      await updateSupplierSchedule(
        business.id,
        userId,
        sch.id,
        { expectedDeliveryDate: nextDate },
        role,
        `Reprogramación ${sch.supplierName} para ${nextDate}`
      );
      setActionMsg(`Entrega reprogramada para ${nextDate}.`);
    } catch (err) {
      setActionError(getFriendlyErrorMessage(err));
    }
  };

  // ==========================================================
  // 2. Smart Shopping List State & Conversion Modal
  // ==========================================================
  const [slTypeFilter, setSlTypeFilter] = useState<'all' | ShoppingAcquisitionType>('all');
  const [slEditingId, setSlEditingId] = useState<string | null>(null);
  const [slProductId, setSlProductId] = useState('');
  const [slName, setSlName] = useState('');
  const [slCategory, setSlCategory] = useState('General');
  const [slAcqType, setSlAcqType] = useState<ShoppingAcquisitionType>('resale');
  const [slQty, setSlQty] = useState('1');
  const [slUnit, setSlUnit] = useState<ProductUnit>('u');
  const [slSupplierId, setSlSupplierId] = useState('');
  const [slSupplierName, setSlSupplierName] = useState('');
  const [slEstCost, setSlEstCost] = useState('');
  const [slPlannedDate, setSlPlannedDate] = useState(todayIso);
  const [slNotes, setSlNotes] = useState('');
  const [slBusy, setSlBusy] = useState(false);

  // Explicit Convert-to-Real-Purchase Modal
  const [convertingItem, setConvertingItem] = useState<ShoppingListItem | null>(null);
  const [convTotal, setConvTotal] = useState('');
  const [convStatus, setConvStatus] = useState<'received' | 'registered'>('received');
  const [convPayStatus, setConvPayStatus] = useState<'paid' | 'pending'>('paid');
  const [convPayCash, setConvPayCash] = useState(false);
  const [convUpdateCost, setConvUpdateCost] = useState(true);
  const [convBusy, setConvBusy] = useState(false);

  const resetShoppingForm = () => {
    setSlEditingId(null);
    setSlProductId('');
    setSlName('');
    setSlCategory('General');
    setSlAcqType('resale');
    setSlQty('1');
    setSlUnit('u');
    setSlSupplierId('');
    setSlSupplierName('');
    setSlEstCost('');
    setSlPlannedDate(todayIso);
    setSlNotes('');
  };

  const handlePickCatalogForShopping = (pid: string) => {
    setSlProductId(pid);
    const prod = products.find((p) => p.id === pid);
    if (prod) {
      setSlName(prod.name);
      setSlCategory(prod.categoryName || 'General');
      setSlUnit(prod.unit);
      setSlAcqType('resale');
      const qtyNum = parseNonNegativeNumber(slQty) ?? 1;
      setSlEstCost(String(roundMoney(prod.costPrice * qtyNum)));
    }
  };

  const handleSaveShoppingItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const parsed = validateShoppingListItemInput({
      name: slName,
      productId: slProductId || undefined,
      category: slCategory,
      acquisitionType: slAcqType,
      quantity: slQty,
      unit: slUnit,
      supplierId: slSupplierId || undefined,
      supplierName: slSupplierName || undefined,
      estimatedCost: slEstCost,
      plannedDate: slPlannedDate || undefined,
      notes: slNotes || undefined,
    });
    if (!parsed.ok) {
      setActionError(parsed.error);
      return;
    }

    if (isolatedMode) {
      onIsolatedAddShoppingItem?.({
        id: `iso-sl-${Date.now()}`,
        ...parsed.value,
        status: 'pending',
        createdBy: userId,
      });
      resetShoppingForm();
      setActionMsg(
        'Artículo agregado a la Lista Inteligente (sin alterar compras reales, stock ni caja).'
      );
      return;
    }

    setSlBusy(true);
    try {
      if (slEditingId) {
        await updateShoppingListItem(business.id, slEditingId, parsed.value);
        setActionMsg('Artículo planificado actualizado.');
      } else {
        await createShoppingListItem(business.id, userId, parsed.value);
        setActionMsg('Artículo agregado a la Lista Inteligente (no afecta stock ni caja).');
      }
      resetShoppingForm();
    } catch (err) {
      setActionError(getFriendlyErrorMessage(err));
    } finally {
      setSlBusy(false);
    }
  };

  const handleSendShoppingToCalendar = async (item: ShoppingListItem) => {
    if (isolatedMode) {
      onIsolatedAddSchedule?.({
        id: `iso-sch-${Date.now()}`,
        supplierId: item.supplierId,
        supplierName: item.supplierName || 'Proveedor por definir',
        items: [
          {
            name: item.name,
            productId: item.productId,
            quantity: item.quantity,
            unit: item.unit,
            estimatedUnitCost:
              item.quantity > 0 ? roundMoney(item.estimatedCost / item.quantity) : 0,
          },
        ],
        orderDate: todayIso,
        expectedDeliveryDate: item.plannedDate || todayIso,
        status: 'ready_to_order',
        createdBy: userId,
      });
      setActionMsg(`"${item.name}" agendado en el calendario semanal (entorno aislado).`);
      return;
    }

    setActionError(null);
    const deliveryDate = item.plannedDate || todayIso;
    const schedParsed = validateSupplierScheduleInput({
      supplierId: item.supplierId,
      supplierName: item.supplierName || 'Proveedor por definir',
      items: [
        {
          name: item.name,
          productId: item.productId,
          quantity: item.quantity,
          unit: item.unit,
          estimatedUnitCost:
            item.quantity > 0 ? roundMoney(item.estimatedCost / item.quantity) : 0,
        },
      ],
      orderDate: todayIso,
      expectedDeliveryDate: deliveryDate,
      status: 'ready_to_order',
      reminderText: `Lista inteligente · ${ACQUISITION_TYPE_LABELS[item.acquisitionType]}`,
      notes: item.notes,
    });
    if (!schedParsed.ok) {
      setActionError(schedParsed.error);
      return;
    }
    try {
      await scheduleShoppingListItemBatch(business.id, userId, item, schedParsed.value, role);
      setActionMsg(`"${item.name}" programado en el calendario semanal para ${deliveryDate}.`);
    } catch (err) {
      setActionError(getFriendlyErrorMessage(err));
    }
  };

  const handleConfirmPurchaseConversion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertingItem || isolatedMode) return;
    setActionError(null);

    const draftRes = buildPurchaseDraftFromShoppingItem(convertingItem, {
      status: convStatus,
      paymentStatus: convPayStatus,
      finalTotal: parseNonNegativeNumber(convTotal) ?? 0,
    });
    if (!draftRes.ok) {
      setActionError(draftRes.error);
      return;
    }

    setConvBusy(true);
    try {
      await convertShoppingListItemToPurchaseTransaction(
        business.id,
        userId,
        convertingItem,
        draftRes.value,
        {
          payFromCashSessionId:
            convPayCash && convPayStatus === 'paid' && openCashSession
              ? openCashSession.id
              : null,
          updateProductCost: convUpdateCost,
          actorRole: role,
        }
      );
      setConvertingItem(null);
      await onRefreshCounts();
      setActionMsg(
        `Compra real confirmada para "${convertingItem.name}" y vinculada al historial.`
      );
    } catch (err) {
      setActionError(getFriendlyErrorMessage(err));
    } finally {
      setConvBusy(false);
    }
  };

  // ==========================================================
  // 3. Intelligent Restock & Progressive Consumption Profiles
  // ==========================================================
  const [salesWithItems, setSalesWithItems] = useState<Array<{ sale: Sale; items: SaleItem[] }>>(
    []
  );
  const [purchaseItemsMap, setPurchaseItemsMap] = useState<Map<string, PurchaseItem[]>>(
    () => new Map()
  );
  const [analyzingRestock, setAnalyzingRestock] = useState(false);

  const [profProductId, setProfProductId] = useState('');
  const [profName, setProfName] = useState('');
  const [profType, setProfType] = useState<ShoppingAcquisitionType>('production');
  const [profUnit, setProfUnit] = useState<ProductUnit>('u');
  const [profDaily, setProfDaily] = useState('');
  const [profSupplierId, setProfSupplierId] = useState('');
  const [profLeadDays, setProfLeadDays] = useState('');
  const [profBusy, setProfBusy] = useState(false);

  const restockPlan = useMemo(
    () =>
      computeIntelligentRestockPlan({
        products,
        suppliers,
        sales,
        salesWithItems,
        purchases,
        purchaseItemsByPurchaseId: purchaseItemsMap,
        schedules,
        supplyProfiles,
        shoppingList,
        lowStockThreshold: business.lowStockThreshold,
      }),
    [
      products,
      suppliers,
      sales,
      salesWithItems,
      purchases,
      purchaseItemsMap,
      schedules,
      supplyProfiles,
      shoppingList,
      business.lowStockThreshold,
    ]
  );

  const handleLoadRestockEvidence = async () => {
    if (isolatedMode) return;
    setAnalyzingRestock(true);
    setActionError(null);
    try {
      const [saleDetails, purPairs] = await Promise.all([
        fetchProductRankingFromRecentSales(business.id, sales, 40),
        Promise.all(
          purchases.slice(0, 25).map(async (p) => ({
            id: p.id,
            items: await listPurchaseItems(business.id, p.id),
          }))
        ),
      ]);
      setSalesWithItems(saleDetails);
      const nextMap = new Map<string, PurchaseItem[]>();
      for (const pair of purPairs) nextMap.set(pair.id, pair.items);
      setPurchaseItemsMap(nextMap);
      setActionMsg('Velocidad real de ventas y compras pendientes analizadas.');
    } catch (err) {
      setActionError(getFriendlyErrorMessage(err));
    } finally {
      setAnalyzingRestock(false);
    }
  };

  const handleSaveConsumptionProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isolatedMode) return;
    setActionError(null);
    const sup = suppliers.find((s) => s.id === profSupplierId);
    const parsed = validateSupplyProfileInput({
      itemName: profName,
      productId: profProductId || undefined,
      acquisitionType: profType,
      unit: profUnit,
      dailyConsumption: profDaily,
      preferredSupplierId: sup?.id,
      preferredSupplierName: sup?.name,
      leadTimeDays: profLeadDays || undefined,
    });
    if (!parsed.ok) {
      setActionError(parsed.error);
      return;
    }
    setProfBusy(true);
    try {
      await saveSupplyProfile(business.id, userId, parsed.value);
      setProfProductId('');
      setProfName('');
      setProfDaily('');
      setProfSupplierId('');
      setProfLeadDays('');
      setActionMsg('Perfil de consumo diario guardado para mejorar las sugerencias de compra.');
    } catch (err) {
      setActionError(getFriendlyErrorMessage(err));
    } finally {
      setProfBusy(false);
    }
  };

  // ==========================================================
  // 4. Supplier Dossiers
  // ==========================================================
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>(
    suppliers[0]?.id ?? ''
  );
  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === selectedSupplierId) ?? suppliers[0] ?? null,
    [suppliers, selectedSupplierId]
  );

  const selectedDossier = useMemo(
    () =>
      selectedSupplier
        ? computeSupplierDossier({
            supplier: selectedSupplier,
            purchases,
            purchaseItemsByPurchaseId: purchaseItemsMap,
            schedules,
            shoppingList,
          })
        : null,
    [selectedSupplier, purchases, purchaseItemsMap, schedules, shoppingList]
  );

  const filteredSchedules = useMemo(() => {
    if (supplierFilterId === 'all') return schedules;
    return schedules.filter((s) => s.supplierId === supplierFilterId);
  }, [schedules, supplierFilterId]);

  const filteredShopping = useMemo(() => {
    if (slTypeFilter === 'all') return shoppingList;
    return shoppingList.filter((it) => it.acquisitionType === slTypeFilter);
  }, [shoppingList, slTypeFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
            Planificación de compras y proveedores
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Calendario semanal de entregas, lista inteligente de compras, reposición predictiva y fichas de proveedores.
          </p>
        </div>

        {canOperate && (
          <button
            type="button"
            onClick={() => openNewScheduleModal()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] min-h-[44px] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Programar pedido
          </button>
        )}
      </div>

      {/* Feedback banners */}
      {actionError && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {actionMsg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800 flex items-center justify-between gap-2">
          <span>{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg(null)} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['calendar', `Calendario semanal (${schedules.length})`, Calendar],
            ['shopping', `Lista inteligente (${shoppingList.length})`, ShoppingCart],
            ['restock', `Reposición inteligente (${restockPlan.items.length})`, TrendingUp],
            ['dossiers', `Proveedores y CSV (${suppliers.length})`, Truck],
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

      {/* ==========================================================
          SUB-TAB 1: WEEKLY SUPPLIER CALENDAR
         ========================================================== */}
      {subTab === 'calendar' && (
        <div className="space-y-5">
          {/* Disclaimer + Reminders Strip */}
          <div className="rounded-2xl bg-white border border-slate-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5 text-slate-600">
              <Info className="h-4 w-4 text-[#2563eb] shrink-0 mt-0.5" />
              <span>
                Calendario organizativo: agendar o mover pedidos aquí{' '}
                <strong>no crea compras reales ni altera stock o caja</strong> hasta confirmar la compra.
              </span>
            </div>
            {(reminders.dueOrdersToday.length > 0 ||
              reminders.dueDeliveriesToday.length > 0 ||
              reminders.overdueDeliveries.length > 0) && (
              <div className="flex flex-wrap gap-2 font-bold tabular-nums shrink-0">
                {reminders.dueOrdersToday.length > 0 && (
                  <span className="text-[#2563eb]">
                    {reminders.dueOrdersToday.length} pedido(s) para hoy
                  </span>
                )}
                {reminders.dueDeliveriesToday.length > 0 && (
                  <span className="text-emerald-700">
                    {reminders.dueDeliveriesToday.length} entrega(s) hoy
                  </span>
                )}
                {reminders.overdueDeliveries.length > 0 && (
                  <span className="text-amber-700">
                    {reminders.overdueDeliveries.length} entrega(s) demorada(s)
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Week Navigator & Supplier Filter */}
          <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Semana anterior"
                onClick={() => setWeekAnchorIso((prev) => shiftWeekIso(prev, -1))}
                className="h-10 w-10 rounded-xl border border-slate-200 bg-white flex items-center justify-center hover:bg-slate-50 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setWeekAnchorIso(getMondayIso())}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] cursor-pointer"
              >
                Hoy
              </button>
              <button
                type="button"
                aria-label="Semana siguiente"
                onClick={() => setWeekAnchorIso((prev) => shiftWeekIso(prev, 1))}
                className="h-10 w-10 rounded-xl border border-slate-200 bg-white flex items-center justify-center hover:bg-slate-50 cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <span className="ml-2 text-sm font-bold text-slate-900 tabular-nums">
                {weekDays[0]?.dayOfMonth}/{weekDays[0]?.monthNumber} al{' '}
                {weekDays[6]?.dayOfMonth}/{weekDays[6]?.monthNumber}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Filtrar por proveedor"
                value={supplierFilterId}
                onChange={(e) => setSupplierFilterId(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm min-h-[40px]"
              >
                <option value="all">Todos los proveedores</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  triggerCsvDownload(
                    'calendario_proveedores.csv',
                    buildSupplierScheduleCsv(filteredSchedules)
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-[#2563eb]" />
                CSV
              </button>
            </div>
          </div>

          {/* 7-Day Weekly Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-7 gap-3">
            {weekDays.map((day) => {
              const daySchedules = filteredSchedules.filter(
                (s) => s.expectedDeliveryDate === day.dateIso || s.orderDate === day.dateIso
              );
              return (
                <section
                  key={day.dateIso}
                  className={`rounded-2xl bg-white border p-3.5 flex flex-col gap-2.5 min-h-[190px] ${
                    day.isToday ? 'border-[#2563eb]' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 border-b border-slate-100 pb-2">
                    <div>
                      <div
                        className={`text-xs font-extrabold ${
                          day.isToday ? 'text-[#2563eb]' : 'text-slate-900'
                        }`}
                      >
                        {day.dayName}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {String(day.dayOfMonth).padStart(2, '0')}/
                        {String(day.monthNumber).padStart(2, '0')}
                        {day.isToday ? ' · Hoy' : ''}
                      </div>
                    </div>
                    {canOperate && (
                      <button
                        type="button"
                        aria-label={`Programar en ${day.dayName}`}
                        onClick={() => openNewScheduleModal(day.dateIso)}
                        className="h-7 w-7 rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {daySchedules.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-[11px] text-slate-400 text-center py-4">
                      Sin entregas ni pedidos
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {daySchedules.map((sch) => {
                        const isOrderTrigger =
                          sch.orderDate === day.dateIso &&
                          sch.expectedDeliveryDate !== day.dateIso;
                        return (
                          <div
                            key={`${day.dateIso}-${sch.id}`}
                            className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5 text-xs"
                          >
                            <div className="flex items-start justify-between gap-1">
                              <div className="font-bold text-slate-900 leading-tight">
                                {sch.supplierName}
                              </div>
                              {canOperate && (
                                <button
                                  type="button"
                                  aria-label={`Editar ${sch.supplierName}`}
                                  onClick={() => openEditScheduleModal(sch)}
                                  className="text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>

                            <div className="text-[11px] font-semibold text-[#2563eb]">
                              {isOrderTrigger
                                ? `Realizar pedido (entrega ${sch.expectedDeliveryDate})`
                                : SUPPLIER_SCHEDULE_STATUS_LABELS[sch.status]}
                            </div>

                            <div className="text-[11px] text-slate-600 line-clamp-2">
                              {sch.items
                                .map((it) => `${formatQuantity(it.quantity)} ${it.unit} ${it.name}`)
                                .join(', ')}
                            </div>

                            {sch.reminderText && (
                              <div className="text-[10px] text-amber-800 font-medium">
                                {sch.reminderText}
                              </div>
                            )}

                            {canOperate && !isolatedMode && sch.status !== 'cancelled' && (
                              <div className="pt-1 space-y-1">
                                <select
                                  aria-label="Estado de entrega"
                                  value={sch.status}
                                  onChange={(e) =>
                                    void handleQuickScheduleStatus(
                                      sch,
                                      e.target.value as SupplierScheduleStatus
                                    )
                                  }
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold"
                                >
                                  {SCHEDULE_STATUS_OPTIONS.map((st) => (
                                    <option key={st} value={st}>
                                      {SUPPLIER_SCHEDULE_STATUS_LABELS[st]}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="date"
                                  aria-label="Reprogramar entrega"
                                  value={sch.expectedDeliveryDate}
                                  onChange={(e) =>
                                    void handleQuickRescheduleDate(sch, e.target.value)
                                  }
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] tabular-nums"
                                />
                              </div>
                            )}

                            {canDeleteAdmin && !isolatedMode && (
                              <button
                                type="button"
                                onClick={() => void deleteSupplierSchedule(business.id, sch.id)}
                                className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-600 hover:underline pt-0.5 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                                Eliminar
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}

      {/* ==========================================================
          SUB-TAB 2: SMART SHOPPING LIST
         ========================================================== */}
      {subTab === 'shopping' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Form */}
          <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                {slEditingId ? 'Editar artículo planificado' : 'Agregar a Lista Inteligente'}
              </h2>
              {slEditingId && (
                <button
                  type="button"
                  onClick={resetShoppingForm}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
              )}
            </div>

            <div className="rounded-xl bg-blue-50/70 border border-blue-200 px-3 py-2 text-xs text-slate-700">
              Planificación independiente: guardar artículos aquí{' '}
              <strong>no crea compras reales, no suma stock y no descuenta caja</strong>.
            </div>

            {!canOperate ? (
              <p className="text-xs text-amber-800">
                Solo Dueño, Administrador o Encargado pueden editar la lista inteligente.
              </p>
            ) : (
              <form onSubmit={handleSaveShoppingItem} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Vincular con producto del catálogo (opcional)
                  </label>
                  <select
                    value={slProductId}
                    onChange={(e) => handlePickCatalogForShopping(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[42px]"
                  >
                    <option value="">Insumo libre o producto sin ficha...</option>
                    {products
                      .filter((p) => p.active)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (Stock: {formatQuantity(p.stock)} {p.unit})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nombre del producto o insumo *
                  </label>
                  <input
                    type="text"
                    maxLength={SCHEMA_LIMITS.PRODUCT_NAME_MAX}
                    value={slName}
                    onChange={(e) => setSlName(e.target.value)}
                    placeholder="Ej: Harina 000 25kg o Café Molido"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Tipo de adquisición *
                    </label>
                    <select
                      value={slAcqType}
                      onChange={(e) =>
                        setSlAcqType(e.target.value as ShoppingAcquisitionType)
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
                    >
                      <option value="resale">Producto para reventa</option>
                      <option value="production">Insumo para producción</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Categoría / Rubro
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={slCategory}
                      onChange={(e) => setSlCategory(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Cantidad *
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={slQty}
                      onChange={(e) => setSlQty(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tabular-nums min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Unidad
                    </label>
                    <select
                      value={slUnit}
                      onChange={(e) => setSlUnit(e.target.value as ProductUnit)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2.5 text-sm min-h-[44px]"
                    >
                      {SCHEMA_LIMITS.UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Costo est. total
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={slEstCost}
                      onChange={(e) => setSlEstCost(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tabular-nums min-h-[44px]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Proveedor habitual
                    </label>
                    <select
                      value={slSupplierId}
                      onChange={(e) => {
                        const sid = e.target.value;
                        setSlSupplierId(sid);
                        const sup = suppliers.find((x) => x.id === sid);
                        setSlSupplierName(sup?.name ?? '');
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
                    >
                      <option value="">Sin asignar</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Fecha prevista
                    </label>
                    <input
                      type="date"
                      value={slPlannedDate}
                      onChange={(e) => setSlPlannedDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Notas</label>
                  <input
                    type="text"
                    maxLength={400}
                    value={slNotes}
                    onChange={(e) => setSlNotes(e.target.value)}
                    placeholder="Marca, calidad o detalle de entrega"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={slBusy}
                  className="w-full rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
                >
                  {slBusy
                    ? 'Guardando...'
                    : slEditingId
                      ? 'Guardar cambios'
                      : 'Agregar a lista de compras'}
                </button>
              </form>
            )}
          </section>

          {/* List */}
          <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'Todos'],
                    ['resale', 'Reventa'],
                    ['production', 'Insumos producción'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSlTypeFilter(id)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                      slTypeFilter === id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  triggerCsvDownload(
                    'lista_inteligente_compras.csv',
                    buildShoppingListCsv(filteredShopping)
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-[#2563eb]" />
                Exportar CSV
              </button>
            </div>

            {filteredShopping.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                No hay artículos en esta vista de la Lista Inteligente.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredShopping.map((item) => (
                  <div key={item.id} className="py-3.5 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{item.name}</span>
                          <span className="text-[11px] font-semibold text-[#2563eb]">
                            · {ACQUISITION_TYPE_LABELS[item.acquisitionType]}
                          </span>
                          <span
                            className={`text-[11px] font-bold ${
                              item.status === 'purchased'
                                ? 'text-emerald-700'
                                : item.status === 'scheduled'
                                  ? 'text-blue-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            · {SHOPPING_STATUS_LABELS[item.status]}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                          {formatQuantity(item.quantity)} {item.unit} · Est.:{' '}
                          {formatMoney(item.estimatedCost, business.currency)}
                          {item.supplierName ? ` · Prov: ${item.supplierName}` : ''}
                          {item.plannedDate ? ` · Prev: ${item.plannedDate}` : ''}
                        </div>
                        {item.notes && (
                          <div className="text-xs text-slate-500 mt-0.5">{item.notes}</div>
                        )}
                      </div>

                      {canOperate && item.status !== 'purchased' && (
                        <div className="flex flex-wrap gap-1.5 shrink-0">
                          {item.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => void handleSendShoppingToCalendar(item)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              <Calendar className="h-3.5 w-3.5 text-[#2563eb]" />
                              Agendar
                            </button>
                          )}
                          {!isolatedMode && (
                            <button
                              type="button"
                              onClick={() => {
                                setConvertingItem(item);
                                setConvTotal(String(item.estimatedCost));
                                setConvStatus('received');
                                setConvPayStatus('paid');
                                setConvPayCash(Boolean(openCashSession));
                                setConvUpdateCost(true);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                            >
                              <PackageCheck className="h-3.5 w-3.5" />
                              Confirmar compra real
                            </button>
                          )}
                          {!isolatedMode && (
                            <button
                              type="button"
                              aria-label={`Editar ${item.name}`}
                              onClick={() => {
                                setSlEditingId(item.id);
                                setSlProductId(item.productId ?? '');
                                setSlName(item.name);
                                setSlCategory(item.category);
                                setSlAcqType(item.acquisitionType);
                                setSlQty(String(item.quantity));
                                setSlUnit(item.unit);
                                setSlSupplierId(item.supplierId ?? '');
                                setSlSupplierName(item.supplierName ?? '');
                                setSlEstCost(String(item.estimatedCost));
                                setSlPlannedDate(item.plannedDate ?? todayIso);
                                setSlNotes(item.notes ?? '');
                              }}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Quitar ${item.name}`}
                            onClick={() => {
                              if (isolatedMode) onIsolatedDeleteShoppingItem?.(item.id);
                              else void deleteShoppingListItem(business.id, item.id);
                            }}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==========================================================
          SUB-TAB 3: INTELLIGENT RESTOCK & PROGRESSIVE CONSUMPTION
         ========================================================== */}
      {subTab === 'restock' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-8 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Recomendaciones inteligentes de reposición
                </h2>
                <p className="text-xs text-slate-500">
                  Cruza stock actual, mínimo, compras en camino, entregas agendadas, demoras de proveedores y consumo diario real o informado.
                </p>
              </div>
              {!isolatedMode && (
                <button
                  type="button"
                  disabled={analyzingRestock}
                  onClick={() => void handleLoadRestockEvidence()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[40px] shrink-0 cursor-pointer"
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                  {analyzingRestock
                    ? 'Analizando...'
                    : restockPlan.hasSalesItemHistory
                      ? 'Actualizar velocidad'
                      : 'Analizar velocidad de ventas'}
                </button>
              )}
            </div>

            {restockPlan.stockoutRiskCount > 0 && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-red-800">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {restockPlan.stockoutRiskCount} artículo(s) agotados o en riesgo de quedarse sin stock antes de la próxima entrega del proveedor.
                </span>
              </div>
            )}

            {restockPlan.items.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                Todos tus productos activos están por encima de su stock mínimo y no se detectan faltantes críticos.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {restockPlan.items.map((item) => (
                  <div key={item.key} className="py-3.5 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{item.itemName}</span>
                          <span
                            className={`text-[11px] font-bold ${
                              item.priority === 'critical'
                                ? 'text-red-600'
                                : item.priority === 'warning'
                                  ? 'text-amber-700'
                                  : 'text-blue-700'
                            }`}
                          >
                            {item.willStockOutBeforeDelivery
                              ? '· Riesgo de quiebre antes de entrega'
                              : item.priority === 'critical'
                                ? '· Crítico'
                                : item.priority === 'warning'
                                  ? '· Stock bajo'
                                  : '· Planificado'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 tabular-nums mt-0.5">
                          {item.currentStock !== null
                            ? `Stock: ${formatQuantity(item.currentStock)} ${item.unit} (mín: ${formatQuantity(item.minStock ?? 0)})`
                            : 'Insumo sin ficha de stock en catálogo'}
                          {(item.pendingPurchaseQty > 0 || item.inTransitScheduleQty > 0) &&
                            ` · En camino: +${formatQuantity(item.pendingPurchaseQty + item.inTransitScheduleQty)} ${item.unit}`}
                          {item.dailyConsumption !== null &&
                            ` · Consumo: ${formatQuantity(item.dailyConsumption)}/día (${item.consumptionSource === 'sales_velocity' ? 'POS real' : 'manual'})`}
                          {item.daysOfCoverage !== null && ` · Cobertura: ${item.daysOfCoverage} días`}
                          {item.leadTimeDays !== null && ` · Demora prov.: ${item.leadTimeDays}d`}
                        </div>
                        {item.missingDataHints.length > 0 && (
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {item.missingDataHints.join(' · ')}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right text-xs tabular-nums">
                          <div className="font-extrabold text-slate-900">
                            Sugerido: {formatQuantity(item.suggestedOrderQty)} {item.unit}
                          </div>
                          {item.estimatedOrderCost > 0 && (
                            <div className="text-slate-500">
                              ~{formatMoney(item.estimatedOrderCost, business.currency)}
                            </div>
                          )}
                        </div>
                        {canOperate && !item.alreadyInShoppingList && item.suggestedOrderQty > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const draft = {
                                name: item.itemName,
                                productId: item.productId,
                                category: 'Reposición',
                                acquisitionType: item.acquisitionType,
                                quantity: item.suggestedOrderQty,
                                unit: item.unit,
                                supplierId: item.preferredSupplierId,
                                supplierName: item.preferredSupplierName,
                                estimatedCost: item.estimatedOrderCost,
                                plannedDate: todayIso,
                                notes: item.willStockOutBeforeDelivery
                                  ? 'Reposición urgente por riesgo de quiebre'
                                  : 'Sugerido por reposición inteligente',
                              };
                              if (isolatedMode) {
                                onIsolatedAddShoppingItem?.({
                                  id: `iso-sl-${Date.now()}`,
                                  ...draft,
                                  status: 'pending',
                                  createdBy: userId,
                                });
                                setActionMsg(`"${item.itemName}" enviado a la Lista Inteligente.`);
                              } else {
                                void createShoppingListItem(business.id, userId, draft).then(() =>
                                  setActionMsg(`"${item.itemName}" agregado a la Lista Inteligente.`)
                                );
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#2563eb] hover:bg-blue-50 min-h-[38px] cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Sumar a lista
                          </button>
                        )}
                        {item.alreadyInShoppingList && (
                          <span className="text-[11px] font-semibold text-emerald-700">
                            En lista
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Progressive Consumption Profile Form */}
          <section className="lg:col-span-4 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Consumos diarios y demoras
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Si un insumo o producto aún no tiene historial suficiente, cargá su consumo diario real para calcular quiebres de stock sin inventar datos.
              </p>
            </div>

            {canOperate && !isolatedMode && (
              <form onSubmit={handleSaveConsumptionProfile} className="space-y-3">
                <select
                  value={profProductId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setProfProductId(pid);
                    const p = products.find((x) => x.id === pid);
                    if (p) {
                      setProfName(p.name);
                      setProfUnit(p.unit);
                      setProfType('resale');
                    }
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs min-h-[40px]"
                >
                  <option value="">Insumo de producción o producto...</option>
                  {products
                    .filter((p) => p.active)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  maxLength={120}
                  value={profName}
                  onChange={(e) => setProfName(e.target.value)}
                  placeholder="Nombre insumo / producto *"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={profType}
                    onChange={(e) => setProfType(e.target.value as ShoppingAcquisitionType)}
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs min-h-[40px]"
                  >
                    <option value="production">Producción</option>
                    <option value="resale">Reventa</option>
                  </select>
                  <select
                    value={profUnit}
                    onChange={(e) => setProfUnit(e.target.value as ProductUnit)}
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs min-h-[40px]"
                  >
                    {SCHEMA_LIMITS.UNITS.map((u) => (
                      <option key={u} value={u}>
                        {UNIT_LABELS[u]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={profDaily}
                    onChange={(e) => setProfDaily(e.target.value)}
                    placeholder="Consumo/día *"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs tabular-nums min-h-[40px]"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={profLeadDays}
                    onChange={(e) => setProfLeadDays(e.target.value)}
                    placeholder="Demora (días)"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs tabular-nums min-h-[40px]"
                  />
                </div>
                <select
                  value={profSupplierId}
                  onChange={(e) => setProfSupplierId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs min-h-[40px]"
                >
                  <option value="">Proveedor habitual (opcional)</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={profBusy}
                  className="w-full rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 min-h-[40px] cursor-pointer"
                >
                  {profBusy ? 'Guardando...' : 'Guardar perfil de consumo'}
                </button>
              </form>
            )}

            {supplyProfiles.length > 0 && (
              <div className="pt-2 border-t border-slate-100 divide-y divide-slate-100 max-h-60 overflow-y-auto">
                {supplyProfiles.map((pr) => (
                  <div
                    key={pr.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{pr.itemName}</div>
                      <div className="text-slate-500 tabular-nums">
                        {formatQuantity(pr.dailyConsumption)} {pr.unit}/día
                        {pr.leadTimeDays !== undefined ? ` · ${pr.leadTimeDays}d entrega` : ''}
                      </div>
                    </div>
                    {canDeleteAdmin && !isolatedMode && (
                      <button
                        type="button"
                        onClick={() => void deleteSupplyProfile(business.id, pr.id)}
                        className="text-red-600 p-1 cursor-pointer"
                        aria-label={`Eliminar perfil ${pr.itemName}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==========================================================
          SUB-TAB 4: SUPPLIER DOSSIERS & PURCHASING CSV EXPORTS
         ========================================================== */}
      {subTab === 'dossiers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-8 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h2 className="text-base font-bold text-slate-900">Ficha integral de proveedor</h2>
              <select
                value={selectedSupplier?.id ?? ''}
                onChange={(e) => setSelectedSupplierId(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]"
              >
                {suppliers.length === 0 ? (
                  <option value="">Sin proveedores registrados</option>
                ) : (
                  suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            {!selectedDossier ? (
              <p className="py-8 text-center text-sm text-slate-500">
                Agregá proveedores en Más → Proveedores para consultar su ficha histórica completa.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <div className="text-slate-500">Compras reales</div>
                    <div className="mt-1 text-base font-extrabold text-slate-900 tabular-nums">
                      {selectedDossier.purchasesCount}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {formatMoney(selectedDossier.totalPurchasedAmount, business.currency)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <div className="text-slate-500">Frecuencia de compra</div>
                    <div className="mt-1 text-base font-extrabold text-slate-900 tabular-nums">
                      {selectedDossier.avgPurchaseFrequencyDays !== null
                        ? `Cada ${selectedDossier.avgPurchaseFrequencyDays} días`
                        : 'Insuficiente'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <div className="text-slate-500">Demora real promedio</div>
                    <div className="mt-1 text-base font-extrabold text-slate-900 tabular-nums">
                      {selectedDossier.avgRealDeliveryDays !== null
                        ? `${selectedDossier.avgRealDeliveryDays} días`
                        : selectedDossier.supplier.leadTimeDays !== undefined
                          ? `${selectedDossier.supplier.leadTimeDays}d (est.)`
                          : 'Sin historial'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <div className="text-slate-500">Última compra</div>
                    <div className="mt-1 text-base font-extrabold text-slate-900 tabular-nums">
                      {selectedDossier.lastPurchaseDateIso ?? 'Sin compras'}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 p-3.5 text-xs space-y-1">
                  <div className="font-bold text-slate-900">Datos operativos y contacto</div>
                  <div className="text-slate-600">
                    Teléfono: {selectedDossier.supplier.phone || 'No cargado'} · Email:{' '}
                    {selectedDossier.supplier.email || 'No cargado'} · CUIT:{' '}
                    {selectedDossier.supplier.taxId || 'No cargado'}
                  </div>
                  <div className="text-slate-600">
                    Días habituales: {selectedDossier.supplier.deliveryDays || 'No configurados'} · Notas:{' '}
                    {selectedDossier.supplier.notes || 'Sin notas'}
                  </div>
                  {selectedDossier.limitationsNote && (
                    <div className="text-[11px] text-amber-800 pt-1">
                      {selectedDossier.limitationsNote}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">
                      Artículos y costos registrados
                    </h3>
                    {selectedDossier.suppliedItems.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Sin artículos vinculados aún en compras o calendario.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 text-xs">
                        {selectedDossier.suppliedItems.map((it) => (
                          <div key={it.name} className="py-2 flex justify-between gap-2">
                            <span className="font-semibold text-slate-800 truncate">{it.name}</span>
                            <span className="tabular-nums text-slate-600 shrink-0">
                              {it.lastUnitCost !== null
                                ? formatMoney(it.lastUnitCost, business.currency)
                                : 'Sin costo'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">
                      Próximos pedidos e historial
                    </h3>
                    {selectedDossier.historyEntries.length === 0 ? (
                      <p className="text-xs text-slate-500">Sin pedidos ni compras aún.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 text-xs max-h-56 overflow-y-auto">
                        {selectedDossier.historyEntries.slice(0, 8).map((h) => (
                          <div key={h.id} className="py-2 space-y-0.5">
                            <div className="flex justify-between gap-2 font-semibold text-slate-900">
                              <span className="truncate">{h.statusLabel}</span>
                              <span className="tabular-nums shrink-0">{h.dateIso}</span>
                            </div>
                            <div className="text-slate-500 truncate">{h.summary}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Purchasing & Calendar CSV Exports */}
          <section className="lg:col-span-4 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#2563eb]" />
              <h2 className="text-base font-bold text-slate-900">Exportar compras a CSV</h2>
            </div>
            <p className="text-xs text-slate-500">
              Descargá planillas ordenadas para Excel o Google Sheets.
            </p>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() =>
                  triggerCsvDownload('lista_inteligente_compras.csv', buildShoppingListCsv(shoppingList))
                }
                className="w-full inline-flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[42px] cursor-pointer"
              >
                <span>Lista inteligente de compras ({shoppingList.length})</span>
                <Download className="h-4 w-4 text-[#2563eb]" />
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerCsvDownload(
                    'calendario_proveedores.csv',
                    buildSupplierScheduleCsv(schedules)
                  )
                }
                className="w-full inline-flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[42px] cursor-pointer"
              >
                <span>Calendario semanal de proveedores ({schedules.length})</span>
                <Download className="h-4 w-4 text-[#2563eb]" />
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerCsvDownload(
                    'historial_compras_reales.csv',
                    buildPurchasesHistoryCsv(purchases)
                  )
                }
                className="w-full inline-flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[42px] cursor-pointer"
              >
                <span>Historial de compras reales ({purchases.length})</span>
                <Download className="h-4 w-4 text-[#2563eb]" />
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ==========================================================
          MODAL 1: CREATE / EDIT SUPPLIER SCHEDULE
         ========================================================== */}
      {scheduleModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                {editingScheduleId ? 'Editar entrega programada' : 'Nueva programación de proveedor'}
              </h2>
              <button
                type="button"
                onClick={() => setScheduleModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSchedule} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Proveedor registrado
                  </label>
                  <select
                    value={schSupplierId}
                    onChange={(e) => {
                      const sid = e.target.value;
                      setSchSupplierId(sid);
                      const sup = suppliers.find((s) => s.id === sid);
                      if (sup) setSchSupplierName(sup.name);
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]"
                  >
                    <option value="">Otro / manual</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nombre proveedor *
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={schSupplierName}
                    onChange={(e) => setSchSupplierName(e.target.value)}
                    placeholder="Ej: Distribuidora Sur"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Fecha pedido *
                  </label>
                  <input
                    type="date"
                    value={schOrderDate}
                    onChange={(e) => setSchOrderDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Entrega esperada *
                  </label>
                  <input
                    type="date"
                    value={schExpectedDate}
                    onChange={(e) => setSchExpectedDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Estado</label>
                  <select
                    value={schStatus}
                    onChange={(e) => setSchStatus(e.target.value as SupplierScheduleStatus)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs min-h-[40px]"
                  >
                    {SCHEDULE_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {SUPPLIER_SCHEDULE_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                <div className="text-xs font-bold text-slate-800">Artículos previstos *</div>
                <select
                  value={schItemProductId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setSchItemProductId(pid);
                    const prod = products.find((p) => p.id === pid);
                    if (prod) {
                      setSchItemName(prod.name);
                      setSchItemUnit(prod.unit);
                      setSchItemCost(String(prod.costPrice));
                    }
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs min-h-[38px]"
                >
                  <option value="">Elegir del catálogo o escribir abajo...</option>
                  {products
                    .filter((p) => p.active)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={schItemName}
                    onChange={(e) => setSchItemName(e.target.value)}
                    placeholder="Artículo *"
                    className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs min-h-[36px]"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={schItemQty}
                    onChange={(e) => setSchItemQty(e.target.value)}
                    placeholder="Cant."
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums min-h-[36px]"
                  />
                  <select
                    value={schItemUnit}
                    onChange={(e) => setSchItemUnit(e.target.value as ProductUnit)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs min-h-[36px]"
                  >
                    {SCHEMA_LIMITS.UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleAddSchLine}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  + Sumar artículo
                </button>

                {schItems.length > 0 && (
                  <div className="divide-y divide-slate-200 pt-1">
                    {schItems.map((it, idx) => (
                      <div
                        key={`${it.name}-${idx}`}
                        className="py-1.5 flex items-center justify-between text-xs"
                      >
                        <span>
                          {formatQuantity(it.quantity)} {it.unit} · {it.name}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSchItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <input
                type="text"
                maxLength={200}
                value={schReminder}
                onChange={(e) => setSchReminder(e.target.value)}
                placeholder="Recordatorio opcional (ej: llamar antes de las 11h)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
              />
              <input
                type="text"
                maxLength={500}
                value={schNotes}
                onChange={(e) => setSchNotes(e.target.value)}
                placeholder="Notas operativas opcionales"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
              />

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setScheduleModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={schBusy}
                  className="rounded-xl bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 cursor-pointer"
                >
                  {schBusy ? 'Guardando...' : 'Guardar en calendario'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==========================================================
          MODAL 2: EXPLICIT CONVERSION FROM SHOPPING LIST TO REAL PURCHASE
         ========================================================== */}
      {convertingItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Confirmar compra real
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setConvertingItem(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <div className="font-bold text-slate-900">{convertingItem.name}</div>
              <div className="text-slate-600 tabular-nums">
                {formatQuantity(convertingItem.quantity)} {convertingItem.unit} ·{' '}
                {ACQUISITION_TYPE_LABELS[convertingItem.acquisitionType]}
              </div>
              {convertingItem.productId && convertingItem.acquisitionType === 'resale' ? (
                <div className="text-emerald-700 font-semibold">
                  Al marcar "Recibida", se sumará al stock y se registrará el movimiento atómico.
                </div>
              ) : (
                <div className="text-slate-500">
                  Se registrará como compra de insumo sin alterar stock de productos de reventa.
                </div>
              )}
            </div>

            <form onSubmit={handleConfirmPurchaseConversion} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Importe total final ({business.currency}) *
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={convTotal}
                  onChange={(e) => setConvTotal(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums min-h-[44px]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Recepción
                  </label>
                  <select
                    value={convStatus}
                    onChange={(e) => setConvStatus(e.target.value as 'received' | 'registered')}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs min-h-[40px]"
                  >
                    <option value="received">Recibida</option>
                    <option value="registered">Registrada (en camino)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Pago</label>
                  <select
                    value={convPayStatus}
                    onChange={(e) => setConvPayStatus(e.target.value as 'paid' | 'pending')}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs min-h-[40px]"
                  >
                    <option value="paid">Pagada</option>
                    <option value="pending">Cuenta por pagar</option>
                  </select>
                </div>
              </div>

              {openCashSession && convPayStatus === 'paid' && (
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={convPayCash}
                    onChange={(e) => setConvPayCash(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                  />
                  Descontar de la caja abierta
                </label>
              )}

              {convertingItem.productId && convertingItem.acquisitionType === 'resale' && (
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={convUpdateCost}
                    onChange={(e) => setConvUpdateCost(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                  />
                  Actualizar costo unitario en catálogo e historial
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConvertingItem(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={convBusy}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                >
                  {convBusy ? 'Confirmando...' : 'Confirmar y registrar compra'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
