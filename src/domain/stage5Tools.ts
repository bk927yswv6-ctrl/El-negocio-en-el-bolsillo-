import type {
  Category,
  Client,
  Product,
  Sale,
  SaleItem,
  Supplier,
} from './types';
import {
  getStockStatus,
  roundMoney,
  roundQty,
  validateCategoryInput,
  validatePartyInput,
  validateProductInput,
  type ValidatedCategoryInput,
  type ValidatedPartyInput,
  type ValidatedProductInput,
} from './validation';
import { sanitizeCsvCell } from './stage3Analytics';

// ============================================================
// 1. Deterministic Code-128B Barcode Encoder (Pure SVG)
// ============================================================

// Standard Code 128 bar/space widths for symbols 0..106 (each 6 digits = 3 bar/space pairs, except Stop = 7 digits)
const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

export interface Code128Encoded {
  text: string;
  modules: number[]; // alternating bar (1) and space (0) module bits
  totalWidth: number;
}

export function sanitizeCode128Text(raw: string): string {
  const ascii = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '')
    .trim();
  return (ascii || 'ENB0001').slice(0, 32);
}

export function encodeCode128B(rawText: string): Code128Encoded {
  const text = sanitizeCode128Text(rawText);
  const startCodeB = 104;
  const stopSymbol = 106;

  let checksum = startCodeB;
  const symbols: number[] = [startCodeB];

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i) - 32;
    symbols.push(code);
    checksum += code * (i + 1);
  }

  symbols.push(checksum % 103);
  symbols.push(stopSymbol);

  const modules: number[] = [];
  for (const sym of symbols) {
    const pattern = CODE128_PATTERNS[sym] ?? CODE128_PATTERNS[0];
    for (let i = 0; i < pattern.length; i++) {
      const width = Number(pattern[i]);
      const bit = i % 2 === 0 ? 1 : 0; // even indices are bars, odd are spaces
      for (let w = 0; w < width; w++) {
        modules.push(bit);
      }
    }
  }

  return {
    text,
    modules,
    totalWidth: modules.length,
  };
}

export function getProductLabelBarcodeValue(product: Pick<Product, 'id' | 'barcode' | 'sku'>): string {
  if (product.barcode && product.barcode.trim()) {
    return sanitizeCode128Text(product.barcode);
  }
  if (product.sku && product.sku.trim()) {
    return sanitizeCode128Text(product.sku);
  }
  return sanitizeCode128Text(product.id.slice(0, 12).toUpperCase());
}

// ============================================================
// 2. POS Cash Tendered & Change Calculator
// ============================================================

export interface CashChangeSummary {
  total: number;
  tendered: number;
  isSufficient: boolean;
  changeDue: number;
  missingAmount: number;
}

export function computeCashChange(total: number, tendered: number): CashChangeSummary {
  const cleanTotal = roundMoney(Math.max(0, total));
  const cleanTendered = roundMoney(Math.max(0, Number.isFinite(tendered) ? tendered : 0));
  const diff = roundMoney(cleanTendered - cleanTotal);

  return {
    total: cleanTotal,
    tendered: cleanTendered,
    isSufficient: diff >= 0,
    changeDue: diff > 0 ? diff : 0,
    missingAmount: diff < 0 ? roundMoney(Math.abs(diff)) : 0,
  };
}

