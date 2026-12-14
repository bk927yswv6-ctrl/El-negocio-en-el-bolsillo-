import type {
  Product,
  ProductUnit,
  Purchase,
  PurchaseItem,
  PurchasePaymentStatus,
  PurchaseStatus,
  Sale,
  SaleItem,
  ShoppingAcquisitionType,
  ShoppingListItem,
  Supplier,
  SupplierSchedule,
  SupplierScheduleItem,
  SupplierScheduleStatus,
  SupplyConsumptionProfile,
} from './types';
import {
  ACQUISITION_TYPE_LABELS,
  PURCHASE_STATUS_LABELS,
  SHOPPING_STATUS_LABELS,
  SUPPLIER_SCHEDULE_STATUS_LABELS,
} from './types';
import {
  isValidEntityId,
  parseNonNegativeNumber,
  roundMoney,
  roundQty,
  sanitizeText,
  SCHEMA_LIMITS,
  type ValidationResult,
} from './validation';
import { sanitizeCsvCell } from './stage3Analytics';
import type { ValidatedPurchaseInput } from './stage2Validation';

// ============================================================
// 1. Weekly Calendar Helpers (§7)
// ============================================================

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAY_NAMES_ES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const WEEKDAY_SHORT_ES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export interface CalendarWeekDay {
  dateIso: string;
  dayName: string;
  shortLabel: string;
  dayOfMonth: number;
  monthNumber: number;
  isToday: boolean;
}

