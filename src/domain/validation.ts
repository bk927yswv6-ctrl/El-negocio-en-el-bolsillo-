import type {
  InventoryMovementType,
  Product,
  ProductUnit,
  StockStatus,
  SupportedCurrency,
} from './types.ts';

/**
 * Constraints synchronized verbatim with firebase-blueprint.json and firestore.rules
 */
export const SCHEMA_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  ID_MAX: 128,
  DISPLAY_NAME_MAX: 120,
  EMAIL_MAX: 200,
  PHONE_MAX: 40,
  BUSINESS_NAME_MAX: 120,
  BRANCH_NAME_MAX: 80,
  LEGAL_NAME_MAX: 160,
  TAX_ID_MAX: 32,
  TIMEZONE_MAX: 64,
  WHATSAPP_MAX: 32,
  LOW_STOCK_THRESHOLD_MAX: 100000,
  CATEGORY_NAME_MAX: 80,
  CATEGORY_DESC_MAX: 240,
  PRODUCT_NAME_MAX: 120,
  SKU_MAX: 64,
  BARCODE_MAX: 64,
  PRICE_MAX: 1_000_000_000,
  STOCK_MAX: 100_000_000,
  MOVEMENT_REASON_MAX: 240,
  NOTES_MAX: 500,
  COMMERCIAL_INFO_MAX: 400,
  COMM_SUBJECT_MAX: 160,
  COMM_MESSAGE_MAX: 1500,
  ADDRESS_MAX: 200,
  CURRENCIES: ['ARS', 'USD', 'BRL', 'UYU', 'CLP', 'EUR'] as const satisfies readonly SupportedCurrency[],
  UNITS: ['u', 'kg', 'g', 'l', 'ml', 'm', 'pack'] as const satisfies readonly ProductUnit[],
} as const;

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export function sanitizeText(raw: string | undefined | null, maxLen: number): string {
  if (!raw) return '';
  return raw.trim().slice(0, maxLen);
}

export function isValidEntityId(id: string): boolean {
  return id.length >= 1 && id.length <= SCHEMA_LIMITS.ID_MAX && SCHEMA_LIMITS.ID_PATTERN.test(id);
}

