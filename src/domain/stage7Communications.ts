import type {
  Client,
  CommunicationCategory,
  CommunicationChannel,
  CommunicationRecipientType,
  CommunicationRecord,
  CommunicationStatus,
  Order,
  Product,
  SupportedCurrency,
  Supplier,
} from './types';
import { formatMoney, sanitizeText, SCHEMA_LIMITS } from './validation';
import { buildWhatsAppUrl, normalizeWhatsAppPhone } from './stage4Tools';

export type ClientTemplateKey =
  | 'debt_reminder'
  | 'order_confirmation'
  | 'order_ready'
  | 'delivery_info'
  | 'promotion'
  | 'discount'
  | 'purchase_thanks'
  | 'stock_availability'
  | 'general';

export type SupplierTemplateKey =
  | 'quote_request'
  | 'merchandise_order'
  | 'availability_inquiry'
  | 'purchase_confirmation'
  | 'delivery_reminder'
  | 'pending_order_followup';

export type StaffTemplateKey =
  | 'shift_assigned'
  | 'shift_change'
  | 'task_assigned'
  | 'request_update'
  | 'general_staff';

export type CommunicationTemplateKey =
  | ClientTemplateKey
  | SupplierTemplateKey
  | StaffTemplateKey;

export interface CommunicationTemplateSpec {
  key: CommunicationTemplateKey;
  recipientType: 'client' | 'supplier' | 'staff';
  category: CommunicationCategory;
  label: string;
  description: string;
  defaultSubject: string;
}

export const CLIENT_COMMUNICATION_TEMPLATES: readonly CommunicationTemplateSpec[] = [
  {
    key: 'debt_reminder',
    recipientType: 'client',
    category: 'debt',
    label: 'Recordatorio de deuda',
    description: 'Saldo pendiente en cuenta corriente del cliente.',
    defaultSubject: 'Recordatorio de saldo pendiente',
  },
  {
    key: 'order_confirmation',
    recipientType: 'client',
    category: 'order',
    label: 'Confirmación de pedido',
    description: 'Confirma recepción del pedido e importe total.',
    defaultSubject: 'Confirmación de tu pedido',
  },
  {
    key: 'order_ready',
    recipientType: 'client',
    category: 'order',
    label: 'Aviso de pedido listo',
    description: 'Avisa al cliente que ya puede retirar o recibir el pedido.',
    defaultSubject: 'Tu pedido ya está listo',
  },
  {
    key: 'delivery_info',
    recipientType: 'client',
    category: 'order',
    label: 'Información de entrega',
    description: 'Comparte fecha, dirección o franja estimada de entrega.',
    defaultSubject: 'Información de entrega de tu pedido',
  },
  {
    key: 'promotion',
    recipientType: 'client',
    category: 'promotion',
    label: 'Promoción',
    description: 'Difunde promos vigentes o combos de temporada.',
    defaultSubject: 'Promoción especial para vos',
  },
  {
    key: 'discount',
    recipientType: 'client',
    category: 'promotion',
    label: 'Descuento personalizado',
    description: 'Informa un beneficio o porcentaje de descuento.',
    defaultSubject: 'Descuento exclusivo disponible',
  },
  {
    key: 'purchase_thanks',
    recipientType: 'client',
    category: 'general',
    label: 'Agradecimiento de compra',
    description: 'Fidelización posterior a una compra.',
    defaultSubject: '¡Gracias por tu compra!',
  },
  {
    key: 'stock_availability',
    recipientType: 'client',
    category: 'reminder',
    label: 'Disponibilidad de producto',
    description: 'Avisa que ingresó stock de un artículo consultado.',
    defaultSubject: 'Ya tenemos stock disponible',
  },
  {
    key: 'general',
    recipientType: 'client',
    category: 'general',
    label: 'Comunicación general',
    description: 'Mensaje libre de atención al cliente o horarios.',
    defaultSubject: 'Novedades del comercio',
  },
];