export function formatIsoDateLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseIsoDateLocal(iso: string): Date | null {
  if (!ISO_DATE_RE.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 0, 0, 0, 0);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

export function getMondayIso(anchorIso?: string, now = new Date()): string {
  const base = (anchorIso ? parseIsoDateLocal(anchorIso) : null) ?? new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const jsDay = base.getDay(); // 0=Sun..6=Sat
  const diffToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  const mon = new Date(base);
  mon.setDate(mon.getDate() + diffToMonday);
  return formatIsoDateLocal(mon);
}

export function shiftWeekIso(anchorIso: string, deltaWeeks: number): string {
  const mon = parseIsoDateLocal(getMondayIso(anchorIso)) ?? new Date();
  mon.setDate(mon.getDate() + deltaWeeks * 7);
  return formatIsoDateLocal(mon);
}

export function getWeekDays(anchorIso?: string, now = new Date()): CalendarWeekDay[] {
  const monIso = getMondayIso(anchorIso, now);
  const mon = parseIsoDateLocal(monIso) ?? new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayIso = formatIsoDateLocal(now);

  return WEEKDAY_NAMES_ES.map((dayName, idx) => {
    const dt = new Date(mon);
    dt.setDate(mon.getDate() + idx);
    const dateIso = formatIsoDateLocal(dt);
    return {
      dateIso,
      dayName,
      shortLabel: WEEKDAY_SHORT_ES[idx],
      dayOfMonth: dt.getDate(),
      monthNumber: dt.getMonth() + 1,
      isToday: dateIso === todayIso,
    };
  });
}

// ============================================================
// 2. Supplier Schedule Validation & Filtering (§7)
// ============================================================

export interface ValidatedSupplierScheduleInput {
  supplierId?: string;
  supplierName: string;
  items: SupplierScheduleItem[];
  orderDate: string;
  expectedDeliveryDate: string;
  receivedDate?: string;
  status: SupplierScheduleStatus;
  reminderText?: string;
  notes?: string;
}

const SCHEDULE_STATUSES: readonly SupplierScheduleStatus[] = [
  'pending_prep',
  'ready_to_order',
  'ordered',
  'in_transit',
  'received',
  'cancelled',
];

export function validateSupplierScheduleInput(input: {
  supplierId?: string;
  supplierName: string;
  items: Array<{
    name: string;
    productId?: string;
    quantity: string | number;
    unit: string;
    estimatedUnitCost?: string | number;
  }>;
  orderDate: string;
  expectedDeliveryDate: string;
  receivedDate?: string;
  status: string;
  reminderText?: string;
  notes?: string;
}): ValidationResult<ValidatedSupplierScheduleInput> {
  const supplierName = sanitizeText(input.supplierName, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
  if (!supplierName) {
    return { ok: false, error: 'Ingresá el nombre del proveedor.' };
  }
  const supplierId = sanitizeText(input.supplierId, SCHEMA_LIMITS.ID_MAX);
  if (supplierId && !isValidEntityId(supplierId)) {
    return { ok: false, error: 'Identificador de proveedor inválido.' };
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { ok: false, error: 'Agregá al menos un producto o insumo a la programación.' };
  }
  if (input.items.length > 25) {
    return { ok: false, error: 'Máximo 25 artículos por orden programada.' };
  }

  const cleanItems: SupplierScheduleItem[] = [];
  for (const raw of input.items) {
    const itemName = sanitizeText(raw.name, SCHEMA_LIMITS.PRODUCT_NAME_MAX);
    if (!itemName) {
      return { ok: false, error: 'Cada artículo programado debe tener un nombre.' };
    }
    const qty = parseNonNegativeNumber(raw.quantity);
    if (qty === null || qty <= 0 || qty > SCHEMA_LIMITS.STOCK_MAX) {
      return { ok: false, error: `La cantidad para "${itemName}" debe ser mayor a 0.` };
    }
    const unit = SCHEMA_LIMITS.UNITS.includes(raw.unit as ProductUnit)
      ? (raw.unit as ProductUnit)
      : null;
    if (!unit) {
      return { ok: false, error: `Unidad inválida para "${itemName}".` };
    }
    const productId = sanitizeText(raw.productId, SCHEMA_LIMITS.ID_MAX);
    if (productId && !isValidEntityId(productId)) {
      return { ok: false, error: `Identificador inválido para "${itemName}".` };
    }
    let estimatedUnitCost: number | undefined;
    if (raw.estimatedUnitCost !== undefined && String(raw.estimatedUnitCost).trim() !== '') {
      const parsedCost = parseNonNegativeNumber(raw.estimatedUnitCost);
      if (parsedCost === null || parsedCost > SCHEMA_LIMITS.PRICE_MAX) {
        return { ok: false, error: `Costo estimado inválido para "${itemName}".` };
      }
      estimatedUnitCost = roundMoney(parsedCost);
    }

    cleanItems.push({
      name: itemName,
      ...(productId ? { productId } : {}),
      quantity: roundQty(qty),
      unit,
      ...(estimatedUnitCost !== undefined ? { estimatedUnitCost } : {}),
    });
  }

  const orderDate = input.orderDate.trim();
  if (!parseIsoDateLocal(orderDate)) {
    return { ok: false, error: 'Ingresá una fecha de pedido válida (AAAA-MM-DD).' };
  }
  const expectedDeliveryDate = input.expectedDeliveryDate.trim();
  if (!parseIsoDateLocal(expectedDeliveryDate)) {
    return { ok: false, error: 'Ingresá una fecha estimada de entrega válida (AAAA-MM-DD).' };
  }
  const receivedDate = (input.receivedDate ?? '').trim();
  if (receivedDate && !parseIsoDateLocal(receivedDate)) {
    return { ok: false, error: 'La fecha de recepción debe tener formato AAAA-MM-DD.' };
  }

  const status = SCHEDULE_STATUSES.includes(input.status as SupplierScheduleStatus)
    ? (input.status as SupplierScheduleStatus)
    : null;
  if (!status) {
    return { ok: false, error: 'Seleccioná un estado válido para la programación.' };
  }

  const reminderText = sanitizeText(input.reminderText, 200);
  const notes = sanitizeText(input.notes, SCHEMA_LIMITS.NOTES_MAX);

  return {
    ok: true,
    value: {
      ...(supplierId ? { supplierId } : {}),
      supplierName,
      items: cleanItems,
      orderDate,
      expectedDeliveryDate,
      ...(receivedDate ? { receivedDate } : {}),
      status,
      ...(reminderText ? { reminderText } : {}),
      ...(notes ? { notes } : {}),
    },
  };
}

export interface ScheduleReminderSummary {
  dueOrdersToday: SupplierSchedule[];
  dueDeliveriesToday: SupplierSchedule[];
  overdueDeliveries: SupplierSchedule[];
}

export function computeScheduleReminders(
  schedules: SupplierSchedule[],
  todayIso: string
): ScheduleReminderSummary {
  const dueOrdersToday: SupplierSchedule[] = [];
  const dueDeliveriesToday: SupplierSchedule[] = [];
  const overdueDeliveries: SupplierSchedule[] = [];

  for (const s of schedules) {
    if (s.status === 'cancelled' || s.status === 'received') continue;
    if ((s.status === 'pending_prep' || s.status === 'ready_to_order') && s.orderDate === todayIso) {
      dueOrdersToday.push(s);
    }
    if ((s.status === 'ordered' || s.status === 'in_transit') && s.expectedDeliveryDate === todayIso) {
      dueDeliveriesToday.push(s);
    }
    if ((s.status === 'ordered' || s.status === 'in_transit') && s.expectedDeliveryDate < todayIso) {
      overdueDeliveries.push(s);
    }
  }

  return { dueOrdersToday, dueDeliveriesToday, overdueDeliveries };
}

// ============================================================
// 3. Supplier Dossier Engine (§7)
// ============================================================

export interface SupplierDossier {
  supplier: Supplier;
  purchasesCount: number;
  totalPurchasedAmount: number;
  lastPurchaseDateIso: string | null;
  lastPurchaseAmount: number | null;
  avgPurchaseFrequencyDays: number | null;
  avgRealDeliveryDays: number | null;
  suppliedItems: Array<{
    name: string;
    productId?: string;
    lastUnitCost: number | null;
    totalQtyPurchased: number;
  }>;
  upcomingSchedules: SupplierSchedule[];
  completedSchedulesCount: number;
  historyEntries: Array<{
    id: string;
    kind: 'purchase' | 'schedule';
    dateIso: string;
    statusLabel: string;
    summary: string;
    amount: number | null;
  }>;
  limitationsNote?: string;
}

export function computeSupplierDossier(params: {
  supplier: Supplier;
  purchases: Purchase[];
  purchaseItemsByPurchaseId?: Map<string, PurchaseItem[]>;
  schedules: SupplierSchedule[];
  shoppingList?: ShoppingListItem[];
}): SupplierDossier {
  const { supplier } = params;
  const supNameNorm = supplier.name.trim().toLowerCase();

  const supplierPurchases = params.purchases
    .filter((p) => p.status !== 'voided')
    .filter(
      (p) =>
        (p.supplierId && p.supplierId === supplier.id) ||
        (p.supplierName && p.supplierName.trim().toLowerCase() === supNameNorm)
    )
    .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));

  const supplierSchedules = params.schedules
    .filter(
      (s) =>
        (s.supplierId && s.supplierId === supplier.id) ||
        s.supplierName.trim().toLowerCase() === supNameNorm
    )
    .sort((a, b) => b.expectedDeliveryDate.localeCompare(a.expectedDeliveryDate));

  const totalPurchasedAmount = roundMoney(
    supplierPurchases.reduce((acc, p) => acc + p.total, 0)
  );
  const lastPurchase = supplierPurchases[0] ?? null;
  const lastPurchaseDateIso = lastPurchase?.createdAt ? formatIsoDateLocal(lastPurchase.createdAt) : null;

  // Purchase frequency ONLY when >= 2 purchases with valid timestamps exist
  const datedPurchases = supplierPurchases
    .filter((p) => p.createdAt)
    .map((p) => p.createdAt!.getTime())
    .sort((a, b) => a - b);

  let avgPurchaseFrequencyDays: number | null = null;
  if (datedPurchases.length >= 2) {
    let diffDaysSum = 0;
    for (let i = 1; i < datedPurchases.length; i++) {
      diffDaysSum += (datedPurchases[i] - datedPurchases[i - 1]) / (24 * 60 * 60 * 1000);
    }
    avgPurchaseFrequencyDays = Math.round((diffDaysSum / (datedPurchases.length - 1)) * 10) / 10;
  }

  // Real average delivery time ONLY from received schedules with orderDate + receivedDate
  const deliverySpans: number[] = [];
  for (const sch of supplierSchedules) {
    if (sch.status === 'received' && sch.orderDate && sch.receivedDate) {
      const dOrd = parseIsoDateLocal(sch.orderDate);
      const dRec = parseIsoDateLocal(sch.receivedDate);
      if (dOrd && dRec && dRec.getTime() >= dOrd.getTime()) {
        deliverySpans.push((dRec.getTime() - dOrd.getTime()) / (24 * 60 * 60 * 1000));
      }
    }
  }
  const avgRealDeliveryDays =
    deliverySpans.length >= 1
      ? Math.round((deliverySpans.reduce((a, b) => a + b, 0) / deliverySpans.length) * 10) / 10
      : null;

  // Supplied items + historical unit costs
  const itemAgg = new Map<
    string,
    { name: string; productId?: string; lastUnitCost: number | null; totalQtyPurchased: number }
  >();

  for (const p of supplierPurchases) {
    const items = params.purchaseItemsByPurchaseId?.get(p.id) ?? [];
    for (const it of items) {
      const key = it.productId || it.productName.trim().toLowerCase();
      const prev = itemAgg.get(key);
      if (prev) {
        prev.totalQtyPurchased = roundQty(prev.totalQtyPurchased + it.quantity);
        if (prev.lastUnitCost === null && it.unitCost >= 0) prev.lastUnitCost = it.unitCost;
      } else {
        itemAgg.set(key, {
          name: it.productName,
          productId: it.productId,
          lastUnitCost: it.unitCost,
          totalQtyPurchased: it.quantity,
        });
      }
    }
  }

  for (const sch of supplierSchedules) {
    for (const it of sch.items) {
      const key = it.productId || it.name.trim().toLowerCase();
      if (!itemAgg.has(key)) {
        itemAgg.set(key, {
          name: it.name,
          productId: it.productId,
          lastUnitCost: it.estimatedUnitCost ?? null,
          totalQtyPurchased: 0,
        });
      }
    }
  }

  if (params.shoppingList) {
    for (const sl of params.shoppingList) {
      const matchesSup =
        (sl.supplierId && sl.supplierId === supplier.id) ||
        (sl.supplierName && sl.supplierName.trim().toLowerCase() === supNameNorm);
      if (!matchesSup) continue;
      const key = sl.productId || sl.name.trim().toLowerCase();
      if (!itemAgg.has(key)) {
        itemAgg.set(key, {
          name: sl.name,
          productId: sl.productId,
          lastUnitCost: sl.quantity > 0 ? roundMoney(sl.estimatedCost / sl.quantity) : null,
          totalQtyPurchased: 0,
        });
      }
    }
  }

  const upcomingSchedules = supplierSchedules
    .filter((s) => s.status !== 'received' && s.status !== 'cancelled')
    .sort((a, b) => a.expectedDeliveryDate.localeCompare(b.expectedDeliveryDate));

  const completedSchedulesCount = supplierSchedules.filter((s) => s.status === 'received').length;

  const historyEntries: SupplierDossier['historyEntries'] = [
    ...supplierPurchases.map((p) => ({
      id: `pur-${p.id}`,
      kind: 'purchase' as const,
      dateIso: p.createdAt ? formatIsoDateLocal(p.createdAt) : '-',
      statusLabel: PURCHASE_STATUS_LABELS[p.status],
      summary: p.notes || `Compra real #${p.id.slice(0, 6)}`,
      amount: p.total,
    })),
    ...supplierSchedules.map((s) => ({
      id: `sch-${s.id}`,
      kind: 'schedule' as const,
      dateIso: s.expectedDeliveryDate,
      statusLabel: SUPPLIER_SCHEDULE_STATUS_LABELS[s.status],
      summary: `Programación (${s.items.map((i) => `${formatQtyCompact(i.quantity)} ${i.unit} ${i.name}`).join(', ')})`,
      amount: s.items.some((i) => (i.estimatedUnitCost ?? 0) > 0)
        ? roundMoney(s.items.reduce((acc, i) => acc + i.quantity * (i.estimatedUnitCost ?? 0), 0))
        : null,
    })),
  ].sort((a, b) => b.dateIso.localeCompare(a.dateIso));

  const notes: string[] = [];
  if (avgPurchaseFrequencyDays === null) {
    notes.push('Frecuencia de compra requiere al menos 2 compras registradas.');
  }
  if (avgRealDeliveryDays === null) {
    notes.push('Demora promedio real requiere entregas marcadas como Recibidas con fecha de pedido y recepción.');
  }

  return {
    supplier,
    purchasesCount: supplierPurchases.length,
    totalPurchasedAmount,
    lastPurchaseDateIso,
    lastPurchaseAmount: lastPurchase?.total ?? null,
    avgPurchaseFrequencyDays,
    avgRealDeliveryDays,
    suppliedItems: Array.from(itemAgg.values()),
    upcomingSchedules,
    completedSchedulesCount,
    historyEntries: historyEntries.slice(0, 20),
    limitationsNote: notes.length > 0 ? notes.join(' ') : undefined,
  };
}

