export type HelpTopicAvailability =
  | 'Disponible'
  | 'Parcialmente disponible'
  | 'En preparación';

export type HelpCategoryId =
  | 'ventas_caja'
  | 'catalogo_stock'
  | 'clientes_pedidos'
  | 'finanzas_inteligencia'
  | 'seguridad_cuenta';

export interface HelpTopic {
  id: string;
  title: string;
  category: HelpCategoryId;
  categoryLabel: string;
  availability: HelpTopicAvailability;
  summary: string;
  steps: string[];
  faqs: Array<{ q: string; a: string }>;
  keywords: string[];
}

export const HELP_CATEGORIES: ReadonlyArray<{ id: HelpCategoryId; label: string }> = [
  { id: 'ventas_caja', label: 'Ventas, POS y Caja' },
  { id: 'catalogo_stock', label: 'Catálogo, Precios y Stock' },
  { id: 'clientes_pedidos', label: 'Clientes, Pedidos y Proveedores' },
  { id: 'finanzas_inteligencia', label: 'Reportes, Alertas y Copiloto' },
  { id: 'seguridad_cuenta', label: 'Seguridad, Roles y Respaldos' },
];

export const HELP_CENTER_TOPICS: readonly HelpTopic[] = [
  {
    id: 'pos-sales',
    title: 'Cómo registrar una venta en el Punto de Venta',
    category: 'ventas_caja',
    categoryLabel: 'Ventas, POS y Caja',
    availability: 'Disponible',
    summary: 'Cobrá en efectivo, transferencia, tarjeta o cuenta corriente descontando stock de forma atómica.',
    steps: [
      'Abrí la pestaña Ventas / POS y buscá productos por nombre, SKU o lector de código de barras.',
      'Ajustá cantidades o aplicá descuentos manuales / puntos de cliente si corresponde.',
      'Elegí el medio de pago. En efectivo podés usar la calculadora de vuelto rápido.',
      'Confirmá la venta: se descuenta el stock, se registra el movimiento y se acredita en la caja abierta.',
    ],
    faqs: [
      { q: '¿Qué pasa si vendo con la caja cerrada?', a: 'La venta se registra igual y actualiza el stock, pero no impacta en el saldo de efectivo hasta abrir una sesión.' },
    ],
    keywords: ['venta', 'pos', 'cobrar', 'vuelto', 'ticket', 'barra', 'escaner'],
  },
  {
    id: 'add-products',
    title: 'Cómo cargar productos y categorías',
    category: 'catalogo_stock',
    categoryLabel: 'Catálogo, Precios y Stock',
    availability: 'Disponible',
    summary: 'Creá artículos individuales o importalos por CSV con costo, precio, stock mínimo y vencimiento opcional.',
    steps: [
      'Entrá en Productos y tocá "+ Nuevo producto".',
      'Completá nombre, unidad de medida, costo, precio de venta y stock inicial.',
      'Opcionalmente agregá código de barras, categoría y fecha de vencimiento.',
      'Podés usar el simulador de precio sugerido según el margen objetivo deseado.',
    ],
    faqs: [
      { q: '¿Qué roles pueden crear o editar productos?', a: 'Dueño, Administrador y Encargado. El Cajero solo consulta catálogo y descuenta por venta.' },
    ],
    keywords: ['producto', 'categoria', 'alta', 'cargar', 'csv', 'vencimiento'],
  },
  {
    id: 'inventory-movements',
    title: 'Cómo controlar el inventario y movimientos inmutables',
    category: 'catalogo_stock',
    categoryLabel: 'Catálogo, Precios y Stock',
    availability: 'Disponible',
    summary: 'Toda variación de stock queda auditada automáticamente con su motivo, responsable y saldo anterior/posterior.',
    steps: [
      'Desde la lista de productos tocá "Ajustar stock" en el artículo deseado.',
      'Elegí ingreso, egreso por merma o ajuste de inventario físico e indicá el motivo.',
      'Confirmá: Firestore exige que cada cambio de stock cree su movimiento atómico vinculado.',
    ],
    faqs: [
      { q: '¿Se puede borrar un movimiento erróneo?', a: 'No, el historial de movimientos es inmutable por seguridad. Realizá un ajuste compensatorio indicando el motivo.' },
    ],
    keywords: ['inventario', 'stock', 'movimiento', 'ajuste', 'merma', 'auditoria'],
  },
  {
    id: 'bulk-pricing',
    title: 'Cómo actualizar precios masivamente y ver historial',
    category: 'catalogo_stock',
    categoryLabel: 'Catálogo, Precios y Stock',
    availability: 'Disponible',
    summary: 'Simulá aumentos o descuentos por categoría con redondeo configurable antes de aplicarlos.',
    steps: [
      'En Productos tocá "Precios masivos".',
      'Elegí porcentaje de ajuste, regla de redondeo y categoría (o todo el catálogo).',
      'Revisá la vista previa con alertas de margen bajo y confirmá para grabar precios, historial de costos y auditoría.',
    ],
    faqs: [
      { q: '¿Puedo calcular un precio desde el costo?', a: 'Sí, en la ficha de edición del producto tenés la calculadora automática de margen sobre costo.' },
    ],
    keywords: ['precio', 'costo', 'aumento', 'masivo', 'redondeo', 'margen', 'historial'],
  },
  {
    id: 'barcode-labels',
    title: 'Cómo generar e imprimir etiquetas y códigos de barras',
    category: 'catalogo_stock',
    categoryLabel: 'Catálogo, Precios y Stock',
    availability: 'Disponible',
    summary: 'Generá etiquetas imprimibles con nombre, precio vigente y código de barras Code-128B estándar.',
    steps: [
      'Entrá a Productos y tocá "Etiquetas".',
      'Seleccioná los artículos y la cantidad de copias por producto.',
      'Tocá "Imprimir etiquetas" para enviar a impresora común o térmica desde el navegador.',
    ],
    faqs: [
      { q: '¿Necesito cargar código de barras previo?', a: 'Si el producto no tiene código de barras ni SKU, se genera automáticamente uno compatible a partir de su ID.' },
    ],
    keywords: ['etiqueta', 'codigo de barras', 'imprimir', 'code128', 'gondola'],
  },
  {
    id: 'cash-register',
    title: 'Cómo abrir, operar y cerrar la caja diaria',
    category: 'ventas_caja',
    categoryLabel: 'Ventas, POS y Caja',
    availability: 'Disponible',
    summary: 'Llevá el control de efectivo por turno con detección automática de diferencias en el arqueo.',
    steps: [
      'En Caja y Finanzas ingresá el monto inicial de cambio y tocá "Abrir caja".',
      'Las ventas en efectivo, cobros de clientes, compras y gastos pagados en efectivo se imputan automáticamente.',
      'Al finalizar el turno ingresá el efectivo contado real en "Cerrar caja"; cualquier diferencia queda registrada y auditada.',
    ],
    faqs: [
      { q: '¿Se puede reabrir una caja cerrada?', a: 'No, por integridad contable una caja cerrada queda sellada. Abrí un nuevo turno si necesitás continuar.' },
    ],
    keywords: ['caja', 'apertura', 'cierre', 'arqueo', 'diferencia', 'turno', 'efectivo'],
  },
  {
    id: 'purchases-suppliers',
    title: 'Cómo cargar compras a proveedores y reposición automática',
    category: 'clientes_pedidos',
    categoryLabel: 'Clientes, Pedidos y Proveedores',
    availability: 'Disponible',
    summary: 'Registrá compras con vencimiento de pago, actualizá existencias al recibirlas y reponé faltantes en un toque.',
    steps: [
      'En Caja y Finanzas → Compras elegí proveedor, agregá los ítems y marcá si ya se recibió la mercadería.',
      'Si la compra queda en estado "Registrada", luego podés presionar "Recibir en stock" para sumar existencias y actualizar costos atómicamente.',
      'Usá "Sugerencias de reposición" para precargar automáticamente los artículos con stock bajo.',
    ],
    faqs: [
      { q: '¿Qué pasa si recibo una compra con nuevo costo?', a: 'Si el costo unitario cambió, se actualiza el costo del producto y se registra en el historial de precios.' },
    ],
    keywords: ['compra', 'proveedor', 'reposicion', 'recibir', 'costo', 'pagar'],
  },
  {
    id: 'expenses-payables',
    title: 'Cómo registrar gastos operativos y cuentas por pagar',
    category: 'finanzas_inteligencia',
    categoryLabel: 'Reportes, Alertas y Copiloto',
    availability: 'Disponible',
    summary: 'Controlá alquiler, servicios, sueldos e impuestos separando gastos pagados de compromisos pendientes.',
    steps: [
      'En Caja y Finanzas → Gastos elegí categoría, descripción, importe, fecha y estado (Pagado o Pendiente).',
      'Si está pendiente, agregá fecha de vencimiento para que el Centro de Alertas te avise antes del vencimiento.',
      'Cuando lo abones, podés marcarlo como pagado directamente desde la lista.',
    ],
    faqs: [
      { q: '¿Los gastos pendientes descuentan caja?', a: 'No hasta que estén marcados como pagados e imputados a una sesión abierta.' },
    ],
    keywords: ['gasto', 'alquiler', 'servicio', 'vencimiento', 'cuenta por pagar', 'egreso'],
  },
  {
    id: 'clients-receivables',
    title: 'Cómo gestionar clientes, cuenta corriente, cobros y puntos',
    category: 'clientes_pedidos',
    categoryLabel: 'Clientes, Pedidos y Proveedores',
    availability: 'Disponible',
    summary: 'Consultá historial de compras, preferencias, descuentos habituales, fidelización por puntos y cobros parciales.',
    steps: [
      'En Más → Clientes creá o editá fichas con preferencias y % de descuento habitual opcional.',
      'Las ventas en Cuenta Corriente suman deuda al cliente (permitido para Encargado, Admin y Dueño).',
      'Para cobrar, tocá "Cobrar" junto al cliente con deuda: podés registrar pago total o parcial y compartir el recibo por WhatsApp.',
    ],
    faqs: [
      { q: '¿Cómo funcionan los puntos de fidelidad?', a: 'Cada venta asignada a un cliente suma automáticamente 1 punto cada $100 operados, canjeables luego como descuento.' },
    ],
    keywords: ['cliente', 'fiado', 'cuenta corriente', 'cobro', 'recibo', 'whatsapp', 'puntos', 'crm'],
  },
  {
    id: 'orders-to-sale',
    title: 'Cómo registrar pedidos y convertirlos en venta sin duplicar',
    category: 'clientes_pedidos',
    categoryLabel: 'Clientes, Pedidos y Proveedores',
    availability: 'Disponible',
    summary: 'Seguí encargos desde Pendiente hasta Entregado y cobralos en POS con bloqueo automático anti-duplicados.',
    steps: [
      'En Ventas / POS → Pedidos creá el encargo con cliente, dirección, fecha de entrega y total.',
      'Actualizá su estado operativo (En preparación, Listo, En camino).',
      'Al cobrarlo, tocá "Cobrar en POS": al confirmar la venta el pedido queda entregado y vinculado a la venta para impedir doble cobro.',
    ],
    faqs: [
      { q: '¿Se puede cobrar dos veces el mismo pedido?', a: 'No. Una vez vinculado con linkedSaleId, tanto la app como las reglas de Firestore bloquean una segunda conversión.' },
    ],
    keywords: ['pedido', 'encargo', 'delivery', 'entrega', 'convertir', 'venta'],
  },
  {
    id: 'reports-analytics',
    title: 'Cómo interpretar reportes, márgenes y comparativas',
    category: 'finanzas_inteligencia',
    categoryLabel: 'Reportes, Alertas y Copiloto',
    availability: 'Disponible',
    summary: 'Compará ventas actuales vs. período anterior, rentabilidad por categoría/producto, liquidez y estimación fiscal.',
    steps: [
      'Ingresá en Reportes y seleccioná el período (Hoy, 7 días, 30 días, Mes actual).',
      'Revisá la separación explícita entre ingresos por ventas, ganancia bruta estimada y gastos pagados.',
      'Usá "Analizar productos" para calcular rentabilidad real por artículo y categoría desde los ítems vendidos y exportarla a CSV.',
    ],
    faqs: [
      { q: '¿El cálculo de IVA reemplaza una presentación oficial en AFIP/ARCA?', a: 'No, es una estimación orientativa para gestión interna.' },
    ],
    keywords: ['reporte', 'margen', 'rentabilidad', 'categoria', 'liquidez', 'iva', 'comparativa', 'csv'],
  },
  {
    id: 'smart-copilot',
    title: 'Cómo usar el Copiloto Inteligente del Comercio',
    category: 'finanzas_inteligencia',
    categoryLabel: 'Reportes, Alertas y Copiloto',
    availability: 'Parcialmente disponible',
    summary: 'Respondé preguntas en español natural usando únicamente los datos reales registrados de tu comercio.',
    steps: [
      'Abrí Copiloto desde el menú principal o acceso rápido del Inicio.',
      'Elegí una consulta sugerida o escribí tu pregunta (ventas, reposición, gastos, deudores, rentabilidad o caja).',
      'El Copiloto separa datos registrados, estimaciones calculadas, fuentes consultadas y recomendaciones concretas.',
    ],
    faqs: [
      {
        q: '¿Usa inteligencia artificial en la nube de Gemini?',
        a: 'Actualmente funciona de forma local y determinística sobre tus datos autorizados de Firestore (sin costos adicionales). La arquitectura incluye un adaptador listo para conectar Gemini en servidor en el futuro.',
      },
    ],
    keywords: ['copiloto', 'asistente', 'ia', 'pregunta', 'rentabilidad', 'diagnostico'],
  },
  {
    id: 'alerts-center',
    title: 'Cómo funciona el Centro de Alertas Inteligentes',
    category: 'finanzas_inteligencia',
    categoryLabel: 'Reportes, Alertas y Copiloto',
    availability: 'Disponible',
    summary: 'Monitorea 10 frentes de riesgo: stock, reposición, vencimientos, deudores, cuentas por pagar, caja, márgenes y plan.',
    steps: [
      'Tocá Alertas en la navegación para ver prioridades críticas, advertencias e informativas.',
      'Filtrá por categoría o estado (Sin leer / Leídas / Descartadas).',
      'Usá los botones de acceso directo para ir al módulo involucrado y marcar alertas resueltas.',
    ],
    faqs: [
      { q: '¿Las alertas leídas vuelven a molestar?', a: 'No, su estado se guarda por clave única en Firestore manteniendo historial de seguimiento.' },
    ],
    keywords: ['alerta', 'notificacion', 'vencimiento', 'stock bajo', 'diferencia caja'],
  },
  {
    id: 'roles-permissions',
    title: 'Cómo funcionan los roles y permisos del equipo',
    category: 'seguridad_cuenta',
    categoryLabel: 'Seguridad, Roles y Respaldos',
    availability: 'Disponible',
    summary: 'Dueño, Administrador, Encargado y Cajero tienen límites aplicados directamente en reglas de Firestore.',
    steps: [
      'El Dueño controla identidad fiscal, moneda, suscripción, eliminación de registros y gestión de Administradores.',
      'El Administrador gestiona parámetros operativos y equipo de Encargados y Cajeros.',
      'El Encargado opera catálogo, compras, gastos, stock, cobros y auditoría.',
      'El Cajero opera POS, turnos de caja, pedidos y alta básica de clientes sin modificar precios ni saldos.',
    ],
    faqs: [
      { q: '¿Un empleado puede ver la auditoría completa?', a: 'Solo Dueño, Administrador y Encargado acceden al registro de auditoría.' },
    ],
    keywords: ['rol', 'permiso', 'dueno', 'admin', 'encargado', 'cajero', 'rbac', 'empleado'],
  },
  {
    id: 'add-team-members',
    title: 'Cómo invitar o habilitar integrantes en tu comercio',
    category: 'seguridad_cuenta',
    categoryLabel: 'Seguridad, Roles y Respaldos',
    availability: 'Disponible',
    summary: 'Autorizá nuevos empleados mediante su UID único verificado sin permitir auto-ingresos no autorizados.',
    steps: [
      'El empleado inicia sesión con Google en la app y copia su UID desde Más → Mi cuenta / Seguridad.',
      'El Dueño o Administrador ingresa el UID, nombre y rol en la sección Equipo.',
      'Luego el empleado ingresa el ID del comercio en "Unirme a un comercio autorizado".',
    ],
    faqs: [
      { q: '¿Alguien puede entrar solo sabiendo el ID del comercio?', a: 'No. Firestore bloquea el acceso si no existe una membresía activa previa creada por el Dueño o Administrador.' },
    ],
    keywords: ['equipo', 'uid', 'invitar', 'empleado', 'unirme', 'miembro'],
  },
  {
    id: 'backups-restore',
    title: 'Cómo exportar y restaurar respaldos JSON',
    category: 'seguridad_cuenta',
    categoryLabel: 'Seguridad, Roles y Respaldos',
    availability: 'Disponible',
    summary: 'Descargá una copia portátil de tu comercio e importá registros nuevos sin sobrescribir ni duplicar existentes.',
    steps: [
      'En Más → Respaldo tocá "Descargar respaldo JSON" para guardar el archivo en tu dispositivo.',
      'Para restaurar en otro comercio o recuperar datos, cargá el archivo en "Restaurar respaldo JSON".',
      'Revisá la vista previa de entidades nuevas vs. omitidas, marcá la casilla de confirmación y ejecutá la carga.',
    ],
    faqs: [
      { q: '¿La restauración sobrescribe precios o stocks existentes?', a: 'No. Solo crea categorías, productos, clientes y proveedores que no existan previamente.' },
    ],
    keywords: ['respaldo', 'backup', 'json', 'exportar', 'restaurar', 'copia'],
  },
  {
    id: 'security-audit-trail',
    title: 'Cómo revisar el historial de auditoría y cambios de precios',
    category: 'seguridad_cuenta',
    categoryLabel: 'Seguridad, Roles y Respaldos',
    availability: 'Disponible',
    summary: 'Consultá quién modificó precios, ajustó stock, anuló ventas, cerró caja con diferencias o cambió miembros.',
    steps: [
      'Ingresá a Más → Planes y Auditoría y abrí la pestaña Auditoría.',
      'Filtrá por tipo de evento (Precios, Stock, Anulaciones, Caja, Equipo, Respaldos).',
      'Cada evento registra acción, resumen, fecha, UID del usuario y su rol exacto al operar.',
    ],
    faqs: [
      { q: '¿Se puede editar o borrar la auditoría?', a: 'No. El registro auditLogs es de solo escritura inmutable en Firestore.' },
    ],
    keywords: ['auditoria', 'log', 'trazabilidad', 'seguridad', 'responsable'],
  },
  {
    id: 'subscriptions-plans',
    title: 'Cómo funcionan los planes comerciales y la cuota gratuita Spark',
    category: 'seguridad_cuenta',
    categoryLabel: 'Seguridad, Roles y Respaldos',
    availability: 'Parcialmente disponible',
    summary: 'Consultá el consumo de productos y equipo frente al plan Spark gratuito o registrá una solicitud manual de ampliación.',
    steps: [
      'Entrá a Más → Planes y Auditoría (acceso exclusivo de modificación para el Dueño).',
      'Revisá las barras de uso actual frente a los límites del plan activo.',
      'Si necesitás escalar a Comercio Pro o Multi-Sucursal, enviá una solicitud manual coordinada.',
    ],
    faqs: [
      { q: '¿La aplicación cobra suscripciones con tarjeta o Mercado Pago?', a: 'No. Actualmente no hay pasarela de pago automática habilitada; la gestión de planes superiores se coordina manualmente sin cargos en Firebase.' },
    ],
    keywords: ['plan', 'suscripcion', 'spark', 'gratis', 'limite', 'pro', 'mercado pago'],
  },
  {
    id: 'commercial-intelligence',
    title: 'Inteligencia comercial y gráficos adaptativos',
    category: 'finanzas_inteligencia',
    categoryLabel: 'Reportes, Alertas y Copiloto',
    availability: 'Disponible',
    summary: 'Analizá evolución de ventas, ingresos, ganancia bruta estimada, compradores POS, frecuencia y horarios pico con escala adaptativa.',
    steps: [
      'Ingresá a Inteligencia en el menú principal y elegí período (Diario, Semanal, Mensual, Bimestral, Trimestral o Semestral).',
      'Alterná entre el Gráfico de líneas ascendentes/descendentes (curva orgánica verde/roja) y el Gráfico de barras verticales.',
      'Seleccioná la escala adaptativa (Automática, Más de 50, 100, 500 o 1.000): si los datos superan ese umbral, el eje se expande sin recortar picos.',
      'Hacé clic sobre cualquier nodo o barra para inspeccionar el detalle del subperíodo o descargá los reportes CSV.',
    ],
    faqs: [
      {
        q: '¿Los "Compradores POS" equivalen a personas que entraron físicamente al local?',
        a: 'No. Miden operaciones POS registradas y clientes identificados cuando se asignan en caja; la app no cuenta con sensor de tráfico físico ni cámaras.',
      },
    ],
    keywords: ['inteligencia', 'grafico', 'escala', 'curva', 'barras', 'pico', 'horario', 'recurrentes'],
  },
  {
    id: 'supplier-weekly-calendar',
    title: 'Calendario semanal y fichas de proveedores',
    category: 'clientes_pedidos',
    categoryLabel: 'Clientes, Pedidos y Proveedores',
    availability: 'Disponible',
    summary: 'Programá visitas, pedidos y recepciones por semana sin alterar el stock ni las compras reales hasta confirmarlos.',
    steps: [
      'Abrí Plan Compras → Calendario semanal para visualizar Lunes a Domingo.',
      'Creá entregas programadas indicando proveedor, fecha, horario opcional, estado e ítems previstos.',
      'Cambiá el estado (Pendiente, Listo, Solicitado, En tránsito, Recibido o Cancelado) o mové días según demoras.',
      'Consultá Fichas de proveedores para ver contacto, días habituales de entrega, artículos suministrados y variación histórica de costos.',
    ],
    faqs: [
      {
        q: '¿Marcar una entrega como Recibida en el calendario suma stock automáticamente?',
        a: 'No. Para sumar existencias o registrar deuda real debés confirmar una compra desde Caja → Compras o desde la Lista inteligente.',
      },
    ],
    keywords: ['calendario', 'proveedor', 'entrega', 'ficha', 'costo historico', 'demora'],
  },
  {
    id: 'smart-shopping-restock',
    title: 'Lista inteligente de compras y consumos progresivos',
    category: 'clientes_pedidos',
    categoryLabel: 'Clientes, Pedidos y Proveedores',
    availability: 'Disponible',
    summary: 'Separación entre insumos de producción y productos para reventa, con cálculo de reposición y conversión guiada a compra real.',
    steps: [
      'En Plan Compras → Lista inteligente registrá faltantes clasificándolos como Insumos para producción o Productos para reventa.',
      'Podés agendar ítems al calendario semanal o usar "Convertir en compra real" con vista previa y confirmación explícita.',
      'En Reposición y consumos revisá stock disponible, pedidos ya en camino y configurá tasas de consumo semanal/diario de insumos sin datos previos.',
    ],
    faqs: [
      {
        q: '¿Qué pasa con los insumos que no se venden directo por POS?',
        a: 'Como el POS descuenta productos terminados, podés cargar manualmente un perfil de consumo diario/semanal por insumo para estimar cobertura sin inventar cifras.',
      },
    ],
    keywords: ['lista de compras', 'insumo', 'reventa', 'reposicion', 'consumo', 'convertir compra'],
  },
  {
    id: 'future-capabilities',
    title: 'Funciones previstas a futuro (AFIP/ARCA, WhatsApp API, Pagos)',
    category: 'finanzas_inteligencia',
    categoryLabel: 'Reportes, Alertas y Copiloto',
    availability: 'En preparación',
    summary: 'Transparencia sobre módulos que aún no cuentan con integración externa directa en esta versión.',
    steps: [
      'Facturación electrónica automática ante AFIP/ARCA: aún no conectada (requiere certificados y backend).',
      'Cobros automáticos por Mercado Pago / pasarela de suscripciones: no integrados.',
      'Copiloto conectado a Gemini API en la nube: interfaz lista mediante adaptador para conexión futura segura por servidor.',
    ],
    faqs: [
      { q: '¿Puedo operar mi comercio completo hoy sin estas integraciones?', a: 'Sí. Toda la operación diaria (ventas, caja, stock, compras, gastos, clientes, pedidos, reportes y alertas) funciona en tiempo real sobre Firestore.' },
    ],
    keywords: ['afip', 'arca', 'factura electronica', 'mercado pago', 'gemini', 'futuro'],
  },
];

export function filterHelpTopics(query: string, category: HelpCategoryId | 'all' = 'all'): HelpTopic[] {
  const norm = query
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  return HELP_CENTER_TOPICS.filter((topic) => {
    if (category !== 'all' && topic.category !== category) return false;
    if (!norm) return true;
    const haystack = [
      topic.title,
      topic.summary,
      topic.categoryLabel,
      ...topic.keywords,
      ...topic.steps,
      ...topic.faqs.map((f) => `${f.q} ${f.a}`),
    ]
      .join(' ')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return haystack.includes(norm);
  });
}
