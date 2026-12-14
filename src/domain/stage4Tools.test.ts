import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBusinessBackupFilename,
  buildBusinessBackupPayload,
  buildDebtReminderText,
  buildOrderWhatsAppText,
  buildPriceListShareText,
  buildProductImportTemplateCsv,
  buildWhatsAppUrl,
  findProductByScanCode,
  normalizeWhatsAppPhone,
  parseProductsCsv,
} from './stage4Tools';
import type { Business, Category, Product } from './types';

const sampleCategories: Category[] = [
  { id: 'cat-1', name: 'Almacén', active: true },
  { id: 'cat-2', name: 'Bebidas', active: true },
];

const sampleProducts: Product[] = [
  {
    id: 'p-1',
    name: 'Yerba Mate 1kg',
    sku: 'YER-100',
    barcode: '7790040123456',
    unit: 'u',
    costPrice: 2800,
    salePrice: 4200,
    stock: 10,
    minStock: 2,
    active: true,
    createdBy: 'u1',
  },
  {
    id: 'p-2',
    name: 'Producto Archivado',
    sku: 'ARC-1',
    barcode: '999999',
    unit: 'u',
    costPrice: 100,
    salePrice: 200,
    stock: 5,
    minStock: 1,
    active: false,
    createdBy: 'u1',
  },
];

test('Stage 4 Barcode Lookup & CSV Import', async (t) => {
  await t.test('matches active products by barcode or SKU ignoring case and whitespace', () => {
    const byBarcode = findProductByScanCode(' 7790040123456 ', sampleProducts);
    assert.equal(byBarcode?.id, 'p-1');

    const bySku = findProductByScanCode('yer-100', sampleProducts);
    assert.equal(bySku?.id, 'p-1');

    const archived = findProductByScanCode('999999', sampleProducts);
    assert.equal(archived, null);
  });

  await t.test('parses semicolon CSV with Argentine decimals, quotes, and category matching', () => {
    const csv = [
      '\uFEFFnombre;sku;codigo_barras;categoria;unidad;costo;precio_venta;stock;stock_minimo',
      '"Gaseosa Cola, 2.25L";GAS-225;7790895001111;Bebidas;unidad;"1800,50";"2950,00";18;4',
      ';BAD-1;;;;100;200;1;1',
    ].join('\r\n');

    const result = parseProductsCsv(csv, sampleCategories, 5);
    assert.equal(result.headerError, undefined);
    assert.equal(result.validCount, 1);
    assert.equal(result.errorCount, 1);
    assert.equal(result.rows[0].ok, true);
    assert.equal(result.rows[0].value?.name, 'Gaseosa Cola, 2.25L');
    assert.equal(result.rows[0].value?.categoryId, 'cat-2');
    assert.equal(result.rows[0].value?.costPrice, 1800.5);
    assert.equal(result.rows[0].value?.salePrice, 2950);
    assert.equal(result.rows[0].value?.stock, 18);
    assert.equal(result.rows[1].ok, false);
  });

  await t.test('template CSV parses cleanly back into valid products', () => {
    const template = buildProductImportTemplateCsv();
    const parsed = parseProductsCsv(template, sampleCategories, 5);
    assert.equal(parsed.headerError, undefined);
    assert.equal(parsed.validCount, 2);
    assert.equal(parsed.errorCount, 0);
  });
});

test('Stage 4 WhatsApp Helpers & Business JSON Backup', async (t) => {
  await t.test('normalizes Argentine WhatsApp phone numbers and builds safe wa.me URLs', () => {
    assert.equal(normalizeWhatsAppPhone('+54 9 11 4567-8901'), '5491145678901');
    assert.equal(normalizeWhatsAppPhone('011 4567-8901'), '5491145678901');
    assert.equal(normalizeWhatsAppPhone('123'), null);

    const url = buildWhatsAppUrl('Hola cliente', '11 4567-8901');
    assert.equal(url, 'https://wa.me/5491145678901?text=Hola%20cliente');
  });

  await t.test('formats order status, debt reminder, and active price list messages', () => {
    const orderMsg = buildOrderWhatsAppText(
      'Almacén Don José',
      {
        clientName: 'Lucía',
        status: 'ready',
        total: 12500,
        deliveryDate: '2026-12-06',
        deliveryAddress: 'Av. Rivadavia 123',
      },
      'ARS'
    );
    assert.match(orderMsg, /Listo para entregar/);
    assert.match(orderMsg, /Av\. Rivadavia 123/);

    const debtMsg = buildDebtReminderText(
      'Almacén Don José',
      { name: 'Carlos', balance: 4500 },
      'ARS'
    );
    assert.match(debtMsg, /Carlos/);

    const catalogMsg = buildPriceListShareText('Almacén Don José', sampleProducts, 'ARS');
    assert.match(catalogMsg, /Yerba Mate 1kg/);
    assert.doesNotMatch(catalogMsg, /Producto Archivado/);
  });

  await t.test('generates portable JSON backup payload and safe filename', () => {
    const biz: Business = {
      id: 'b1',
      name: 'Kiosco Central 24hs',
      currency: 'ARS',
      timezone: 'America/Argentina/Buenos_Aires',
      lowStockThreshold: 5,
      ownerId: 'u1',
      active: true,
    };
    const payload = buildBusinessBackupPayload({
      business: biz,
      settings: null,
      categories: sampleCategories,
      products: sampleProducts,
      clients: [],
      suppliers: [],
      sales: [],
      purchases: [],
      expenses: [],
      orders: [],
    });

    assert.equal(payload.schemaVersion, 'enb-spark-v4');
    assert.equal(payload.products.length, 2);
    assert.match(buildBusinessBackupFilename(biz.name), /^respaldo_kiosco_central_24hs_\d{4}-\d{2}-\d{2}\.json$/);
  });
});