function formatQtyCompact(q: number): string {
  return Number.isInteger(q) ? String(q) : String(roundQty(q));
}

// ============================================================
// 4. Smart Shopping List Validation & Explicit Conversion (§8)
// ============================================================

export interface ValidatedShoppingListItemInput {
  name: string;
  productId?: string;
  category: string;
  acquisitionType: ShoppingAcquisitionType;
  quantity: number;
  unit: ProductUnit;
  supplierId?: string;
  supplierName?: string;
  estimatedCost: number;
  plannedDate?: string;
  notes?: string;
}

export function validateShoppingListItemInput(input: {
  name: string;
  productId?: string;
  category?: string;
  acquisitionType: string;
  quantity: string | number;
  unit: string;
  supplierId?: string;
  supplierName?: string;
  estimatedCost: string | number;
  plannedDate?: string;
  notes?: string;
}): ValidationResult<ValidatedShoppingListItemInput> {
  const name = sanitizeText(input.name, SCHEMA_LIMITS.PRODUCT_NAME_MAX);
  if (!name) {
    return { ok: false, error: 'Ingresá el nombre del producto o insumo a planificar.' };
  }

  const productId = sanitizeText(input.productId, SCHEMA_LIMITS.ID_MAX);
  if (productId && !isValidEntityId(productId)) {
    return { ok: false, error: 'Identificador de producto inválido.' };
  }

  const category = sanitizeText(input.category, 80) || 'General';

  const acquisitionType: ShoppingAcquisitionType | null =
    input.acquisitionType === 'production' || input.acquisitionType === 'resale'
      ? input.acquisitionType
      : null;
  if (!acquisitionType) {
    return { ok: false, error: 'Indicá si es Insumo para producción o Producto para reventa.' };
  }

  const quantity = parseNonNegativeNumber(input.quantity);
  if (quantity === null || quantity <= 0 || quantity > SCHEMA_LIMITS.STOCK_MAX) {
    return { ok: false, error: 'La cantidad debe ser mayor a 0.' };
  }

  const unit = SCHEMA_LIMITS.UNITS.includes(input.unit as ProductUnit)
    ? (input.unit as ProductUnit)
    : null;
  if (!unit) {
    return { ok: false, error: 'Seleccioná una unidad de medida válida.' };
  }

  const supplierId = sanitizeText(input.supplierId, SCHEMA_LIMITS.ID_MAX);
  if (supplierId && !isValidEntityId(supplierId)) {
    return { ok: false, error: 'Identificador de proveedor inválido.' };
  }
  const supplierName = sanitizeText(input.supplierName, SCHEMA_LIMITS.DISPLAY_NAME_MAX);

  const estimatedCost =
    String(input.estimatedCost ?? '').trim() === ''
      ? 0
      : parseNonNegativeNumber(input.estimatedCost);
  if (estimatedCost === null || estimatedCost > SCHEMA_LIMITS.PRICE_MAX) {
    return { ok: false, error: 'El costo estimado debe ser un monto válido mayor o igual a 0.' };
  }

  const plannedDate = (input.plannedDate ?? '').trim();
  if (plannedDate && !parseIsoDateLocal(plannedDate)) {
    return { ok: false, error: 'La fecha prevista debe tener formato AAAA-MM-DD.' };
  }

  const notes = sanitizeText(input.notes, 400);

  return {
    ok: true,
    value: {
      name,
      ...(productId ? { productId } : {}),
      category,
      acquisitionType,
      quantity: roundQty(quantity),
      unit,
      ...(supplierId ? { supplierId } : {}),
      ...(supplierName ? { supplierName } : {}),
      estimatedCost: roundMoney(estimatedCost),
      ...(plannedDate ? { plannedDate } : {}),
      ...(notes ? { notes } : {}),
    },
  };
}

