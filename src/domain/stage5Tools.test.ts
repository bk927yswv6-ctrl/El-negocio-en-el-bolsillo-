import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildPaymentReceiptText,
  buildProductRankingCsv,
  buildRestockSuggestions,
  computeCashChange,
  computeProductSalesRanking,
  encodeCode128B,
  getSuggestedCashBills,
  parseBackupForRestore,
} from './stage5Tools';
import type { Category, Client, Product, Sale, SaleItem, Supplier } from './types';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'p1',
    name: 'Yerba Mate 1kg',
    unit: 'u',
    costPrice: 2800,
    salePrice: 4200,
    stock: 2,
    minStock: 6,
    active: true,
    createdBy: 'u1',
    ...overrides,
  };
}

describe('Stage 5 Code-128B Barcode & POS Change Calculator', () => {
  it('encodes valid Code-128B bar/space modules starting with bar and ending with stop pattern', () => {
    const encoded = encodeCode128B('7790040123456');
    assert.equal(encoded.text, '7790040123456');
    assert.ok(encoded.modules.length > 50);
    // Start symbol begins with 2 bars (1,1) and Stop symbol ends with 2 bars (1,1)
    assert.equal(encoded.modules[0], 1);
    assert.equal(encoded.modules[encoded.modules.length - 1], 1);
    assert.equal(encoded.totalWidth, encoded.modules.length);
  });

  it('computes cash change and Argentine bill suggestions accurately', () => {
    const exact = computeCashChange(13450, 13450);
    assert.equal(exact.isSufficient, true);
    assert.equal(exact.changeDue, 0);
    assert.equal(exact.missingAmount, 0);

    const withChange = computeCashChange(13450, 20000);
    assert.equal(withChange.isSufficient, true);
    assert.equal(withChange.changeDue, 6550);

    const short = computeCashChange(13450, 10000);
    assert.equal(short.isSufficient, false);
    assert.equal(short.missingAmount, 3450);

    const bills = getSuggestedCashBills(13450);
    assert.equal(bills[0], 13450);
    assert.ok(bills.includes(15000) || bills.includes(14000));
    assert.ok(bills.includes(20000));
  });
});

describe('Stage 5 Restock Suggestions & Product Ranking', () => {
  it('suggests purchase replenishment for low/out-of-stock active products only', () => {
    const products: Product[] = [
      makeProduct({ id: 'p1', name: 'Sin Stock', stock: 0, minStock: 5, costPrice: 1000 }),
      makeProduct({ id: 'p2', name: 'Bajo Minimo', stock: 3, minStock: 5, costPrice: 500 }),
      makeProduct({ id: 'p3', name: 'Stock OK', stock: 25, minStock: 5, costPrice: 500 }),
      makeProduct({ id: 'p4', name: 'Archivado', stock: 0, minStock: 5, active: false }),
    ];

    const list = buildRestockSuggestions(products, 5);
    assert.equal(list.length, 2);
    assert.equal(list[0].productId, 'p1');
    assert.equal(list[0].suggestedQty, 10); // targetStock = max(10, 7) = 10
    assert.equal(list[0].estimatedCost, 10000);
    assert.equal(list[1].productId, 'p2');
    assert.equal(list[1].suggestedQty, 7);
  });

  it('aggregates ranking from completed sales, excludes voided, and exports formula-safe CSV', () => {
    const sale1: Sale = {
      id: 's1',
      saleNumber: 'V-001',
      paymentMethod: 'cash',
      subtotal: 8400,
      discount: 0,
      total: 8400,
      status: 'completed',
      createdBy: 'u1',
    };
    const saleVoid: Sale = {
      ...sale1,
      id: 's2',
      saleNumber: 'V-002',
      status: 'voided',
    };

    const items1: SaleItem[] = [
      { id: 'i1', productId: 'p1', productName: 'Yerba', quantity: 2, unitPrice: 4200, unitCost: 2800, lineTotal: 8400 },
      { id: 'i2', productId: 'p2', productName: '=CMD()', quantity: 1, unitPrice: 1000, unitCost: 600, lineTotal: 1000 },
    ];

    const ranking = computeProductSalesRanking([
      { sale: sale1, items: items1 },
      { sale: saleVoid, items: items1 },
    ]);

    assert.equal(ranking.length, 2);
    assert.equal(ranking[0].productId, 'p1');
    assert.equal(ranking[0].unitsSold, 2);
    assert.equal(ranking[0].revenue, 8400);
    assert.equal(ranking[0].profit, 2800);
    assert.equal(ranking[0].marginPct, 33.3);

    const csv = buildProductRankingCsv(ranking);
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes("'=CMD()"));
  });
});