export const SUPPLIER_COMMUNICATION_TEMPLATES: readonly CommunicationTemplateSpec[] = [
  {
    key: 'quote_request',
    recipientType: 'supplier',
    category: 'supplier_quote',
    label: 'Solicitud de presupuesto',
    description: 'Pide lista de precios actualizada o cotización por cantidad.',
    defaultSubject: 'Solicitud de presupuesto y lista vigente',
  },
  {
    key: 'merchandise_order',
    recipientType: 'supplier',
    category: 'supplier_order',
    label: 'Pedido de mercadería',
    description: 'Envía el detalle de reposición solicitada.',
    defaultSubject: 'Nuevo pedido de reposición de mercadería',
  },
  {
    key: 'availability_inquiry',
    recipientType: 'supplier',
    category: 'supplier_quote',
    label: 'Consulta de disponibilidad',
    description: 'Verifica stock antes de confirmar compra.',
    defaultSubject: 'Consulta de disponibilidad de productos',
  },
  {
    key: 'purchase_confirmation',
    recipientType: 'supplier',
    category: 'supplier_order',
    label: 'Confirmación de compra',
    description: 'Confirma orden de compra y condiciones acordadas.',
    defaultSubject: 'Confirmación de orden de compra',
  },
  {
    key: 'delivery_reminder',
    recipientType: 'supplier',
    category: 'reminder',
    label: 'Recordatorio de entrega',
    description: 'Recuerda fecha esperada de recepción en el local.',
    defaultSubject: 'Recordatorio de entrega programada',
  },
  {
    key: 'pending_order_followup',
    recipientType: 'supplier',
    category: 'supplier_order',
    label: 'Seguimiento de pedido pendiente',
    description: 'Consulta estado de envío o remito pendiente.',
    defaultSubject: 'Seguimiento de pedido pendiente de entrega',
  },
];

export const STAFF_COMMUNICATION_TEMPLATES: readonly CommunicationTemplateSpec[] = [
  {
    key: 'shift_assigned',
    recipientType: 'staff',
    category: 'staff_notice',
    label: 'Confirmación de turno',
    description: 'Informa día, horario y rol del turno asignado al empleado.',
    defaultSubject: 'Turno laboral asignado',
  },
  {
    key: 'shift_change',
    recipientType: 'staff',
    category: 'staff_notice',
    label: 'Aviso de cambio de horario',
    description: 'Comunica modificaciones en la grilla o reemplazo de turno.',
    defaultSubject: 'Actualización de horario de trabajo',
  },
  {
    key: 'task_assigned',
    recipientType: 'staff',
    category: 'staff_notice',
    label: 'Recordatorio de tarea asignada',
    description: 'Envía detalle de tareas pendientes o checklist de apertura/cierre.',
    defaultSubject: 'Recordatorio de tarea operativa',
  },
  {
    key: 'request_update',
    recipientType: 'staff',
    category: 'staff_notice',
    label: 'Resolución de solicitud',
    description: 'Informa aprobación o rechazo de licencia, franco o cambio de turno.',
    defaultSubject: 'Actualización sobre tu solicitud',
  },
  {
    key: 'general_staff',
    recipientType: 'staff',
    category: 'staff_notice',
    label: 'Comunicado interno al equipo',
    description: 'Aviso general para integrantes del comercio.',
    defaultSubject: 'Aviso interno del equipo',
  },
];

export const ALL_COMMUNICATION_TEMPLATES: readonly CommunicationTemplateSpec[] = [
  ...CLIENT_COMMUNICATION_TEMPLATES,
  ...SUPPLIER_COMMUNICATION_TEMPLATES,
  ...STAFF_COMMUNICATION_TEMPLATES,
];

