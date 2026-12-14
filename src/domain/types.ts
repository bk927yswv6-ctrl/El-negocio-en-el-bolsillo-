export type MemberRole = 'owner' | 'admin' | 'manager' | 'cashier' | 'employee';

export type SupportedCurrency = 'ARS' | 'USD' | 'BRL' | 'UYU' | 'CLP' | 'EUR';

export type ProductUnit = 'u' | 'kg' | 'g' | 'l' | 'ml' | 'm' | 'pack';

export type InventoryMovementType = 'entry' | 'exit' | 'adjustment' | 'sale' | 'purchase';

export type StockStatus = 'out' | 'low' | 'ok';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface UserMembershipIndex {
  businessId: string;
  businessName: string;
  branchName?: string;
  role: MemberRole;
  active: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface Business {
  id: string;
  name: string;
  branchName?: string;
  legalName?: string;
  taxId?: string;
  currency: SupportedCurrency;
  timezone: string;
  lowStockThreshold: number;
  ownerId: string;
  active: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface BusinessMember {
  userId: string;
  businessId: string;
  displayName: string;
  email?: string;
  role: MemberRole;
  active: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface BusinessSettings {
  businessName: string;
  legalName?: string;
  taxId?: string;
  currency: SupportedCurrency;
  timezone: string;
  lowStockThreshold: number;
  whatsappPhone?: string;
  pricesIncludeTax: boolean;
  updatedBy: string;
  updatedAt?: Date | null;
}

export interface Category {
  id: string;
  name: string;
  description?: string;
  active: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface Product {
  id: string;
  name: string;
  sku?: string;
  barcode?: string;
  categoryId?: string;
  categoryName?: string;
  unit: ProductUnit;
  costPrice: number;
  salePrice: number;
  stock: number;
  minStock: number;
  expirationDate?: string;
  lastMovementId?: string;
  active: boolean;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface InventoryMovement {
  id: string;
  productId: string;
  productName: string;
  type: InventoryMovementType;
  quantity: number;
  previousStock: number;
  resultingStock: number;
  reason?: string;
  createdBy: string;
  createdAt?: Date | null;
}

export interface Client {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  taxId?: string;
  address?: string;
  commercialInfo?: string;
  notes?: string;
  preferences?: string;
  loyaltyPoints?: number;
  discountPct?: number;
  balance: number;
  active: boolean;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface ClientPayment {
  id: string;
  clientId: string;
  clientName: string;
  amount: number;
  paymentMethod: Exclude<PaymentMethod, 'account' | 'split'>;
  previousBalance: number;
  resultingBalance: number;
  notes?: string;
  createdBy: string;
  createdAt?: Date | null;
}

export interface Supplier {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  taxId?: string;
  address?: string;
  commercialInfo?: string;
  notes?: string;
  deliveryDays?: string;
  leadTimeDays?: number;
  active: boolean;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface PreparedModuleCounts {
  clients: number;
  suppliers: number;
  sales: number;
  cashSessions: number;
  purchases: number;
  expenses: number;
  orders: number;
}

export type PaymentMethod =
  | 'cash'
  | 'mercadopago'
  | 'transfer'
  | 'debit_card'
  | 'credit_card'
  | 'card'
  | 'digital_wallet'
  | 'account'
  | 'other'
  | 'split';

export type FinancialAccountType =
  | 'cash_drawer'
  | 'mercadopago'
  | 'bank_transfer'
  | 'debit_settlement'
  | 'credit_pending'
  | 'other_wallet'
  | 'custom';

export type PaymentSettlementStatus = 'available' | 'pending_settlement';

export interface PaymentSplitEntry {
  id: string;
  method: Exclude<PaymentMethod, 'split'>;
  label?: string;
  amount: number;
  accountType: FinancialAccountType;
  settlementStatus: PaymentSettlementStatus;
}

export type CashShiftType = 'morning' | 'afternoon' | 'custom';

export type CashMovementKind =
  | 'sale_income'
  | 'additional_income'
  | 'expense'
  | 'withdrawal'
  | 'internal_transfer'
  | 'return';

export interface ShiftAutoSummarySnapshot {
  generatedAtIso: string;
  shiftType: CashShiftType;
  shiftLabel: string;
  salesCount: number;
  salesTotal: number;
  paymentTotalsByMethod: Partial<Record<Exclude<PaymentMethod, 'split'>, number>>;
  additionalIncomeTotal: number;
  operationalExpenseTotal: number;
  withdrawalTotal: number;
  internalTransferTotal: number;
  openingCash: number;
  expectedClosingCash: number;
  physicalCountProvided: boolean;
  physicalClosingCash?: number;
  cashDifference?: number;
  accountBalances: Partial<Record<FinancialAccountType, number>>;
  creditPendingTotal: number;
  soldItemsCount: number;
  openedByName?: string;
  closedByName?: string;
  previousSessionId?: string;
  previousClosingAmount?: number;
}

export type SaleStatus = 'completed' | 'pending' | 'voided';
export type CashSessionStatus = 'open' | 'closed';
export type CashMovementType = 'income' | 'expense';
export type CashReferenceType =
  | 'manual'
  | 'sale'
  | 'purchase'
  | 'expense'
  | 'return'
  | 'staff_payment'
  | 'withdrawal'
  | 'transfer'
  | 'debt_collection';
export type PurchaseStatus = 'registered' | 'received' | 'voided';
export type PurchasePaymentStatus = 'paid' | 'pending';
export type ExpenseStatus = 'paid' | 'pending' | 'voided';
export type OrderStatus =
  | 'pending'
  | 'preparing'
  | 'ready'
  | 'dispatched'
  | 'delivered'
  | 'cancelled';

export interface Sale {
  id: string;
  saleNumber: string;
  clientId?: string;
  clientName?: string;
  orderId?: string;
  attributedEmployeeId?: string;
  attributedEmployeeName?: string;
  paymentMethod: PaymentMethod;
  paymentSplits?: PaymentSplitEntry[];
  cashSessionId?: string;
  creditPendingAmount?: number;
  subtotal: number;
  discount: number;
  total: number;
  loyaltyPointsEarned?: number;
  loyaltyPointsRedeemed?: number;
  status: SaleStatus;
  notes?: string;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface SaleItem {
  id?: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  lineTotal: number;
}

export interface CashSession {
  id: string;
  openedBy: string;
  openedByName?: string;
  openedAt?: Date | null;
  openingAmount: number;
  shiftType?: CashShiftType;
  shiftLabel?: string;
  previousSessionId?: string;
  previousClosingAmount?: number;
  closedBy?: string;
  closedByName?: string;
  closedAt?: Date | null;
  closingAmount?: number;
  physicalCountProvided?: boolean;
  expectedAmount?: number;
  closingNotes?: string;
  autoSummarySnapshot?: ShiftAutoSummarySnapshot;
  status: CashSessionStatus;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface CashMovement {
  id: string;
  sessionId: string;
  type: CashMovementType;
  amount: number;
  description: string;
  referenceType: CashReferenceType;
  referenceId?: string;
  accountType?: FinancialAccountType;
  targetAccountType?: FinancialAccountType;
  paymentMethod?: PaymentMethod;
  movementKind?: CashMovementKind;
  settlementStatus?: PaymentSettlementStatus;
  createdBy: string;
  createdAt?: Date | null;
}

export interface Purchase {
  id: string;
  supplierId?: string;
  supplierName?: string;
  total: number;
  status: PurchaseStatus;
  paymentStatus?: PurchasePaymentStatus;
  paidAmount?: number;
  dueDate?: string;
  notes?: string;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface PurchaseItem {
  id?: string;
  productId: string;
  productName: string;
  quantity: number;
  unitCost: number;
  lineTotal: number;
}

export interface Expense {
  id: string;
  description: string;
  category: string;
  amount: number;
  expenseDate: string;
  dueDate?: string;
  paymentMethod?: PaymentMethod;
  status: ExpenseStatus;
  notes?: string;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface Order {
  id: string;
  clientId?: string;
  clientName: string;
  deliveryAddress?: string;
  status: OrderStatus;
  total: number;
  deliveryDate?: string;
  linkedSaleId?: string;
  notes?: string;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type PriceChangeSource = 'manual' | 'bulk' | 'purchase' | 'suggestion';

export interface PriceHistoryEntry {
  id: string;
  productId: string;
  productName: string;
  previousCost: number;
  newCost: number;
  previousPrice: number;
  newPrice: number;
  source: PriceChangeSource;
  reason?: string;
  createdBy: string;
  createdAt?: Date | null;
}

export type AlertSeverity = 'critical' | 'warning' | 'info';
export type AlertCategory =
  | 'stock'
  | 'restock'
  | 'expiration'
  | 'receivable'
  | 'payable'
  | 'order'
  | 'cash_diff'
  | 'margin'
  | 'sales_shift'
  | 'subscription'
  | 'staff';
export type AlertStatus = 'unread' | 'read' | 'dismissed';

export interface BusinessAlertRecord {
  id: string;
  dedupKey: string;
  category: AlertCategory;
  severity: AlertSeverity;
  title: string;
  message: string;
  status: AlertStatus;
  entityType?: string;
  entityId?: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type AuditAction =
  | 'price_change'
  | 'bulk_price_change'
  | 'stock_adjustment'
  | 'sale_void'
  | 'cash_open'
  | 'cash_close_diff'
  | 'cash_manual'
  | 'member_change'
  | 'backup_restore'
  | 'subscription_change'
  | 'purchase_void'
  | 'expense_void'
  | 'order_converted'
  | 'schedule_change'
  | 'shopping_list_convert'
  | 'communication_logged'
  | 'staff_change'
  | 'staff_schedule_change'
  | 'attendance_correction'
  | 'staff_request_resolution'
  | 'staff_payment_created'
  | 'labor_estimation_saved'
  | 'fiscal_profile_updated'
  | 'tax_obligation_updated'
  | 'market_competitor_saved'
  | 'market_price_logged';

export interface AuditLogEntry {
  id: string;
  action: AuditAction;
  entityType: string;
  entityId: string;
  summary: string;
  actorId: string;
  actorRole: MemberRole;
  details?: string;
  createdAt?: Date | null;
}

export type OfficialSubscriptionPlanId =
  | 'free'
  | 'premium'
  | 'professional'
  | 'business'
  | 'corporate';
export type LegacySubscriptionPlanId = 'spark_free' | 'comercio_pro' | 'multi_sucursal';
export type SubscriptionPlanId = OfficialSubscriptionPlanId | LegacySubscriptionPlanId;

export type OfficialSubscriptionStatus =
  | 'free'
  | 'trial'
  | 'active'
  | 'pending_payment'
  | 'payment_rejected'
  | 'expired'
  | 'cancelled';
export type SubscriptionStatus = OfficialSubscriptionStatus | 'pending_manual';

export type BillingCycle = 'free' | 'monthly' | 'annual';
export type SubscriptionPaymentProvider = 'none' | 'mercadopago' | 'naranjax' | 'manual';

export interface BusinessSubscription {
  id: string;
  planId: SubscriptionPlanId;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  startedAt: string;
  expiresAt?: string;
  trialEndsAt?: string;
  requestedPlanId?: SubscriptionPlanId;
  requestNotes?: string;
  paymentProvider?: SubscriptionPaymentProvider;
  gatewayDiagnostic?: string;
  lastPaymentAttemptAt?: string;
  corporateStaffLimit?: number;
  updatedBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export const ROLE_LABELS: Record<MemberRole, string> = {
  owner: 'Dueño',
  admin: 'Administrador',
  manager: 'Encargado',
  cashier: 'Cajero',
  employee: 'Empleado',
};

export const UNIT_LABELS: Record<ProductUnit, string> = {
  u: 'Unidad (u)',
  kg: 'Kilogramo (kg)',
  g: 'Gramo (g)',
  l: 'Litro (l)',
  ml: 'Mililitro (ml)',
  m: 'Metro (m)',
  pack: 'Pack',
};

export const MOVEMENT_TYPE_LABELS: Record<InventoryMovementType, string> = {
  entry: 'Ingreso de stock',
  exit: 'Egreso / merma',
  adjustment: 'Ajuste manual',
  sale: 'Venta',
  purchase: 'Compra',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  mercadopago: 'Mercado Pago',
  transfer: 'Transferencia bancaria',
  debit_card: 'Tarjeta de débito',
  credit_card: 'Tarjeta de crédito',
  card: 'Tarjeta',
  digital_wallet: 'Otras billeteras',
  account: 'Cuenta corriente',
  other: 'Otro medio',
  split: 'Pago dividido',
};

export const SALE_STATUS_LABELS: Record<SaleStatus, string> = {
  completed: 'Completada',
  pending: 'Pendiente',
  voided: 'Anulada',
};

export const PURCHASE_STATUS_LABELS: Record<PurchaseStatus, string> = {
  registered: 'Registrada',
  received: 'Recibida (en stock)',
  voided: 'Anulada',
};

export const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = {
  paid: 'Pagado',
  pending: 'Pendiente',
  voided: 'Anulado',
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pendiente',
  preparing: 'En preparación',
  ready: 'Listo para entregar',
  dispatched: 'En camino',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};

export function canManageCatalog(role: MemberRole | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'manager';
}

export function canManageOperations(role: MemberRole | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'manager';
}

export function canManageSettings(role: MemberRole | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

export function canManageSubscription(role: MemberRole | undefined): boolean {
  return role === 'owner';
}

export function canViewAuditTrail(role: MemberRole | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'manager';
}

export function canAdjustStock(role: MemberRole | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'manager' || role === 'cashier';
}

export function canAccessOperationalModules(role: MemberRole | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'manager' || role === 'cashier';
}

export function canAccessStaffModule(role: MemberRole | undefined): boolean {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'manager' ||
    role === 'cashier' ||
    role === 'employee'
  );
}

export function canManageStaff(role: MemberRole | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'manager';
}

export function canViewStaffEconomics(role: MemberRole | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

// ============================================================
// Stage 6.5 — Commercial Intelligence, Schedules & Shopping List
// ============================================================

export type ChartModality = 'line' | 'bar';

export type IntelligencePeriod =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'bimonthly'
  | 'quarterly'
  | 'semiannual';

export type IntelligenceMetric = 'buyers' | 'operations' | 'revenue' | 'profit';

export type AdaptiveScaleMode = 'auto' | '50' | '100' | '500' | '1000';

export interface AnalyticsPreference {
  userId: string;
  chartMode: ChartModality;
  period: IntelligencePeriod;
  metric: IntelligenceMetric;
  scaleMode: AdaptiveScaleMode;
  comparePrevious: boolean;
  updatedBy: string;
  updatedAt?: Date | null;
}

export type SupplierScheduleStatus =
  | 'pending_prep'
  | 'ready_to_order'
  | 'ordered'
  | 'in_transit'
  | 'received'
  | 'cancelled';

export interface SupplierScheduleItem {
  name: string;
  productId?: string;
  quantity: number;
  unit: ProductUnit;
  estimatedUnitCost?: number;
}

export interface SupplierSchedule {
  id: string;
  supplierId?: string;
  supplierName: string;
  items: SupplierScheduleItem[];
  orderDate: string;
  expectedDeliveryDate: string;
  receivedDate?: string;
  status: SupplierScheduleStatus;
  reminderText?: string;
  notes?: string;
  linkedPurchaseId?: string;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type ShoppingAcquisitionType = 'production' | 'resale';
export type ShoppingListItemStatus = 'pending' | 'scheduled' | 'purchased';

export interface ShoppingListItem {
  id: string;
  name: string;
  productId?: string;
  category: string;
  acquisitionType: ShoppingAcquisitionType;
  quantity: number;
  unit: ProductUnit;
  supplierId?: string;
  supplierName?: string;
  estimatedCost: number;
  plannedDate?: string;
  notes?: string;
  status: ShoppingListItemStatus;
  linkedScheduleId?: string;
  linkedPurchaseId?: string;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface SupplyConsumptionProfile {
  id: string;
  itemName: string;
  productId?: string;
  acquisitionType: ShoppingAcquisitionType;
  unit: ProductUnit;
  dailyConsumption: number;
  preferredSupplierId?: string;
  preferredSupplierName?: string;
  leadTimeDays?: number;
  updatedBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export const INTELLIGENCE_PERIOD_LABELS: Record<IntelligencePeriod, string> = {
  daily: 'Diario',
  weekly: 'Semanal',
  monthly: 'Mensual',
  bimonthly: 'Bimestral',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
};

export const SCALE_MODE_LABELS: Record<AdaptiveScaleMode, string> = {
  auto: 'Escala automática',
  '50': 'Más de 50 clientes',
  '100': 'Más de 100 clientes',
  '500': 'Más de 500 clientes',
  '1000': 'Más de 1.000 clientes',
};

export const SUPPLIER_SCHEDULE_STATUS_LABELS: Record<SupplierScheduleStatus, string> = {
  pending_prep: 'Pendiente de preparación',
  ready_to_order: 'Listo para solicitar',
  ordered: 'Solicitado',
  in_transit: 'En tránsito',
  received: 'Recibido',
  cancelled: 'Cancelado',
};

export const ACQUISITION_TYPE_LABELS: Record<ShoppingAcquisitionType, string> = {
  production: 'Insumos para producción',
  resale: 'Productos para reventa',
};

export const SHOPPING_STATUS_LABELS: Record<ShoppingListItemStatus, string> = {
  pending: 'Pendiente',
  scheduled: 'En calendario',
  purchased: 'Comprado',
};

// ============================================================
// Stage 7 — Communications Center, WhatsApp & Luxy Copilot
// ============================================================

export type CommunicationRecipientType = 'client' | 'supplier' | 'staff' | 'general';

export type CommunicationCategory =
  | 'debt'
  | 'order'
  | 'promotion'
  | 'reminder'
  | 'supplier_quote'
  | 'supplier_order'
  | 'staff_notice'
  | 'general';

export type CommunicationChannel = 'whatsapp' | 'email' | 'internal';

export type CommunicationStatus = 'draft' | 'prepared' | 'sent' | 'pending' | 'error';

export interface CommunicationRecord {
  id: string;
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
  status: CommunicationStatus;
  dedupSignature?: string;
  notes?: string;
  confirmedSentBy?: string;
  confirmedSentAt?: Date | null;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export function canManageCommunications(role: MemberRole | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'manager' || role === 'cashier';
}

// ============================================================
// Stage 9 — Staff Management, Schedules, Attendance, Tasks & Economics
// ============================================================

export type EmployeeStatus = 'active' | 'on_leave' | 'suspended' | 'inactive';

export type WorkdayType = 'full_time' | 'part_time' | 'shift' | 'hourly' | 'freelance';

export type StaffPayFrequency = 'monthly' | 'biweekly' | 'weekly' | 'daily' | 'hourly' | 'per_shift';

export interface Employee {
  id: string;
  fullName: string;
  photoUrl?: string;
  phone?: string;
  email?: string;
  jobRole: string;
  hireDate: string;
  workdayType: WorkdayType;
  regularSchedule?: string;
  status: EmployeeStatus;
  internalNotes?: string;
  linkedUserId?: string;
  linkedUserEmail?: string;
  agreedBaseRemuneration?: number;
  agreedPayFrequency?: StaffPayFrequency;
  cctId?: string;
  cctCategoryId?: string;
  weeklyHours?: number;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface WorkScheduleChangeEntry {
  changedAtIso: string;
  changedBy: string;
  summary: string;
}

export interface WorkSchedule {
  id: string;
  employeeId: string;
  employeeName: string;
  linkedUserId?: string;
  dateIso: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  shiftRole?: string;
  replacementEmployeeId?: string;
  replacementEmployeeName?: string;
  notes?: string;
  changeHistory: WorkScheduleChangeEntry[];
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type AttendanceStatus =
  | 'open'
  | 'completed'
  | 'absent_justified'
  | 'absent_unjustified';

export type CorrectionStatus = 'none' | 'pending' | 'approved' | 'rejected';

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  linkedUserId?: string;
  workDateIso: string;
  scheduleId?: string;
  scheduledStartTime?: string;
  checkInAt?: Date | null;
  checkOutAt?: Date | null;
  originalCheckInAt?: Date | null;
  originalCheckOutAt?: Date | null;
  workedMinutes?: number;
  lateMinutes?: number;
  status: AttendanceStatus;
  incidentNote?: string;
  absenceReason?: string;
  correctionRequestedAt?: Date | null;
  correctionReason?: string;
  correctionRequestedCheckIn?: string;
  correctionRequestedCheckOut?: string;
  correctionStatus: CorrectionStatus;
  reviewedBy?: string;
  reviewedAt?: Date | null;
  correctionResolutionNote?: string;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type StaffRequestType =
  | 'day_off'
  | 'leave'
  | 'vacation'
  | 'absence'
  | 'late_arrival'
  | 'shift_swap'
  | 'other';

export type StaffRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface StaffRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  linkedUserId?: string;
  type: StaffRequestType;
  startDateIso: string;
  endDateIso?: string;
  targetEmployeeId?: string;
  targetEmployeeName?: string;
  reason: string;
  status: StaffRequestStatus;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: Date | null;
  resolutionNotes?: string;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type StaffTaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export type StaffTaskStatus = 'pending' | 'in_progress' | 'completed' | 'overdue' | 'cancelled';

export interface StaffTaskChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface StaffTask {
  id: string;
  title: string;
  instructions?: string;
  assigneeEmployeeIds: string[];
  assigneeNames: string[];
  assigneeUserIds: string[];
  priority: StaffTaskPriority;
  dueDateIso: string;
  dueTime?: string;
  status: StaffTaskStatus;
  categoryTag?: string;
  checklist: StaffTaskChecklistItem[];
  completedBy?: string;
  completedByName?: string;
  completedAt?: Date | null;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface StaffTaskTemplate {
  id: string;
  name: string;
  categoryTag: string;
  items: string[];
  updatedBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type StaffPaymentConcept =
  | 'advance'
  | 'loan'
  | 'salary'
  | 'shift_payment'
  | 'bonus'
  | 'other';

export type StaffPaymentStatus = 'pending' | 'paid' | 'settled' | 'voided';

export interface StaffPayment {
  id: string;
  employeeId: string;
  employeeName: string;
  conceptType: StaffPaymentConcept;
  description: string;
  amount: number;
  paymentDate: string;
  status: StaffPaymentStatus;
  paymentMethod: Exclude<PaymentMethod, 'account' | 'split'>;
  notes?: string;
  linkedCashMovementId?: string;
  linkedExpenseId?: string;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type StaffNotificationCategory =
  | 'task_assigned'
  | 'task_due'
  | 'shift_assigned'
  | 'shift_changed'
  | 'request_update'
  | 'attendance_incomplete'
  | 'staff_alert';

export interface StaffNotification {
  id: string;
  dedupKey: string;
  targetEmployeeId?: string;
  targetUserId?: string;
  recipientScope: 'admin' | 'employee';
  category: StaffNotificationCategory;
  title: string;
  message: string;
  read: boolean;
  entityType?: string;
  entityId?: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export const EMPLOYEE_STATUS_LABELS: Record<EmployeeStatus, string> = {
  active: 'Activo',
  on_leave: 'Con licencia',
  suspended: 'Suspendido',
  inactive: 'Inactivo / Baja',
};

export const WORKDAY_TYPE_LABELS: Record<WorkdayType, string> = {
  full_time: 'Jornada completa',
  part_time: 'Media jornada',
  shift: 'Por turnos',
  hourly: 'Por horas',
  freelance: 'Eventual / Independiente',
};

export const PAY_FREQUENCY_LABELS: Record<StaffPayFrequency, string> = {
  monthly: 'Mensual',
  biweekly: 'Quincenal',
  weekly: 'Semanal',
  daily: 'Por día',
  hourly: 'Por hora',
  per_shift: 'Por turno',
};

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  open: 'En turno (abierta)',
  completed: 'Jornada completada',
  absent_justified: 'Ausencia justificada',
  absent_unjustified: 'Ausencia sin justificación',
};

export const CORRECTION_STATUS_LABELS: Record<CorrectionStatus, string> = {
  none: 'Sin solicitud',
  pending: 'Corrección pendiente',
  approved: 'Corrección aprobada',
  rejected: 'Corrección rechazada',
};

export const STAFF_REQUEST_TYPE_LABELS: Record<StaffRequestType, string> = {
  day_off: 'Día libre',
  leave: 'Licencia / Permiso',
  vacation: 'Vacaciones',
  absence: 'Aviso de inasistencia',
  late_arrival: 'Aviso de llegada tarde',
  shift_swap: 'Cambio de turno',
  other: 'Otra solicitud',
};

export const STAFF_REQUEST_STATUS_LABELS: Record<StaffRequestStatus, string> = {
  pending: 'Pendiente',
  approved: 'Aprobada',
  rejected: 'Rechazada',
  cancelled: 'Cancelada',
};

export const STAFF_TASK_PRIORITY_LABELS: Record<StaffTaskPriority, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
  urgent: 'Urgente',
};

export const STAFF_TASK_STATUS_LABELS: Record<StaffTaskStatus, string> = {
  pending: 'Pendiente',
  in_progress: 'En progreso',
  completed: 'Completada',
  overdue: 'Vencida',
  cancelled: 'Cancelada',
};

export const STAFF_PAYMENT_CONCEPT_LABELS: Record<StaffPaymentConcept, string> = {
  advance: 'Anticipo',
  loan: 'Adelanto',
  salary: 'Pago de sueldo / liquidación',
  shift_payment: 'Pago por turno / jornada',
  bonus: 'Bono / premio',
  other: 'Otro concepto',
};

export const STAFF_PAYMENT_STATUS_LABELS: Record<StaffPaymentStatus, string> = {
  pending: 'Pendiente',
  paid: 'Pagado',
  settled: 'Descontado / Saldado',
  voided: 'Anulado',
};

// ============================================================
// Stage 9.5 — Argentine Labor & CCT Estimations (Informational Only)
// ============================================================

export type StoreActivityType =
  | 'supermercado'
  | 'almacen'
  | 'kiosco'
  | 'autoservicio'
  | 'indumentaria'
  | 'farmacia'
  | 'gastronomia'
  | 'panaderia'
  | 'heladeria'
  | 'otra';

export type LaborCalculationKind =
  | 'salary'
  | 'hiring_guide'
  | 'overtime'
  | 'sac'
  | 'vacation'
  | 'final_settlement'
  | 'severance'
  | 'comparison';

export type LaborSeparationReason =
  | 'renuncia'
  | 'despido_sin_causa'
  | 'despido_con_causa'
  | 'fin_contrato'
  | 'mutuo_acuerdo'
  | 'periodo_prueba'
  | 'otra';

export interface StaffLaborEstimationLineItem {
  label: string;
  amount: number;
  kind: 'remunerative' | 'non_remunerative' | 'deduction' | 'employer_cost' | 'indemnity' | 'info';
  note?: string;
}

export interface StaffLaborEstimation {
  id: string;
  kind: LaborCalculationKind;
  employeeId?: string;
  employeeName?: string;
  storeActivity: StoreActivityType;
  cctId: string;
  cctName: string;
  categoryId?: string;
  categoryName?: string;
  periodLabel: string;
  grossTotal: number;
  netTotal: number;
  employerCostTotal: number;
  totalEstimated: number;
  formulaSummary: string;
  sourceUsed: string;
  scaleValidFrom?: string;
  scaleValidTo?: string;
  scaleUpdatedAt: string;
  queriedAtIso: string;
  isOutdatedScale: boolean;
  warnings: string[];
  lineItems: StaffLaborEstimationLineItem[];
  notes?: string;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface LaborScaleOverride {
  id: string;
  cctId: string;
  categoryId: string;
  basicSalary: number;
  nonRemunerativeFixed: number;
  validFrom: string;
  validTo: string;
  sourceReference: string;
  updatedBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export const STORE_ACTIVITY_LABELS: Record<StoreActivityType, string> = {
  supermercado: 'Supermercado / Mercado',
  almacen: 'Almacén / Despensa',
  kiosco: 'Kiosco / Drugstore',
  autoservicio: 'Autoservicio / Minimercado',
  indumentaria: 'Indumentaria / Calzado / Bazar',
  farmacia: 'Farmacia',
  gastronomia: 'Gastronomía / Bar / Café / Restaurante',
  panaderia: 'Panadería / Confitería / Pastelería',
  heladeria: 'Heladería / Pizzería',
  otra: 'Otra actividad / Mixta (a confirmar)',
};

export const LABOR_CALCULATION_KIND_LABELS: Record<LaborCalculationKind, string> = {
  salary: 'Cálculo salarial mensual',
  hiring_guide: 'Asistente de contratación',
  overtime: 'Horas extras y jornada',
  sac: 'Aguinaldo (SAC)',
  vacation: 'Vacaciones y proporcional',
  final_settlement: 'Liquidación final orientativa',
  severance: 'Indemnización y desvinculación',
  comparison: 'Comparativa de contratación',
};

export const LABOR_SEPARATION_REASON_LABELS: Record<LaborSeparationReason, string> = {
  renuncia: 'Renuncia del trabajador',
  despido_sin_causa: 'Despido sin justa causa',
  despido_con_causa: 'Despido con justa causa (sujeto a prueba)',
  fin_contrato: 'Finalización de contrato a plazo',
  mutuo_acuerdo: 'Mutuo acuerdo (Art. 241 LCT)',
  periodo_prueba: 'Extinción en período de prueba (Art. 92 bis LCT)',
  otra: 'Otra causa / Situación especial',
};

// ============================================================
// Stage 10 (Phase 4) — Financial Intelligence & Argentine Tax Calendar
// ============================================================

export type TaxRegimeType =
  | 'monotributo'
  | 'responsable_inscripto'
  | 'exento'
  | 'no_categorizado';

export type ArgentinaJurisdiction =
  | 'caba_agip'
  | 'buenos_aires_arba'
  | 'convenio_multilateral'
  | 'cordoba'
  | 'santa_fe'
  | 'mendoza'
  | 'otra_provincia';

export type IibbConditionType =
  | 'local'
  | 'convenio_multilateral'
  | 'simplificado'
  | 'exento';

export interface BusinessFiscalProfile {
  id: string;
  taxRegime: TaxRegimeType;
  monotributoCategory?: string;
  jurisdiction: ArgentinaJurisdiction;
  iibbCondition: IibbConditionType;
  hasEmployees: boolean;
  cuitLastDigit?: number;
  monthlyRecurringFixedEstimate?: number;
  initialCashReserve?: number;
  notes?: string;
  updatedBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type TaxObligationCategory =
  | 'monotributo'
  | 'iva'
  | 'iibb'
  | 'autonomos'
  | 'cargas_sociales_f931'
  | 'sac_prevision'
  | 'municipal_otro';

export type TaxObligationStatus = 'pending' | 'paid' | 'deferred' | 'not_applicable';

export interface TaxObligationRecord {
  id: string;
  title: string;
  category: TaxObligationCategory;
  periodLabel: string;
  dueDate: string;
  estimatedAmount: number;
  status: TaxObligationStatus;
  paidAtIso?: string;
  officialPortalUrl?: string;
  notes?: string;
  updatedBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export const TAX_REGIME_LABELS: Record<TaxRegimeType, string> = {
  monotributo: 'Monotributo (Régimen Simplificado ARCA)',
  responsable_inscripto: 'Responsable Inscripto (IVA + Ganancias)',
  exento: 'Exento / Entidad no alcanzada',
  no_categorizado: 'Sin categorización definida',
};

export const ARGENTINA_JURISDICTION_LABELS: Record<ArgentinaJurisdiction, string> = {
  caba_agip: 'CABA (AGIP)',
  buenos_aires_arba: 'Provincia de Buenos Aires (ARBA)',
  convenio_multilateral: 'Varias jurisdicciones (Convenio Multilateral)',
  cordoba: 'Córdoba (Rentas Córdoba)',
  santa_fe: 'Santa Fe (API)',
  mendoza: 'Mendoza (ATM)',
  otra_provincia: 'Otra jurisdicción provincial / municipal',
};

export const IIBB_CONDITION_LABELS: Record<IibbConditionType, string> = {
  local: 'Contribuyente Local (Régimen General)',
  convenio_multilateral: 'Convenio Multilateral (SIFERE)',
  simplificado: 'Régimen Simplificado IIBB / Unificado',
  exento: 'Exento en Ingresos Brutos',
};

export const TAX_OBLIGATION_CATEGORY_LABELS: Record<TaxObligationCategory, string> = {
  monotributo: 'Monotributo ARCA',
  iva: 'IVA Mensual (F.2002)',
  iibb: 'Ingresos Brutos (IIBB)',
  autonomos: 'Autónomos ARCA',
  cargas_sociales_f931: 'Cargas Sociales (F.931)',
  sac_prevision: 'Previsión Aguinaldo (SAC)',
  municipal_otro: 'Tasa municipal / Otro',
};

export const TAX_OBLIGATION_STATUS_LABELS: Record<TaxObligationStatus, string> = {
  pending: 'Pendiente',
  paid: 'Pagado / Presentado',
  deferred: 'Prorrogado / Plan',
  not_applicable: 'No aplica',
};

// ============================================================
// Stage 10 (Phase 5) — Market Competitors & Price Comparison
// ============================================================

export type MarketPriceSourceType = 'manual' | 'receipt_quote' | 'verified_url';

export interface MarketCompetitor {
  id: string;
  name: string;
  zoneOrChannel?: string;
  websiteUrl?: string;
  notes?: string;
  active: boolean;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface CompetitorPriceEntry {
  id: string;
  competitorId: string;
  competitorName: string;
  productId: string;
  productName: string;
  competitorPrice: number;
  ownPriceSnapshot: number;
  observedDate: string;
  sourceType: MarketPriceSourceType;
  sourceUrl?: string;
  sourceLabel?: string;
  notes?: string;
  createdBy: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export const MARKET_PRICE_SOURCE_LABELS: Record<MarketPriceSourceType, string> = {
  manual: 'Relevamiento presencial / manual',
  receipt_quote: 'Presupuesto / lista de precios',
  verified_url: 'Enlace web verificado (HTTPS)',
};


