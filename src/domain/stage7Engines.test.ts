import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  BusinessSubscription,
  CashSession,
  Client,
  CommunicationRecord,
  Expense,
  Order,
  PriceHistoryEntry,
  Product,
  Purchase,
  Sale,
  SaleItem,
  ShoppingListItem,
  Supplier,
  SupplierSchedule,
} from './types';
import {
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_STATUS_META,
  PAYMENT_GATEWAY_DIAGNOSTIC,
  buildSafeSubscriptionChangePayload,
  evaluateSubscriptionUsage,
  normalizeSubscriptionPlanId,
  normalizeSubscriptionStatus,
} from './stage7Plans';
import {
  CLIENT_COMMUNICATION_TEMPLATES,
  SUPPLIER_COMMUNICATION_TEMPLATES,
  buildCommunicationDedupSignature,
  buildCommunicationWhatsAppUrl,
  detectDuplicateCommunication,
  filterCommunications,
  renderCommunicationTemplate,
  validateCommunicationInput,
} from './stage7Communications';
import {
  answerBusinessCopilotQuestion,
  detectCopilotIntent,
} from './stage6Copilot';

const NOW = new Date('2026-12-07T14:00:00');

describe('Stage 7 Domain Engines — 5-Tier Subscriptions, Communications/WhatsApp & Copiloto Luxy', () => {
  it('defines the 5 official plans with exact pricing, recommended highlight, and 7 statuses', () => {
    assert.equal(SUBSCRIPTION_PLANS.length, 5);
    assert.deepEqual(
      SUBSCRIPTION_PLANS.map((p) => [p.id, p.name, p.monthlyPriceArs]),
      [
        ['free', 'Gratis', 0],
        ['premium', 'Premium', 12900],
        ['professional', 'Profesional', 29900],
        ['business', 'Business', 54900],
        ['corporate', 'Corporativo', 84900],
      ]
    );
    assert.equal(
      SUBSCRIPTION_PLANS.find((p) => p.id === 'professional')?.recommended,
      true
    );
    assert.equal(Object.keys(SUBSCRIPTION_STATUS_META).length, 7);

    // Legacy normalization
    assert.equal(normalizeSubscriptionPlanId('spark_free'), 'free');
    assert.equal(normalizeSubscriptionPlanId('comercio_pro'), 'professional');
    assert.equal(normalizeSubscriptionPlanId('multi_sucursal'), 'business');
    assert.equal(normalizeSubscriptionStatus('pending_manual', 'spark_free'), 'pending_payment');
    assert.equal(normalizeSubscriptionStatus('active', 'free'), 'free');
    assert.equal(normalizeSubscriptionStatus('active', 'premium'), 'active');
  });

  it('prevents client-side paid plan self-activation and keeps real gateway diagnostic', () => {
    assert.equal(PAYMENT_GATEWAY_DIAGNOSTIC.onlineAutoActivationAvailable, false);
    assert.ok(PAYMENT_GATEWAY_DIAGNOSTIC.previousFailureCause.includes('pending_manual'));

    const existingSub: BusinessSubscription = {
      id: 'current',
      planId: 'free',
      status: 'free',
      billingCycle: 'free',
      startedAt: '2026-11-01',
      updatedBy: 'u1',
    };

    const paidAttempt = buildSafeSubscriptionChangePayload({
      existingSub,
      requestedPlanId: 'professional',
      billingCycle: 'monthly',
      paymentProvider: 'mercadopago',
      todayIso: '2026-12-07',
    });

    // Security guarantee: current active plan stays 'free' and status becomes 'pending_payment', NEVER 'active'
    assert.equal(paidAttempt.planId, 'free');
    assert.equal(paidAttempt.status, 'pending_payment');
    assert.equal(paidAttempt.requestedPlanId, 'professional');
    assert.equal(paidAttempt.paymentProvider, 'mercadopago');
    assert.match(paidAttempt.gatewayDiagnostic, /Mercado Pago/i);

    const evalUsage = evaluateSubscriptionUsage({
      subscription: {
        ...existingSub,
        planId: 'premium',
        status: 'trial',
        trialEndsAt: '2026-12-10',
      },
      productCount: 700,
      memberCount: 4,
      todayIso: '2026-12-07',
    });
    assert.equal(evalUsage.normalizedStatus, 'trial');
    assert.equal(evalUsage.expiringSoon, true);
    assert.equal(evalUsage.nearProductLimit, true);
    assert.equal(evalUsage.nearMemberLimit, true);
  });

  it('renders all 9 client templates and 6 supplier templates with valid WhatsApp URLs', () => {
    assert.equal(CLIENT_COMMUNICATION_TEMPLATES.length, 9);
    assert.equal(SUPPLIER_COMMUNICATION_TEMPLATES.length, 6);

    const client: Client = {
      id: 'c1',
      name: 'Laura Gómez',
      phone: '011 15 5544-3322',
      email: 'laura@ejemplo.com',
      balance: 24500,
      discountPct: 15,
      active: true,
      createdBy: 'u1',
    };
    const supplier: Supplier = {
      id: 'sup1',
      name: 'Distribuidora Sur',
      phone: '+54 9 11 4433-2211',
      deliveryDays: 'Lunes y Jueves',
      active: true,
      createdBy: 'u1',
    };
    const order: Order = {
      id: 'o1',
      clientName: 'Laura Gómez',
      deliveryAddress: 'Av. San Martín 450',
      deliveryDate: '2026-12-08',
      status: 'ready',
      total: 12000,
      createdBy: 'u1',
    };

    for (const tpl of CLIENT_COMMUNICATION_TEMPLATES) {
      const res = renderCommunicationTemplate(tpl.key, {
        businessName: 'Almacén Central',
        currency: 'ARS',
        client,
        order,
      });
      assert.ok(res.subject.length >= 3);
      assert.ok(res.message.length >= 10);
    }

    for (const tpl of SUPPLIER_COMMUNICATION_TEMPLATES) {
      const res = renderCommunicationTemplate(tpl.key, {
        businessName: 'Almacén Central',
        currency: 'ARS',
        supplier,
        customProductList: '• Yerba 1kg x 20 u.',
        expectedDate: '2026-12-09',
      });
      assert.ok(res.subject.length >= 3);
      assert.ok(res.message.includes('Distribuidora Sur'));
    }

    const wa = buildCommunicationWhatsAppUrl('Hola Laura', client.phone);
    assert.equal(wa.hasDirectPhone, true);
    assert.match(wa.url, /^https:\/\/wa\.me\/549111555443322\?text=/);
  });

  it('validates communication inputs, detects recent duplicate reminders, and filters history', () => {
    const valid = validateCommunicationInput({
      recipientType: 'client',
      recipientId: 'c1',
      recipientName: 'Laura Gómez',
      recipientPhone: '11 5544-3322',
      category: 'debt',
      templateKey: 'debt_reminder',
      channel: 'whatsapp',
      subject: 'Recordatorio de saldo',
      message: 'Hola Laura, recordá tu saldo de $24.500.',
    });
    assert.equal(valid.ok, true);
    if (!valid.ok) return;

    const sig = buildCommunicationDedupSignature({
      recipientType: 'client',
      recipientId: 'c1',
      recipientName: 'Laura Gómez',
      category: 'debt',
      templateKey: 'debt_reminder',
    });

    const history: CommunicationRecord[] = [
      {
        id: 'cm1',
        recipientType: 'client',
        recipientId: 'c1',
        recipientName: 'Laura Gómez',
        category: 'debt',
        templateKey: 'debt_reminder',
        channel: 'whatsapp',
        subject: 'Recordatorio de saldo',
        message: 'Saldo pendiente',
        status: 'prepared',
        dedupSignature: sig,
        createdBy: 'u1',
        createdAt: new Date(NOW.getTime() - 2 * 60 * 60 * 1000), // 2h ago
        updatedAt: new Date(NOW.getTime() - 2 * 60 * 60 * 1000),
      },
      {
        id: 'cm2',
        recipientType: 'supplier',
        recipientId: 'sup1',
        recipientName: 'Distribuidora Sur',
        category: 'supplier_order',
        channel: 'whatsapp',
        subject: 'Pedido semanal',
        message: 'Necesitamos yerba',
        status: 'sent',
        createdBy: 'u1',
        confirmedSentBy: 'u1',
        confirmedSentAt: new Date(NOW.getTime() - 5 * 60 * 60 * 1000),
        createdAt: new Date(NOW.getTime() - 5 * 60 * 60 * 1000),
        updatedAt: new Date(NOW.getTime() - 5 * 60 * 60 * 1000),
      },
    ];

    const dup = detectDuplicateCommunication(history, valid.value.dedupSignature, NOW, 24);
    assert.ok(dup);
    assert.equal(dup.record.id, 'cm1');
    assert.equal(dup.hoursAgo, 2);

    assert.equal(filterCommunications(history, 'debts').length, 1);
    assert.equal(filterCommunications(history, 'suppliers').length, 1);
    assert.equal(filterCommunications(history, 'all', 'sent').length, 1);
    assert.equal(filterCommunications(history, 'all', 'all', 'laura').length, 1);
  });

  it('answers all new Stage 7 Copiloto Luxy intents strictly from business data & suggests drafts cleanly', () => {
    const products: Product[] = [
      {
        id: 'p1',
        name: 'Café Molido 500g',
        unit: 'u',
        costPrice: 3000,
        salePrice: 5000,
        stock: 2,
        minStock: 8,
        active: true,
        createdBy: 'u1',
      },
      {
        id: 'p2',
        name: 'Té Verde x20',
        unit: 'u',
        costPrice: 1200,
        salePrice: 2000,
        stock: 30,
        minStock: 5,
        active: true,
        createdBy: 'u1',
      },
    ];

    const clients: Client[] = [
      {
        id: 'c1',
        name: 'Marcos Silva',
        phone: '1166778899',
        balance: 15000,
        loyaltyPoints: 250,
        discountPct: 10,
        active: true,
        createdBy: 'u1',
      },
    ];

    const suppliers: Supplier[] = [
      {
        id: 'sup1',
        name: 'Mayorista Centro',
        phone: '1155001122',
        active: true,
        createdBy: 'u1',
      },
    ];

    const sales: Sale[] = [
      {
        id: 's1',
        saleNumber: 'V-001',
        clientId: 'c1',
        clientName: 'Marcos Silva',
        paymentMethod: 'cash',
        subtotal: 10000,
        discount: 0,
        total: 10000,
        status: 'completed',
        createdBy: 'u1',
        createdAt: new Date('2026-12-07T10:00:00'),
      },
      {
        id: 's2',
        saleNumber: 'V-002',
        clientId: 'c1',
        clientName: 'Marcos Silva',
        paymentMethod: 'transfer',
        subtotal: 15000,
        discount: 0,
        total: 15000,
        status: 'completed',
        createdBy: 'u1',
        createdAt: new Date('2026-11-05T16:00:00'), // 32 days ago -> inactive VIP
      },
    ];

    const salesWithItems: Array<{ sale: Sale; items: SaleItem[] }> = [
      {
        sale: sales[0],
        items: [
          {
            productId: 'p1',
            productName: 'Café Molido 500g',
            quantity: 2,
            unitPrice: 5000,
            unitCost: 3000,
            lineTotal: 10000,
          },
        ],
      },
    ];

    const expenses: Expense[] = [
      {
        id: 'e1',
        description: 'Luz',
        category: 'Servicios',
        amount: 2500,
        expenseDate: '2026-12-06',
        status: 'paid',
        createdBy: 'u1',
      },
      {
        id: 'e2',
        description: 'Alquiler',
        category: 'Alquiler',
        amount: 80000,
        expenseDate: '2026-12-05',
        dueDate: '2026-12-06',
        status: 'pending',
        createdBy: 'u1',
      },
    ];

    const purchases: Purchase[] = [
      {
        id: 'pur1',
        supplierName: 'Mayorista Centro',
        total: 32000,
        status: 'received',
        paymentStatus: 'pending',
        paidAmount: 0,
        dueDate: '2026-12-09',
        createdBy: 'u1',
      },
    ];

    const cashSessions: CashSession[] = [];
    const priceHistory: PriceHistoryEntry[] = [
      {
        id: 'ph1',
        productId: 'p1',
        productName: 'Café Molido 500g',
        previousCost: 2400,
        newCost: 3000,
        previousPrice: 4200,
        newPrice: 5000,
        source: 'purchase',
        createdBy: 'u1',
      },
    ];
    const shoppingList: ShoppingListItem[] = [
      {
        id: 'sl1',
        name: 'Café Molido 500g',
        productId: 'p1',
        category: 'Almacén',
        acquisitionType: 'resale',
        quantity: 12,
        unit: 'u',
        supplierName: 'Mayorista Centro',
        estimatedCost: 36000,
        status: 'pending',
        createdBy: 'u1',
      },
    ];
    const supplierSchedules: SupplierSchedule[] = [];

    const ctx = {
      business: { id: 'b1', name: 'Tienda Luxy', currency: 'ARS' as const, lowStockThreshold: 5 },
      products,
      sales,
      salesWithItems,
      expenses,
      purchases,
      clients,
      orders: [],
      cashSessions,
      suppliers,
      priceHistory,
      shoppingList,
      supplierSchedules,
      now: NOW,
    };

    const profitAns = answerBusinessCopilotQuestion('¿Cuál fue mi ganancia real los últimos 7 días?', ctx);
    assert.equal(profitAns.intent, 'profit_7d');
    // 10000 - 6000 = 4000 gross profit; 4000 - 2500 paid expense = 1500 net result
    assert.match(profitAns.headline, /1\.500/);

    const payAns = answerBusinessCopilotQuestion('¿Qué proveedores o gastos vencen pronto?', ctx);
    assert.equal(payAns.intent, 'payables_upcoming');
    assert.match(payAns.headline, /112\.000/);

    const dayAns = answerBusinessCopilotQuestion('¿Qué día de la semana vendo más?', ctx);
    assert.equal(dayAns.intent, 'best_sales_day');
    assert.match(dayAns.headline, /Lunes/);

    const splitAns = answerBusinessCopilotQuestion('¿Cómo se dividen mis cobros entre efectivo y digital?', ctx);
    assert.equal(splitAns.intent, 'payment_split');
    assert.match(splitAns.headline, /Efectivo 40%/);

    const incAns = answerBusinessCopilotQuestion('¿Qué costos o precios aumentaron recientemente?', ctx);
    assert.equal(incAns.intent, 'cost_price_increases');
    assert.match(incAns.facts[0], /Café Molido 500g/);

    const planAns = answerBusinessCopilotQuestion('¿Qué tengo en mi lista de compras planificadas?', ctx);
    assert.equal(planAns.intent, 'purchases_plan');
    assert.match(planAns.headline, /36\.000/);

    const restockAns = answerBusinessCopilotQuestion('¿Qué necesito reponer urgente?', ctx);
    assert.equal(restockAns.intent, 'restock_needed');
    assert.ok(restockAns.suggestedCommunicationDraft);
    assert.equal(restockAns.suggestedCommunicationDraft?.recipientType, 'supplier');

    const momAns = answerBusinessCopilotQuestion('¿Cómo viene este mes respecto al anterior?', ctx);
    assert.equal(momAns.intent, 'month_comparison');

    // Empty inactive check intent routing
    assert.equal(detectCopilotIntent('¿Qué clientes frecuentes dejaron de comprar?'), 'inactive_clients');
  });
});
