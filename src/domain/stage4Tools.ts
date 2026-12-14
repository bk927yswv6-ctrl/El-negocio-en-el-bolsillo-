import {
  ORDER_STATUS_LABELS,
  type Business,
  type BusinessSettings,
  type Category,
  type Client,
  type Expense,
  type Order,
  type Product,
  type ProductUnit,
  type Purchase,
  type Sale,
  type SupportedCurrency,
  type Supplier,
} from './types';
import {
  formatMoney,
  SCHEMA_LIMITS,
  validateProductInput,
  type ValidatedProductInput,
} from './validation';

export interface ParsedImportRow {
  rowNumber: number;
  rawName: string;
  ok: boolean;
  error?: string;
  value?: ValidatedProductInput;
}

export interface CsvImportParseResult {
  headerError?: string;
  rows: ParsedImportRow[];
  validCount: number;
  errorCount: number;
}

export const MAX_CSV_IMPORT_ROWS = 500;

export function findProductByScanCode(
  codeRaw: string,
  products: Product[]
): Product | null {
  const code = codeRaw.trim().toLowerCase();
  if (!code) return null;

  for (const product of products) {
    if (!product.active) continue;
    if (product.barcode && product.barcode.trim().toLowerCase() === code) {
      return product;
    }
  }

  for (const product of products) {
    if (!product.active) continue;
    if (product.sku && product.sku.trim().toLowerCase() === code) {
      return product;
    }
  }

  return null;
}

function splitCsvRecords(text: string, delimiter: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') {
        i++;
      }
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) {
        records.push(row);
      }
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) {
        records.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== '')) {
    records.push(row);
  }

  return records;
}

function normalizeHeaderName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_');
}

function detectDelimiter(firstLine: string): string {
  let semicolons = 0;
  let commas = 0;
  let inQuotes = false;

  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    if (!inQuotes) {
      if (ch === ';') semicolons++;
      if (ch === ',') commas++;
    }
  }

  return semicolons >= commas ? ';' : ',';
}

function mapUnitAlias(raw: string): ProductUnit {
  const norm = raw.trim().toLowerCase();
  if ((SCHEMA_LIMITS.UNITS as readonly string[]).includes(norm)) {
    return norm as ProductUnit;
  }
  if (norm === 'unidad' || norm === 'unidades' || norm === 'un') return 'u';
  if (norm === 'kilo' || norm === 'kilos' || norm === 'kilogramo') return 'kg';
  if (norm === 'gr' || norm === 'gramo' || norm === 'gramos') return 'g';
  if (norm === 'lt' || norm === 'litro' || norm === 'litros') return 'l';
  if (norm === 'metro' || norm === 'metros') return 'm';
  if (norm === 'caja' || norm === 'bulto' || norm === 'paquete') return 'pack';
  return 'u';
}

export function parseProductsCsv(
  csvText: string,
  categories: Category[],
  defaultLowStockThreshold: number
): CsvImportParseResult {
  const trimmed = csvText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return {
      headerError: 'El archivo CSV está vacío.',
      rows: [],
      validCount: 0,
      errorCount: 0,
    };
  }

  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = detectDelimiter(firstLine);
  const records = splitCsvRecords(trimmed, delimiter);

  if (records.length < 2) {
    return {
      headerError: 'Incluí una fila de encabezados y al menos una fila con productos.',
      rows: [],
      validCount: 0,
      errorCount: 0,
    };
  }

  const headers = records[0].map(normalizeHeaderName);
  const findCol = (aliases: string[]): number =>
    headers.findIndex((h) => aliases.includes(h));

  const nameIdx = findCol(['nombre', 'name', 'producto', 'articulo', 'descripcion']);
  const priceIdx = findCol([
    'precio',
    'precio_venta',
    'venta',
    'saleprice',
    'sale_price',
    'pvp',
  ]);
  const costIdx = findCol(['costo', 'precio_costo', 'cost', 'costprice', 'cost_price']);
  const stockIdx = findCol(['stock', 'cantidad', 'existencia', 'existencias']);
  const minStockIdx = findCol([
    'stock_minimo',
    'minimo',
    'minstock',
    'min_stock',
    'alerta',
  ]);
  const skuIdx = findCol(['sku', 'codigo', 'cod']);
  const barcodeIdx = findCol([
    'codigo_barras',
    'codigo_de_barras',
    'barcode',
    'ean',
    'gtin',
  ]);
  const unitIdx = findCol(['unidad', 'unit', 'medida']);
  const categoryIdx = findCol(['categoria', 'category', 'rubro']);

  if (nameIdx === -1 || priceIdx === -1) {
    return {
      headerError:
        'El CSV debe incluir al menos las columnas "nombre" y "precio" (o "precio_venta").',
      rows: [],
      validCount: 0,
      errorCount: 0,
    };
  }

  const categoryByName = new Map<string, Category>();
  for (const cat of categories) {
    categoryByName.set(cat.name.trim().toLowerCase(), cat);
  }

  const dataRecords = records.slice(1, 1 + MAX_CSV_IMPORT_ROWS);
  const rows: ParsedImportRow[] = [];
  let validCount = 0;
  let errorCount = 0;

  for (let i = 0; i < dataRecords.length; i++) {
    const record = dataRecords[i];
    const rowNumber = i + 2;
    const rawName = (record[nameIdx] ?? '').trim();
    const rawCat = categoryIdx >= 0 ? (record[categoryIdx] ?? '').trim() : '';
    const matchedCategory = rawCat ? categoryByName.get(rawCat.toLowerCase()) : undefined;

    const parsed = validateProductInput({
      name: rawName,
      sku: skuIdx >= 0 ? record[skuIdx] ?? '' : '',
      barcode: barcodeIdx >= 0 ? record[barcodeIdx] ?? '' : '',
      categoryId: matchedCategory?.id ?? '',
      categoryName: matchedCategory?.name ?? rawCat,
      unit: unitIdx >= 0 && record[unitIdx] ? mapUnitAlias(record[unitIdx]) : 'u',
      costPrice: costIdx >= 0 && record[costIdx] ? record[costIdx] : '0',
      salePrice: record[priceIdx] ?? '',
      stock: stockIdx >= 0 && record[stockIdx] ? record[stockIdx] : '0',
      minStock:
        minStockIdx >= 0 && record[minStockIdx]
          ? record[minStockIdx]
          : defaultLowStockThreshold,
      active: true,
    });

    if (parsed.ok) {
      validCount++;
      rows.push({
        rowNumber,
        rawName: parsed.value.name,
        ok: true,
        value: parsed.value,
      });
    } else {
      errorCount++;
      rows.push({
        rowNumber,
        rawName: rawName || `Fila ${rowNumber}`,
        ok: false,
        error: parsed.error,
      });
    }
  }

  return {
    rows,
    validCount,
    errorCount,
  };
}

