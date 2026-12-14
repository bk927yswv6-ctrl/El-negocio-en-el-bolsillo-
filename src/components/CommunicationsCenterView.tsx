import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Filter,
  MessageCircle,
  Search,
  Send,
} from 'lucide-react';
import {
  canManageCommunications,
  type Business,
  type Client,
  type CommunicationCategory,
  type CommunicationChannel,
  type CommunicationRecipientType,
  type CommunicationRecord,
  type CommunicationStatus,
  type Employee,
  type MemberRole,
  type Order,
  type Product,
  type Supplier,
} from '../domain/types';
import {
  buildCommunicationDedupSignature,
  buildCommunicationWhatsAppUrl,
  CLIENT_COMMUNICATION_TEMPLATES,
  COMMUNICATION_CATEGORY_LABELS,
  COMMUNICATION_FILTER_LABELS,
  COMMUNICATION_STATUS_META,
  detectDuplicateCommunication,
  filterCommunications,
  renderCommunicationTemplate,
  STAFF_COMMUNICATION_TEMPLATES,
  SUPPLIER_COMMUNICATION_TEMPLATES,
  validateCommunicationInput,
  type CommunicationFilterTab,
  type CommunicationTemplateKey,
} from '../domain/stage7Communications';
import type { CopilotCommunicationDraft } from '../domain/stage6Copilot';
import {
  confirmCommunicationSent,
  createCommunication,
} from '../firebase/stage7Service';
import { getFriendlyErrorMessage } from '../firebase/errors';
import { LuxyAvatar } from './LuxyAvatar';

interface CommunicationsCenterViewProps {
  business: Business;
  userId: string;
  role: MemberRole;
  clients: Client[];
  suppliers: Supplier[];
  products: Product[];
  orders: Order[];
  employees?: Employee[];
  communications: CommunicationRecord[];
  initialDraft?: CopilotCommunicationDraft | null;
  onConsumeInitialDraft?: () => void;
  isolatedMode?: boolean;
  onIsolatedCreateCommunication?: (record: CommunicationRecord) => void;
  onIsolatedConfirmSent?: (commId: string) => void;
}

const STATUS_BADGE_CLASSES: Record<
  'neutral' | 'info' | 'success' | 'warning' | 'danger',
  string
> = {
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
  info: 'bg-blue-50 text-[#2563eb] border-blue-200',
  success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-red-50 text-red-700 border-red-200',
};