export const COMMUNICATION_STATUS_META: Record<
  CommunicationStatus,
  { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' }
> = {
  draft: { label: 'Borrador', tone: 'neutral' },
  prepared: { label: 'Preparado para enviar', tone: 'info' },
  sent: { label: 'Enviado', tone: 'success' },
  pending: { label: 'Pendiente', tone: 'warning' },
  error: { label: 'Error', tone: 'danger' },
};

export const COMMUNICATION_CATEGORY_LABELS: Record<CommunicationCategory, string> = {
  debt: 'Deudas',
  order: 'Pedidos',
  promotion: 'Promociones',
  reminder: 'Recordatorios',
  supplier_quote: 'Proveedores · Presupuesto',
  supplier_order: 'Proveedores · Pedido',
  staff_notice: 'Equipo / Personal',
  general: 'Generales',
};

export type CommunicationFilterTab =
  | 'all'
  | 'clients'
  | 'suppliers'
  | 'staff'
  | 'orders'
  | 'debts'
  | 'promotions'
  | 'reminders'
  | 'general';

export const COMMUNICATION_FILTER_LABELS: Record<CommunicationFilterTab, string> = {
  all: 'Todos',
  clients: 'Clientes',
  suppliers: 'Proveedores',
  staff: 'Personal',
  orders: 'Pedidos',
  debts: 'Deudas',
  promotions: 'Promociones',
  reminders: 'Recordatorios',
  general: 'Comunicaciones generales',
};

export interface TemplateRenderContext {
  businessName: string;
  currency: SupportedCurrency;
  client?: Pick<Client, 'id' | 'name' | 'balance' | 'discountPct' | 'phone' | 'email'>;
  supplier?: Pick<Supplier, 'id' | 'name' | 'phone' | 'email' | 'deliveryDays'>;
  staffName?: string;
  order?: Pick<Order, 'id' | 'clientName' | 'total' | 'deliveryDate' | 'deliveryAddress'>;
  products?: Array<Pick<Product, 'name' | 'salePrice' | 'stock' | 'minStock' | 'unit'>>;
  customProductList?: string;
  customNote?: string;
  expectedDate?: string;
}

export function renderCommunicationTemplate(
  templateKey: CommunicationTemplateKey,
  ctx: TemplateRenderContext
): { subject: string; message: string; category: CommunicationCategory } {
  const tpl =
    ALL_COMMUNICATION_TEMPLATES.find((t) => t.key === templateKey) ??
    CLIENT_COMMUNICATION_TEMPLATES[CLIENT_COMMUNICATION_TEMPLATES.length - 1];

  const biz = ctx.businessName.trim() || 'Nuestro comercio';
  const clientName = ctx.client?.name || ctx.order?.clientName || 'Cliente';
  const supplierName = ctx.supplier?.name || 'Proveedor';
  const staffName = ctx.staffName?.trim() || 'integrante del equipo';
  const note = ctx.customNote?.trim();
  const productLines =
    ctx.customProductList?.trim() ||
    (ctx.products && ctx.products.length > 0
      ? ctx.products
          .slice(0, 6)
          .map((p) => `• ${p.name} (${formatMoney(p.salePrice, ctx.currency)})`)
          .join('\n')
      : '• Artículo a confirmar');

  let message = '';
  let subject = tpl.defaultSubject;

  switch (templateKey) {
    case 'debt_reminder': {
      const debt = ctx.client?.balance ?? 0;
      subject = `Recordatorio de saldo · ${clientName}`;
      message = [
        `Hola ${clientName}, te escribimos de *${biz}*.`,
        debt > 0
          ? `Te recordamos que tu saldo pendiente en cuenta corriente es de *${formatMoney(debt, ctx.currency)}*.`
          : 'Nos comunicamos para revisar el estado de tu cuenta corriente.',
        note ? `Detalle: ${note}` : 'Cuando puedas coordinar el pago, avisanos por este medio. ¡Muchas gracias!',
      ].join('\n');
      break;
    }

    case 'order_confirmation': {
      const totalTxt = ctx.order ? formatMoney(ctx.order.total, ctx.currency) : 'a confirmar';
      subject = `Pedido confirmado · ${clientName}`;
      message = [
        `Hola ${clientName}, ¡recibimos tu pedido en *${biz}*!`,
        `Importe total: *${totalTxt}*.`,
        ctx.order?.deliveryDate ? `Fecha estimada: ${ctx.order.deliveryDate}.` : '',
        note || 'Te avisaremos en cuanto esté listo.',
      ]
        .filter(Boolean)
        .join('\n');
      break;
    }

    case 'order_ready': {
      const totalTxt = ctx.order ? formatMoney(ctx.order.total, ctx.currency) : '';
      subject = `Pedido listo · ${clientName}`;
      message = [
        `Hola ${clientName}, tu pedido en *${biz}* ya está *listo* ✅`,
        totalTxt ? `Total: *${totalTxt}*.` : '',
        ctx.order?.deliveryAddress
          ? `Dirección registrada: ${ctx.order.deliveryAddress}.`
          : 'Podés pasar a retirarlo en nuestro horario de atención.',
        note || '',
      ]
        .filter(Boolean)
        .join('\n');
      break;
    }

    case 'delivery_info': {
      subject = `Entrega programada · ${clientName}`;
      message = [
        `Hola ${clientName}, te compartimos los datos de entrega de *${biz}*:`,
        ctx.order?.deliveryDate || ctx.expectedDate
          ? `Fecha prevista: *${ctx.order?.deliveryDate || ctx.expectedDate}*.`
          : 'Fecha prevista: en el transcurso del día.',
        ctx.order?.deliveryAddress ? `Dirección: ${ctx.order.deliveryAddress}.` : '',
        note || 'Por favor confirmarnos si podés recibirlo en ese rango. ¡Gracias!',
      ]
        .filter(Boolean)
        .join('\n');
      break;
    }

    case 'promotion': {
      subject = `Promoción vigente · ${biz}`;
      message = [
        `¡Hola ${clientName}! En *${biz}* tenemos promociones especiales para vos:`,
        productLines,
        note || 'Válido hasta agotar stock. Consultanos por WhatsApp para reservar.',
      ].join('\n');
      break;
    }

    case 'discount': {
      const pct = ctx.client?.discountPct && ctx.client.discountPct > 0 ? ctx.client.discountPct : 10;
      subject = `Descuento ${pct}% · ${biz}`;
      message = [
        `Hola ${clientName}, desde *${biz}* queremos ofrecerte un *${pct}% de descuento* especial.`,
        note || 'Válido en tu próxima compra mostrando o respondiendo este mensaje. ¡Te esperamos!',
      ].join('\n');
      break;
    }

    case 'purchase_thanks': {
      subject = `¡Gracias por tu compra! · ${biz}`;
      message = [
        `¡Hola ${clientName}! Muchas gracias por elegir *${biz}* 🙌`,
        note || 'Ante cualquier consulta o nuevo pedido, escribinos por este medio.',
      ].join('\n');
      break;
    }

    case 'stock_availability': {
      subject = `Stock disponible · ${biz}`;
      message = [
        `Hola ${clientName}, te avisamos desde *${biz}* que ya contamos con stock disponible de:`,
        productLines,
        note || 'Si querés reservar unidades, respondemos por aquí.',
      ].join('\n');
      break;
    }

    case 'general': {
      subject = `Mensaje de ${biz}`;
      message = [
        `Hola ${clientName}, te escribimos de *${biz}*.`,
        note || 'Ante cualquier consulta estamos disponibles por WhatsApp.',
      ].join('\n');
      break;
    }

    case 'quote_request': {
      subject = `Solicitud de presupuesto · ${supplierName}`;
      message = [
        `Hola ${supplierName}, somos de *${biz}*.`,
        '¿Nos podrían enviar lista de precios vigente y condiciones para los siguientes ítems?',
        ctx.customProductList?.trim() || '• Lista completa actualizada según rubro',
        note || '¡Muchas gracias!',
      ].join('\n');
      break;
    }

    case 'merchandise_order': {
      subject = `Pedido de mercadería · ${supplierName}`;
      message = [
        `Hola ${supplierName}, desde *${biz}* queremos realizar el siguiente pedido:`,
        ctx.customProductList?.trim() || '• Reposición de productos habituales',
        ctx.expectedDate ? `Fecha deseada de entrega: ${ctx.expectedDate}.` : '',
        note || 'Por favor confirmar disponibilidad y total estimado.',
      ]
        .filter(Boolean)
        .join('\n');
      break;
    }

    case 'availability_inquiry': {
      subject = `Consulta de stock · ${supplierName}`;
      message = [
        `Hola ${supplierName}, somos de *${biz}*.`,
        '¿Tienen disponibilidad inmediata y plazo de entrega para:',
        ctx.customProductList?.trim() || '• Artículos de reposición?',
        note || 'Aguardamos su confirmación. ¡Gracias!',
      ].join('\n');
      break;
    }

    case 'purchase_confirmation': {
      subject = `Confirmación de compra · ${supplierName}`;
      message = [
        `Hola ${supplierName}, confirmamos nuestra orden de compra desde *${biz}*.`,
        ctx.customProductList?.trim() ? `Detalle:\n${ctx.customProductList.trim()}` : '',
        ctx.expectedDate ? `Entrega esperada: ${ctx.expectedDate}.` : '',
        note || 'Quedamos atentos al remito / factura correspondiente.',
      ]
        .filter(Boolean)
        .join('\n');
      break;
    }

    case 'delivery_reminder': {
      subject = `Recordatorio de entrega · ${supplierName}`;
      message = [
        `Hola ${supplierName}, desde *${biz}* les recordamos la entrega programada.`,
        ctx.expectedDate ? `Fecha acordada: ${ctx.expectedDate}.` : '',
        ctx.supplier?.deliveryDays ? `Días habituales: ${ctx.supplier.deliveryDays}.` : '',
        note || '¿Podrían confirmarnos franja horaria aproximada?',
      ]
        .filter(Boolean)
        .join('\n');
      break;
    }

    case 'pending_order_followup': {
      subject = `Seguimiento pedido pendiente · ${supplierName}`;
      message = [
        `Hola ${supplierName}, somos de *${biz}*.`,
        'Consultamos el estado de nuestro pedido pendiente de entrega.',
        ctx.customProductList?.trim() ? `Referencia:\n${ctx.customProductList.trim()}` : '',
        note || '¿Tienen fecha confirmada de despacho?',
      ]
        .filter(Boolean)
        .join('\n');
      break;
    }

    case 'shift_assigned': {
      subject = `Turno asignado · ${staffName}`;
      message = [
        `Hola ${staffName}, te escribimos de *${biz}*.`,
        ctx.expectedDate
          ? `Te confirmamos tu turno asignado para el *${ctx.expectedDate}*.`
          : 'Te confirmamos tu próximo turno laboral.',
        note || 'Por favor confirmá recepción por este medio.',
      ]
        .filter(Boolean)
        .join('\n');
      break;
    }

    case 'shift_change': {
      subject = `Cambio de horario · ${staffName}`;
      message = [
        `Hola ${staffName}, desde *${biz}* te informamos una actualización en tu horario:`,
        ctx.expectedDate ? `Fecha afectada: *${ctx.expectedDate}*.` : '',
        note || 'Revisá tu grilla actualizada en el módulo Personal de ENB.',
      ]
        .filter(Boolean)
        .join('\n');
      break;
    }

    case 'task_assigned': {
      subject = `Tarea asignada · ${staffName}`;
      message = [
        `Hola ${staffName}, tenés una tarea asignada en *${biz}*:`,
        note || 'Ingresá a Personal → Tareas en ENB para revisar el checklist e instrucciones.',
      ].join('\n');
      break;
    }

    case 'request_update': {
      subject = `Estado de tu solicitud · ${biz}`;
      message = [
        `Hola ${staffName}, ya fue revisada tu solicitud en *${biz}*.`,
        note || 'Podés ver el detalle y las observaciones en Personal → Solicitudes.',
      ].join('\n');
      break;
    }

    case 'general_staff': {
      subject = `Aviso de equipo · ${biz}`;
      message = [
        `Hola ${staffName}, aviso interno de *${biz}*:`,
        note || 'Te pedimos revisar los avisos del equipo en ENB.',
      ].join('\n');
      break;
    }
  }

  return {
    subject: sanitizeText(subject, SCHEMA_LIMITS.COMM_SUBJECT_MAX),
    message: sanitizeText(message, SCHEMA_LIMITS.COMM_MESSAGE_MAX),
    category: tpl.category,
  };
}

export interface ValidatedCommunicationInput {
  recipientType: CommunicationRecipientType;
  recipientId?: string;
  recipientName: string;
  recipientPhone?: string;
  recipientEmail?: string;
  category: CommunicationCategory;
  templateKey?: string;
  channel: CommunicationChannel;
  subject: string;
  message: string;
  dedupSignature: string;
  notes?: string;
}

export function buildCommunicationDedupSignature(params: {
  recipientType: CommunicationRecipientType;
  recipientId?: string;
  recipientName: string;
  category: CommunicationCategory;
  templateKey?: string;
}): string {
  const partyKey = (params.recipientId || params.recipientName)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, 50);
  const tpl = (params.templateKey || params.category).slice(0, 40);
  return `${params.recipientType}:${partyKey}:${params.category}:${tpl}`.slice(0, 160);
}