export function buildProductImportTemplateCsv(): string {
  const header =
    'nombre;sku;codigo_barras;categoria;unidad;costo;precio_venta;stock;stock_minimo';
  const sample1 =
    'Yerba Mate Clásica 1kg;YER-100;7790040123456;Almacén;u;2800;4200;24;6';
  const sample2 =
    'Café Molido Torrado 500g;CAF-500;;Almacén;u;3500;5400;12;4';
  return `\uFEFF${[header, sample1, sample2].join('\r\n')}`;
}

export function normalizeWhatsAppPhone(rawPhone?: string | null): string | null {
  if (!rawPhone) return null;
  let digits = rawPhone.replace(/\D+/g, '');
  if (!digits || digits.length < 8) return null;

  // Strip leading 00 international prefix if entered
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  // Common Argentine local mobile input (e.g. 011 15... or 11 4444-5555 -> +54 9 ...)
  if (digits.startsWith('0') && digits.length >= 10) {
    digits = `549${digits.slice(1)}`;
  } else if (digits.length === 10 && !digits.startsWith('54')) {
    digits = `549${digits}`;
  }

  return digits;
}

export function buildWhatsAppUrl(
  text: string,
  rawPhone?: string | null
): string {
  const phone = normalizeWhatsAppPhone(rawPhone);
  const encoded = encodeURIComponent(text);
  return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildOrderWhatsAppText(
  businessName: string,
  order: Pick<Order, 'clientName' | 'status' | 'total' | 'deliveryDate' | 'deliveryAddress'>,
  currency: SupportedCurrency
): string {
  const lines = [
    `*${businessName}* — Estado de tu pedido`,
    `Cliente: ${order.clientName}`,
    `Estado actual: *${ORDER_STATUS_LABELS[order.status]}*`,
    `Importe: ${formatMoney(order.total, currency)}`,
  ];
  if (order.deliveryDate) {
    lines.push(`Fecha estimada: ${order.deliveryDate}`);
  }
  if (order.deliveryAddress) {
    lines.push(`Entrega: ${order.deliveryAddress}`);
  }
  return lines.join('\n');
}

export function buildDebtReminderText(
  businessName: string,
  client: Pick<Client, 'name' | 'balance'>,
  currency: SupportedCurrency
): string {
  return [
    `Hola ${client.name}, te escribimos de *${businessName}*.`,
    `Tu saldo pendiente en cuenta corriente es de *${formatMoney(client.balance, currency)}*.`,
    `Cuando puedas coordinar el pago, avisanos por este medio. ¡Muchas gracias!`,
  ].join('\n');
}

export function buildPriceListShareText(
  businessName: string,
  products: Product[],
  currency: SupportedCurrency,
  maxItems = 40
): string {
  const active = products
    .filter((p) => p.active && p.stock > 0)
    .slice(0, maxItems);

  const lines = [`*Lista de precios — ${businessName}*`, ''];
  for (const p of active) {
    lines.push(`• ${p.name}: *${formatMoney(p.salePrice, currency)}*`);
  }
  if (products.filter((p) => p.active && p.stock > 0).length > active.length) {
    lines.push('', `Consultá por más artículos disponibles.`);
  }
  return lines.join('\n');
}

export interface BusinessBackupPayload {
  schemaVersion: 'enb-spark-v4';
  exportedAtIso: string;
  business: Business;
  settings: BusinessSettings | null;
  categories: Category[];
  products: Product[];
  clients: Client[];
  suppliers: Supplier[];
  sales: Sale[];
  purchases: Purchase[];
  expenses: Expense[];
  orders: Order[];
}

export function buildBusinessBackupPayload(input: {
  business: Business;
  settings: BusinessSettings | null;
  categories: Category[];
  products: Product[];
  clients: Client[];
  suppliers: Supplier[];
  sales: Sale[];
  purchases: Purchase[];
  expenses: Expense[];
  orders: Order[];
}): BusinessBackupPayload {
  return {
    schemaVersion: 'enb-spark-v4',
    exportedAtIso: new Date().toISOString(),
    ...input,
  };
}

export function buildBusinessBackupFilename(businessName: string): string {
  const slug =
    businessName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '_')
      .replace(/^_+|_+$/g, '') || 'comercio';
  const date = new Date().toISOString().slice(0, 10);
  return `respaldo_${slug}_${date}.json`;
}
