import type {
  BillingCycle,
  BusinessSubscription,
  OfficialSubscriptionPlanId,
  OfficialSubscriptionStatus,
  SubscriptionPaymentProvider,
  SubscriptionPlanId,
  SubscriptionStatus,
} from './types';
import { getTodayIsoDate } from './stage2Validation';

export interface OfficialSubscriptionPlanSpec {
  id: OfficialSubscriptionPlanId;
  name: string;
  tagline: string;
  monthlyPriceArs: number;
  monthlyPriceArsLabel: string;
  annualPriceArsLabel: string;
  badge?: string;
  recommended?: boolean;
  maxProducts: number;
  maxMembers: number;
  maxRegisteredEmployees: number;
  maxBranchesLabel: string;
  maxMonthlySalesEstimate: number;
  highlights: string[];
  honestNote: string;
}

export const STAFF_PLAN_LIMITS: Record<OfficialSubscriptionPlanId, number> = {
  free: 1,
  premium: 3,
  professional: 7,
  business: 18,
  corporate: 50,
};

export const SUBSCRIPTION_PLANS: readonly OfficialSubscriptionPlanSpec[] = [
  {
    id: 'free',
    name: 'Gratis',
    tagline: 'Base operativa gratuita sobre infraestructura Firebase Spark',
    monthlyPriceArs: 0,
    monthlyPriceArsLabel: '$0 / mes',
    annualPriceArsLabel: '$0 / año',
    maxProducts: 200,
    maxMembers: 3,
    maxRegisteredEmployees: STAFF_PLAN_LIMITS.free,
    maxBranchesLabel: '1 sucursal',
    maxMonthlySalesEstimate: 1500,
    highlights: [
      'Hasta 200 productos activos en catálogo',
      'Hasta 3 integrantes del equipo (Dueño + cajeros/encargados) y 1 empleado en Personal',
      'POS, control de caja, stock atómico e historial inmutable',
      'Copiloto Luxy local, etiquetas Code-128B, WhatsApp asistido y respaldo JSON',
    ],
    honestNote:
      'Activo sin tarjeta de crédito sobre la cuota gratuita Firebase Spark (50.000 lecturas / 40.000 escrituras diarias).',
  },
  {
    id: 'premium',
    name: 'Premium',
    tagline: 'Mayor capacidad de catálogo y equipo para comercios en crecimiento',
    monthlyPriceArs: 12900,
    monthlyPriceArsLabel: '$12.900 / mes',
    annualPriceArsLabel: '$129.000 / año (2 meses bonificados)',
    maxProducts: 800,
    maxMembers: 5,
    maxRegisteredEmployees: STAFF_PLAN_LIMITS.premium,
    maxBranchesLabel: '1 sucursal',
    maxMonthlySalesEstimate: 5000,
    highlights: [
      'Hasta 800 productos activos y hasta 3 empleados en módulo Personal',
      'Hasta 5 cuentas de acceso con roles diferenciados y trazabilidad',
      'Planificación semanal de compras, CRM segmentado y recordatorios WhatsApp',
      'Historial completo de cambios de precios y alertas inteligentes',
    ],
    honestNote:
      'Plan comercial registrado en modo manual/pendiente mientras no exista servidor de checkout conectado a Mercado Pago o Naranja X.',
  },
  {
    id: 'professional',
    name: 'Profesional',
    tagline: 'Nuestro plan más completo para negocios activos con alta rotación',
    monthlyPriceArs: 29900,
    monthlyPriceArsLabel: '$29.900 / mes',
    annualPriceArsLabel: '$299.000 / año (2 meses bonificados)',
    badge: 'Recomendado',
    recommended: true,
    maxProducts: 2500,
    maxMembers: 12,
    maxRegisteredEmployees: STAFF_PLAN_LIMITS.professional,
    maxBranchesLabel: 'Hasta 2 puntos de venta',
    maxMonthlySalesEstimate: 15000,
    highlights: [
      'Hasta 2.500 productos y hasta 7 empleados con turnos y tareas',
      'Hasta 12 cuentas de acceso con auditoría por rol y arqueos de caja',
      'Copiloto Luxy completo, Centro de Comunicaciones y reportes comparativos',
      'Exportaciones CSV de ventas, márgenes, deudores y agenda de proveedores',
    ],
    honestNote:
      'Activación automática online bloqueada por diseño sin webhook verificado. La solicitud queda en "Pendiente de pago" hasta acreditación real.',
  },
  {
    id: 'business',
    name: 'Business',
    tagline: 'Pensado para comercios consolidados con múltiples turnos y alto volumen',
    monthlyPriceArs: 54900,
    monthlyPriceArsLabel: '$54.900 / mes',
    annualPriceArsLabel: '$549.000 / año (2 meses bonificados)',
    maxProducts: 6000,
    maxMembers: 25,
    maxRegisteredEmployees: STAFF_PLAN_LIMITS.business,
    maxBranchesLabel: 'Hasta 4 sucursales / depósitos',
    maxMonthlySalesEstimate: 35000,
    highlights: [
      'Hasta 6.000 productos y hasta 18 empleados registrados en Personal',
      'Hasta 25 cuentas distribuidas por turnos, asistencia y cajas',
      'Seguimiento ampliado de cuentas por pagar, proveedores y entregas',
      'Soporte prioritario para migración y carga inicial por CSV',
    ],
    honestNote:
      'Requiere verificación comercial y servidor backend si se habilita cobro recurrente automático fuera de Firebase Spark.',
  },
  {
    id: 'corporate',
    name: 'Corporativo',
    tagline: 'Capacidad extendida para cadenas locales o depósitos centralizados',
    monthlyPriceArs: 84900,
    monthlyPriceArsLabel: '$84.900 / mes',
    annualPriceArsLabel: '$849.000 / año (2 meses bonificados)',
    maxProducts: 15000,
    maxMembers: 60,
    maxRegisteredEmployees: STAFF_PLAN_LIMITS.corporate,
    maxBranchesLabel: 'Múltiples sucursales y equipos amplios',
    maxMonthlySalesEstimate: 100000,
    highlights: [
      'Hasta 15.000 productos y +50 empleados configurables en Personal (hasta 60 cuentas)',
      'Control exhaustivo de auditoría, historial de precios y abastecimiento',
      'Acompañamiento técnico para infraestructura dedicada si supera Spark',
    ],
    honestNote:
      'Si el volumen operativo supera la cuota gratuita de Firebase Spark, el propietario debe evaluar ampliar infraestructura de forma explícita.',
  },
];