/**
 * Pure builder invoked ONLY after explicit user confirmation to turn a planned item into a real purchase.
 */
export function buildPurchaseDraftFromShoppingItem(
  item: ShoppingListItem,
  options: {
    status: Extract<PurchaseStatus, 'registered' | 'received'>;
    paymentStatus: PurchasePaymentStatus;
    finalTotal?: number;
    dueDate?: string;
    notes?: string;
  }
): ValidationResult<ValidatedPurchaseInput> {
  if (item.status === 'purchased' || item.linkedPurchaseId) {
    return { ok: false, error: 'Este artículo ya fue convertido en una compra real.' };
  }

  const total = roundMoney(
    options.finalTotal !== undefined && Number.isFinite(options.finalTotal)
      ? Math.max(0, options.finalTotal)
      : item.estimatedCost
  );

  if (total <= 0) {
    return { ok: false, error: 'Confirmá un importe total mayor a 0 para registrar la compra real.' };
  }

  const canAttachCatalogItem = Boolean(item.productId && item.acquisitionType === 'resale');
  const unitCost = canAttachCatalogItem
    ? roundMoney(total / Math.max(0.001, item.quantity))
    : 0;

  return {
    ok: true,
    value: {
      ...(item.supplierId ? { supplierId: item.supplierId } : {}),
      ...(item.supplierName ? { supplierName: item.supplierName } : {}),
      total,
      status: options.status,
      paymentStatus: options.paymentStatus,
      paidAmount: options.paymentStatus === 'paid' ? total : 0,
      ...(options.dueDate ? { dueDate: options.dueDate } : {}),
      notes: sanitizeText(
        options.notes ?? `Desde lista de compras: ${item.name} (${formatQtyCompact(item.quantity)} ${item.unit})`,
        240
      ),
      items: canAttachCatalogItem && item.productId
        ? [
            {
              productId: item.productId,
              productName: item.name,
              quantity: item.quantity,
              unitCost,
            },
          ]
        : [],
    },
  };
}