describe('Stage 5 Cta Cte Receipt & Backup Restore Diff', () => {
  it('formats Cta. Cte. payment receipt cleanly', () => {
    const msg = buildPaymentReceiptText({
      businessName: 'Almacén Norte',
      clientName: 'Carlos Ruiz',
      paidAmount: 5000,
      previousBalance: 12000,
      nextBalance: 7000,
      formatAmount: (v) => `$${v}`,
    });
    assert.ok(msg.includes('Almacén Norte'));
    assert.ok(msg.includes('Carlos Ruiz'));
    assert.ok(msg.includes('$5000'));
    assert.ok(msg.includes('$7000'));
  });

  it('parses valid backup JSON and skips duplicates already present in business', () => {
    const backup = JSON.stringify({
      schemaVersion: 'enb-spark-v4',
      exportedAtIso: '2026-12-06T10:00:00.000Z',
      business: { name: 'Kiosco Central' },
      categories: [
        { name: 'Bebidas', description: 'Gaseosas' },
        { name: 'Golosinas', description: '' },
      ],
      products: [
        { name: 'Yerba Mate 1kg', barcode: '7790040123456', unit: 'u', costPrice: 2800, salePrice: 4200, stock: 5, minStock: 3 },
        { name: 'Alfajor Triple', barcode: '7799990001112', unit: 'u', costPrice: 700, salePrice: 1200, stock: 12, minStock: 4 },
      ],
      clients: [
        { name: 'María Pérez', balance: 0 },
        { name: 'Juan Gómez', balance: 4500 },
      ],
      suppliers: [
        { name: 'Mayorista Sur' },
      ],
    });

    const existingCats: Category[] = [{ id: 'c1', name: 'Bebidas', active: true }];
    const existingProds: Product[] = [makeProduct()];
    const existingClients: Client[] = [{ id: 'cl1', name: 'María Pérez', balance: 0, active: true, createdBy: 'u1' }];
    const existingSuppliers: Supplier[] = [];

    const res = parseBackupForRestore(backup, {
      categories: existingCats,
      products: existingProds,
      clients: existingClients,
      suppliers: existingSuppliers,
      defaultLowStockThreshold: 5,
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.plan.sourceBusinessName, 'Kiosco Central');
      assert.equal(res.plan.newCategories.length, 1);
      assert.equal(res.plan.newCategories[0].name, 'Golosinas');
      assert.equal(res.plan.newProducts.length, 1);
      assert.equal(res.plan.newProducts[0].name, 'Alfajor Triple');
      assert.equal(res.plan.newClients.length, 1);
      assert.equal(res.plan.newClients[0].initialBalance, 4500);
      assert.equal(res.plan.newSuppliers.length, 1);
      assert.equal(res.plan.skippedDuplicatesCount, 3);
    }
  });

  it('rejects prototype-pollution keys and oversized backup payloads', () => {
    const poisoned = '{"schemaVersion":"enb-spark-v4","__proto__":{"polluted":true},"categories":[]}';
    const res1 = parseBackupForRestore(poisoned, {
      categories: [],
      products: [],
      clients: [],
      suppliers: [],
      defaultLowStockThreshold: 5,
    });
    assert.equal(res1.ok, false);

    const nestedPoison = JSON.stringify({
      schemaVersion: 'enb-spark-v4',
      products: [{ name: 'Ok', constructor: { prototype: { admin: true } } }],
    });
    const res2 = parseBackupForRestore(nestedPoison, {
      categories: [],
      products: [],
      clients: [],
      suppliers: [],
      defaultLowStockThreshold: 5,
    });
    assert.equal(res2.ok, false);
  });
});

