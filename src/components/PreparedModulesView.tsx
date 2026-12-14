import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  BarChart3,
  Bell,
  Bot,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Eye,
  HeartPulse,
  HelpCircle,
  Landmark,
  MessageCircle,
  Pencil,
  Plus,
  Settings,
  Shield,
  TrendingUp,
  Truck,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  canManageCatalog,
  canManageOperations,
  canManageSettings,
  PAYMENT_METHOD_LABELS,
  ROLE_LABELS,
  type Business,
  type BusinessMember,
  type BusinessSettings,
  type CashSession,
  type Category,
  type Client,
  type ClientPayment,
  type Expense,
  type MemberRole,
  type Order,
  type PaymentMethod,
  type Product,
  type Purchase,
  type Sale,
  type Supplier,
} from '../domain/types';
import {
  formatMoney,
  parseNonNegativeNumber,
  SCHEMA_LIMITS,
  validateBusinessInput,
  validatePartyInput,
} from '../domain/validation';
import { validateAuthorizeMemberInput } from '../domain/stage3Analytics';
import {
  buildBusinessBackupFilename,
  buildBusinessBackupPayload,
  buildDebtReminderText,
  buildWhatsAppUrl,
} from '../domain/stage4Tools';
import { buildPaymentReceiptText } from '../domain/stage5Tools';
import { CLIENT_SEGMENT_LABELS, computeClientCrmMap } from '../domain/stage6Analytics';
import {
  createClient,
  createSupplier,
  registerClientPayment,
  updateClient,
  updateSupplier,
} from '../firebase/moduleReadinessService';
import { listClientPayments } from '../firebase/stage6Service';
import {
  authorizeBusinessMember,
  listBusinessMembers,
  updateBusinessMember,
  updateBusinessSettings,
} from '../firebase/businessService';
import { getFriendlyErrorMessage } from '../firebase/errors';
import { FIREBASE_PROJECT_INFO } from '../firebase/config';
import { PWAInstallButton } from './PWAInstallButton';
import { RestoreBackupModal } from './RestoreBackupModal';
import type { AppTab } from './AppShell';
import {
  renderCommunicationTemplate,
} from '../domain/stage7Communications';
import type { CopilotCommunicationDraft } from '../domain/stage6Copilot';
import {
  DIRECT_PAYMENT_METHODS,
  formatSalePaymentSummary,
} from '../domain/paymentAccounts';
import { useRegisterLevel3Back } from './NavigationBackContext';

interface PreparedModulesViewProps {
  business: Business;
  settings: BusinessSettings | null;
  userId: string;
  role: MemberRole;
  clients: Client[];
  suppliers: Supplier[];
  categories: Category[];
  products: Product[];
  sales: Sale[];
  purchases: Purchase[];
  expenses: Expense[];
  orders: Order[];
  openCashSession: CashSession | null;
  onBusinessUpdated: () => Promise<void>;
  onCountsRefresh: () => Promise<void>;
  onNavigateTab: (tab: AppTab) => void;
  onOpenCommunicationDraft?: (draft: CopilotCommunicationDraft) => void;
  isolatedMode?: boolean;
}

type MoreSubTab = 'clients' | 'suppliers' | 'settings' | 'spark';

