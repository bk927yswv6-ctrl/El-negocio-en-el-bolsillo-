import type {
  AlertCategory,
  AlertSeverity,
  AlertStatus,
  AttendanceRecord,
  BusinessAlertRecord,
  BusinessSubscription,
  CashSession,
  Client,
  Expense,
  Order,
  Product,
  Purchase,
  Sale,
  StaffRequest,
  StaffTask,
  TaxObligationRecord,
} from './types';
import { resolveEffectiveTaskStatus } from './stage9Staff';
import { getStockStatus, formatMoney, calculateMarginStats, roundMoney } from './validation';
import { getTodayIsoDate } from './stage2Validation';
import { buildRestockSuggestions } from './stage5Tools';
import { computeFinancialPeriodComparison, evaluateSubscriptionUsage } from './stage6Analytics';
import type { SupportedCurrency } from './types';

export interface GeneratedAlertCandidate {
  dedupKey: string;
  category: AlertCategory;
  severity: AlertSeverity;
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
}

export interface MergedBusinessAlert extends GeneratedAlertCandidate {
  persistedId?: string;
  status: AlertStatus;
  updatedAt?: Date | null;
}

export const ALERT_CATEGORY_LABELS: Record<AlertCategory, string> = {
  stock: 'Stock crítico',
  restock: 'Reposición sugerida',
  expiration: 'Vencimientos',
  receivable: 'Cobros pendientes',
  payable: 'Cuentas por pagar',
  order: 'Pedidos pendientes',
  cash_diff: 'Diferencia de caja',
  margin: 'Márgenes y precios',
  sales_shift: 'Variación de ventas',
  subscription: 'Plan y límites',
  staff: 'Personal y equipo',
};