export function validateCommunicationInput(raw: {
  recipientType: CommunicationRecipientType;
  recipientId?: string;
  recipientName: string;
  recipientPhone?: string;
  recipientEmail?: string;
  category: CommunicationCategory;
  templateKey?: string;
  channel: CommunicationChannel;
  subject: string;
  message: string;
  notes?: string;
}): { ok: true; value: ValidatedCommunicationInput } | { ok: false; error: string } {
  const recipientName = sanitizeText(raw.recipientName, 120);
  if (!recipientName) {
    return { ok: false, error: 'Ingresá el nombre del destinatario.' };
  }

  const subject = sanitizeText(raw.subject, SCHEMA_LIMITS.COMM_SUBJECT_MAX);
  if (!subject) {
    return { ok: false, error: 'El asunto o título del mensaje es obligatorio.' };
  }

  const message = sanitizeText(raw.message, SCHEMA_LIMITS.COMM_MESSAGE_MAX);
  if (!message) {
    return { ok: false, error: 'El cuerpo del mensaje no puede estar vacío.' };
  }

  const recipientPhone = sanitizeText(raw.recipientPhone, 40);
  if (raw.channel === 'whatsapp' && recipientPhone && !normalizeWhatsAppPhone(recipientPhone)) {
    return {
      ok: false,
      error: 'El teléfono ingresado no tiene suficientes dígitos válidos para WhatsApp (mínimo 8 dígitos).',
    };
  }

  const recipientEmail = sanitizeText(raw.recipientEmail, 200);
  const notes = sanitizeText(raw.notes, 400);
  const recipientId = sanitizeText(raw.recipientId, 128);
  const templateKey = sanitizeText(raw.templateKey, 64);

  return {
    ok: true,
    value: {
      recipientType: raw.recipientType,
      ...(recipientId ? { recipientId } : {}),
      recipientName,
      ...(recipientPhone ? { recipientPhone } : {}),
      ...(recipientEmail ? { recipientEmail } : {}),
      category: raw.category,
      ...(templateKey ? { templateKey } : {}),
      channel: raw.channel,
      subject,
      message,
      dedupSignature: buildCommunicationDedupSignature({
        recipientType: raw.recipientType,
        recipientId,
        recipientName,
        category: raw.category,
        templateKey,
      }),
      ...(notes ? { notes } : {}),
    },
  };
}