export const PreparedModulesView: React.FC<PreparedModulesViewProps> = ({
  business,
  settings,
  userId,
  role,
  clients,
  suppliers,
  categories,
  products,
  sales,
  purchases,
  expenses,
  orders,
  openCashSession,
  onBusinessUpdated,
  onCountsRefresh,
  onNavigateTab,
  onOpenCommunicationDraft,
  isolatedMode = false,
}) => {
  const [moreTab, setMoreTab] = useState<MoreSubTab>('clients');

  // Create/Edit Client or Supplier state
  const [partyName, setPartyName] = useState('');
  const [partyPhone, setPartyPhone] = useState('');
  const [partyEmail, setPartyEmail] = useState('');
  const [partyTaxId, setPartyTaxId] = useState('');
  const [partyAddress, setPartyAddress] = useState('');
  const [partyCommercialInfo, setPartyCommercialInfo] = useState('');
  const [partyNotes, setPartyNotes] = useState('');
  const [partyPreferences, setPartyPreferences] = useState('');
  const [partyDiscountPct, setPartyDiscountPct] = useState('');
  const [partyDeliveryDays, setPartyDeliveryDays] = useState('');
  const [partyLeadTimeDays, setPartyLeadTimeDays] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [partyBusy, setPartyBusy] = useState(false);
  const [partyError, setPartyError] = useState<string | null>(null);

  // Client Cuenta Corriente & CRM sheet state
  const [debtorsOnly, setDebtorsOnly] = useState(false);
  const [collectingClient, setCollectingClient] = useState<Client | null>(null);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectMethod, setCollectMethod] = useState<Exclude<PaymentMethod, 'account' | 'split'>>('cash');
  const [collectNotes, setCollectNotes] = useState('');
  const [collectToCash, setCollectToCash] = useState(true);
  const [collectBusy, setCollectBusy] = useState(false);
  const [collectError, setCollectError] = useState<string | null>(null);
  const [inspectingClient, setInspectingClient] = useState<Client | null>(null);
  const [inspectingPayments, setInspectingPayments] = useState<ClientPayment[]>([]);
  const [inspectingPaymentsBusy, setInspectingPaymentsBusy] = useState(false);
  const [inspectingPaymentsError, setInspectingPaymentsError] = useState<string | null>(null);
  const [lastPaymentReceipt, setLastPaymentReceipt] = useState<{
    clientName: string;
    clientPhone?: string;
    paidAmount: number;
    nextBalance: number;
    text: string;
  } | null>(null);
  const [copiedPaymentReceipt, setCopiedPaymentReceipt] = useState(false);
  const [restoreBackupOpen, setRestoreBackupOpen] = useState(false);

  useRegisterLevel3Back(Boolean(inspectingClient), 'more-inspect-client', () =>
    setInspectingClient(null)
  );
  useRegisterLevel3Back(Boolean(collectingClient), 'more-collect-client', () =>
    setCollectingClient(null)
  );
  useRegisterLevel3Back(restoreBackupOpen, 'more-restore-backup', () =>
    setRestoreBackupOpen(false)
  );

  const clientCrmMap = useMemo(
    () => computeClientCrmMap({ clients, sales }),
    [clients, sales]
  );

  // Members & Business Settings state
  const [members, setMembers] = useState<BusinessMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [inviteUid, setInviteUid] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<MemberRole, 'owner'>>('cashier');
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [teamMsg, setTeamMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'uid' | 'biz' | null>(null);

  const [bizName, setBizName] = useState(business.name);
  const [branchName, setBranchName] = useState(business.branchName || '');
  const [legalName, setLegalName] = useState(business.legalName || '');
  const [taxId, setTaxId] = useState(business.taxId || '');
  const [currency, setCurrency] = useState(business.currency);
  const [lowThreshold, setLowThreshold] = useState(String(business.lowStockThreshold));
  const [whatsappPhone, setWhatsappPhone] = useState(settings?.whatsappPhone || '');
  const [pricesIncludeTax, setPricesIncludeTax] = useState(settings?.pricesIncludeTax ?? true);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  useEffect(() => {
    setBizName(business.name);
    setBranchName(business.branchName || '');
    setLegalName(business.legalName || '');
    setTaxId(business.taxId || '');
    setCurrency(business.currency);
    setLowThreshold(String(business.lowStockThreshold));
    setWhatsappPhone(settings?.whatsappPhone || '');
    setPricesIncludeTax(settings?.pricesIncludeTax ?? true);
  }, [business, settings]);

  const loadMembers = useCallback(async () => {
    if (moreTab !== 'settings') return;
    if (isolatedMode) {
      setMembers([
        {
          businessId: business.id,
          userId,
          displayName: 'Modo Pruebas DEV',
          email: 'aislado@local.test',
          role,
          active: true,
        },
      ]);
      return;
    }
    setLoadingMembers(true);
    try {
      setMembers(await listBusinessMembers(business.id));
    } finally {
      setLoadingMembers(false);
    }
  }, [business.id, moreTab, isolatedMode, userId, role]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const resetPartyForm = () => {
    setEditingId(null);
    setPartyName('');
    setPartyPhone('');
    setPartyEmail('');
    setPartyTaxId('');
    setPartyAddress('');
    setPartyCommercialInfo('');
    setPartyNotes('');
    setPartyPreferences('');
    setPartyDiscountPct('');
    setPartyDeliveryDays('');
    setPartyLeadTimeDays('');
    setPartyError(null);
  };

  const startEditParty = (item: Client | Supplier) => {
    setEditingId(item.id);
    setPartyName(item.name);
    setPartyPhone(item.phone || '');
    setPartyEmail(item.email || '');
    setPartyTaxId(item.taxId || '');
    setPartyAddress(item.address || '');
    setPartyCommercialInfo(item.commercialInfo || '');
    setPartyNotes(item.notes || '');
    if ('balance' in item) {
      setPartyPreferences(item.preferences || '');
      setPartyDiscountPct(item.discountPct !== undefined ? String(item.discountPct) : '');
      setPartyDeliveryDays('');
      setPartyLeadTimeDays('');
    } else {
      setPartyPreferences('');
      setPartyDiscountPct('');
      setPartyDeliveryDays(item.deliveryDays || '');
      setPartyLeadTimeDays(
        item.leadTimeDays !== undefined ? String(item.leadTimeDays) : ''
      );
    }
    setPartyError(null);
  };

  const handleOpenClientSheet = async (client: Client) => {
    setInspectingClient(client);
    setInspectingPayments([]);
    setInspectingPaymentsError(null);
    if (isolatedMode) {
      setInspectingPayments([]);
      setInspectingPaymentsBusy(false);
      return;
    }
    setInspectingPaymentsBusy(true);
    try {
      setInspectingPayments(await listClientPayments(business.id, client.id, 30));
    } catch (err) {
      setInspectingPaymentsError(getFriendlyErrorMessage(err));
    } finally {
      setInspectingPaymentsBusy(false);
    }
  };

  const handleSaveParty = async (e: React.FormEvent, target: 'client' | 'supplier') => {
    e.preventDefault();
    setPartyError(null);
    const allowDiscountEdit = target === 'client' && canManageOperations(role);
    const parsed = validatePartyInput({
      name: partyName,
      phone: partyPhone,
      email: partyEmail,
      taxId: partyTaxId,
      address: partyAddress,
      commercialInfo: partyCommercialInfo,
      notes: partyNotes,
      preferences: target === 'client' ? partyPreferences : undefined,
      discountPct: allowDiscountEdit ? partyDiscountPct : undefined,
      deliveryDays: target === 'supplier' ? partyDeliveryDays : undefined,
      leadTimeDays: target === 'supplier' ? partyLeadTimeDays : undefined,
    });
    if (!parsed.ok) {
      setPartyError(parsed.error);
      return;
    }

    setPartyBusy(true);
    try {
      if (editingId) {
        if (target === 'client') {
          await updateClient(business.id, editingId, parsed.value, allowDiscountEdit);
        } else {
          await updateSupplier(business.id, editingId, parsed.value);
        }
      } else {
        if (target === 'client') {
          await createClient(business.id, userId, parsed.value);
        } else {
          await createSupplier(business.id, userId, parsed.value);
        }
        await onCountsRefresh();
      }
      resetPartyForm();
    } catch (error) {
      setPartyError(getFriendlyErrorMessage(error));
    } finally {
      setPartyBusy(false);
    }
  };

  const handleCollectClientDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectingClient) return;
    setCollectError(null);
    const amount = parseNonNegativeNumber(collectAmount);
    if (amount === null || amount <= 0) {
      setCollectError('Ingresá un importe válido mayor a 0.');
      return;
    }
    setCollectBusy(true);
    try {
      const targetClient = collectingClient;
      const result = await registerClientPayment(
        business.id,
        userId,
        targetClient.id,
        amount,
        collectMethod === 'cash' && collectToCash && openCashSession ? openCashSession.id : null,
        {
          paymentMethod: collectMethod,
          notes: collectNotes.trim() || undefined,
          actorRole: role,
        }
      );
      const receiptText = buildPaymentReceiptText({
        businessName: business.name,
        clientName: targetClient.name,
        paidAmount: amount,
        previousBalance: targetClient.balance,
        nextBalance: result.nextBalance,
        formatAmount: (v) => formatMoney(v, business.currency),
      });
      setLastPaymentReceipt({
        clientName: targetClient.name,
        clientPhone: targetClient.phone,
        paidAmount: amount,
        nextBalance: result.nextBalance,
        text: receiptText,
      });
      setCopiedPaymentReceipt(false);
      setCollectingClient(null);
      setCollectAmount('');
      setCollectNotes('');
      setCollectMethod('cash');
    } catch (error) {
      setCollectError(getFriendlyErrorMessage(error));
    } finally {
      setCollectBusy(false);
    }
  };

  const handleAuthorizeMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeamError(null);
    setTeamMsg(null);
    const parsed = validateAuthorizeMemberInput({
      userId: inviteUid,
      displayName: inviteName,
      email: inviteEmail,
      role: inviteRole,
    });
    if (!parsed.ok) {
      setTeamError(parsed.error);
      return;
    }
    setTeamBusy(true);
    try {
      await authorizeBusinessMember(business.id, parsed.value, { userId, role });
      setInviteUid('');
      setInviteName('');
      setInviteEmail('');
      setTeamMsg(
        `Integrante habilitado. Compartile el ID del comercio (${business.id}) para que pueda unirse al iniciar sesión.`
      );
      await loadMembers();
    } catch (error) {
      setTeamError(getFriendlyErrorMessage(error));
    } finally {
      setTeamBusy(false);
    }
  };

  const handleMemberChange = async (
    member: BusinessMember,
    nextRole: Exclude<MemberRole, 'owner'>,
    nextActive: boolean
  ) => {
    setTeamError(null);
    setTeamMsg(null);
    try {
      await updateBusinessMember(
        business.id,
        member.userId,
        {
          displayName: member.displayName,
          role: nextRole,
          active: nextActive,
        },
        { userId, role }
      );
      await loadMembers();
    } catch (error) {
      setTeamError(getFriendlyErrorMessage(error));
    }
  };

  const handleCopy = async (key: 'uid' | 'biz', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2500);
    } catch {
      setCopiedKey(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsError(null);
    setSettingsMsg(null);
    const parsed = validateBusinessInput({
      name: bizName,
      branchName,
      legalName,
      taxId,
      currency,
      lowStockThreshold: lowThreshold,
      whatsappPhone,
      pricesIncludeTax,
    });
    if (!parsed.ok) {
      setSettingsError(parsed.error);
      return;
    }

    setSettingsBusy(true);
    try {
      await updateBusinessSettings(business.id, userId, parsed.value);
      await onBusinessUpdated();
      setSettingsMsg('Configuración actualizada en Firestore.');
    } catch (error) {
      setSettingsError(getFriendlyErrorMessage(error));
    } finally {
      setSettingsBusy(false);
    }
  };

  const totalClientDebt = clients.reduce((acc, c) => acc + Math.max(0, c.balance), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
            Comercio y administración
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Clientes y cuentas corrientes, proveedores, equipo RBAC, reportes y configuración Spark.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="more-open-staff-btn"
            onClick={() => onNavigateTab('staff')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm font-semibold text-[#0284c7] hover:bg-sky-100 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <Users className="h-4 w-4" />
            Personal
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('intelligence')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <TrendingUp className="h-4 w-4 text-[#2563eb]" />
            Inteligencia
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('purchasing')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <CalendarDays className="h-4 w-4 text-[#2563eb]" />
            Plan Compras
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('copilot')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <Bot className="h-4 w-4 text-[#2563eb]" />
            Copiloto Luxy
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('communications')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <MessageCircle className="h-4 w-4 text-emerald-600" />
            Comunicaciones
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('alerts')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <Bell className="h-4 w-4 text-amber-600" />
            Alertas
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('plans')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <CreditCard className="h-4 w-4 text-[#2563eb]" />
            Planes y Auditoría
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('help')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <HelpCircle className="h-4 w-4 text-slate-600" />
            Ayuda
          </button>
          <button
            type="button"
            data-testid="more-open-finances-btn"
            onClick={() => onNavigateTab('finances')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <Landmark className="h-4 w-4 text-[#2563eb]" />
            Finanzas y Fisco
          </button>
          <button
            type="button"
            data-testid="more-open-health-btn"
            onClick={() => onNavigateTab('health')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <HeartPulse className="h-4 w-4 text-emerald-600" />
            Salud Negocio
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('reports')}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <BarChart3 className="h-4 w-4" />
            Reportes, IVA y CSV
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['clients', `Clientes (${clients.length})`, Users],
            ['suppliers', `Proveedores (${suppliers.length})`, Truck],
            ['settings', 'Configuración y equipo', Settings],
            ['spark', 'Firebase Spark', Shield],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setMoreTab(id);
              resetPartyForm();
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] whitespace-nowrap cursor-pointer border ${
              moreTab === id
                ? 'bg-[#2563eb] text-white border-[#2563eb]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {/* Clients or Suppliers Directory */}
      {(moreTab === 'clients' || moreTab === 'suppliers') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                {editingId
                  ? moreTab === 'clients'
                    ? 'Editar cliente'
                    : 'Editar proveedor'
                  : moreTab === 'clients'
                    ? 'Agregar cliente'
                    : 'Agregar proveedor'}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={resetPartyForm}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Se guarda directamente en Firestore bajo {business.name}.
            </p>

            {partyError && (
              <div className="mt-3 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {partyError}
              </div>
            )}

            <form
              onSubmit={(e) =>
                void handleSaveParty(e, moreTab === 'clients' ? 'client' : 'supplier')
              }
              className="mt-4 space-y-3"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombre o razón social *
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.DISPLAY_NAME_MAX}
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  placeholder={moreTab === 'clients' ? 'Ej: María Pérez' : 'Ej: Distribuidora Sur'}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Teléfono / WhatsApp
                  </label>
                  <input
                    type="text"
                    maxLength={SCHEMA_LIMITS.PHONE_MAX}
                    value={partyPhone}
                    onChange={(e) => setPartyPhone(e.target.value)}
                    placeholder="+54 9 11..."
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Correo electrónico
                  </label>
                  <input
                    type="email"
                    maxLength={SCHEMA_LIMITS.EMAIL_MAX}
                    value={partyEmail}
                    onChange={(e) => setPartyEmail(e.target.value)}
                    placeholder="contacto@ejemplo.com"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    DNI / CUIT
                  </label>
                  <input
                    type="text"
                    maxLength={SCHEMA_LIMITS.TAX_ID_MAX}
                    value={partyTaxId}
                    onChange={(e) => setPartyTaxId(e.target.value)}
                    placeholder="Opcional"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Domicilio
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.ADDRESS_MAX}
                  value={partyAddress}
                  onChange={(e) => setPartyAddress(e.target.value)}
                  placeholder="Dirección opcional"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Información comercial / Condición fiscal o lista
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.COMMERCIAL_INFO_MAX}
                  value={partyCommercialInfo}
                  onChange={(e) => setPartyCommercialInfo(e.target.value)}
                  placeholder="Ej: Resp. Inscripto · Cta Cte 15 días / Compra semanal"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Notas
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.NOTES_MAX}
                  value={partyNotes}
                  onChange={(e) => setPartyNotes(e.target.value)}
                  placeholder="Condición de pago o referencia"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              {moreTab === 'clients' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Preferencias / Rubro CRM
                    </label>
                    <input
                      type="text"
                      maxLength={SCHEMA_LIMITS.NOTES_MAX}
                      value={partyPreferences}
                      onChange={(e) => setPartyPreferences(e.target.value)}
                      placeholder="Ej: Compra mayorista / Sin TACC"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Descuento habitual (%)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={!canManageOperations(role)}
                      value={partyDiscountPct}
                      onChange={(e) => setPartyDiscountPct(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums min-h-[44px] disabled:bg-slate-50"
                    />
                  </div>
                </div>
              )}

              {moreTab === 'suppliers' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Días habituales de entrega
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={partyDeliveryDays}
                      onChange={(e) => setPartyDeliveryDays(e.target.value)}
                      placeholder="Ej: Lun y Jue"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Demora estimada (días)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={partyLeadTimeDays}
                      onChange={(e) => setPartyLeadTimeDays(e.target.value)}
                      placeholder="Ej: 2"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums min-h-[44px]"
                    />
                  </div>
                </div>
              )}
              <button
                type="submit"
                disabled={partyBusy || (moreTab === 'suppliers' && !canManageCatalog(role))}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                {partyBusy
                  ? 'Guardando...'
                  : editingId
                    ? 'Guardar cambios'
                    : moreTab === 'clients'
                      ? 'Guardar cliente'
                      : 'Guardar proveedor'}
              </button>
            </form>
          </section>

          <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                {moreTab === 'clients' ? 'Clientes registrados' : 'Proveedores registrados'}
              </h2>
              {moreTab === 'clients' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDebtorsOnly((v) => !v)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                      debtorsOnly
                        ? 'bg-amber-50 border-amber-300 text-amber-900'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {debtorsOnly ? 'Mostrando solo con deuda' : 'Solo con saldo pendiente'}
                  </button>
                  <span className="text-xs font-bold text-slate-700 tabular-nums">
                    A cobrar: {formatMoney(totalClientDebt, business.currency)}
                  </span>
                </div>
              ) : (
                <span className="text-xs font-bold text-slate-500 tabular-nums">
                  {suppliers.length} registro(s)
                </span>
              )}
            </div>

            {moreTab === 'clients' && lastPaymentReceipt && (
              <div className="mt-4 rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-emerald-900">
                      Cobro registrado · {lastPaymentReceipt.clientName}
                    </div>
                    <div className="text-[11px] text-emerald-800 tabular-nums">
                      Recibido: {formatMoney(lastPaymentReceipt.paidAmount, business.currency)} · Nuevo saldo:{' '}
                      {formatMoney(lastPaymentReceipt.nextBalance, business.currency)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLastPaymentReceipt(null)}
                    aria-label="Cerrar recibo"
                    className="text-emerald-700 hover:text-emerald-900 p-1 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(lastPaymentReceipt.text);
                      setCopiedPaymentReceipt(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100/50 cursor-pointer"
                  >
                    {copiedPaymentReceipt ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedPaymentReceipt ? 'Recibo copiado' : 'Copiar recibo'}
                  </button>
                  <a
                    href={buildWhatsAppUrl(lastPaymentReceipt.text, lastPaymentReceipt.clientPhone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100/50"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Enviar recibo por WhatsApp
                  </a>
                </div>
              </div>
            )}

            {(moreTab === 'clients'
              ? debtorsOnly
                ? clients.filter((c) => c.balance > 0)
                : clients
              : suppliers
            ).length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                {moreTab === 'clients' && debtorsOnly
                  ? 'No hay clientes con saldo pendiente.'
                  : `Todavía no hay ${moreTab === 'clients' ? 'clientes' : 'proveedores'} cargados.`}
              </p>
            ) : (
              <div className="mt-4 divide-y divide-slate-100">
                {(moreTab === 'clients'
                  ? debtorsOnly
                    ? clients.filter((c) => c.balance > 0)
                    : clients
                  : suppliers
                ).map((item) => {
                  const isClient = moreTab === 'clients' && 'balance' in item;
                  const clientObj = isClient ? (item as Client) : null;
                  const clientBalance = clientObj ? Number(clientObj.balance) : 0;
                  const crm = clientObj ? clientCrmMap.get(clientObj.id) : null;
                  const canEditItem = moreTab === 'clients' || canManageCatalog(role);

                  return (
                    <div
                      key={item.id}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {item.name}
                          </span>
                          {crm && (
                            <span
                              className={`text-[11px] font-bold ${
                                crm.segment === 'vip'
                                  ? 'text-[#2563eb]'
                                  : crm.segment === 'frecuente'
                                    ? 'text-emerald-700'
                                    : crm.segment === 'activo'
                                      ? 'text-slate-600'
                                      : 'text-slate-400'
                              }`}
                            >
                              · {CLIENT_SEGMENT_LABELS[crm.segment]}
                            </span>
                          )}
                          {clientObj && (clientObj.loyaltyPoints ?? 0) > 0 && (
                            <span className="text-[11px] font-semibold text-amber-700 tabular-nums">
                              · {clientObj.loyaltyPoints} pts
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 truncate">
                          {item.phone || 'Sin teléfono'}
                          {item.email ? ` · ${item.email}` : ''}
                          {item.taxId ? ` · CUIT/DNI ${item.taxId}` : ''}
                          {item.address ? ` · ${item.address}` : ''}
                          {item.commercialInfo ? ` · ${item.commercialInfo}` : ''}
                          {clientObj?.discountPct ? ` · ${clientObj.discountPct}% desc.` : ''}
                          {!clientObj && (item as Supplier).deliveryDays
                            ? ` · Reparto: ${(item as Supplier).deliveryDays}`
                            : ''}
                          {!clientObj && (item as Supplier).leadTimeDays !== undefined
                            ? ` · Demora: ${(item as Supplier).leadTimeDays} d`
                            : ''}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
                        {isClient && (
                          <div
                            className={`text-xs font-bold tabular-nums mr-1 ${
                              clientBalance > 0 ? 'text-amber-700' : 'text-slate-500'
                            }`}
                          >
                            Saldo: {formatMoney(clientBalance, business.currency)}
                          </div>
                        )}
                        {clientObj && (
                          <button
                            type="button"
                            onClick={() => void handleOpenClientSheet(clientObj)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px] cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5 text-[#2563eb]" />
                            Ficha
                          </button>
                        )}
                        {onOpenCommunicationDraft && (
                          <button
                            type="button"
                            onClick={() => {
                              const tpl = clientObj
                                ? clientObj.balance > 0 && role !== 'cashier'
                                  ? 'debt_reminder'
                                  : 'general'
                                : role === 'cashier'
                                  ? 'delivery_reminder'
                                  : 'merchandise_order';
                              const rendered = renderCommunicationTemplate(tpl, {
                                businessName: business.name,
                                currency: business.currency,
                                client: clientObj ?? undefined,
                                supplier: clientObj ? undefined : (item as Supplier),
                              });
                              onOpenCommunicationDraft({
                                recipientType: clientObj ? 'client' : 'supplier',
                                recipientId: item.id,
                                recipientName: item.name,
                                recipientPhone: item.phone,
                                recipientEmail: item.email,
                                category: rendered.category,
                                templateKey: tpl,
                                subject: rendered.subject,
                                message: rendered.message,
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 min-h-[38px] cursor-pointer"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Centro WhatsApp
                          </button>
                        )}
                        {clientObj && clientBalance > 0 && canManageOperations(role) && (
                          <button
                            type="button"
                            onClick={() => {
                              setCollectingClient(clientObj);
                              setCollectAmount(String(clientBalance));
                              setCollectMethod('cash');
                              setCollectNotes('');
                              setCollectToCash(Boolean(openCashSession));
                              setCollectError(null);
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 min-h-[38px] cursor-pointer"
                          >
                            <Banknote className="h-3.5 w-3.5" />
                            Cobrar
                          </button>
                        )}
                        {clientObj && clientBalance > 0 && item.phone && (
                          <a
                            href={buildWhatsAppUrl(
                              buildDebtReminderText(business.name, clientObj, business.currency),
                              item.phone
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Recordar saldo por WhatsApp a ${item.name}`}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px]"
                          >
                            <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                            Recordar
                          </a>
                        )}
                        {!isClient && (
                          <button
                            type="button"
                            onClick={() => onNavigateTab('purchasing')}
                            className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-[#2563eb] hover:bg-blue-100 min-h-[38px] cursor-pointer"
                          >
                            <CalendarDays className="h-3.5 w-3.5" />
                            Planificar
                          </button>
                        )}
                        {canEditItem && (
                          <button
                            type="button"
                            onClick={() => startEditParty(item)}
                            aria-label={`Editar ${item.name}`}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px] cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Editar
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Business Settings & Team RBAC */}
      {moreTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
            <h2 className="text-base font-bold text-slate-900">Datos del comercio</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Actualiza el perfil operativo del negocio y sus alertas por defecto.
            </p>

            {settingsError && (
              <div className="mt-4 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
                {settingsError}
              </div>
            )}
            {settingsMsg && (
              <div className="mt-4 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800">
                {settingsMsg}
              </div>
            )}

            <form onSubmit={handleSaveSettings} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nombre comercial *
                  </label>
                  <input
                    type="text"
                    disabled={!canManageSettings(role)}
                    maxLength={SCHEMA_LIMITS.BUSINESS_NAME_MAX}
                    value={bizName}
                    onChange={(e) => setBizName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px] disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Sucursal
                  </label>
                  <input
                    type="text"
                    disabled={!canManageSettings(role)}
                    maxLength={SCHEMA_LIMITS.BRANCH_NAME_MAX}
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px] disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Razón social
                  </label>
                  <input
                    type="text"
                    disabled={!canManageSettings(role)}
                    maxLength={SCHEMA_LIMITS.LEGAL_NAME_MAX}
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px] disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    CUIT
                  </label>
                  <input
                    type="text"
                    disabled={!canManageSettings(role)}
                    maxLength={SCHEMA_LIMITS.TAX_ID_MAX}
                    value={taxId}
                    onChange={(e) => setTaxId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px] disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Moneda
                  </label>
                  <select
                    disabled={!canManageSettings(role)}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as Business['currency'])}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm min-h-[44px] disabled:bg-slate-50"
                  >
                    {SCHEMA_LIMITS.CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Umbral stock bajo
                  </label>
                  <input
                    type="number"
                    disabled={!canManageSettings(role)}
                    min={0}
                    max={SCHEMA_LIMITS.LOW_STOCK_THRESHOLD_MAX}
                    value={lowThreshold}
                    onChange={(e) => setLowThreshold(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums min-h-[44px] disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    WhatsApp comercial
                  </label>
                  <input
                    type="text"
                    disabled={!canManageSettings(role)}
                    maxLength={SCHEMA_LIMITS.WHATSAPP_MAX}
                    value={whatsappPhone}
                    onChange={(e) => setWhatsappPhone(e.target.value)}
                    placeholder="+54 9 11..."
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px] disabled:bg-slate-50"
                  />
                </div>
              </div>

              <label className="flex items-center gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={!canManageSettings(role)}
                  checked={pricesIncludeTax}
                  onChange={(e) => setPricesIncludeTax(e.target.checked)}
                  className="h-5 w-5 rounded border-slate-300 text-[#2563eb]"
                />
                <span className="text-sm font-medium text-slate-700">
                  Los precios de venta ya incluyen IVA
                </span>
              </label>

              {canManageSettings(role) && (
                <button
                  type="submit"
                  disabled={settingsBusy}
                  className="rounded-xl bg-[#2563eb] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
                >
                  {settingsBusy ? 'Guardando...' : 'Guardar configuración'}
                </button>
              )}
            </form>
          </section>

          <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Equipo y permisos</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Accesos multiempresa protegidos por <code className="font-mono">firestore.rules</code>
              </p>
            </div>

            {/* Identification badges for Spark zero-cost collaboration */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-700">ID de este comercio</div>
                  <div className="font-mono text-slate-500 truncate">{business.id}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy('biz', business.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
                >
                  {copiedKey === 'biz' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'biz' ? 'Copiado' : 'Copiar'}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-700">Tu UID de usuario</div>
                  <div className="font-mono text-slate-500 truncate">{userId}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy('uid', userId)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
                >
                  {copiedKey === 'uid' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'uid' ? 'Copiado' : 'Copiar'}
                </button>
              </div>
            </div>

            {teamError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {teamError}
              </div>
            )}
            {teamMsg && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                {teamMsg}
              </div>
            )}

            {canManageSettings(role) && (
              <form onSubmit={handleAuthorizeMember} className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <UserPlus className="h-4 w-4 text-[#2563eb]" />
                  Autorizar integrante por UID
                </div>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.ID_MAX}
                  value={inviteUid}
                  onChange={(e) => setInviteUid(e.target.value)}
                  placeholder="UID del usuario *"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono min-h-[40px]"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    maxLength={SCHEMA_LIMITS.DISPLAY_NAME_MAX}
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Nombre *"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) =>
                      setInviteRole(e.target.value as Exclude<MemberRole, 'owner'>)
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
                  >
                    <option value="employee">Empleado (Portal Personal)</option>
                    <option value="cashier">Cajero</option>
                    <option value="manager">Encargado</option>
                    <option value="admin">Administrador</option>
                  </select>
                </div>
                <input
                  type="email"
                  maxLength={SCHEMA_LIMITS.EMAIL_MAX}
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Correo (opcional)"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                />
                <button
                  type="submit"
                  disabled={teamBusy}
                  className="w-full rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 min-h-[40px] cursor-pointer"
                >
                  {teamBusy ? 'Autorizando...' : 'Habilitar acceso al comercio'}
                </button>
              </form>
            )}

            {loadingMembers ? (
              <p className="text-xs text-slate-500">Cargando miembros...</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {members.map((m) => {
                  const canEditMember =
                    canManageSettings(role) && m.userId !== userId && m.role !== 'owner';
                  return (
                    <div key={m.userId} className="py-3 space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {m.displayName}
                            {!m.active && (
                              <span className="ml-2 text-xs font-semibold text-red-600">
                                · Suspendido
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 truncate">{m.email || m.userId}</div>
                        </div>
                        <span className="text-xs font-bold text-[#2563eb] shrink-0">
                          {ROLE_LABELS[m.role]}
                        </span>
                      </div>

                      {canEditMember && (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={m.role as Exclude<MemberRole, 'owner'>}
                            onChange={(e) =>
                              void handleMemberChange(
                                m,
                                e.target.value as Exclude<MemberRole, 'owner'>,
                                m.active
                              )
                            }
                            aria-label={`Rol de ${m.displayName}`}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold min-h-[34px]"
                          >
                            <option value="employee">Empleado</option>
                            <option value="cashier">Cajero</option>
                            <option value="manager">Encargado</option>
                            <option value="admin">Administrador</option>
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              void handleMemberChange(
                                m,
                                m.role as Exclude<MemberRole, 'owner'>,
                                !m.active
                              )
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[34px] cursor-pointer"
                          >
                            {m.active ? 'Suspender' : 'Reactivar'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600 space-y-1">
              <div className="font-bold text-slate-800">Resumen de permisos por rol</div>
              <div>· <strong>Dueño / Admin:</strong> configuración, equipo, economía privada del personal, catálogo, caja, compras, gastos, reportes y anulaciones.</div>
              <div>· <strong>Encargado:</strong> catálogo, precios, compras, gastos, exportación, personal operativo (sin economía privada) y anulación de ventas.</div>
              <div>· <strong>Cajero:</strong> POS, pedidos, clientes, apertura/cierre y movimientos de caja.</div>
              <div>· <strong>Empleado:</strong> portal individual de Personal (fichaje propio, turnos asignados, tareas, solicitudes y notificaciones).</div>
            </div>
          </section>
        </div>
      )}

      {/* Firebase Spark Free Tier Status, PWA & Portable Backup */}
      {moreTab === 'spark' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Arquitectura Firebase Spark — Etapas 1 a 7 activas ($0 / Sin facturación)
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Proyecto activo: <code className="font-mono">{FIREBASE_PROJECT_INFO.projectId}</code>{' '}
                · Base Firestore: <code className="font-mono">{FIREBASE_PROJECT_INFO.databaseId}</code>{' '}
                · Caché offline:{' '}
                <strong className="text-slate-700">
                  {FIREBASE_PROJECT_INFO.offlinePersistenceEnabled ? 'Activa (IndexedDB)' : 'Memoria'}
                </strong>
              </p>
            </div>

            {canManageSettings(role) && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setRestoreBackupOpen(true)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px] whitespace-nowrap cursor-pointer"
                >
                  <Upload className="h-4 w-4 text-[#2563eb]" />
                  Restaurar respaldo JSON
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const payload = buildBusinessBackupPayload({
                      business,
                      settings,
                      categories,
                      products,
                      clients,
                      suppliers,
                      sales,
                      purchases,
                      expenses,
                      orders,
                    });
                    const blob = new Blob([JSON.stringify(payload, null, 2)], {
                      type: 'application/json;charset=utf-8;',
                    });
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.href = url;
                    link.download = buildBusinessBackupFilename(business.name);
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                    URL.revokeObjectURL(url);
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 min-h-[40px] whitespace-nowrap cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  Descargar respaldo JSON
                </button>
              </div>
            )}
          </div>

          <PWAInstallButton />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-4 space-y-2">
              <div className="font-bold text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4" />
                Módulos productivos sobre plan gratuito Spark
              </div>
              <ul className="text-xs text-emerald-900 space-y-1.5 list-disc pl-4">
                <li>Catálogo, márgenes, aumentos masivos e inventario inmutable (Etapa 1).</li>
                <li>POS atómico, caja diaria con arqueo, pedidos, compras y gastos (Etapa 2).</li>
                <li>Reportes P&amp;L, estimación IVA, Comprobante X imprimible, CSV y equipo RBAC (Etapa 3).</li>
                <li>App PWA instalable, caché en memoria Firestore, escáner, importación CSV, respaldo JSON y WhatsApp (Etapa 4).</li>
                <li>Etiquetas Code-128, vuelto POS, reposición, ranking de margen, recibos Cta. Cte. y restauración JSON (Etapa 5).</li>
                <li>Inteligencia comercial, calendario de compras, Copiloto Luxy, Centro de Comunicaciones WhatsApp, 5 planes y Splash inicial (Etapas 6 a 7).</li>
              </ul>
            </div>

            <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-4 space-y-2">
              <div className="font-bold text-amber-900">
                Integraciones opcionales si escalás en el futuro
              </div>
              <ul className="text-xs text-amber-900 space-y-1.5 list-disc pl-4">
                <li>
                  <strong>Correo y contraseña:</strong> habilitá <em>Email/Password</em> en Firebase
                  Console → Authentication → Sign-in method para ingreso sin Google.
                </li>
                <li>
                  <strong>AFIP CAE / Mercado Pago webhooks / Storage:</strong> quedan desacoplados
                  sin exigir plan Blaze ni tarjetas durante esta etapa.
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* CLIENT CUENTA CORRIENTE PAYMENT MODAL */}
      {collectingClient && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="collect-debt-title"
        >
          <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="collect-debt-title" className="text-base font-bold text-slate-900">
                  Registrar cobro · {collectingClient.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Saldo pendiente actual: {formatMoney(collectingClient.balance, business.currency)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCollectingClient(null)}
                aria-label="Cerrar cobro"
                className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {collectError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {collectError}
              </div>
            )}

            <form onSubmit={handleCollectClientDebt} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Importe recibido ({business.currency}) *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={collectAmount}
                    onChange={(e) => setCollectAmount(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base font-bold tabular-nums min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Medio de pago
                  </label>
                  <select
                    value={collectMethod}
                    onChange={(e) =>
                      setCollectMethod(
                        e.target.value as Exclude<PaymentMethod, 'account' | 'split'>
                      )
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
                  >
                    {DIRECT_PAYMENT_METHODS.filter((m) => m !== 'card').map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Referencia / Notas (opcional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={collectNotes}
                  onChange={(e) => setCollectNotes(e.target.value)}
                  placeholder="Ej: Pago parcial / Transferencia nro..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              {openCashSession && collectMethod === 'cash' && (
                <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={collectToCash}
                    onChange={(e) => setCollectToCash(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                  />
                  Ingresar este cobro en efectivo a la caja diaria abierta
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCollectingClient(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={collectBusy}
                  className="rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] cursor-pointer"
                >
                  {collectBusy ? 'Registrando...' : 'Confirmar cobro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CLIENT CRM SHEET MODAL */}
      {inspectingClient && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="client-crm-title"
        >
          <div className="w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="client-crm-title" className="text-lg font-bold text-slate-900">
                  Ficha CRM · {inspectingClient.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Segmento:{' '}
                  <strong className="text-slate-800">
                    {CLIENT_SEGMENT_LABELS[clientCrmMap.get(inspectingClient.id)?.segment ?? 'inactivo']}
                  </strong>{' '}
                  · Puntos: <strong className="tabular-nums">{inspectingClient.loyaltyPoints ?? 0}</strong>
                  {inspectingClient.discountPct
                    ? ` · Descuento habitual: ${inspectingClient.discountPct}%`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingClient(null)}
                aria-label="Cerrar ficha"
                className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs tabular-nums">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-slate-500">Saldo pendiente</div>
                <div className="mt-1 text-base font-extrabold text-amber-700">
                  {formatMoney(inspectingClient.balance, business.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-slate-500">Compras recientes</div>
                <div className="mt-1 text-base font-extrabold text-slate-900">
                  {clientCrmMap.get(inspectingClient.id)?.purchasesCount ?? 0}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 col-span-2 sm:col-span-1">
                <div className="text-slate-500">Total comprado</div>
                <div className="mt-1 text-base font-extrabold text-emerald-700">
                  {formatMoney(
                    clientCrmMap.get(inspectingClient.id)?.totalSpent ?? 0,
                    business.currency
                  )}
                </div>
              </div>
            </div>

            {(inspectingClient.preferences || inspectingClient.notes) && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-1">
                {inspectingClient.preferences && (
                  <div>
                    <strong>Preferencias:</strong> {inspectingClient.preferences}
                  </div>
                )}
                {inspectingClient.notes && (
                  <div>
                    <strong>Notas:</strong> {inspectingClient.notes}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Historial de pagos en cuenta corriente
              </h3>
              {inspectingPaymentsError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                  {inspectingPaymentsError}
                </div>
              )}
              {inspectingPaymentsBusy ? (
                <p className="text-xs text-slate-500 py-3">Cargando pagos registrados...</p>
              ) : inspectingPayments.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  No hay pagos registrados en cuenta corriente para este cliente.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border-y border-slate-100">
                  {inspectingPayments.map((pay) => (
                    <div key={pay.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900">
                          {PAYMENT_METHOD_LABELS[pay.paymentMethod]}
                          {pay.notes ? ` · ${pay.notes}` : ''}
                        </div>
                        <div className="text-slate-500 tabular-nums">
                          {pay.createdAt
                            ? new Intl.DateTimeFormat('es-AR', {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              }).format(pay.createdAt)
                            : 'Recién'}{' '}
                          · Saldo tras pago: {formatMoney(pay.resultingBalance, business.currency)}
                        </div>
                      </div>
                      <span className="font-bold text-emerald-700 tabular-nums shrink-0">
                        +{formatMoney(pay.amount, business.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Últimas ventas asociadas
              </h3>
              {(() => {
                const clientSales = sales
                  .filter((s) => s.clientId === inspectingClient.id && s.status !== 'voided')
                  .slice(0, 8);
                if (clientSales.length === 0) {
                  return (
                    <p className="text-xs text-slate-500 py-2">
                      Todavía no hay ventas vinculadas a este cliente.
                    </p>
                  );
                }
                return (
                  <div className="divide-y divide-slate-100 border-y border-slate-100">
                    {clientSales.map((s) => (
                      <div key={s.id} className="py-2 flex items-center justify-between text-xs tabular-nums">
                        <span className="font-mono text-slate-800">
                          {s.saleNumber} · {formatSalePaymentSummary(s, business.currency)}
                        </span>
                        <span className="font-bold text-slate-900">
                          {formatMoney(s.total, business.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      <RestoreBackupModal
        open={restoreBackupOpen}
        businessId={business.id}
        businessName={business.name}
        userId={userId}
        role={role}
        defaultLowStockThreshold={business.lowStockThreshold}
        categories={categories}
        products={products}
        clients={clients}
        suppliers={suppliers}
        onRestored={onCountsRefresh}
        onClose={() => setRestoreBackupOpen(false)}
      />
    </div>
  );
};