export interface SubscriptionComparisonRow {
  feature: string;
  values: Record<OfficialSubscriptionPlanId, string>;
}

export const SUBSCRIPTION_FEATURE_COMPARISON: readonly SubscriptionComparisonRow[] = [
  {
    feature: 'Precio mensual de referencia',
    values: {
      free: '$0',
      premium: '$12.900',
      professional: '$29.900',
      business: '$54.900',
      corporate: '$84.900',
    },
  },
  {
    feature: 'Productos activos en catálogo',
    values: {
      free: 'Hasta 200',
      premium: 'Hasta 800',
      professional: 'Hasta 2.500',
      business: 'Hasta 6.000',
      corporate: 'Hasta 15.000',
    },
  },
  {
    feature: 'Usuarios / Roles del equipo',
    values: {
      free: 'Hasta 3',
      premium: 'Hasta 5',
      professional: 'Hasta 12',
      business: 'Hasta 25',
      corporate: 'Hasta 60',
    },
  },
  {
    feature: 'Gestión integral de Personal (empleados)',
    values: {
      free: 'Hasta 1 empleado',
      premium: 'Hasta 3 empleados',
      professional: 'Hasta 7 empleados',
      business: 'Hasta 18 empleados',
      corporate: '+50 configurable',
    },
  },
  {
    feature: 'POS, Stock atómico y Caja',
    values: {
      free: 'Incluido',
      premium: 'Incluido',
      professional: 'Incluido',
      business: 'Incluido',
      corporate: 'Incluido',
    },
  },
  {
    feature: 'Copiloto Luxy + Inteligencia Comercial',
    values: {
      free: 'Base local',
      premium: 'Completo',
      professional: 'Completo + export.',
      business: 'Completo + multi-turno',
      corporate: 'Completo + escala alta',
    },
  },
  {
    feature: 'Centro de Comunicaciones + WhatsApp',
    values: {
      free: 'Plantillas base',
      premium: '15 plantillas + historial',
      professional: 'Completo + anti-duplicado',
      business: 'Completo + multi-usuario',
      corporate: 'Completo + auditoría',
    },
  },
  {
    feature: 'Cobro online automático (MP / Naranja X)',
    values: {
      free: 'No requerido ($0)',
      premium: 'Requiere backend/webhook',
      professional: 'Requiere backend/webhook',
      business: 'Requiere backend/webhook',
      corporate: 'Coordinación directa',
    },
  },
];

