import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPriceRounding,
  calculateMarginStats,
  computeDashboardMetrics,
  getStockStatus,
  SCHEMA_LIMITS,
  simulateBulkPriceUpdate,
  validateBusinessInput,
  validateCategoryInput,
  validateProductInput,
  validateStockAdjustment,
} from './validation.ts';
import type { Product } from './types.ts';

const sampleProducts: Product[] = [
  {
    id: 'p1',
    name: 'Yerba Mate 1kg',
    unit: 'u',
    costPrice: 3000,
    salePrice: 4500,
    stock: 2,
    minStock: 5,
    active: true,
    createdBy: 'u1',
    categoryId: 'c1',
    categoryName: 'Almacén',
  },
  {
    id: 'p2',
    name: 'Aceite Girasol 1.5L',
    unit: 'u',
    costPrice: 2800,
    salePrice: 2600,
    stock: 0,
    minStock: 3,
    active: true,
    createdBy: 'u1',
    categoryId: 'c1',
    categoryName: 'Almacén',
  },
  {
    id: 'p3',
    name: 'Galletitas Dulces',
    unit: 'u',
    costPrice: 1000,
    salePrice: 1600,
    stock: 20,
    minStock: 4,
    active: true,
    createdBy: 'u1',
    categoryId: 'c2',
    categoryName: 'Kiosco',
  },
  {
    id: 'p4',
    name: 'Producto Archivado',
    unit: 'u',
    costPrice: 500,
    salePrice: 900,
    stock: 10,
    minStock: 2,
    active: false,
    createdBy: 'u1',
  },
];

describe('validateBusinessInput', () => {
  it('accepts valid Argentine business payload and trims/bounds fields', () => {
    const res = validateBusinessInput({
      name: '  Autoservicio San Martín  ',
      branchName: 'Sucursal Centro',
      currency: 'ARS',
      lowStockThreshold: '5',
      pricesIncludeTax: true,
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.value.name, 'Autoservicio San Martín');
      assert.equal(res.value.currency, 'ARS');
      assert.equal(res.value.lowStockThreshold, 5);
    }
  });

  it('rejects empty name or unsupported currency', () => {
    assert.equal(
      validateBusinessInput({ name: '   ', currency: 'ARS', lowStockThreshold: 5 }).ok,
      false
    );
    assert.equal(
      validateBusinessInput({ name: 'Local', currency: 'XYZ', lowStockThreshold: 5 }).ok,
      false
    );
  });
});

describe('validateProductInput', () => {
  it('truncates text to blueprint maxLength and parses comma decimals', () => {
    const longName = 'A'.repeat(160);
    const res = validateProductInput({
      name: longName,
      unit: 'kg',
      costPrice: '1250,5',
      salePrice: '1999.99',
      stock: '12',
      minStock: '3',
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.value.name.length, SCHEMA_LIMITS.PRODUCT_NAME_MAX);
      assert.equal(res.value.costPrice, 1250.5);
      assert.equal(res.value.salePrice, 1999.99);
    }
  });

  it('rejects negative prices, invalid unit, or malicious categoryId', () => {
    assert.equal(
      validateProductInput({
        name: 'Café',
        unit: 'u',
        costPrice: -10,
        salePrice: 100,
        stock: 1,
        minStock: 0,
      }).ok,
      false
    );
    assert.equal(
      validateProductInput({
        name: 'Café',
        unit: 'tonelada',
        costPrice: 10,
        salePrice: 100,
        stock: 1,
        minStock: 0,
      }).ok,
      false
    );
    assert.equal(
      validateProductInput({
        name: 'Café',
        unit: 'u',
        categoryId: '../hack',
        costPrice: 10,
        salePrice: 100,
        stock: 1,
        minStock: 0,
      }).ok,
      false
    );
  });
});

describe('validateCategoryInput', () => {
  it('enforces required name and optional description', () => {
    assert.equal(validateCategoryInput({ name: '' }).ok, false);
    const ok = validateCategoryInput({ name: 'Bebidas', description: 'Frías y con gas' });
    assert.equal(ok.ok, true);
  });
});

describe('validateStockAdjustment', () => {
  it('computes entry, exit, and manual adjustment accurately and blocks negative stock', () => {
    const entry = validateStockAdjustment({
      currentStock: 10,
      type: 'entry',
      inputQuantity: 5,
      reason: 'Reposición',
    });
    assert.equal(entry.ok, true);
    if (entry.ok) {
      assert.equal(entry.value.resultingStock, 15);
      assert.equal(entry.value.quantity, 5);
    }

    const tooMuchExit = validateStockAdjustment({
      currentStock: 4,
      type: 'exit',
      inputQuantity: 6,
    });
    assert.equal(tooMuchExit.ok, false);

    const adj = validateStockAdjustment({
      currentStock: 10,
      type: 'adjustment',
      inputQuantity: 7,
    });
    assert.equal(adj.ok, true);
    if (adj.ok) {
      assert.equal(adj.value.resultingStock, 7);
      assert.equal(adj.value.quantity, 3);
    }
  });
});

describe('Margin, Bulk Price Simulation, and Dashboard Metrics', () => {
  it('calculates unit profit, markup, and gross margin without division by zero', () => {
    const stats = calculateMarginStats(1000, 1500);
    assert.equal(stats.unitProfit, 500);
    assert.equal(stats.markupPct, 50);
    assert.equal(stats.grossMarginPct, 33.33);
    assert.equal(stats.isBelowCost, false);

    const zero = calculateMarginStats(0, 0);
    assert.equal(zero.markupPct, null);
    assert.equal(zero.grossMarginPct, null);
  });

  it('rounds prices correctly for Argentine retail modes', () => {
    assert.equal(applyPriceRounding(1432.6, 'integer'), 1433);
    assert.equal(applyPriceRounding(1432.6, 'nearest10'), 1430);
    assert.equal(applyPriceRounding(1432.6, 'nearest50'), 1450);
    assert.equal(applyPriceRounding(1432.6, 'nearest100'), 1400);
  });

  it('simulates bulk price increase filtered by category and detects below-cost warnings', () => {
    const sim = simulateBulkPriceUpdate(sampleProducts, 10, 'nearest50', 'c1');
    assert.equal(sim.length, 2);
    assert.equal(sim[0].productId, 'p1');
    assert.equal(sim[0].newSalePrice, 4950);
    assert.equal(sim[1].productId, 'p2');
    assert.equal(sim[1].newSalePrice, 2850);
    assert.equal(sim[1].warning, 'low_margin');
  });

  it('computes real dashboard KPIs excluding archived products', () => {
    const metrics = computeDashboardMetrics(sampleProducts, 5);
    assert.equal(metrics.totalProducts, 4);
    assert.equal(metrics.activeProducts, 3);
    assert.equal(metrics.totalUnits, 22);
    assert.equal(metrics.inventoryCostValue, 26000);
    assert.equal(metrics.inventorySaleValue, 41000);
    assert.equal(metrics.potentialGrossProfit, 15000);
    assert.equal(metrics.outOfStockCount, 1);
    assert.equal(metrics.lowStockCount, 1);
    assert.equal(metrics.negativeMarginCount, 1);
    assert.equal(metrics.lowStockProducts.length, 2);
    assert.equal(metrics.lowStockProducts[0].id, 'p2');
    assert.equal(getStockStatus(0, 5), 'out');
    assert.equal(getStockStatus(5, 5), 'low');
    assert.equal(getStockStatus(6, 5), 'ok');
  });
});