function formatDateTime(date: Date | null | undefined): string {
  if (!date) return 'Recién';
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export const CommunicationsCenterView: React.FC<CommunicationsCenterViewProps> = ({
  business,
  userId,
  role,
  clients,
  suppliers,
  products,
  orders,
  employees = [],
  communications,
  initialDraft,
  onConsumeInitialDraft,
  isolatedMode = false,
  onIsolatedCreateCommunication,
  onIsolatedConfirmSent,
}) => {
  const isCashier = role === 'cashier';
  const [recipientType, setRecipientType] = useState<CommunicationRecipientType>('client');
  const [selectedPartyId, setSelectedPartyId] = useState<string>('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [templateKey, setTemplateKey] = useState<CommunicationTemplateKey>('general');
  const [category, setCategory] = useState<CommunicationCategory>('general');
  const [channel, setChannel] = useState<CommunicationChannel>('whatsapp');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [notes, setNotes] = useState('');
  const [overrideDuplicate, setOverrideDuplicate] = useState(false);

  const [busy, setBusy] = useState(false);
  const [confirmBusyId, setConfirmBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formInfo, setFormInfo] = useState<string | null>(null);

  const [filterTab, setFilterTab] = useState<CommunicationFilterTab>('all');
  const [statusFilter, setStatusFilter] = useState<CommunicationStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const availableTemplates = useMemo(() => {
    const base =
      recipientType === 'supplier'
        ? SUPPLIER_COMMUNICATION_TEMPLATES
        : recipientType === 'staff'
          ? STAFF_COMMUNICATION_TEMPLATES
          : CLIENT_COMMUNICATION_TEMPLATES;
    if (!isCashier) return base;
    // Cashiers per firestore.rules can only create categories: order, reminder, general
    return base.filter(
      (t) => t.category === 'order' || t.category === 'reminder' || t.category === 'general'
    );
  }, [recipientType, isCashier]);

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status !== 'inactive'),
    [employees]
  );

  const selectedClient = useMemo(
    () => (recipientType === 'client' ? clients.find((c) => c.id === selectedPartyId) : undefined),
    [recipientType, clients, selectedPartyId]
  );

  const selectedSupplier = useMemo(
    () =>
      recipientType === 'supplier' ? suppliers.find((s) => s.id === selectedPartyId) : undefined,
    [recipientType, suppliers, selectedPartyId]
  );

  const selectedEmployee = useMemo(
    () =>
      recipientType === 'staff'
        ? activeEmployees.find((e) => e.id === selectedPartyId)
        : undefined,
    [recipientType, activeEmployees, selectedPartyId]
  );

  const relatedOrder = useMemo(() => {
    if (!selectedClient) return undefined;
    return orders.find((o) => o.clientId === selectedClient.id && o.status !== 'cancelled');
  }, [orders, selectedClient]);

  // Pre-fill when Luxy or Clients/Suppliers navigates with a prepared draft
  useEffect(() => {
    if (!initialDraft) return;
    setRecipientType(initialDraft.recipientType);
    setSelectedPartyId(initialDraft.recipientId ?? '');
    setRecipientName(initialDraft.recipientName);
    setRecipientPhone(initialDraft.recipientPhone ?? '');
    setRecipientEmail(initialDraft.recipientEmail ?? '');
    setCategory(initialDraft.category);
    if (initialDraft.templateKey) setTemplateKey(initialDraft.templateKey);
    setChannel('whatsapp');
    setSubject(initialDraft.subject);
    setMessage(initialDraft.message);
    setOverrideDuplicate(false);
    setFormError(null);
    setFormInfo('Borrador precargado. Revisá el texto antes de guardar o abrir WhatsApp.');
    onConsumeInitialDraft?.();
  }, [initialDraft, onConsumeInitialDraft]);

  const applyTemplate = (
    nextTpl: CommunicationTemplateKey,
    party?: { client?: Client; supplier?: Supplier; employee?: Employee }
  ) => {
    const c = party?.client ?? selectedClient;
    const s = party?.supplier ?? selectedSupplier;
    const e = party?.employee ?? selectedEmployee;
    const activeProducts = products.filter((p) => p.active).slice(0, 5);
    const rendered = renderCommunicationTemplate(nextTpl, {
      businessName: business.name,
      currency: business.currency,
      client: c,
      supplier: s,
      staffName: e?.fullName,
      order: c ? orders.find((o) => o.clientId === c.id && o.status !== 'cancelled') ?? relatedOrder : undefined,
      products: activeProducts,
    });
    setTemplateKey(nextTpl);
    setCategory(rendered.category);
    setSubject(rendered.subject);
    setMessage(rendered.message);
  };

  const handleSelectParty = (partyId: string) => {
    setSelectedPartyId(partyId);
    setOverrideDuplicate(false);
    if (!partyId) return;

    if (recipientType === 'client') {
      const c = clients.find((x) => x.id === partyId);
      if (c) {
        setRecipientName(c.name);
        setRecipientPhone(c.phone || '');
        setRecipientEmail(c.email || '');
        const defaultTpl: CommunicationTemplateKey =
          c.balance > 0 && !isCashier ? 'debt_reminder' : 'general';
        applyTemplate(defaultTpl, { client: c });
      }
    } else if (recipientType === 'supplier') {
      const s = suppliers.find((x) => x.id === partyId);
      if (s) {
        setRecipientName(s.name);
        setRecipientPhone(s.phone || '');
        setRecipientEmail(s.email || '');
        applyTemplate(isCashier ? 'delivery_reminder' : 'merchandise_order', { supplier: s });
      }
    } else if (recipientType === 'staff') {
      const emp = activeEmployees.find((x) => x.id === partyId);
      if (emp) {
        setRecipientName(emp.fullName);
        setRecipientPhone(emp.phone || '');
        setRecipientEmail(emp.email || '');
        applyTemplate('shift_assigned', { employee: emp });
      }
    }
  };

  const handleSwitchRecipientType = (nextType: CommunicationRecipientType) => {
    setRecipientType(nextType);
    setSelectedPartyId('');
    setRecipientName('');
    setRecipientPhone('');
    setRecipientEmail('');
    setOverrideDuplicate(false);
    if (nextType === 'supplier') {
      const firstTpl = availableTemplatesForType('supplier')[0]?.key ?? 'delivery_reminder';
      setTemplateKey(firstTpl);
      const rendered = renderCommunicationTemplate(firstTpl, {
        businessName: business.name,
        currency: business.currency,
      });
      setCategory(rendered.category);
      setSubject(rendered.subject);
      setMessage(rendered.message);
    } else if (nextType === 'staff') {
      const firstTpl = availableTemplatesForType('staff')[0]?.key ?? 'shift_assigned';
      setTemplateKey(firstTpl);
      const rendered = renderCommunicationTemplate(firstTpl, {
        businessName: business.name,
        currency: business.currency,
      });
      setCategory(rendered.category);
      setSubject(rendered.subject);
      setMessage(rendered.message);
    } else {
      setTemplateKey('general');
      const rendered = renderCommunicationTemplate('general', {
        businessName: business.name,
        currency: business.currency,
      });
      setCategory(rendered.category);
      setSubject(rendered.subject);
      setMessage(rendered.message);
    }
  };

  function availableTemplatesForType(type: CommunicationRecipientType) {
    const base =
      type === 'supplier'
        ? SUPPLIER_COMMUNICATION_TEMPLATES
        : type === 'staff'
          ? STAFF_COMMUNICATION_TEMPLATES
          : CLIENT_COMMUNICATION_TEMPLATES;
    if (!isCashier) return base;
    return base.filter(
      (t) => t.category === 'order' || t.category === 'reminder' || t.category === 'general'
    );
  }

  // Live duplicate-reminder detection within 24h
  const currentDedupSignature = useMemo(
    () =>
      recipientName.trim()
        ? buildCommunicationDedupSignature({
            recipientType,
            recipientId: selectedPartyId || undefined,
            recipientName: recipientName.trim(),
            category,
            templateKey,
          })
        : '',
    [recipientType, selectedPartyId, recipientName, category, templateKey]
  );

  const duplicateMatch = useMemo(() => {
    if (!currentDedupSignature) return null;
    return detectDuplicateCommunication(communications, currentDedupSignature);
  }, [communications, currentDedupSignature]);

  const whatsappPreview = useMemo(
    () => buildCommunicationWhatsAppUrl(message || '', recipientPhone),
    [message, recipientPhone]
  );

  const handlePersistCommunication = async (
    targetStatus: 'draft' | 'prepared',
    openWhatsAppAfter: boolean
  ) => {
    setFormError(null);
    setFormInfo(null);

    if (!canManageCommunications(role)) {
      setFormError('Tu rol no tiene permisos para registrar comunicaciones.');
      return;
    }

    if (duplicateMatch && targetStatus === 'prepared' && !overrideDuplicate) {
      setFormError(
        `Ya preparaste o enviaste un mensaje similar a ${duplicateMatch.record.recipientName} hace ${duplicateMatch.hoursAgo} h. Marcá la casilla de confirmación si querés prepararlo igualmente.`
      );
      return;
    }

    const parsed = validateCommunicationInput({
      recipientType,
      recipientId: selectedPartyId || undefined,
      recipientName,
      recipientPhone: recipientPhone || undefined,
      recipientEmail: recipientEmail || undefined,
      category,
      templateKey,
      channel,
      subject,
      message,
      notes: notes || undefined,
    });

    if (!parsed.ok) {
      setFormError(parsed.error);
      return;
    }

    setBusy(true);
    try {
      if (isolatedMode) {
        const now = new Date();
        onIsolatedCreateCommunication?.({
          id: `iso-comm-${now.getTime()}`,
          ...parsed.value,
          status: targetStatus,
          createdBy: userId,
          createdAt: now,
          updatedAt: now,
        });
      } else {
        await createCommunication(business.id, userId, parsed.value, targetStatus);
      }

      if (openWhatsAppAfter) {
        setFormInfo(
          'Registro guardado como "Preparado para enviar". Cuando envíes el mensaje desde WhatsApp, volvé y tocá "Confirmar que fue enviado".'
        );
      } else {
        setFormInfo(
          targetStatus === 'draft'
            ? 'Borrador guardado en el historial del comercio.'
            : 'Mensaje guardado como "Preparado para enviar".'
        );
      }
      setOverrideDuplicate(false);
    } catch (err) {
      setFormError(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSent = async (rec: CommunicationRecord) => {
    setFormError(null);
    setFormInfo(null);
    setConfirmBusyId(rec.id);
    try {
      if (isolatedMode) {
        onIsolatedConfirmSent?.(rec.id);
      } else {
        await confirmCommunicationSent(
          business.id,
          rec.id,
          userId,
          role,
          rec.recipientName,
          rec.subject
        );
      }
      setFormInfo(`Envío confirmado para ${rec.recipientName}.`);
    } catch (err) {
      setFormError(getFriendlyErrorMessage(err));
    } finally {
      setConfirmBusyId(null);
    }
  };

  const filteredRecords = useMemo(
    () => filterCommunications(communications, filterTab, statusFilter, searchQuery),
    [communications, filterTab, statusFilter, searchQuery]
  );

  const counts = useMemo(() => {
    let prepared = 0;
    let sent = 0;
    let drafts = 0;
    for (const c of communications) {
      if (c.status === 'prepared' || c.status === 'pending') prepared += 1;
      else if (c.status === 'sent') sent += 1;
      else if (c.status === 'draft') drafts += 1;
    }
    return { total: communications.length, prepared, sent, drafts };
  }, [communications]);

  return (
    <div className="space-y-6">
      {/* Header + Luxy Strip */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <LuxyAvatar size="md" />
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
              Centro de Comunicaciones y WhatsApp
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
              Prepará mensajes con plantillas para clientes y proveedores, evitá recordatorios duplicados y confirmá envíos reales.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 shrink-0 text-center tabular-nums">
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2">
            <div className="text-[11px] font-semibold text-slate-500">Total</div>
            <div className="text-base font-extrabold text-slate-900">{counts.total}</div>
          </div>
          <div className="rounded-xl bg-blue-50 border border-blue-200 px-3 py-2">
            <div className="text-[11px] font-semibold text-[#2563eb]">Preparados</div>
            <div className="text-base font-extrabold text-[#2563eb]">{counts.prepared}</div>
          </div>
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2">
            <div className="text-[11px] font-semibold text-emerald-800">Enviados</div>
            <div className="text-base font-extrabold text-emerald-800">{counts.sent}</div>
          </div>
        </div>
      </div>

      {/* Honest WhatsApp Confirmation Banner */}
      <div className="rounded-xl bg-amber-50/80 border border-amber-200 px-4 py-3 text-xs text-amber-950 flex items-start gap-2.5">
        <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
        <span>
          <strong>Control honesto de envíos:</strong> Abrir WhatsApp (<code>wa.me</code>) prepara la conversación en tu teléfono o WhatsApp Web y guarda el registro como <strong>Preparado</strong>. Ningún mensaje pasa a <strong>Enviado</strong> hasta que presiones <strong>Confirmar que fue enviado</strong>.
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Composer */}
        <section className="xl:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">Preparar nueva comunicación</h2>
            <span className="text-[11px] font-semibold text-slate-500">20 plantillas</span>
          </div>

          {/* Recipient Type Switch */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-xl bg-slate-100 p-1">
            {(
              [
                ['client', 'Cliente'],
                ['supplier', 'Proveedor'],
                ['staff', 'Personal'],
                ['general', 'General'],
              ] as const
            ).map(([t, lbl]) => (
              <button
                key={t}
                type="button"
                onClick={() => handleSwitchRecipientType(t)}
                className={`rounded-lg py-2 text-xs font-semibold min-h-[38px] cursor-pointer transition ${
                  recipientType === t
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {recipientType !== 'general' && (
            <div>
              <label
                htmlFor="comm-party-select"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {recipientType === 'client'
                  ? 'Seleccionar cliente (autocompleta datos)'
                  : recipientType === 'staff'
                    ? 'Seleccionar empleado del equipo'
                    : 'Seleccionar proveedor'}
              </label>
              <select
                id="comm-party-select"
                value={selectedPartyId}
                onChange={(e) => handleSelectParty(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
              >
                <option value="">— Cargar manualmente —</option>
                {recipientType === 'staff'
                  ? activeEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName} ({emp.jobRole})
                        {emp.phone ? ` · ${emp.phone}` : ' (sin tel.)'}
                      </option>
                    ))
                  : (recipientType === 'client' ? clients : suppliers).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                        {item.phone ? ` (${item.phone})` : ' (sin tel.)'}
                        {'balance' in item && item.balance > 0 ? ` · Debe $${item.balance}` : ''}
                      </option>
                    ))}
              </select>
            </div>
          )}

          {/* Template Selector */}
          {recipientType !== 'general' && (
            <div>
              <label
                htmlFor="comm-template-select"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Plantilla rápida ({availableTemplates.length})
              </label>
              <select
                id="comm-template-select"
                value={templateKey}
                onChange={(e) => applyTemplate(e.target.value as CommunicationTemplateKey)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
              >
                {availableTemplates.map((tpl) => (
                  <option key={tpl.key} value={tpl.key}>
                    {tpl.label} — {tpl.description}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="comm-recipient-input"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Destinatario *
              </label>
              <input
                id="comm-recipient-input"
                type="text"
                maxLength={120}
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="Nombre o razón social"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label
                htmlFor="comm-phone-input"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                WhatsApp / Teléfono
              </label>
              <input
                id="comm-phone-input"
                type="text"
                maxLength={40}
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value)}
                placeholder="+54 9 11..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="comm-channel-select"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Canal
              </label>
              <select
                id="comm-channel-select"
                value={channel}
                onChange={(e) => setChannel(e.target.value as CommunicationChannel)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm min-h-[44px]"
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Correo electrónico</option>
                <option value="internal">Registro interno</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="comm-subject-input"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Asunto / Motivo *
              </label>
              <input
                id="comm-subject-input"
                type="text"
                maxLength={160}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Ej: Recordatorio de saldo"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="comm-message-input"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Mensaje editable *
            </label>
            <textarea
              id="comm-message-input"
              rows={5}
              maxLength={1500}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Escribí o ajustá el texto del mensaje..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm leading-relaxed"
            />
          </div>

          <div>
            <label
              htmlFor="comm-notes-input"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Nota interna (opcional)
            </label>
            <input
              id="comm-notes-input"
              type="text"
              maxLength={400}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej: Acordado para el viernes por la tarde"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
            />
          </div>

          {duplicateMatch && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 space-y-2">
              <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Posible duplicado detectado (hace {duplicateMatch.hoursAgo} h)
              </div>
              <p className="text-xs text-amber-900">
                Ya existe un registro reciente ({COMMUNICATION_STATUS_META[duplicateMatch.record.status].label}) para <strong>{duplicateMatch.record.recipientName}</strong> con el mismo motivo.
              </p>
              <label className="flex items-center gap-2 text-xs font-semibold text-amber-950 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={overrideDuplicate}
                  onChange={(e) => setOverrideDuplicate(e.target.checked)}
                  className="h-4 w-4 rounded border-amber-400 text-[#2563eb]"
                />
                Confirmar nueva preparación de todas formas
              </label>
            </div>
          )}

          {formError && (
            <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
              {formError}
            </div>
          )}
          {formInfo && (
            <div role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800">
              {formInfo}
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePersistCommunication('draft', false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-[42px] cursor-pointer"
            >
              <FileText className="h-4 w-4" />
              Guardar borrador
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePersistCommunication('prepared', false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[42px] cursor-pointer"
            >
              <Send className="h-4 w-4" />
              Guardar preparado
            </button>
            {message.trim() && (
              <a
                href={whatsappPreview.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void handlePersistCommunication('prepared', true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 min-h-[42px]"
              >
                <MessageCircle className="h-4 w-4" />
                Abrir en WhatsApp
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </section>

        {/* Right Filterable History */}
        <section className="xl:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">
              Historial y seguimiento de mensajes
            </h2>
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-slate-400 shrink-0" />
              <select
                aria-label="Filtrar por estado"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as CommunicationStatus | 'all')}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[38px]"
              >
                <option value="all">Todos los estados</option>
                {(Object.keys(COMMUNICATION_STATUS_META) as CommunicationStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {COMMUNICATION_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 8 Category Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(COMMUNICATION_FILTER_LABELS) as CommunicationFilterTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterTab(tab)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold border cursor-pointer min-h-[34px] ${
                  filterTab === tab
                    ? 'bg-[#2563eb] text-white border-[#2563eb]'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {COMMUNICATION_FILTER_LABELS[tab]}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por destinatario, asunto o texto..."
              className="w-full rounded-xl border border-slate-300 pl-9 pr-4 py-2 text-xs min-h-[40px]"
            />
          </div>

          {filteredRecords.length === 0 ? (
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-8 text-center space-y-2">
              <div className="flex justify-center">
                <LuxyAvatar size="md" />
              </div>
              <p className="text-sm font-bold text-slate-800">
                No hay comunicaciones registradas en esta vista
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Elegí un cliente o proveedor a la izquierda, aplicá una de las 15 plantillas o traé un borrador directo desde Copiloto Luxy.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredRecords.map((rec) => {
                const statusMeta = COMMUNICATION_STATUS_META[rec.status];
                const wa = buildCommunicationWhatsAppUrl(rec.message, rec.recipientPhone);
                const canConfirm =
                  rec.status !== 'sent' &&
                  (!isCashier || rec.createdBy === userId);
                return (
                  <article key={rec.id} className="py-4 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            {rec.recipientName}
                          </span>
                          <span
                            className={`text-[11px] font-bold border rounded-lg px-2 py-0.5 ${STATUS_BADGE_CLASSES[statusMeta.tone]}`}
                          >
                            {statusMeta.label}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-500">
                            {COMMUNICATION_CATEGORY_LABELS[rec.category]}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-700 mt-0.5">
                          {rec.subject}
                        </div>
                      </div>
                      <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                        {formatDateTime(rec.confirmedSentAt || rec.updatedAt || rec.createdAt)}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 whitespace-pre-line bg-slate-50 rounded-xl p-3 border border-slate-200/70">
                      {rec.message}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[11px] text-slate-500">
                        {rec.recipientPhone ? `Tel: ${rec.recipientPhone}` : 'Sin teléfono'}
                        {rec.recipientEmail ? ` · ${rec.recipientEmail}` : ''}
                        {rec.confirmedSentAt ? ` · Envío confirmado ${formatDateTime(rec.confirmedSentAt)}` : ''}
                      </span>

                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={wa.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[34px]"
                        >
                          <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                          Abrir WhatsApp
                        </a>
                        {canConfirm && (
                          <button
                            type="button"
                            disabled={confirmBusyId === rec.id}
                            onClick={() => void handleConfirmSent(rec)}
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 min-h-[34px] cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {confirmBusyId === rec.id
                              ? 'Confirmando...'
                              : 'Confirmar que fue enviado'}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