export interface SubscriptionStatusMeta {
  id: OfficialSubscriptionStatus;
  label: string;
  description: string;
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
}

export const SUBSCRIPTION_STATUS_META: Record<OfficialSubscriptionStatus, SubscriptionStatusMeta> = {
  free: {
    id: 'free',
    label: 'Gratis',
    description: 'Plan gratuito activo sin cobros automáticos ni vencimiento.',
    tone: 'neutral',
  },
  trial: {
    id: 'trial',
    label: 'Prueba gratuita',
    description: 'Período promocional temporal con vencimiento programado.',
    tone: 'info',
  },
  active: {
    id: 'active',
    label: 'Activa',
    description: 'Suscripción verificada y vigente.',
    tone: 'success',
  },
  pending_payment: {
    id: 'pending_payment',
    label: 'Pendiente de pago',
    description: 'Solicitud registrada esperando confirmación de pago o acreditación externa.',
    tone: 'warning',
  },
  payment_rejected: {
    id: 'payment_rejected',
    label: 'Pago rechazado',
    description: 'El intento de cobro no pudo acreditarse o fue rechazado.',
    tone: 'danger',
  },
  expired: {
    id: 'expired',
    label: 'Vencida',
    description: 'El período vigente finalizó y requiere renovación.',
    tone: 'danger',
  },
  cancelled: {
    id: 'cancelled',
    label: 'Cancelada',
    description: 'Suscripción dada de baja por el propietario o por falta de renovación.',
    tone: 'neutral',
  },
};

export interface PaymentGatewayDiagnosticReport {
  onlineAutoActivationAvailable: boolean;
  previousFailureCause: string;
  sparkLimitation: string;
  securityProtections: string[];
  supportedProviders: Array<{
    provider: SubscriptionPaymentProvider;
    label: string;
    currentStatus: string;
    requirementForLiveCheckout: string;
  }>;
  safeNextStep: string;
}

export const PAYMENT_GATEWAY_DIAGNOSTIC: PaymentGatewayDiagnosticReport = {
  onlineAutoActivationAvailable: false,
  previousFailureCause:
    'En versiones previas, al elegir un plan pago el sistema registraba únicamente estado "pending_manual" sin iniciar checkout ni acreditar el pago porque no existe backend de cobros ni webhook firmado.',
  sparkLimitation:
    'El proyecto corre 100% en Firebase Spark ($0) sin Cloud Functions, Cloud Run ni servidor propio donde resguardar Access Tokens privados ni recibir notificaciones webhook de Mercado Pago o Naranja X.',
  securityProtections: [
    'Las credenciales privadas (Access Token / Secret Key) nunca pueden exponerse en el navegador.',
    'Las reglas de Firestore bloquean que el cliente auto-active un plan pago en estado "active" sin validación externa.',
    'Se ignoran parámetros de URL manipulables (ej. ?status=approved) para evitar bypass de pagos.',
  ],
  supportedProviders: [
    {
      provider: 'mercadopago',
      label: 'Mercado Pago',
      currentStatus: 'Preparado para solicitud pendiente (sin webhook activo)',
      requirementForLiveCheckout:
        'Endpoint backend seguro (/api/payments/mercadopago/create-preference + webhook HMAC) con Firebase Admin SDK para pasar a "active".',
    },
    {
      provider: 'naranjax',
      label: 'Naranja X',
      currentStatus: 'Preparado para solicitud pendiente (sin webhook activo)',
      requirementForLiveCheckout:
        'Credenciales de comercio Naranja X en servidor + endpoint de confirmación asincrónica firmado.',
    },
    {
      provider: 'manual',
      label: 'Transferencia / Coordinación manual',
      currentStatus: 'Operativo en plan Spark',
      requirementForLiveCheckout:
        'El dueño registra la solicitud en "Pendiente de pago" y coordina comprobante sin activar facturación automática en Google/Firebase.',
    },
  ],
  safeNextStep:
    'Podés operar hoy sin límites ocultos en el plan Gratis o dejar registrada tu intención de mejora para Mercado Pago, Naranja X o coordinación manual sin exponer claves ni simular cobros aprobados.',
};