export function getSuggestedCashBills(total: number): number[] {
  const cleanTotal = roundMoney(Math.max(0, total));
  if (cleanTotal <= 0) return [];

  const candidates = new Set<number>([cleanTotal]);
  const steps = [500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
  for (const step of steps) {
    if (step >= cleanTotal) {
      candidates.add(step);
    } else {
      const roundedUp = Math.ceil(cleanTotal / step) * step;
      candidates.add(roundedUp);
    }
  }

  return Array.from(candidates)
    .sort((a, b) => a - b)
    .slice(0, 5);
}

// ============================================================
// 3. Smart Restock Suggestions -> Supplier Purchase
// ============================================================

export interface RestockSuggestion {
  productId: string;
  productName: string;
  unit: Product['unit'];
  currentStock: number;
  minStock: number;
  targetStock: number;
  suggestedQty: number;
  unitCost: number;
  estimatedCost: number;
}

export function buildRestockSuggestions(
  products: Product[],
  defaultLowStockThreshold: number
): RestockSuggestion[] {
  const suggestions: RestockSuggestion[] = [];

  for (const p of products) {
    if (!p.active) continue;
    const status = getStockStatus(p.stock, p.minStock, defaultLowStockThreshold);
    if (status === 'ok') continue;

    const effectiveMin = p.minStock > 0 ? p.minStock : Math.max(1, defaultLowStockThreshold);
    const targetStock = Math.max(effectiveMin * 2, effectiveMin + 2);
    const rawQty = Math.max(1, roundQty(targetStock - p.stock));
    const unitCost = roundMoney(Math.max(0, p.costPrice));

    suggestions.push({
      productId: p.id,
      productName: p.name,
      unit: p.unit,
      currentStock: p.stock,
      minStock: effectiveMin,
      targetStock,
      suggestedQty: rawQty,
      unitCost,
      estimatedCost: roundMoney(rawQty * unitCost),
    });
  }

  return suggestions.sort((a, b) => a.currentStock - b.currentStock);
}

// ============================================================
// 4. Product Sales & Profit Ranking (Analyzed On-Demand)
// ============================================================

export interface ProductRankingRow {
  productId: string;
  productName: string;
  unitsSold: number;
  revenue: number;
  cost: number;
  profit: number;
  marginPct: number | null;
  ordersCount: number;
}

export function computeProductSalesRanking(
  salesWithItems: Array<{ sale: Sale; items: SaleItem[] }>
): ProductRankingRow[] {
  const map = new Map<string, ProductRankingRow>();

  for (const entry of salesWithItems) {
    if (entry.sale.status === 'voided') continue;
    const seenInSale = new Set<string>();

    for (const item of entry.items) {
      const existing = map.get(item.productId) ?? {
        productId: item.productId,
        productName: item.productName,
        unitsSold: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
        marginPct: null,
        ordersCount: 0,
      };

      const itemCost = roundMoney(item.quantity * item.unitCost);
      existing.unitsSold = roundQty(existing.unitsSold + item.quantity);
      existing.revenue = roundMoney(existing.revenue + item.lineTotal);
      existing.cost = roundMoney(existing.cost + itemCost);
      existing.profit = roundMoney(existing.revenue - existing.cost);
      existing.marginPct =
        existing.revenue > 0
          ? Math.round((existing.profit / existing.revenue) * 1000) / 10
          : null;

      if (!seenInSale.has(item.productId)) {
        existing.ordersCount += 1;
        seenInSale.add(item.productId);
      }

      map.set(item.productId, existing);
    }
  }

  return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
}

export function buildProductRankingCsv(rows: ProductRankingRow[]): string {
  const headers = [
    'Producto',
    'Unidades vendidas',
    'Operaciones',
    'Ingresos',
    'Costo',
    'Ganancia bruta',
    'Margen %',
  ];
  const lines = [
    headers.map(sanitizeCsvCell).join(';'),
    ...rows.map((r) =>
      [
        r.productName,
        r.unitsSold,
        r.ordersCount,
        r.revenue.toFixed(2),
        r.cost.toFixed(2),
        r.profit.toFixed(2),
        r.marginPct !== null ? `${r.marginPct}%` : '',
      ]
        .map(sanitizeCsvCell)
        .join(';')
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

// ============================================================
// 5. Cta. Cte. Payment Receipt WhatsApp / Text Builder
// ============================================================

export function buildPaymentReceiptText(input: {
  businessName: string;
  clientName: string;
  paidAmount: number;
  previousBalance: number;
  nextBalance: number;
  formatAmount: (amount: number) => string;
}): string {
  return [
    `*${input.businessName}* — Recibo de pago`,
    `Cliente: ${input.clientName}`,
    `Importe recibido: *${input.formatAmount(input.paidAmount)}*`,
    `Saldo anterior: ${input.formatAmount(input.previousBalance)}`,
    `Nuevo saldo pendiente: *${input.formatAmount(input.nextBalance)}*`,
    `¡Muchas gracias!`,
  ].join('\n');
}

// ============================================================
// 6. Portable JSON Backup Parser & Deduplicated Restore Plan
// ============================================================

export interface BackupRestorePlan {
  sourceBusinessName: string;
  exportedAtIso: string;
  newCategories: ValidatedCategoryInput[];
  newProducts: ValidatedProductInput[];
  newClients: Array<ValidatedPartyInput & { initialBalance: number }>;
  newSuppliers: ValidatedPartyInput[];
  skippedDuplicatesCount: number;
  invalidCount: number;
}

const MAX_BACKUP_JSON_CHARS = 5 * 1024 * 1024;
const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function containsDangerousJsonKeys(node: unknown, depth = 0): boolean {
  if (depth > 16 || node === null || typeof node !== 'object') return false;
  if (Array.isArray(node)) {
    return node.some((item) => containsDangerousJsonKeys(item, depth + 1));
  }
  const ownKeys = Object.getOwnPropertyNames(node);
  for (const key of ownKeys) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) return true;
    const val = (node as Record<string, unknown>)[key];
    if (containsDangerousJsonKeys(val, depth + 1)) return true;
  }
  return false;
}

export function parseBackupForRestore(
  jsonText: string,
  existing: {
    categories: Category[];
    products: Product[];
    clients: Client[];
    suppliers: Supplier[];
    defaultLowStockThreshold: number;
  }
): { ok: true; plan: BackupRestorePlan } | { ok: false; error: string } {
  if (typeof jsonText !== 'string' || jsonText.length > MAX_BACKUP_JSON_CHARS) {
    return { ok: false, error: 'El archivo supera el límite seguro de 5 MB.' };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'El archivo seleccionado no es un JSON válido.' };
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Estructura de respaldo inválida.' };
  }

  if (containsDangerousJsonKeys(raw)) {
    return { ok: false, error: 'El archivo contiene propiedades estructurales no permitidas por seguridad.' };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 'enb-spark-v4') {
    return {
      ok: false,
      error: 'Formato no compatible. Usá un archivo exportado desde "Descargar respaldo JSON" (enb-spark-v4).',
    };
  }

  const sourceBusinessName =
    obj.business && typeof obj.business === 'object' && 'name' in obj.business
      ? String((obj.business as Record<string, unknown>).name || 'Comercio')
      : 'Comercio';
  const exportedAtIso = typeof obj.exportedAtIso === 'string' ? obj.exportedAtIso : '';

  const existingCatNames = new Set(
    existing.categories.map((c) => c.name.trim().toLowerCase())
  );
  const existingProductNames = new Set(
    existing.products.map((p) => p.name.trim().toLowerCase())
  );
  const existingBarcodes = new Set(
    existing.products
      .map((p) => p.barcode?.trim().toLowerCase())
      .filter((v): v is string => Boolean(v))
  );
  const existingClientNames = new Set(
    existing.clients.map((c) => c.name.trim().toLowerCase())
  );
  const existingSupplierNames = new Set(
    existing.suppliers.map((s) => s.name.trim().toLowerCase())
  );

  let skippedDuplicatesCount = 0;
  let invalidCount = 0;

  const newCategories: ValidatedCategoryInput[] = [];
  if (Array.isArray(obj.categories)) {
    for (const rawCat of obj.categories.slice(0, 100)) {
      if (!rawCat || typeof rawCat !== 'object') {
        invalidCount++;
        continue;
      }
      const c = rawCat as Record<string, unknown>;
      const parsed = validateCategoryInput({
        name: String(c.name ?? ''),
        description: c.description ? String(c.description) : '',
      });
      if (!parsed.ok) {
        invalidCount++;
        continue;
      }
      const key = parsed.value.name.toLowerCase();
      if (existingCatNames.has(key)) {
        skippedDuplicatesCount++;
        continue;
      }
      existingCatNames.add(key);
      newCategories.push(parsed.value);
    }
  }

  const newProducts: ValidatedProductInput[] = [];
  if (Array.isArray(obj.products)) {
    for (const rawProd of obj.products.slice(0, 300)) {
      if (!rawProd || typeof rawProd !== 'object') {
        invalidCount++;
        continue;
      }
      const p = rawProd as Record<string, unknown>;
      const parsed = validateProductInput({
        name: String(p.name ?? ''),
        sku: p.sku ? String(p.sku) : '',
        barcode: p.barcode ? String(p.barcode) : '',
        categoryId: '', // decoupled across businesses; preserves categoryName safely
        categoryName: p.categoryName ? String(p.categoryName) : '',
        unit: typeof p.unit === 'string' ? (p.unit as Product['unit']) : 'u',
        costPrice: Number(p.costPrice ?? 0),
        salePrice: Number(p.salePrice ?? 0),
        stock: Number(p.stock ?? 0),
        minStock: Number(p.minStock ?? existing.defaultLowStockThreshold),
        active: typeof p.active === 'boolean' ? p.active : true,
      });
      if (!parsed.ok) {
        invalidCount++;
        continue;
      }
      const nameKey = parsed.value.name.toLowerCase();
      const barcodeKey = parsed.value.barcode?.toLowerCase();
      if (existingProductNames.has(nameKey) || (barcodeKey && existingBarcodes.has(barcodeKey))) {
        skippedDuplicatesCount++;
        continue;
      }
      existingProductNames.add(nameKey);
      if (barcodeKey) existingBarcodes.add(barcodeKey);
      newProducts.push(parsed.value);
    }
  }

  const newClients: Array<ValidatedPartyInput & { initialBalance: number }> = [];
  if (Array.isArray(obj.clients)) {
    for (const rawClient of obj.clients.slice(0, 200)) {
      if (!rawClient || typeof rawClient !== 'object') {
        invalidCount++;
        continue;
      }
      const cl = rawClient as Record<string, unknown>;
      const parsed = validatePartyInput({
        name: String(cl.name ?? ''),
        phone: cl.phone ? String(cl.phone) : '',
        email: cl.email ? String(cl.email) : '',
        taxId: cl.taxId ? String(cl.taxId) : '',
        address: cl.address ? String(cl.address) : '',
        notes: cl.notes ? String(cl.notes) : '',
      });
      if (!parsed.ok) {
        invalidCount++;
        continue;
      }
      const key = parsed.value.name.toLowerCase();
      if (existingClientNames.has(key)) {
        skippedDuplicatesCount++;
        continue;
      }
      existingClientNames.add(key);
      const rawBalance = Number(cl.balance ?? 0);
      newClients.push({
        ...parsed.value,
        initialBalance: Number.isFinite(rawBalance) && rawBalance > 0 ? roundMoney(rawBalance) : 0,
      });
    }
  }

  const newSuppliers: ValidatedPartyInput[] = [];
  if (Array.isArray(obj.suppliers)) {
    for (const rawSup of obj.suppliers.slice(0, 200)) {
      if (!rawSup || typeof rawSup !== 'object') {
        invalidCount++;
        continue;
      }
      const sp = rawSup as Record<string, unknown>;
      const parsed = validatePartyInput({
        name: String(sp.name ?? ''),
        phone: sp.phone ? String(sp.phone) : '',
        email: sp.email ? String(sp.email) : '',
        taxId: sp.taxId ? String(sp.taxId) : '',
        address: sp.address ? String(sp.address) : '',
        notes: sp.notes ? String(sp.notes) : '',
      });
      if (!parsed.ok) {
        invalidCount++;
        continue;
      }
      const key = parsed.value.name.toLowerCase();
      if (existingSupplierNames.has(key)) {
        skippedDuplicatesCount++;
        continue;
      }
      existingSupplierNames.add(key);
      newSuppliers.push(parsed.value);
    }
  }

  return {
    ok: true,
    plan: {
      sourceBusinessName,
      exportedAtIso,
      newCategories,
      newProducts,
      newClients,
      newSuppliers,
      skippedDuplicatesCount,
      invalidCount,
    },
  };
}
