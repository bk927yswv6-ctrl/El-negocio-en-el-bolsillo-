import type {
  Client,
  Expense,
  MemberRole,
  PaymentMethod,
  Product,
  Purchase,
  Sale,
} from './types.ts';
import { PAYMENT_METHOD_LABELS } from './types.ts';
import { extractSalePaymentEntries, formatSalePaymentSummary } from './paymentAccounts.ts';
import {
  isValidEntityId,
  roundMoney,
  roundQty,
  sanitizeText,
  SCHEMA_LIMITS,
  type ValidationResult,
} from './validation.ts';

export type ReportPeriod = 'today' | '7d' | '30d' | 'month' | 'all';

export const REPORT_PERIOD_LABELS: Record<ReportPeriod, string> = {
  today: 'Hoy',
  '7d': 'Últimos 7 días',
  '30d': 'Últimos 30 días',
  month: 'Mes actual',
  all: 'Todo lo cargado',
};

export interface PaymentBreakdownRow {
  method: PaymentMethod;
  label: string;
  count: number;
  amount: number;
  sharePct: number;
}

export interface ExpenseCategoryRow {
  category: string;
  count: number;
  amount: number;
  sharePct: number;
}

export interface DailyTrendPoint {
  dateIso: string;
  label: string;
  salesTotal: number;
  salesCount: number;
}

export interface TaxEstimationSummary {
  pricesIncludeTax: boolean;
  vatRatePct: number;
  netTaxableSales: number;
  estimatedVatDebit: number;
  estimatedVatCredit: number;
  estimatedVatBalance: number;
}

export interface FinancialReportSummary {
  period: ReportPeriod;
  salesCount: number;
  voidedSalesCount: number;
  grossSales: number;
  totalDiscounts: number;
  netSales: number;
  averageTicket: number;
  paidExpenses: number;
  pendingExpenses: number;
  receivedPurchases: number;
  registeredPurchases: number;
  netOperationalCashflow: number;
  accountsReceivableTotal: number;
  debtorsCount: number;
  paymentBreakdown: PaymentBreakdownRow[];
  expensesByCategory: ExpenseCategoryRow[];
  dailyTrend: DailyTrendPoint[];
  taxEstimation: TaxEstimationSummary;
}

function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getPeriodStart(period: ReportPeriod, now = new Date()): Date | null {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  switch (period) {
    case 'today':
      return startOfToday;
    case '7d':
      return new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);
    case '30d':
      return new Date(startOfToday.getTime() - 29 * 24 * 60 * 60 * 1000);
    case 'month':
      return new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    case 'all':
    default:
      return null;
  }
}

function isInPeriodDate(date: Date | null | undefined, start: Date | null): boolean {
  if (!start) return true;
  if (!date) return false;
  return date.getTime() >= start.getTime();
}

function isIsoDateInPeriod(isoDate: string, start: Date | null): boolean {
  if (!start) return true;
  const startIso = toLocalIsoDate(start);
  return isoDate >= startIso;
}

