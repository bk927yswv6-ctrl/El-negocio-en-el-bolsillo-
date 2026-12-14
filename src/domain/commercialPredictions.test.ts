import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeDemandPredictions } from './commercialPredictions';
import {
  computeMarketPriceComparison,
  validateCompetitorPriceInput,
  validateMarketCompetitorInput,
} from './marketPriceComparator';
import type { CompetitorPriceEntry, MarketCompetitor, Product, Sale, SaleItem } from './types';

const NOW = new Date(2026, 11, 8, 12, 0, 0);

function makeProducts(): Product[] {
  return [
    {
      id: 'p1',
      name: 'Café Molido 500g',
      unit: 'u',
      costPrice: 3000,
      salePrice: 5000,
      stock: 10,
      minStock: 8,
      active: true,
      createdBy: 'u1',
    },
    {
      id: 'p2',
      name: 'Aceite Girasol 1.5L',
      unit: 'u',
      costPrice: 2800,
      salePrice: 3100, // Low margin: 9.7%
      stock: 40,
      minStock: 6,
      active: true,
      createdBy: 'u1',
    },
  ];
}

describe('Phase 5 — Demand Prediction & Confirmable Smart Actions Engine', () => {
  it('flags insufficient history honestly when fewer than 5 sales or 7 days exist', () => {
    const res = computeDemandPredictions({
      products: makeProducts(),
      sales: [
        {
          id: 's1',
          saleNumber: 'V-1',
          paymentMethod: 'cash',
          subtotal: 5000,
          discount: 0,
          total: 5000,
          status: 'completed',
          createdBy: 'u1',
          createdAt: new Date(NOW.getTime() - 86400000),
        },
      ],
      now: NOW,
    });

    assert.equal(res.overallConfidence, 'insufficient');
    assert.ok(res.dataSufficiencyMessage.includes('Historial insuficiente'));
  });

  it('computes weighted velocity, stockout days & confirmable drafts from item-level history', () => {
    const products = makeProducts();
    const salesWithItems: Array<{ sale: Sale; items: SaleItem[] }> = [];
    for (let i = 0; i < 10; i++) {
      const dt = new Date(NOW.getTime() - i * 86400000);
      const sale: Sale = {
        id: `s-${i}`,
        saleNumber: `V-${i}`,
        paymentMethod: 'cash',
        subtotal: 15000,
        discount: 0,
        total: 15000,
        status: 'completed',
        createdBy: 'u1',
        createdAt: dt,
      };
      salesWithItems.push({
        sale,
        items: [
          {
            productId: 'p1',
            productName: 'Café Molido 500g',
            quantity: 3,
            unitPrice: 5000,
            unitCost: 3000,
            lineTotal: 15000,
          },
        ],
      });
    }

    const res = computeDemandPredictions({
      businessName: 'Tienda Norte',
      currency: 'ARS',
      products,
      sales: salesWithItems.map((x) => x.sale),
      salesWithItems,
      schedules: [
        {
          id: 'sch-1',
          supplierId: 'sup-1',
          supplierName: 'Distribuidora',
          items: [{ name: 'Café Molido 500g', productId: 'p1', quantity: 5, unit: 'u' }],
          orderDate: '2026-12-07',
          expectedDeliveryDate: '2026-12-10',
          status: 'in_transit',
          createdBy: 'u1',
        },
      ],
      now: NOW,
    });

    assert.equal(res.overallConfidence, 'sufficient');
    assert.equal(res.hasItemLevelHistory, true);
    const cafe = res.productPredictions.find((p) => p.productId === 'p1');
    assert.ok(cafe);
    assert.equal(cafe.observedUnitsRecent14d, 30);
    assert.equal(cafe.inTransitQty, 5);
    assert.ok(cafe.dailyDemandEstimate && cafe.dailyDemandEstimate > 2);
    assert.ok(cafe.projectedDaysOfStock !== null && cafe.projectedDaysOfStock < 8);

    // Must generate confirmable actions (never auto-executed)
    assert.ok(res.smartActions.some((a) => a.kind === 'create_shopping_item'));
    assert.ok(res.smartActions.some((a) => a.kind === 'margin_price_review'));
    assert.ok(res.smartActions.some((a) => a.kind === 'promo_communication_draft'));
  });
});

describe('Phase 5 — Market Price Comparator & Margin Impact Simulation', () => {
  it('validates competitor inputs and enforces https:// URLs without fake scraping', () => {
    const badComp = validateMarketCompetitorInput({ name: '   ' });
    assert.equal(badComp.ok, false);

    const badUrl = validateMarketCompetitorInput({
      name: 'Competidor A',
      websiteUrl: 'http://insecure.example.com',
    });
    assert.equal(badUrl.ok, false);

    const validUrlPrice = validateCompetitorPriceInput({
      competitorId: 'comp-1',
      competitorName: 'Competidor A',
      productId: 'p1',
      productName: 'Café Molido 500g',
      competitorPrice: 4600,
      ownPriceSnapshot: 5000,
      observedDate: '2026-12-08',
      sourceType: 'verified_url',
      sourceUrl: 'https://competidor.example.com/cafe',
    });
    assert.equal(validUrlPrice.ok, true);
  });

  it('computes market gap %, position classification, margin impact, and chronological evolution', () => {
    const competitors: MarketCompetitor[] = [
      { id: 'c1', name: 'Super Uno', active: true, createdBy: 'u1' },
      { id: 'c2', name: 'Super Dos', active: true, createdBy: 'u1' },
    ];
    const entries: CompetitorPriceEntry[] = [
      {
        id: 'e1',
        competitorId: 'c1',
        competitorName: 'Super Uno',
        productId: 'p1',
        productName: 'Café Molido 500g',
        competitorPrice: 4200,
        ownPriceSnapshot: 5000,
        observedDate: '2026-12-01',
        sourceType: 'manual',
        createdBy: 'u1',
      },
      {
        id: 'e2',
        competitorId: 'c1',
        competitorName: 'Super Uno',
        productId: 'p1',
        productName: 'Café Molido 500g',
        competitorPrice: 3100, // very low competitor price: margin if matched would be < 15%
        ownPriceSnapshot: 5000,
        observedDate: '2026-12-08',
        sourceType: 'manual',
        createdBy: 'u1',
      },
      {
        id: 'e3',
        competitorId: 'c2',
        competitorName: 'Super Dos',
        productId: 'p1',
        productName: 'Café Molido 500g',
        competitorPrice: 4500,
        ownPriceSnapshot: 5000,
        observedDate: '2026-12-08',
        sourceType: 'receipt_quote',
        createdBy: 'u1',
      },
    ];

    const summary = computeMarketPriceComparison({
      products: makeProducts(),
      competitors,
      priceEntries: entries,
    });

    assert.equal(summary.totalCompetitorsActive, 2);
    assert.equal(summary.comparedProductsCount, 1);
    assert.equal(summary.aboveMarketCount, 1);

    const row = summary.rows[0];
    assert.equal(row.marketMinPrice, 3100); // latest from c1 (3100) vs c2 (4500)
    assert.equal(row.marketAvgPrice, 3800);
    assert.equal(row.position, 'above_market');
    assert.equal(row.matchingMinBreaksMargin, true); // (3100-3000)/3100 = 3.2% < 15%
    assert.equal(row.evolutionHistory.length, 3);
    assert.equal(row.evolutionHistory[0].observedDate, '2026-12-01');
  });
});