// ============================================================
// 5. Intelligent Restock & Supply Consumption Engine (§9)
// ============================================================

export interface ValidatedSupplyProfileInput {
  itemName: string;
  productId?: string;
  acquisitionType: ShoppingAcquisitionType;
  unit: ProductUnit;
  dailyConsumption: number;
  preferredSupplierId?: string;
  preferredSupplierName?: string;
  leadTimeDays?: number;
}

export function validateSupplyProfileInput(input: {
  itemName: string;
  productId?: string;
  acquisitionType: string;
  unit: string;
  dailyConsumption: string | number;
  preferredSupplierId?: string;
  preferredSupplierName?: string;
  leadTimeDays?: string | number;
}): ValidationResult<ValidatedSupplyProfileInput> {
  const itemName = sanitizeText(input.itemName, SCHEMA_LIMITS.PRODUCT_NAME_MAX);
  if (!itemName) {
    return { ok: false, error: 'Ingresá el nombre del insumo o producto.' };
  }
  const productId = sanitizeText(input.productId, SCHEMA_LIMITS.ID_MAX);
  if (productId && !isValidEntityId(productId)) {
    return { ok: false, error: 'Identificador de producto inválido.' };
  }
  const acquisitionType: ShoppingAcquisitionType | null =
    input.acquisitionType === 'production' || input.acquisitionType === 'resale'
      ? input.acquisitionType
      : null;
  if (!acquisitionType) {
    return { ok: false, error: 'Tipo de consumo inválido.' };
  }
  const unit = SCHEMA_LIMITS.UNITS.includes(input.unit as ProductUnit)
    ? (input.unit as ProductUnit)
    : null;
  if (!unit) {
    return { ok: false, error: 'Unidad inválida.' };
  }
  const dailyConsumption = parseNonNegativeNumber(input.dailyConsumption);
  if (dailyConsumption === null || dailyConsumption > 1_000_000) {
    return { ok: false, error: 'El consumo diario estimado debe ser mayor o igual a 0.' };
  }
  const preferredSupplierId = sanitizeText(input.preferredSupplierId, SCHEMA_LIMITS.ID_MAX);
  if (preferredSupplierId && !isValidEntityId(preferredSupplierId)) {
    return { ok: false, error: 'Proveedor habitual inválido.' };
  }
  const preferredSupplierName = sanitizeText(
    input.preferredSupplierName,
    SCHEMA_LIMITS.DISPLAY_NAME_MAX
  );

  let leadTimeDays: number | undefined;
  if (input.leadTimeDays !== undefined && String(input.leadTimeDays).trim() !== '') {
    const parsedLead = parseNonNegativeNumber(input.leadTimeDays);
    if (parsedLead === null || parsedLead > 365) {
      return { ok: false, error: 'La demora habitual de entrega debe ser entre 0 y 365 días.' };
    }
    leadTimeDays = Math.round(parsedLead);
  }

  return {
    ok: true,
    value: {
      itemName,
      ...(productId ? { productId } : {}),
      acquisitionType,
      unit,
      dailyConsumption: roundQty(dailyConsumption),
      ...(preferredSupplierId ? { preferredSupplierId } : {}),
      ...(preferredSupplierName ? { preferredSupplierName } : {}),
      ...(leadTimeDays !== undefined ? { leadTimeDays } : {}),
    },
  };
}