export function normalizeSubscriptionPlanId(
  planId?: string | null
): OfficialSubscriptionPlanId {
  switch (planId) {
    case 'free':
    case 'spark_free':
      return 'free';
    case 'premium':
      return 'premium';
    case 'professional':
    case 'comercio_pro':
      return 'professional';
    case 'business':
    case 'multi_sucursal':
      return 'business';
    case 'corporate':
      return 'corporate';
    default:
      return 'free';
  }
}

export function normalizeSubscriptionStatus(
  status?: string | null,
  planId?: string | null
): OfficialSubscriptionStatus {
  const normalizedPlan = normalizeSubscriptionPlanId(planId);
  switch (status) {
    case 'free':
      return 'free';
    case 'trial':
      return 'trial';
    case 'active':
      return normalizedPlan === 'free' ? 'free' : 'active';
    case 'pending_payment':
    case 'pending_manual':
      return 'pending_payment';
    case 'payment_rejected':
      return 'payment_rejected';
    case 'expired':
      return 'expired';
    case 'cancelled':
      return 'cancelled';
    default:
      return normalizedPlan === 'free' ? 'free' : 'pending_payment';
  }
}

export function getSubscriptionPlanSpec(
  planId?: SubscriptionPlanId | string | null
): OfficialSubscriptionPlanSpec {
  const normalized = normalizeSubscriptionPlanId(planId);
  return SUBSCRIPTION_PLANS.find((p) => p.id === normalized) ?? SUBSCRIPTION_PLANS[0];
}

export interface SubscriptionUsageEvaluation {
  currentPlan: OfficialSubscriptionPlanSpec;
  normalizedStatus: OfficialSubscriptionStatus;
  statusMeta: SubscriptionStatusMeta;
  productUsagePct: number;
  memberUsagePct: number;
  nearProductLimit: boolean;
  nearMemberLimit: boolean;
  daysUntilExpiration: number | null;
  expiringSoon: boolean;
  isExpired: boolean;
  requiresAttention: boolean;
}

export function evaluateSubscriptionUsage(params: {
  subscription: BusinessSubscription | null;
  productCount: number;
  memberCount: number;
  todayIso?: string;
}): SubscriptionUsageEvaluation {
  const currentPlan = getSubscriptionPlanSpec(params.subscription?.planId);
  const normalizedStatus = normalizeSubscriptionStatus(
    params.subscription?.status,
    params.subscription?.planId
  );
  const statusMeta = SUBSCRIPTION_STATUS_META[normalizedStatus];

  const productUsagePct = Math.min(
    100,
    Math.round((Math.max(0, params.productCount) / currentPlan.maxProducts) * 100)
  );
  const memberUsagePct = Math.min(
    100,
    Math.round((Math.max(0, params.memberCount) / currentPlan.maxMembers) * 100)
  );

  const todayIso = params.todayIso ?? getTodayIsoDate();
  const targetDateIso =
    normalizedStatus === 'trial'
      ? params.subscription?.trialEndsAt
      : params.subscription?.expiresAt;

  let daysUntilExpiration: number | null = null;
  if (targetDateIso && /^\d{4}-\d{2}-\d{2}$/.test(targetDateIso)) {
    const tToday = new Date(`${todayIso}T00:00:00`).getTime();
    const tExp = new Date(`${targetDateIso}T00:00:00`).getTime();
    daysUntilExpiration = Math.round((tExp - tToday) / (24 * 60 * 60 * 1000));
  }

  const isExpired =
    normalizedStatus === 'expired' ||
    (daysUntilExpiration !== null && daysUntilExpiration < 0 && normalizedStatus !== 'free');
  const expiringSoon =
    daysUntilExpiration !== null &&
    daysUntilExpiration >= 0 &&
    daysUntilExpiration <= 7 &&
    normalizedStatus !== 'free';

  const requiresAttention =
    isExpired ||
    expiringSoon ||
    normalizedStatus === 'pending_payment' ||
    normalizedStatus === 'payment_rejected' ||
    normalizedStatus === 'cancelled';

  return {
    currentPlan,
    normalizedStatus,
    statusMeta,
    productUsagePct,
    memberUsagePct,
    nearProductLimit: productUsagePct >= 80,
    nearMemberLimit: memberUsagePct >= 80,
    daysUntilExpiration,
    expiringSoon,
    isExpired,
    requiresAttention,
  };
}