export function parseNonNegativeNumber(raw: string | number): number | null {
  const num = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.').trim());
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

export interface BusinessInput {
  name: string;
  branchName?: string;
  legalName?: string;
  taxId?: string;
  currency: SupportedCurrency;
  lowStockThreshold: number;
  whatsappPhone?: string;
  pricesIncludeTax: boolean;
}

export function validateBusinessInput(input: {
  name: string;
  branchName?: string;
  legalName?: string;
  taxId?: string;
  currency: string;
  lowStockThreshold: string | number;
  whatsappPhone?: string;
  pricesIncludeTax?: boolean;
}): ValidationResult<BusinessInput> {
  const name = sanitizeText(input.name, SCHEMA_LIMITS.BUSINESS_NAME_MAX);
  if (!name) {
    return { ok: false, error: 'Ingresá el nombre del comercio.' };
  }

  const branchName = sanitizeText(input.branchName, SCHEMA_LIMITS.BRANCH_NAME_MAX);
  const legalName = sanitizeText(input.legalName, SCHEMA_LIMITS.LEGAL_NAME_MAX);
  const taxId = sanitizeText(input.taxId, SCHEMA_LIMITS.TAX_ID_MAX);
  const whatsappPhone = sanitizeText(input.whatsappPhone, SCHEMA_LIMITS.WHATSAPP_MAX);

  const currency = SCHEMA_LIMITS.CURRENCIES.includes(input.currency as SupportedCurrency)
    ? (input.currency as SupportedCurrency)
    : null;
  if (!currency) {
    return { ok: false, error: 'Seleccioná una moneda válida.' };
  }

  const threshold = parseNonNegativeNumber(input.lowStockThreshold);
  if (threshold === null || threshold > SCHEMA_LIMITS.LOW_STOCK_THRESHOLD_MAX) {
    return {
      ok: false,
      error: `El umbral de stock bajo debe ser entre 0 y ${SCHEMA_LIMITS.LOW_STOCK_THRESHOLD_MAX}.`,
    };
  }

  return {
    ok: true,
    value: {
      name,
      ...(branchName ? { branchName } : {}),
      ...(legalName ? { legalName } : {}),
      ...(taxId ? { taxId } : {}),
      currency,
      lowStockThreshold: Math.round(threshold),
      ...(whatsappPhone ? { whatsappPhone } : {}),
      pricesIncludeTax: Boolean(input.pricesIncludeTax),
    },
  };
}

export interface ValidatedCategoryInput {
  name: string;
  description?: string;
}

export function validateCategoryInput(input: {
  name: string;
  description?: string;
}): ValidationResult<ValidatedCategoryInput> {
  const name = sanitizeText(input.name, SCHEMA_LIMITS.CATEGORY_NAME_MAX);
  if (!name) {
    return { ok: false, error: 'Ingresá el nombre de la categoría.' };
  }
  const description = sanitizeText(input.description, SCHEMA_LIMITS.CATEGORY_DESC_MAX);
  return {
    ok: true,
    value: {
      name,
      ...(description ? { description } : {}),
    },
  };
}

export interface ValidatedProductInput {
  name: string;
  sku?: string;
  barcode?: string;
  categoryId?: string;
  categoryName?: string;
  unit: ProductUnit;
  costPrice: number;
  salePrice: number;
  stock: number;
  minStock: number;
  expirationDate?: string;
  active: boolean;
}

export function validateProductInput(input: {
  name: string;
  sku?: string;
  barcode?: string;
  categoryId?: string;
  categoryName?: string;
  unit: string;
  costPrice: string | number;
  salePrice: string | number;
  stock: string | number;
  minStock: string | number;
  expirationDate?: string;
  active?: boolean;
}): ValidationResult<ValidatedProductInput> {
  const name = sanitizeText(input.name, SCHEMA_LIMITS.PRODUCT_NAME_MAX);
  if (!name) {
    return { ok: false, error: 'El nombre del producto es obligatorio.' };
  }

  const unit = SCHEMA_LIMITS.UNITS.includes(input.unit as ProductUnit)
    ? (input.unit as ProductUnit)
    : null;
  if (!unit) {
    return { ok: false, error: 'Seleccioná una unidad de medida válida.' };
  }

  const costPrice = parseNonNegativeNumber(input.costPrice);
  if (costPrice === null || costPrice > SCHEMA_LIMITS.PRICE_MAX) {
    return { ok: false, error: 'El costo debe ser un número válido mayor o igual a 0.' };
  }

  const salePrice = parseNonNegativeNumber(input.salePrice);
  if (salePrice === null || salePrice > SCHEMA_LIMITS.PRICE_MAX) {
    return { ok: false, error: 'El precio de venta debe ser un número válido mayor o igual a 0.' };
  }

  const stock = parseNonNegativeNumber(input.stock);
  if (stock === null || stock > SCHEMA_LIMITS.STOCK_MAX) {
    return { ok: false, error: 'El stock actual debe ser un número mayor o igual a 0.' };
  }

  const minStock = parseNonNegativeNumber(input.minStock);
  if (minStock === null || minStock > SCHEMA_LIMITS.STOCK_MAX) {
    return { ok: false, error: 'El stock mínimo debe ser un número mayor o igual a 0.' };
  }

  const sku = sanitizeText(input.sku, SCHEMA_LIMITS.SKU_MAX);
  const barcode = sanitizeText(input.barcode, SCHEMA_LIMITS.BARCODE_MAX);
  const categoryId = sanitizeText(input.categoryId, SCHEMA_LIMITS.ID_MAX);
  const categoryName = sanitizeText(input.categoryName, SCHEMA_LIMITS.CATEGORY_NAME_MAX);

  if (categoryId && !isValidEntityId(categoryId)) {
    return { ok: false, error: 'Identificador de categoría inválido.' };
  }

  const expirationDate = (input.expirationDate ?? '').trim();
  if (expirationDate && !/^\d{4}-\d{2}-\d{2}$/.test(expirationDate)) {
    return { ok: false, error: 'La fecha de vencimiento debe tener formato AAAA-MM-DD.' };
  }

  return {
    ok: true,
    value: {
      name,
      ...(sku ? { sku } : {}),
      ...(barcode ? { barcode } : {}),
      ...(categoryId ? { categoryId } : {}),
      ...(categoryName ? { categoryName } : {}),
      unit,
      costPrice: roundMoney(costPrice),
      salePrice: roundMoney(salePrice),
      stock: roundQty(stock),
      minStock: roundQty(minStock),
      ...(expirationDate ? { expirationDate } : {}),
      active: input.active ?? true,
    },
  };
}

export interface ValidatedStockAdjustment {
  type: Extract<InventoryMovementType, 'entry' | 'exit' | 'adjustment'>;
  quantity: number;
  previousStock: number;
  resultingStock: number;
  reason?: string;
}

export function validateStockAdjustment(input: {
  currentStock: number;
  type: 'entry' | 'exit' | 'adjustment';
  inputQuantity: string | number;
  reason?: string;
}): ValidationResult<ValidatedStockAdjustment> {
  const val = parseNonNegativeNumber(input.inputQuantity);
  if (val === null || val > SCHEMA_LIMITS.STOCK_MAX) {
    return { ok: false, error: 'Ingresá una cantidad válida mayor o igual a 0.' };
  }

  const currentStock = roundQty(Math.max(0, input.currentStock));
  let resultingStock = currentStock;
  let movementQty = 0;

  if (input.type === 'entry') {
    if (val <= 0) {
      return { ok: false, error: 'La cantidad a ingresar debe ser mayor a 0.' };
    }
    resultingStock = roundQty(currentStock + val);
    movementQty = roundQty(val);
  } else if (input.type === 'exit') {
    if (val <= 0) {
      return { ok: false, error: 'La cantidad a descontar debe ser mayor a 0.' };
    }
    if (val > currentStock) {
      return {
        ok: false,
        error: `No podés descontar ${val} unidades porque solo hay ${currentStock} disponibles.`,
      };
    }
    resultingStock = roundQty(currentStock - val);
    movementQty = roundQty(val);
  } else {
    resultingStock = roundQty(val);
    movementQty = roundQty(Math.abs(resultingStock - currentStock));
    if (movementQty === 0) {
      return { ok: false, error: 'El nuevo stock coincide con el stock actual.' };
    }
  }

  if (resultingStock > SCHEMA_LIMITS.STOCK_MAX) {
    return { ok: false, error: 'El stock resultante excede el límite permitido.' };
  }

  const reason = sanitizeText(input.reason, SCHEMA_LIMITS.MOVEMENT_REASON_MAX);

  return {
    ok: true,
    value: {
      type: input.type,
      quantity: movementQty,
      previousStock: currentStock,
      resultingStock,
      ...(reason ? { reason } : {}),
    },
  };
}

export interface ValidatedPartyInput {
  name: string;
  phone?: string;
  email?: string;
  taxId?: string;
  address?: string;
  commercialInfo?: string;
  notes?: string;
  preferences?: string;
  discountPct?: number;
  deliveryDays?: string;
  leadTimeDays?: number;
}

export function validatePartyInput(input: {
  name: string;
  phone?: string;
  email?: string;
  taxId?: string;
  address?: string;
  commercialInfo?: string;
  notes?: string;
  preferences?: string;
  discountPct?: string | number;
  deliveryDays?: string;
  leadTimeDays?: string | number;
}): ValidationResult<ValidatedPartyInput> {
  const name = sanitizeText(input.name, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
  if (!name) {
    return { ok: false, error: 'El nombre o razón social es obligatorio.' };
  }
  const phone = sanitizeText(input.phone, SCHEMA_LIMITS.PHONE_MAX);
  const email = sanitizeText(input.email, SCHEMA_LIMITS.EMAIL_MAX);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Si ingresás un correo electrónico, verificá que tenga un formato válido.' };
  }
  const taxId = sanitizeText(input.taxId, SCHEMA_LIMITS.TAX_ID_MAX);
  const address = sanitizeText(input.address, SCHEMA_LIMITS.ADDRESS_MAX);
  const commercialInfo = sanitizeText(input.commercialInfo, SCHEMA_LIMITS.COMMERCIAL_INFO_MAX);
  const notes = sanitizeText(input.notes, SCHEMA_LIMITS.NOTES_MAX);
  const preferences = sanitizeText(input.preferences, SCHEMA_LIMITS.NOTES_MAX);
  const deliveryDays = sanitizeText(input.deliveryDays, 80);

  let discountPct: number | undefined;
  if (input.discountPct !== undefined && String(input.discountPct).trim() !== '') {
    const parsedDisc = parseNonNegativeNumber(input.discountPct);
    if (parsedDisc === null || parsedDisc > 100) {
      return { ok: false, error: 'El descuento habitual del cliente debe ser entre 0% y 100%.' };
    }
    discountPct = roundMoney(parsedDisc);
  }

  let leadTimeDays: number | undefined;
  if (input.leadTimeDays !== undefined && String(input.leadTimeDays).trim() !== '') {
    const parsedLead = parseNonNegativeNumber(input.leadTimeDays);
    if (parsedLead === null || parsedLead > 365) {
      return { ok: false, error: 'El tiempo de reposición debe ser entre 0 y 365 días.' };
    }
    leadTimeDays = Math.round(parsedLead);
  }

  return {
    ok: true,
    value: {
      name,
      ...(phone ? { phone } : {}),
      ...(email ? { email } : {}),
      ...(taxId ? { taxId } : {}),
      ...(address ? { address } : {}),
      ...(commercialInfo ? { commercialInfo } : {}),
      ...(notes ? { notes } : {}),
      ...(preferences ? { preferences } : {}),
      ...(discountPct !== undefined ? { discountPct } : {}),
      ...(deliveryDays ? { deliveryDays } : {}),
      ...(leadTimeDays !== undefined ? { leadTimeDays } : {}),
    },
  };
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundQty(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export interface MarginStats {
  unitProfit: number;
  markupPct: number | null;
  grossMarginPct: number | null;
  isBelowCost: boolean;
  isLowMargin: boolean;
}

export function calculateMarginStats(costPrice: number, salePrice: number): MarginStats {
  const safeCost = Math.max(0, costPrice);
  const safeSale = Math.max(0, salePrice);
  const unitProfit = roundMoney(safeSale - safeCost);
  const markupPct = safeCost > 0 ? roundMoney(((safeSale - safeCost) / safeCost) * 100) : null;
  const grossMarginPct = safeSale > 0 ? roundMoney(((safeSale - safeCost) / safeSale) * 100) : null;

  return {
    unitProfit,
    markupPct,
    grossMarginPct,
    isBelowCost: safeSale < safeCost,
    isLowMargin: safeSale > 0 && grossMarginPct !== null && grossMarginPct < 15,
  };
}

export type PriceRoundingMode = 'exact' | 'integer' | 'nearest10' | 'nearest50' | 'nearest100';

export function applyPriceRounding(value: number, mode: PriceRoundingMode): number {
  const nonNeg = Math.max(0, value);
  switch (mode) {
    case 'integer':
      return Math.round(nonNeg);
    case 'nearest10':
      return Math.round(nonNeg / 10) * 10;
    case 'nearest50':
      return Math.round(nonNeg / 50) * 50;
    case 'nearest100':
      return Math.round(nonNeg / 100) * 100;
    case 'exact':
    default:
      return roundMoney(nonNeg);
  }
}

export interface SimulatedPriceChange {
  productId: string;
  productName: string;
  costPrice: number;
  currentSalePrice: number;
  newSalePrice: number;
  diffAmount: number;
  newGrossMarginPct: number | null;
  warning: 'below_cost' | 'low_margin' | null;
}

export function simulateBulkPriceUpdate(
  products: Product[],
  percentChange: number,
  rounding: PriceRoundingMode = 'integer',
  targetCategoryId?: string
): SimulatedPriceChange[] {
  if (!Number.isFinite(percentChange)) return [];
  const factor = 1 + percentChange / 100;

  return products
    .filter((p) => p.active)
    .filter((p) => !targetCategoryId || p.categoryId === targetCategoryId)
    .map((p) => {
      const rawNewPrice = Math.max(0, p.salePrice * factor);
      const newSalePrice = Math.min(SCHEMA_LIMITS.PRICE_MAX, applyPriceRounding(rawNewPrice, rounding));
      const margin = calculateMarginStats(p.costPrice, newSalePrice);
      let warning: 'below_cost' | 'low_margin' | null = null;
      if (margin.isBelowCost) {
        warning = 'below_cost';
      } else if (margin.isLowMargin) {
        warning = 'low_margin';
      }

      return {
        productId: p.id,
        productName: p.name,
        costPrice: p.costPrice,
        currentSalePrice: p.salePrice,
        newSalePrice,
        diffAmount: roundMoney(newSalePrice - p.salePrice),
        newGrossMarginPct: margin.grossMarginPct,
        warning,
      };
    });
}

export function getStockStatus(stock: number, minStock: number, fallbackThreshold = 5): StockStatus {
  const effectiveMin = minStock > 0 ? minStock : fallbackThreshold;
  if (stock <= 0) return 'out';
  if (stock <= effectiveMin) return 'low';
  return 'ok';
}

export interface DashboardMetrics {
  totalProducts: number;
  activeProducts: number;
  totalUnits: number;
  inventoryCostValue: number;
  inventorySaleValue: number;
  potentialGrossProfit: number;
  outOfStockCount: number;
  lowStockCount: number;
  lowStockProducts: Product[];
  negativeMarginCount: number;
}

export function computeDashboardMetrics(
  products: Product[],
  fallbackThreshold = 5
): DashboardMetrics {
  let activeProducts = 0;
  let totalUnits = 0;
  let inventoryCostValue = 0;
  let inventorySaleValue = 0;
  let outOfStockCount = 0;
  let lowStockCount = 0;
  let negativeMarginCount = 0;
  const lowStockProducts: Product[] = [];

  for (const product of products) {
    if (!product.active) continue;
    activeProducts += 1;
    totalUnits += product.stock;
    inventoryCostValue += product.stock * product.costPrice;
    inventorySaleValue += product.stock * product.salePrice;

    if (product.salePrice < product.costPrice) {
      negativeMarginCount += 1;
    }

    const status = getStockStatus(product.stock, product.minStock, fallbackThreshold);
    if (status === 'out') {
      outOfStockCount += 1;
      lowStockProducts.push(product);
    } else if (status === 'low') {
      lowStockCount += 1;
      lowStockProducts.push(product);
    }
  }

  lowStockProducts.sort((a, b) => a.stock - b.stock);

  const roundedCost = roundMoney(inventoryCostValue);
  const roundedSale = roundMoney(inventorySaleValue);

  return {
    totalProducts: products.length,
    activeProducts,
    totalUnits: roundQty(totalUnits),
    inventoryCostValue: roundedCost,
    inventorySaleValue: roundedSale,
    potentialGrossProfit: roundMoney(roundedSale - roundedCost),
    outOfStockCount,
    lowStockCount,
    lowStockProducts,
    negativeMarginCount,
  };
}

export function formatMoney(amount: number, currency: SupportedCurrency = 'ARS'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency,
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatQuantity(qty: number): string {
  const safe = Number.isFinite(qty) ? qty : 0;
  return new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  }).format(safe);
}