function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T00:00:00`);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function generateSmartAlertCandidates(params: {
  products: Product[];
  clients: Client[];
  expenses: Expense[];
  purchases: Purchase[];
  orders: Order[];
  cashSessions: CashSession[];
  sales: Sale[];
  subscription: BusinessSubscription | null;
  memberCount: number;
  lowStockThreshold: number;
  currency: SupportedCurrency;
  staffRequests?: StaffRequest[];
  staffTasks?: StaffTask[];
  attendanceRecords?: AttendanceRecord[];
  taxObligations?: TaxObligationRecord[];
  now?: Date;
}): GeneratedAlertCandidate[] {
  const now = params.now ?? new Date();
  const todayIso = getTodayIsoDate(now);
  const soonIso = addDaysIso(todayIso, 14);
  const soon7Iso = addDaysIso(todayIso, 7);
  const alerts: GeneratedAlertCandidate[] = [];

  // 1. Stock agotado o bajo
  const outProducts = params.products.filter((p) => p.active && p.stock <= 0);
  const lowOnlyProducts = params.products.filter(
    (p) => p.active && getStockStatus(p.stock, p.minStock, params.lowStockThreshold) === 'low'
  );
  for (const p of outProducts.slice(0, 6)) {
    alerts.push({
      dedupKey: `stock_out_${p.id}`,
      category: 'stock',
      severity: 'critical',
      title: `Sin stock: ${p.name}`,
      message: `El producto "${p.name}" llegó a 0 ${p.unit}. Conviene reponer o pausar su venta.`,
      entityType: 'product',
      entityId: p.id,
    });
  }
  for (const p of lowOnlyProducts.slice(0, 6)) {
    alerts.push({
      dedupKey: `stock_low_${p.id}`,
      category: 'stock',
      severity: 'warning',
      title: `Stock bajo: ${p.name}`,
      message: `Quedan ${p.stock} ${p.unit} (mínimo ${p.minStock > 0 ? p.minStock : params.lowStockThreshold}).`,
      entityType: 'product',
      entityId: p.id,
    });
  }

  // 2. Sugerencias automáticas de reposición
  const restock = buildRestockSuggestions(params.products, params.lowStockThreshold);
  if (restock.length > 0) {
    const estCost = restock.reduce((acc, r) => acc + r.estimatedCost, 0);
    alerts.push({
      dedupKey: `restock_summary_${todayIso}`,
      category: 'restock',
      severity: restock.length >= 5 ? 'warning' : 'info',
      title: `${restock.length} productos sugeridos para reponer`,
      message: `Reposición recomendada estimada en ${formatMoney(estCost, params.currency)}. Generá la compra desde Caja y Finanzas.`,
      entityType: 'purchase',
    });
  }

  // 3. Productos próximos a vencer o vencidos
  for (const p of params.products) {
    if (!p.active || !p.expirationDate || p.stock <= 0) continue;
    if (p.expirationDate < todayIso) {
      alerts.push({
        dedupKey: `exp_past_${p.id}_${p.expirationDate}`,
        category: 'expiration',
        severity: 'critical',
        title: `Producto vencido: ${p.name}`,
        message: `Venció el ${p.expirationDate} y aún registra ${p.stock} ${p.unit} en stock.`,
        entityType: 'product',
        entityId: p.id,
      });
    } else if (p.expirationDate <= soonIso) {
      alerts.push({
        dedupKey: `exp_soon_${p.id}_${p.expirationDate}`,
        category: 'expiration',
        severity: 'warning',
        title: `Próximo a vencer: ${p.name}`,
        message: `Vence el ${p.expirationDate} (quedan ${p.stock} ${p.unit}). Considerá promoción o rotación urgente.`,
        entityType: 'product',
        entityId: p.id,
      });
    }
  }

  // 4. Clientes con deuda en cuenta corriente
  const debtors = params.clients
    .filter((c) => c.balance > 0)
    .sort((a, b) => b.balance - a.balance);
  if (debtors.length > 0) {
    const totalDebt = roundMoney(debtors.reduce((acc, c) => acc + c.balance, 0));
    const top = debtors[0];
    alerts.push({
      dedupKey: `receivables_summary_${debtors.length}_${Math.round(totalDebt)}`,
      category: 'receivable',
      severity: totalDebt > 50000 ? 'warning' : 'info',
      title: `${debtors.length} cliente(s) con saldo pendiente`,
      message: `Total por cobrar: ${formatMoney(totalDebt, params.currency)}. Mayor saldo: ${top.name} (${formatMoney(top.balance, params.currency)}).`,
      entityType: 'client',
      entityId: top.id,
    });
  }

  // 5. Cuentas por pagar / gastos o compras con vencimiento próximo o vencido
  for (const exp of params.expenses) {
    if (exp.status !== 'pending') continue;
    if (exp.dueDate && exp.dueDate < todayIso) {
      alerts.push({
        dedupKey: `payable_exp_overdue_${exp.id}`,
        category: 'payable',
        severity: 'critical',
        title: `Gasto vencido: ${exp.description}`,
        message: `Venció el ${exp.dueDate} por ${formatMoney(exp.amount, params.currency)}.`,
        entityType: 'expense',
        entityId: exp.id,
      });
    } else if (!exp.dueDate || exp.dueDate <= soon7Iso) {
      alerts.push({
        dedupKey: `payable_exp_due_${exp.id}`,
        category: 'payable',
        severity: 'warning',
        title: `Gasto pendiente de pago: ${exp.description}`,
        message: `${formatMoney(exp.amount, params.currency)}${exp.dueDate ? ` · vence el ${exp.dueDate}` : ''}.`,
        entityType: 'expense',
        entityId: exp.id,
      });
    }
  }
  for (const pur of params.purchases) {
    if (pur.status === 'voided' || pur.paymentStatus !== 'pending') continue;
    const rem = roundMoney(Math.max(0, pur.total - (pur.paidAmount ?? 0)));
    if (rem <= 0) continue;
    if (pur.dueDate && pur.dueDate < todayIso) {
      alerts.push({
        dedupKey: `payable_pur_overdue_${pur.id}`,
        category: 'payable',
        severity: 'critical',
        title: `Compra vencida a proveedor`,
        message: `${pur.supplierName || 'Proveedor'}: pendiente ${formatMoney(rem, params.currency)} (venció ${pur.dueDate}).`,
        entityType: 'purchase',
        entityId: pur.id,
      });
    } else if (pur.dueDate && pur.dueDate <= soon7Iso) {
      alerts.push({
        dedupKey: `payable_pur_due_${pur.id}`,
        category: 'payable',
        severity: 'warning',
        title: `Compra próxima a vencer`,
        message: `${pur.supplierName || 'Proveedor'}: ${formatMoney(rem, params.currency)} vence el ${pur.dueDate}.`,
        entityType: 'purchase',
        entityId: pur.id,
      });
    }
  }

  // 6. Pedidos pendientes o vencidos
  const openOrders = params.orders.filter(
    (o) => o.status !== 'delivered' && o.status !== 'cancelled'
  );
  const overdueOrders = openOrders.filter((o) => o.deliveryDate && o.deliveryDate <= todayIso);
  if (overdueOrders.length > 0) {
    alerts.push({
      dedupKey: `orders_due_${todayIso}_${overdueOrders.length}`,
      category: 'order',
      severity: 'warning',
      title: `${overdueOrders.length} pedido(s) para entregar hoy o atrasados`,
      message: `Revisá los pedidos pendientes de entrega para confirmarlos o cobrarlos en POS.`,
      entityType: 'order',
      entityId: overdueOrders[0].id,
    });
  } else if (openOrders.length > 0) {
    alerts.push({
      dedupKey: `orders_open_${openOrders.length}`,
      category: 'order',
      severity: 'info',
      title: `${openOrders.length} pedido(s) en curso`,
      message: `Recordá marcar como entregado o cobrar desde POS una vez despachado.`,
      entityType: 'order',
    });
  }

  // 7. Cierres de caja con diferencia
  for (const sess of params.cashSessions.slice(0, 8)) {
    if (
      sess.status === 'closed' &&
      sess.physicalCountProvided !== false &&
      typeof sess.closingAmount === 'number' &&
      typeof sess.expectedAmount === 'number'
    ) {
      const diff = roundMoney(sess.closingAmount - sess.expectedAmount);
      if (Math.abs(diff) >= 1) {
        alerts.push({
          dedupKey: `cash_diff_${sess.id}`,
          category: 'cash_diff',
          severity: Math.abs(diff) >= 1000 ? 'critical' : 'warning',
          title: `Diferencia en cierre de caja (${diff > 0 ? 'sobrante' : 'faltante'})`,
          message: `Esperado ${formatMoney(sess.expectedAmount, params.currency)} vs. arqueo ${formatMoney(sess.closingAmount, params.currency)} (dif. ${formatMoney(diff, params.currency)}).`,
          entityType: 'cashSession',
          entityId: sess.id,
        });
      }
    }
  }

  // 8. Productos con margen bajo o negativo
  const negProducts = params.products.filter((p) => p.active && p.salePrice < p.costPrice);
  const lowMarginProducts = params.products.filter((p) => {
    if (!p.active || p.salePrice < p.costPrice || p.salePrice <= 0) return false;
    return calculateMarginStats(p.costPrice, p.salePrice).isLowMargin;
  });
  for (const p of negProducts.slice(0, 4)) {
    alerts.push({
      dedupKey: `margin_neg_${p.id}`,
      category: 'margin',
      severity: 'critical',
      title: `Venta por debajo del costo: ${p.name}`,
      message: `Costo ${formatMoney(p.costPrice, params.currency)} vs. precio ${formatMoney(p.salePrice, params.currency)}.`,
      entityType: 'product',
      entityId: p.id,
    });
  }
  if (lowMarginProducts.length > 0) {
    alerts.push({
      dedupKey: `margin_low_count_${lowMarginProducts.length}`,
      category: 'margin',
      severity: 'warning',
      title: `${lowMarginProducts.length} producto(s) con margen bruto menor al 15%`,
      message: `Revisá precios sugeridos desde el costo para proteger la rentabilidad.`,
      entityType: 'product',
    });
  }

  // 9. Variación brusca de ventas semanales
  const comp = computeFinancialPeriodComparison({
    sales: params.sales,
    expenses: params.expenses,
    windowDays: 7,
    now,
  });
  if (comp.previousSalesTotal > 0 && comp.salesDeltaPct !== null) {
    if (comp.salesDeltaPct <= -25) {
      alerts.push({
        dedupKey: `sales_drop_${todayIso}`,
        category: 'sales_shift',
        severity: 'warning',
        title: `Caída de ventas semanal (${comp.salesDeltaPct}%)`,
        message: `Últimos 7 días: ${formatMoney(comp.currentSalesTotal, params.currency)} vs. ${formatMoney(comp.previousSalesTotal, params.currency)} la semana previa.`,
      });
    } else if (comp.salesDeltaPct >= 30) {
      alerts.push({
        dedupKey: `sales_surge_${todayIso}`,
        category: 'sales_shift',
        severity: 'info',
        title: `Repunte de ventas (+${comp.salesDeltaPct}%)`,
        message: `Últimos 7 días: ${formatMoney(comp.currentSalesTotal, params.currency)}. Revisá stock de productos líderes.`,
      });
    }
  }

  // 10. Recordatorios de administración / suscripción / topes Spark
  const subEval = evaluateSubscriptionUsage({
    subscription: params.subscription,
    productCount: params.products.length,
    memberCount: params.memberCount,
    todayIso,
  });
  if (subEval.isExpired) {
    alerts.push({
      dedupKey: `sub_expired_${subEval.currentPlan.id}`,
      category: 'subscription',
      severity: 'warning',
      title: `Plan comercial vencido o pendiente de renovación`,
      message: `Revisá el estado del plan "${subEval.currentPlan.name}" en Suscripciones.`,
      entityType: 'subscription',
    });
  } else if (subEval.daysUntilExpiration !== null && subEval.daysUntilExpiration <= 7) {
    alerts.push({
      dedupKey: `sub_expiring_${subEval.daysUntilExpiration}`,
      category: 'subscription',
      severity: 'warning',
      title: `Tu plan vence en ${subEval.daysUntilExpiration} día(s)`,
      message: `Revisá tu suscripción actual para coordinar continuidad sin interrupciones.`,
      entityType: 'subscription',
    });
  }
  if (subEval.nearProductLimit || subEval.nearMemberLimit) {
    alerts.push({
      dedupKey: `sub_limit_${subEval.productUsagePct}_${subEval.memberUsagePct}`,
      category: 'subscription',
      severity: 'info',
      title: `Uso cercano al límite del ${subEval.currentPlan.name}`,
      message: `Catálogo: ${params.products.length}/${subEval.currentPlan.maxProducts} productos · Equipo: ${params.memberCount}/${subEval.currentPlan.maxMembers}.`,
      entityType: 'subscription',
    });
  }

  // 11. Personal: solicitudes pendientes, tareas vencidas, fichajes sin cerrar
  const pendingStaffReqs = (params.staffRequests ?? []).filter((r) => r.status === 'pending');
  if (pendingStaffReqs.length > 0) {
    alerts.push({
      dedupKey: `staff_reqs_pending_${pendingStaffReqs.length}`,
      category: 'staff',
      severity: 'warning',
      title: `${pendingStaffReqs.length} solicitud(es) de personal pendientes`,
      message: `Revisá licencias, francos o cambios de turno desde el módulo Personal.`,
      entityType: 'staffRequest',
      entityId: pendingStaffReqs[0].id,
    });
  }
  const overdueStaffTasks = (params.staffTasks ?? []).filter(
    (t) =>
      t.status !== 'completed' &&
      t.status !== 'cancelled' &&
      resolveEffectiveTaskStatus(t, todayIso) === 'overdue'
  );
  if (overdueStaffTasks.length > 0) {
    alerts.push({
      dedupKey: `staff_tasks_overdue_${todayIso}_${overdueStaffTasks.length}`,
      category: 'staff',
      severity: 'warning',
      title: `${overdueStaffTasks.length} tarea(s) de equipo vencidas`,
      message: `Revisá responsabilidades pendientes en Personal → Tareas.`,
      entityType: 'staffTask',
      entityId: overdueStaffTasks[0].id,
    });
  }
  const incompleteAttendance = (params.attendanceRecords ?? []).filter(
    (a) => a.status === 'open' && a.workDateIso < todayIso
  );
  if (incompleteAttendance.length > 0) {
    alerts.push({
      dedupKey: `staff_att_incomplete_${incompleteAttendance.length}`,
      category: 'staff',
      severity: 'info',
      title: `${incompleteAttendance.length} asistencia(s) sin marcar egreso`,
      message: `Hay jornadas de días anteriores que quedaron abiertas en Personal → Asistencia.`,
      entityType: 'attendance',
      entityId: incompleteAttendance[0].id,
    });
  }

  // 12. Vencimientos fiscales orientativos próximos (7 días) o vencidos
  const pendingTaxes = (params.taxObligations ?? []).filter((t) => t.status === 'pending');
  const overdueTaxes = pendingTaxes.filter((t) => t.dueDate < todayIso);
  const dueSoonTaxes = pendingTaxes.filter((t) => t.dueDate >= todayIso && t.dueDate <= soon7Iso);
  if (overdueTaxes.length > 0) {
    alerts.push({
      dedupKey: `tax_overdue_${overdueTaxes.length}_${overdueTaxes[0].id}`,
      category: 'payable',
      severity: 'critical',
      title: `${overdueTaxes.length} vencimiento(s) fiscal(es) pasado(s) de fecha`,
      message: `Revisá "${overdueTaxes[0].title}" (${overdueTaxes[0].dueDate}) en Inteligencia Financiera.`,
      entityType: 'tax_obligation',
      entityId: overdueTaxes[0].id,
    });
  } else if (dueSoonTaxes.length > 0) {
    alerts.push({
      dedupKey: `tax_soon_${dueSoonTaxes[0].dueDate}_${dueSoonTaxes.length}`,
      category: 'payable',
      severity: 'warning',
      title: `${dueSoonTaxes.length} vencimiento(s) impositivo(s) en los próximos 7 días`,
      message: `Próximo vencimiento: "${dueSoonTaxes[0].title}" el ${dueSoonTaxes[0].dueDate}.`,
      entityType: 'tax_obligation',
      entityId: dueSoonTaxes[0].id,
    });
  }

  const rank: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export function mergeAlertsWithPersistedState(
  candidates: GeneratedAlertCandidate[],
  persisted: BusinessAlertRecord[]
): MergedBusinessAlert[] {
  const byDedup = new Map<string, BusinessAlertRecord>();
  for (const p of persisted) {
    byDedup.set(p.dedupKey, p);
  }

  const seenKeys = new Set<string>();
  const merged: MergedBusinessAlert[] = [];

  for (const cand of candidates) {
    seenKeys.add(cand.dedupKey);
    const existing = byDedup.get(cand.dedupKey);
    merged.push({
      ...cand,
      persistedId: existing?.id,
      status: existing?.status ?? 'unread',
      updatedAt: existing?.updatedAt ?? null,
    });
  }

  // Include persisted historical alerts no longer triggered so history remains auditable
  for (const p of persisted) {
    if (seenKeys.has(p.dedupKey)) continue;
    merged.push({
      dedupKey: p.dedupKey,
      category: p.category,
      severity: p.severity,
      title: p.title,
      message: p.message,
      entityType: p.entityType,
      entityId: p.entityId,
      persistedId: p.id,
      status: p.status,
      updatedAt: p.updatedAt ?? null,
    });
  }

  const statusOrder: Record<AlertStatus, number> = { unread: 0, read: 1, dismissed: 2 };
  const sevOrder: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };
  return merged.sort((a, b) => {
    if (statusOrder[a.status] !== statusOrder[b.status]) {
      return statusOrder[a.status] - statusOrder[b.status];
    }
    return sevOrder[a.severity] - sevOrder[b.severity];
  });
}