export interface IntelligentRestockItem {
  key: string;
  productId?: string;
  itemName: string;
  acquisitionType: ShoppingAcquisitionType;
  unit: ProductUnit;
  currentStock: number | null;
  minStock: number | null;
  pendingPurchaseQty: number;
  inTransitScheduleQty: number;
  dailyConsumption: number | null;
  consumptionSource: 'sales_velocity' | 'user_profile' | 'missing';
  leadTimeDays: number | null;
  preferredSupplierId?: string;
  preferredSupplierName?: string;
  daysOfCoverage: number | null;
  willStockOutBeforeDelivery: boolean;
  suggestedOrderQty: number;
  estimatedOrderCost: number;
  priority: 'critical' | 'warning' | 'planned';
  alreadyInShoppingList: boolean;
  missingDataHints: string[];
}

export interface IntelligentRestockPlan {
  items: IntelligentRestockItem[];
  stockoutRiskCount: number;
  missingConsumptionCount: number;
  hasSalesItemHistory: boolean;
}

export function computeIntelligentRestockPlan(params: {
  products: Product[];
  suppliers: Supplier[];
  sales: Sale[];
  salesWithItems?: Array<{ sale: Sale; items: SaleItem[] }>;
  purchases: Purchase[];
  purchaseItemsByPurchaseId?: Map<string, PurchaseItem[]>;
  schedules: SupplierSchedule[];
  supplyProfiles: SupplyConsumptionProfile[];
  shoppingList: ShoppingListItem[];
  lowStockThreshold: number;
}): IntelligentRestockPlan {
  const supplierById = new Map<string, Supplier>();
  for (const s of params.suppliers) {
    supplierById.set(s.id, s);
  }

  const profileByProductId = new Map<string, SupplyConsumptionProfile>();
  const unlinkedProfiles: SupplyConsumptionProfile[] = [];
  for (const prof of params.supplyProfiles) {
    if (prof.productId) profileByProductId.set(prof.productId, prof);
    else unlinkedProfiles.push(prof);
  }

  // Sales velocity by productId (only when item details are available)
  const unitsSoldByProduct = new Map<string, number>();
  let minSaleMs = Infinity;
  let maxSaleMs = -Infinity;
  let hasSalesItemHistory = false;

  if (params.salesWithItems && params.salesWithItems.length > 0) {
    for (const entry of params.salesWithItems) {
      if (entry.sale.status === 'voided' || !entry.sale.createdAt) continue;
      const t = entry.sale.createdAt.getTime();
      if (t < minSaleMs) minSaleMs = t;
      if (t > maxSaleMs) maxSaleMs = t;
      for (const it of entry.items) {
        hasSalesItemHistory = true;
        unitsSoldByProduct.set(
          it.productId,
          roundQty((unitsSoldByProduct.get(it.productId) ?? 0) + it.quantity)
        );
      }
    }
  }

  const observedDays =
    Number.isFinite(minSaleMs) && Number.isFinite(maxSaleMs)
      ? Math.max(1, Math.round((maxSaleMs - minSaleMs) / (24 * 60 * 60 * 1000)) + 1)
      : 0;

  // Pending purchase quantities (`status === 'registered'`)
  const pendingPurchaseByProd = new Map<string, number>();
  for (const p of params.purchases) {
    if (p.status !== 'registered') continue;
    const items = params.purchaseItemsByPurchaseId?.get(p.id) ?? [];
    for (const it of items) {
      pendingPurchaseByProd.set(
        it.productId,
        roundQty((pendingPurchaseByProd.get(it.productId) ?? 0) + it.quantity)
      );
    }
  }

  // Ordered / In-transit schedule quantities
  const inTransitByProd = new Map<string, number>();
  const inTransitByName = new Map<string, number>();
  for (const sch of params.schedules) {
    if (sch.status !== 'ordered' && sch.status !== 'in_transit') continue;
    for (const it of sch.items) {
      if (it.productId) {
        inTransitByProd.set(
          it.productId,
          roundQty((inTransitByProd.get(it.productId) ?? 0) + it.quantity)
        );
      }
      const key = it.name.trim().toLowerCase();
      inTransitByName.set(key, roundQty((inTransitByName.get(key) ?? 0) + it.quantity));
    }
  }

  const activeShoppingByProd = new Set<string>();
  const activeShoppingByName = new Set<string>();
  for (const sl of params.shoppingList) {
    if (sl.status === 'purchased') continue;
    if (sl.productId) activeShoppingByProd.add(sl.productId);
    activeShoppingByName.add(sl.name.trim().toLowerCase());
  }

  const results: IntelligentRestockItem[] = [];

  for (const prod of params.products) {
    if (!prod.active) continue;
    const effectiveMin = prod.minStock > 0 ? prod.minStock : params.lowStockThreshold;
    const pendingPurchaseQty = pendingPurchaseByProd.get(prod.id) ?? 0;
    const inTransitScheduleQty = inTransitByProd.get(prod.id) ?? 0;
    const totalIncoming = roundQty(pendingPurchaseQty + inTransitScheduleQty);

    const prof = profileByProductId.get(prod.id);
    const soldTotal = unitsSoldByProduct.get(prod.id) ?? 0;
    const salesVelocity =
      observedDays > 0 && soldTotal > 0 ? Math.round((soldTotal / observedDays) * 100) / 100 : null;

    let dailyConsumption: number | null = null;
    let consumptionSource: IntelligentRestockItem['consumptionSource'] = 'missing';
    if (salesVelocity !== null && salesVelocity > 0) {
      dailyConsumption = salesVelocity;
      consumptionSource = 'sales_velocity';
    } else if (prof && prof.dailyConsumption > 0) {
      dailyConsumption = prof.dailyConsumption;
      consumptionSource = 'user_profile';
    }

    const prefSup = prof?.preferredSupplierId
      ? supplierById.get(prof.preferredSupplierId)
      : undefined;
    const leadTimeDays = prof?.leadTimeDays ?? prefSup?.leadTimeDays ?? null;

    const daysOfCoverage =
      dailyConsumption !== null && dailyConsumption > 0
        ? Math.round((prod.stock / dailyConsumption) * 10) / 10
        : null;

    const netStockWithIncoming = roundQty(prod.stock + totalIncoming);
    const willStockOutBeforeDelivery = Boolean(
      dailyConsumption !== null &&
        dailyConsumption > 0 &&
        leadTimeDays !== null &&
        prod.stock + totalIncoming - dailyConsumption * leadTimeDays <= 0
    );

    const targetStock = Math.max(
      effectiveMin * 2,
      dailyConsumption !== null && leadTimeDays !== null
        ? Math.ceil(dailyConsumption * (leadTimeDays + 7))
        : effectiveMin * 2
    );
    const gapToTarget = roundQty(Math.max(0, targetStock - netStockWithIncoming));
    const isLowOrOut = prod.stock <= effectiveMin;

    const missingDataHints: string[] = [];
    if (consumptionSource === 'missing') {
      missingDataHints.push('Sin tasa de consumo diario (cargá ítems vendidos o consumo manual)');
    }
    if (leadTimeDays === null) {
      missingDataHints.push('Sin demora de entrega configurada');
    }

    if (!isLowOrOut && !willStockOutBeforeDelivery && totalIncoming === 0 && !prof) {
      continue;
    }

    const suggestedOrderQty = Math.max(gapToTarget, isLowOrOut && gapToTarget === 0 ? Math.max(1, effectiveMin - prod.stock) : 0);
    if (suggestedOrderQty <= 0 && !willStockOutBeforeDelivery && !isLowOrOut) continue;

    const priority: IntelligentRestockItem['priority'] =
      prod.stock <= 0 || willStockOutBeforeDelivery
        ? 'critical'
        : isLowOrOut
          ? 'warning'
          : 'planned';

    results.push({
      key: `prod:${prod.id}`,
      productId: prod.id,
      itemName: prod.name,
      acquisitionType: prof?.acquisitionType ?? 'resale',
      unit: prod.unit,
      currentStock: prod.stock,
      minStock: effectiveMin,
      pendingPurchaseQty,
      inTransitScheduleQty,
      dailyConsumption,
      consumptionSource,
      leadTimeDays,
      preferredSupplierId: prof?.preferredSupplierId,
      preferredSupplierName: prof?.preferredSupplierName ?? prefSup?.name,
      daysOfCoverage,
      willStockOutBeforeDelivery,
      suggestedOrderQty,
      estimatedOrderCost: roundMoney(suggestedOrderQty * prod.costPrice),
      priority,
      alreadyInShoppingList:
        activeShoppingByProd.has(prod.id) || activeShoppingByName.has(prod.name.trim().toLowerCase()),
      missingDataHints,
    });
  }

  // Also include user-entered non-catalog production supply profiles
  for (const prof of unlinkedProfiles) {
    if (prof.dailyConsumption <= 0) continue;
    const prefSup = prof.preferredSupplierId
      ? supplierById.get(prof.preferredSupplierId)
      : undefined;
    const leadTimeDays = prof.leadTimeDays ?? prefSup?.leadTimeDays ?? null;
    const horizonDays = (leadTimeDays ?? 3) + 7;
    const inTransitQty = inTransitByName.get(prof.itemName.trim().toLowerCase()) ?? 0;
    const suggestedOrderQty = Math.max(
      0,
      Math.ceil(prof.dailyConsumption * horizonDays - inTransitQty)
    );
    const missingDataHints: string[] = ['Insumo sin stock en catálogo: cantidad calculada por consumo diario'];
    if (leadTimeDays === null) {
      missingDataHints.push('Demora de proveedor no informada (se usa horizonte de 7 días)');
    }

    results.push({
      key: `prof:${prof.id}`,
      itemName: prof.itemName,
      acquisitionType: prof.acquisitionType,
      unit: prof.unit,
      currentStock: null,
      minStock: null,
      pendingPurchaseQty: 0,
      inTransitScheduleQty: inTransitQty,
      dailyConsumption: prof.dailyConsumption,
      consumptionSource: 'user_profile',
      leadTimeDays,
      preferredSupplierId: prof.preferredSupplierId,
      preferredSupplierName: prof.preferredSupplierName ?? prefSup?.name,
      daysOfCoverage: null,
      willStockOutBeforeDelivery: false,
      suggestedOrderQty,
      estimatedOrderCost: 0,
      priority: inTransitQty > 0 ? 'planned' : 'warning',
      alreadyInShoppingList: activeShoppingByName.has(prof.itemName.trim().toLowerCase()),
      missingDataHints,
    });
  }

  const priorityRank = { critical: 0, warning: 1, planned: 2 };
  results.sort(
    (a, b) =>
      priorityRank[a.priority] - priorityRank[b.priority] ||
      (a.daysOfCoverage ?? 999) - (b.daysOfCoverage ?? 999)
  );

  return {
    items: results,
    stockoutRiskCount: results.filter((r) => r.willStockOutBeforeDelivery || r.currentStock === 0).length,
    missingConsumptionCount: results.filter((r) => r.consumptionSource === 'missing').length,
    hasSalesItemHistory,
  };
}