export function computeFinancialReport(params: {
  sales: Sale[];
  expenses: Expense[];
  purchases: Purchase[];
  clients: Client[];
  products: Product[];
  pricesIncludeTax: boolean;
  vatRatePct: number;
  period: ReportPeriod;
  now?: Date;
}): FinancialReportSummary {
  const now = params.now ?? new Date();
  const start = getPeriodStart(params.period, now);

  const periodSales = params.sales.filter((s) => isInPeriodDate(s.createdAt, start));
  const validSales = periodSales.filter((s) => s.status !== 'voided');
  const voidedSalesCount = periodSales.filter((s) => s.status === 'voided').length;

  let grossSales = 0;
  let totalDiscounts = 0;
  let netSales = 0;

  const pmTotals = new Map<PaymentMethod, { count: number; amount: number }>([
    ['cash', { count: 0, amount: 0 }],
    ['mercadopago', { count: 0, amount: 0 }],
    ['transfer', { count: 0, amount: 0 }],
    ['debit_card', { count: 0, amount: 0 }],
    ['credit_card', { count: 0, amount: 0 }],
    ['digital_wallet', { count: 0, amount: 0 }],
    ['account', { count: 0, amount: 0 }],
    ['other', { count: 0, amount: 0 }],
  ]);

  for (const s of validSales) {
    grossSales += s.subtotal;
    totalDiscounts += s.discount;
    netSales += s.total;
    const entries = extractSalePaymentEntries(s);
    const seenMethodsForSale = new Set<PaymentMethod>();
    for (const sp of entries) {
      const entry = pmTotals.get(sp.method) ?? { count: 0, amount: 0 };
      if (!seenMethodsForSale.has(sp.method)) {
        entry.count += 1;
        seenMethodsForSale.add(sp.method);
      }
      entry.amount = roundMoney(entry.amount + sp.amount);
      pmTotals.set(sp.method, entry);
    }
  }

  grossSales = roundMoney(grossSales);
  totalDiscounts = roundMoney(totalDiscounts);
  netSales = roundMoney(netSales);
  const salesCount = validSales.length;
  const averageTicket = salesCount > 0 ? roundMoney(netSales / salesCount) : 0;

  const paymentBreakdown: PaymentBreakdownRow[] = Array.from(pmTotals.entries())
    .map(([method, data]) => ({
      method,
      label: PAYMENT_METHOD_LABELS[method],
      count: data.count,
      amount: roundMoney(data.amount),
      sharePct: netSales > 0 ? roundMoney((data.amount / netSales) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const periodExpenses = params.expenses.filter((e) =>
    e.expenseDate ? isIsoDateInPeriod(e.expenseDate, start) : isInPeriodDate(e.createdAt, start)
  );
  let paidExpenses = 0;
  let pendingExpenses = 0;
  const expCatMap = new Map<string, { count: number; amount: number }>();

  for (const exp of periodExpenses) {
    if (exp.status === 'voided') continue;
    if (exp.status === 'paid') {
      paidExpenses += exp.amount;
      const cur = expCatMap.get(exp.category) ?? { count: 0, amount: 0 };
      cur.count += 1;
      cur.amount = roundMoney(cur.amount + exp.amount);
      expCatMap.set(exp.category, cur);
    } else if (exp.status === 'pending') {
      pendingExpenses += exp.amount;
    }
  }
  paidExpenses = roundMoney(paidExpenses);
  pendingExpenses = roundMoney(pendingExpenses);

  const expensesByCategory: ExpenseCategoryRow[] = Array.from(expCatMap.entries())
    .map(([category, data]) => ({
      category,
      count: data.count,
      amount: data.amount,
      sharePct: paidExpenses > 0 ? roundMoney((data.amount / paidExpenses) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const periodPurchases = params.purchases.filter((p) => isInPeriodDate(p.createdAt, start));
  let receivedPurchases = 0;
  let registeredPurchases = 0;
  for (const p of periodPurchases) {
    if (p.status === 'received') receivedPurchases += p.total;
    if (p.status === 'registered') registeredPurchases += p.total;
  }
  receivedPurchases = roundMoney(receivedPurchases);
  registeredPurchases = roundMoney(registeredPurchases);

  const netOperationalCashflow = roundMoney(netSales - paidExpenses - receivedPurchases);

  let accountsReceivableTotal = 0;
  let debtorsCount = 0;
  for (const c of params.clients) {
    if (c.balance > 0) {
      accountsReceivableTotal += c.balance;
      debtorsCount += 1;
    }
  }
  accountsReceivableTotal = roundMoney(accountsReceivableTotal);

  // Daily trend for last 7 days (from now backwards)
  const dayBuckets = new Map<string, { salesTotal: number; salesCount: number }>();
  const trendDates: Date[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    trendDates.push(d);
    dayBuckets.set(toLocalIsoDate(d), { salesTotal: 0, salesCount: 0 });
  }
  for (const s of params.sales) {
    if (s.status === 'voided' || !s.createdAt) continue;
    const key = toLocalIsoDate(s.createdAt);
    const bucket = dayBuckets.get(key);
    if (bucket) {
      bucket.salesTotal = roundMoney(bucket.salesTotal + s.total);
      bucket.salesCount += 1;
    }
  }
  const dailyTrend: DailyTrendPoint[] = trendDates.map((d) => {
    const iso = toLocalIsoDate(d);
    const data = dayBuckets.get(iso) ?? { salesTotal: 0, salesCount: 0 };
    const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
    return {
      dateIso: iso,
      label,
      salesTotal: data.salesTotal,
      salesCount: data.salesCount,
    };
  });

  // Informational Argentine VAT (IVA) estimation
  const safeVat = Math.max(0, Math.min(35, params.vatRatePct));
  let netTaxableSales = netSales;
  let estimatedVatDebit = 0;
  let estimatedVatCredit = 0;

  if (safeVat > 0) {
    const factor = safeVat / 100;
    if (params.pricesIncludeTax) {
      netTaxableSales = roundMoney(netSales / (1 + factor));
      estimatedVatDebit = roundMoney(netSales - netTaxableSales);
      const netPurchases = roundMoney(receivedPurchases / (1 + factor));
      estimatedVatCredit = roundMoney(receivedPurchases - netPurchases);
    } else {
      netTaxableSales = netSales;
      estimatedVatDebit = roundMoney(netSales * factor);
      estimatedVatCredit = roundMoney(receivedPurchases * factor);
    }
  }
  const estimatedVatBalance = roundMoney(estimatedVatDebit - estimatedVatCredit);

  return {
    period: params.period,
    salesCount,
    voidedSalesCount,
    grossSales,
    totalDiscounts,
    netSales,
    averageTicket,
    paidExpenses,
    pendingExpenses,
    receivedPurchases,
    registeredPurchases,
    netOperationalCashflow,
    accountsReceivableTotal,
    debtorsCount,
    paymentBreakdown,
    expensesByCategory,
    dailyTrend,
    taxEstimation: {
      pricesIncludeTax: params.pricesIncludeTax,
      vatRatePct: safeVat,
      netTaxableSales,
      estimatedVatDebit,
      estimatedVatCredit,
      estimatedVatBalance,
    },
  };
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) and quotes safely.
 */
export function sanitizeCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const trimmed = str.replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function buildCsvLines(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(';');
  const bodyLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(';'));
  return `\uFEFF${[headerLine, ...bodyLines].join('\r\n')}`;
}

export function buildSalesCsv(sales: Sale[]): string {
  return buildCsvLines(
    ['Comprobante', 'Fecha', 'Cliente', 'Medio de pago', 'Subtotal', 'Descuento', 'Total', 'Estado', 'Notas'],
    sales.map((s) => [
      s.saleNumber,
      s.createdAt ? s.createdAt.toISOString() : '',
      s.clientName || 'Consumidor final',
      formatSalePaymentSummary(s),
      s.subtotal,
      s.discount,
      s.total,
      s.status,
      s.notes || '',
    ])
  );
}

export function buildExpensesCsv(expenses: Expense[]): string {
  return buildCsvLines(
    ['Fecha', 'Descripción', 'Categoría', 'Importe', 'Estado', 'Notas'],
    expenses.map((e) => [
      e.expenseDate,
      e.description,
      e.category,
      e.amount,
      e.status,
      e.notes || '',
    ])
  );
}

export function buildInventoryCsv(products: Product[]): string {
  return buildCsvLines(
    ['Nombre', 'Categoría', 'SKU', 'Unidad', 'Stock', 'Stock mínimo', 'Costo', 'Precio venta', 'Valorizado venta', 'Activo'],
    products.map((p) => [
      p.name,
      p.categoryName || 'General',
      p.sku || '',
      p.unit,
      roundQty(p.stock),
      roundQty(p.minStock),
      roundMoney(p.costPrice),
      roundMoney(p.salePrice),
      roundMoney(p.stock * p.salePrice),
      p.active ? 'Sí' : 'No',
    ])
  );
}

export function buildClientsCsv(clients: Client[]): string {
  return buildCsvLines(
    ['Nombre', 'Teléfono', 'DNI/CUIT', 'Domicilio', 'Saldo Cta Cte', 'Notas'],
    clients.map((c) => [
      c.name,
      c.phone || '',
      c.taxId || '',
      c.address || '',
      roundMoney(c.balance),
      c.notes || '',
    ])
  );
}

export interface ValidatedTeamMemberInput {
  userId: string;
  displayName: string;
  email?: string;
  role: Exclude<MemberRole, 'owner'>;
}

const ASSIGNABLE_ROLES = ['admin', 'manager', 'cashier', 'employee'] as const;

export function validateAuthorizeMemberInput(input: {
  userId: string;
  displayName: string;
  email?: string;
  role: string;
}): ValidationResult<ValidatedTeamMemberInput> {
  const userId = input.userId.trim();
  if (!isValidEntityId(userId)) {
    return {
      ok: false,
      error: 'El UID del usuario no es válido. Pedile al empleado que copie su UID desde Configuración.',
    };
  }
  const displayName = sanitizeText(input.displayName, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
  if (!displayName) {
    return { ok: false, error: 'Ingresá el nombre o apodo del integrante.' };
  }
  const email = sanitizeText(input.email, SCHEMA_LIMITS.EMAIL_MAX);
  if (email && !email.includes('@')) {
    return { ok: false, error: 'Si ingresás un correo, verificá que tenga un formato válido.' };
  }
  const role = ASSIGNABLE_ROLES.includes(input.role as Exclude<MemberRole, 'owner'>)
    ? (input.role as Exclude<MemberRole, 'owner'>)
    : null;
  if (!role) {
    return {
      ok: false,
      error: 'Solo podés asignar los roles Administrador, Encargado, Cajero o Empleado.',
    };
  }

  return {
    ok: true,
    value: {
      userId,
      displayName,
      ...(email ? { email } : {}),
      role,
    },
  };
}