export interface DuplicateCommunicationMatch {
  record: CommunicationRecord;
  hoursAgo: number;
}

/**
 * Checks whether a similar communication (especially reminders/debt notices) was already
 * sent or prepared recently within `windowHours` (default 24h) to avoid spamming contacts.
 */
export function detectDuplicateCommunication(
  history: CommunicationRecord[],
  dedupSignature: string,
  now: Date = new Date(),
  windowHours = 24
): DuplicateCommunicationMatch | null {
  const maxAgeMs = Math.max(1, windowHours) * 60 * 60 * 1000;
  for (const rec of history) {
    if (rec.status === 'error') continue;
    if (rec.dedupSignature !== dedupSignature) continue;
    const refDate = rec.confirmedSentAt || rec.updatedAt || rec.createdAt;
    if (!refDate) continue;
    const ageMs = now.getTime() - refDate.getTime();
    if (ageMs >= 0 && ageMs <= maxAgeMs) {
      return {
        record: rec,
        hoursAgo: Math.max(0, Math.round(ageMs / (60 * 60 * 1000))),
      };
    }
  }
  return null;
}

export function filterCommunications(
  records: CommunicationRecord[],
  tab: CommunicationFilterTab,
  statusFilter: CommunicationStatus | 'all' = 'all',
  search = ''
): CommunicationRecord[] {
  const q = search.trim().toLowerCase();
  return records.filter((rec) => {
    if (statusFilter !== 'all' && rec.status !== statusFilter) return false;

    let tabOk = true;
    switch (tab) {
      case 'clients':
        tabOk = rec.recipientType === 'client';
        break;
      case 'suppliers':
        tabOk = rec.recipientType === 'supplier';
        break;
      case 'staff':
        tabOk = rec.recipientType === 'staff' || rec.category === 'staff_notice';
        break;
      case 'orders':
        tabOk = rec.category === 'order' || rec.category === 'supplier_order';
        break;
      case 'debts':
        tabOk = rec.category === 'debt';
        break;
      case 'promotions':
        tabOk = rec.category === 'promotion';
        break;
      case 'reminders':
        tabOk = rec.category === 'reminder';
        break;
      case 'general':
        tabOk = rec.category === 'general' || rec.recipientType === 'general';
        break;
      case 'all':
      default:
        tabOk = true;
    }
    if (!tabOk) return false;

    if (!q) return true;
    return (
      rec.recipientName.toLowerCase().includes(q) ||
      rec.subject.toLowerCase().includes(q) ||
      rec.message.toLowerCase().includes(q)
    );
  });
}

export function buildCommunicationWhatsAppUrl(
  message: string,
  recipientPhone?: string | null
): { url: string; hasDirectPhone: boolean } {
  const normalized = normalizeWhatsAppPhone(recipientPhone);
  return {
    url: buildWhatsAppUrl(message, recipientPhone),
    hasDirectPhone: Boolean(normalized),
  };
}