/**
 * Builds a strictly compliant client-side subscription change payload.
 * Never promotes a paid plan directly to 'active'; paid selections always stay in 'pending_payment'
 * until verified by a backend payment webhook or admin provisioning.
 */
export function buildSafeSubscriptionChangePayload(params: {
  existingSub: BusinessSubscription | null;
  requestedPlanId: OfficialSubscriptionPlanId;
  billingCycle: BillingCycle;
  paymentProvider: SubscriptionPaymentProvider;
  notes?: string;
  todayIso?: string;
}): {
  planId: SubscriptionPlanId;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  startedAt: string;
  expiresAt?: string;
  trialEndsAt?: string;
  requestedPlanId: OfficialSubscriptionPlanId;
  requestNotes: string;
  paymentProvider: SubscriptionPaymentProvider;
  gatewayDiagnostic: string;
  lastPaymentAttemptAt?: string;
} {
  const todayIso = params.todayIso ?? getTodayIsoDate();
  const existingPlan = normalizeSubscriptionPlanId(params.existingSub?.planId);
  const isFreeSelection = params.requestedPlanId === 'free';

  if (isFreeSelection) {
    return {
      planId: 'free',
      status: 'free',
      billingCycle: 'free',
      startedAt: params.existingSub?.startedAt || todayIso,
      expiresAt: '',
      trialEndsAt: '',
      requestedPlanId: 'free',
      requestNotes: (params.notes || 'Plan Gratis activo sobre Firebase Spark.').trim().slice(0, 300),
      paymentProvider: 'none',
      gatewayDiagnostic: 'Plan gratuito operativo sin pasarela externa.',
    };
  }

  const providerLabel =
    params.paymentProvider === 'mercadopago'
      ? 'Mercado Pago'
      : params.paymentProvider === 'naranjax'
        ? 'Naranja X'
        : 'Coordinación manual';
  const targetPlan = getSubscriptionPlanSpec(params.requestedPlanId);

  return {
    planId: existingPlan,
    status: 'pending_payment',
    billingCycle: params.billingCycle === 'annual' ? 'annual' : 'monthly',
    startedAt: params.existingSub?.startedAt || todayIso,
    expiresAt: params.existingSub?.expiresAt ?? '',
    trialEndsAt: params.existingSub?.trialEndsAt ?? '',
    requestedPlanId: params.requestedPlanId,
    requestNotes: (
      params.notes?.trim() ||
      `Solicitud para ${targetPlan.name} (${targetPlan.monthlyPriceArsLabel}) vía ${providerLabel}.`
    ).slice(0, 300),
    paymentProvider: params.paymentProvider,
    gatewayDiagnostic:
      params.paymentProvider === 'manual'
        ? 'Solicitud en espera de acreditación y confirmación manual.'
        : `Pendiente de pago: la pasarela ${providerLabel} requiere backend/webhook fuera de Firebase Spark para acreditar y activar.`,
    lastPaymentAttemptAt: todayIso,
  };
}