// ============================================================
// 6. Purchasing & Calendar CSV Exports (§10)
// ============================================================

export function buildShoppingListCsv(items: ShoppingListItem[]): string {
  const headers = [
    'Artículo',
    'Categoría',
    'Tipo adquisición',
    'Cantidad',
    'Unidad',
    'Proveedor',
    'Costo estimado',
    'Fecha prevista',
    'Estado',
    'Notas',
  ];
  const lines = [
    headers.map(sanitizeCsvCell).join(';'),
    ...items.map((it) =>
      [
        it.name,
        it.category,
        ACQUISITION_TYPE_LABELS[it.acquisitionType],
        it.quantity,
        it.unit,
        it.supplierName ?? 'Sin asignar',
        it.estimatedCost.toFixed(2),
        it.plannedDate ?? '-',
        SHOPPING_STATUS_LABELS[it.status],
        it.notes ?? '',
      ]
        .map(sanitizeCsvCell)
        .join(';')
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildSupplierScheduleCsv(schedules: SupplierSchedule[]): string {
  const headers = [
    'Proveedor',
    'Fecha pedido',
    'Entrega estimada',
    'Fecha recibido',
    'Estado',
    'Artículos',
    'Recordatorio',
    'Notas',
  ];
  const lines = [
    headers.map(sanitizeCsvCell).join(';'),
    ...schedules.map((s) =>
      [
        s.supplierName,
        s.orderDate,
        s.expectedDeliveryDate,
        s.receivedDate ?? '-',
        SUPPLIER_SCHEDULE_STATUS_LABELS[s.status],
        s.items.map((i) => `${formatQtyCompact(i.quantity)} ${i.unit} ${i.name}`).join(' | '),
        s.reminderText ?? '',
        s.notes ?? '',
      ]
        .map(sanitizeCsvCell)
        .join(';')
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildPurchasesHistoryCsv(purchases: Purchase[]): string {
  const headers = [
    'Fecha',
    'Proveedor',
    'Total',
    'Estado recepción',
    'Estado pago',
    'Vencimiento',
    'Notas',
  ];
  const lines = [
    headers.map(sanitizeCsvCell).join(';'),
    ...purchases.map((p) =>
      [
        p.createdAt ? formatIsoDateLocal(p.createdAt) : '-',
        p.supplierName || 'Proveedor general',
        p.total.toFixed(2),
        PURCHASE_STATUS_LABELS[p.status],
        p.paymentStatus === 'pending' ? 'Pendiente' : 'Pagada',
        p.dueDate ?? '-',
        p.notes ?? '',
      ]
        .map(sanitizeCsvCell)
        .join(';')
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}
