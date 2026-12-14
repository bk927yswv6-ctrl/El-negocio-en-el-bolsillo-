import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, testConnection } from './firebase/config';
import { logoutUser, syncUserProfile } from './firebase/authService';
import {
  listBusinessMembers,
  loadBusinessDetail,
  subscribeBusinessMemberSelf,
  subscribeUserMemberships,
} from './firebase/businessService';
import { subscribeCategories, subscribeProducts } from './firebase/productService';
import {
  fetchPreparedModuleCounts,
  subscribeClients,
  subscribeSuppliers,
} from './firebase/moduleReadinessService';
import { subscribeOrders, subscribeRecentSales } from './firebase/salesService';
import {
  subscribeCashSessions,
  subscribeExpenses,
  subscribePurchases,
} from './firebase/financeService';
import {
  subscribeAlerts,
  subscribeBusinessSubscription,
} from './firebase/stage6Service';
import {
  fetchAnalyticsPreference,
  subscribeShoppingList,
  subscribeSupplierSchedules,
  subscribeSupplyProfiles,
} from './firebase/stage65Service';
import { subscribeCommunications } from './firebase/stage7Service';
import {
  subscribeAttendanceRecords,
  subscribeEmployees,
  subscribeLaborEstimations,
  subscribeLaborScaleOverrides,
  subscribeStaffNotifications,
  subscribeStaffPayments,
  subscribeStaffRequests,
  subscribeStaffTaskTemplates,
  subscribeStaffTasks,
  subscribeWorkSchedules,
} from './firebase/staffService';
import {
  subscribeFiscalProfile,
  subscribeTaxObligations,
} from './firebase/financialIntelligenceService';
import {
  subscribeCompetitorPrices,
  subscribeMarketCompetitors,
} from './firebase/marketComparatorService';
import { buildCommunicationDedupSignature } from './domain/stage7Communications';
import {
  canAccessOperationalModules,
  canViewStaffEconomics,
  type AnalyticsPreference,
  type AttendanceRecord,
  type Business,
  type BusinessAlertRecord,
  type BusinessFiscalProfile,
  type BusinessMember,
  type BusinessSettings,
  type BusinessSubscription,
  type CashMovement,
  type CashSession,
  type Category,
  type Client,
  type CommunicationRecord,
  type CompetitorPriceEntry,
  type Employee,
  type Expense,
  type LaborScaleOverride,
  type MarketCompetitor,
  type MemberRole,
  type OfficialSubscriptionPlanId,
  type Order,
  type PreparedModuleCounts,
  type Product,
  type Purchase,
  type Sale,
  type SaleItem,
  type ShoppingListItem,
  type StaffLaborEstimation,
  type StaffNotification,
  type StaffPayment,
  type StaffRequest,
  type StaffTask,
  type StaffTaskTemplate,
  type Supplier,
  type SupplierSchedule,
  type SupplyConsumptionProfile,
  type TaxObligationRecord,
  type UserMembershipIndex,
  type WorkSchedule,
} from './domain/types';
import { computeDashboardMetrics, roundMoney } from './domain/validation';
import { extractSalePaymentEntries } from './domain/paymentAccounts';
import { getTodayIsoDate, type ValidatedSaleInput } from './domain/stage2Validation';
import {
  generateSmartAlertCandidates,
  mergeAlertsWithPersistedState,
} from './domain/stage6Alerts';
import type { CopilotCommunicationDraft } from './domain/stage6Copilot';
import { generateIsolatedTestSalesScenario } from './domain/stage65Intelligence';
import { formatIsoDateLocal, getMondayIso } from './domain/stage65Purchasing';
import { STAFF_PLAN_LIMITS } from './domain/stage7Plans';
import {
  appendScheduleChangeHistory,
  buildAttendanceCheckOutMetrics,
  computeLateMinutes,
  mergeTaskTemplates,
  resolveAttendanceCorrection,
} from './domain/stage9Staff';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthView } from './components/AuthView';
import {
  BusinessOnboardingView,
  BusinessSwitcherModal,
} from './components/BusinessOnboardingView';
import { AppShell, type AppTab } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { ProductsView } from './components/ProductsView';
import {
  BulkPriceModal,
  CategoriesModal,
  ConfirmDeleteProductModal,
  MovementsHistoryModal,
  ProductFormModal,
  StockAdjustModal,
} from './components/ProductModals';
import { SalesPosView } from './components/SalesPosView';
import { CashFinanceView } from './components/CashFinanceView';
import { ReportsFinanceView } from './components/ReportsFinanceView';
import { PreparedModulesView } from './components/PreparedModulesView';
import { ImportProductsModal } from './components/ImportProductsModal';
import { PrintLabelsModal } from './components/PrintLabelsModal';
import { CopilotView } from './components/CopilotView';
import { AlertsCenterView } from './components/AlertsCenterView';
import { SubscriptionsAuditView } from './components/SubscriptionsAuditView';
import { HelpCenterView } from './components/HelpCenterView';
import {
  FinancialIntelligenceView,
  type FinancialIsolatedHandlers,
} from './components/FinancialIntelligenceView';
import { BusinessHealthView } from './components/BusinessHealthView';
import { computeBusinessHealthReport } from './domain/businessHealth';
import { CommercialIntelligenceView } from './components/CommercialIntelligenceView';
import { PurchasingPlannerView } from './components/PurchasingPlannerView';
import { CommunicationsCenterView } from './components/CommunicationsCenterView';
import {
  StaffManagementView,
  type StaffIsolatedHandlers,
} from './components/StaffManagementView';
import { SplashScreen } from './components/SplashScreen';
import {
  NavigationBackProvider,
  useRegisterLevel3Back,
} from './components/NavigationBackContext';
import { useStage8Navigation } from './components/useStage8Navigation';
import { isPrimaryTab, type NavTabId } from './domain/stage8Navigation';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useOfflineContingency } from './hooks/useOfflineContingency';
import { OfflineContingencyModal } from './components/OfflineContingencyModal';

const ACTIVE_BUSINESS_STORAGE_KEY = 'enb_active_business_id';

function PersistentLevel1Slot({
  active,
  children,
}: {
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={active ? 'block' : 'hidden'}
      aria-hidden={!active}
      inert={!active ? true : undefined}
    >
      {children}
    </div>
  );
}

function AppContent() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [verificationTick, setVerificationTick] = useState(0);

  const [memberships, setMemberships] = useState<UserMembershipIndex[]>([]);
  const [membershipsLoaded, setMembershipsLoaded] = useState(false);
  const [liveMemberSelf, setLiveMemberSelf] = useState<BusinessMember | null | undefined>(undefined);
  const [activeBusinessId, setActiveBusinessId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_BUSINESS_STORAGE_KEY);
    } catch {
      return null;
    }
  });

  const [business, setBusiness] = useState<Business | null>(null);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [cashSessions, setCashSessions] = useState<CashSession[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [moduleCounts, setModuleCounts] = useState<PreparedModuleCounts | null>(null);
  const [persistedAlerts, setPersistedAlerts] = useState<BusinessAlertRecord[]>([]);
  const [subscription, setSubscription] = useState<BusinessSubscription | null>(null);
  const [memberCount, setMemberCount] = useState(1);
  const [supplierSchedules, setSupplierSchedules] = useState<SupplierSchedule[]>([]);
  const [shoppingList, setShoppingList] = useState<ShoppingListItem[]>([]);
  const [supplyProfiles, setSupplyProfiles] = useState<SupplyConsumptionProfile[]>([]);
  const [analyticsPref, setAnalyticsPref] = useState<AnalyticsPreference | null>(null);
  const [communications, setCommunications] = useState<CommunicationRecord[]>([]);
  const [pendingCommDraft, setPendingCommDraft] = useState<CopilotCommunicationDraft | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [workSchedules, setWorkSchedules] = useState<WorkSchedule[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [staffRequests, setStaffRequests] = useState<StaffRequest[]>([]);
  const [staffTasks, setStaffTasks] = useState<StaffTask[]>([]);
  const [staffTaskTemplates, setStaffTaskTemplates] = useState<StaffTaskTemplate[]>([]);
  const [staffPayments, setStaffPayments] = useState<StaffPayment[]>([]);
  const [staffNotifications, setStaffNotifications] = useState<StaffNotification[]>([]);
  const [staffLaborEstimations, setStaffLaborEstimations] = useState<StaffLaborEstimation[]>([]);
  const [laborScaleOverrides, setLaborScaleOverrides] = useState<LaborScaleOverride[]>([]);
  const [fiscalProfile, setFiscalProfile] = useState<BusinessFiscalProfile | null>(null);
  const [taxObligations, setTaxObligations] = useState<TaxObligationRecord[]>([]);
  const [marketCompetitors, setMarketCompetitors] = useState<MarketCompetitor[]>([]);
  const [competitorPrices, setCompetitorPrices] = useState<CompetitorPriceEntry[]>([]);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  // Product Modals state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [stockModalProduct, setStockModalProduct] = useState<Product | null>(null);
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null);
  const [bulkPriceOpen, setBulkPriceOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [movementsOpen, setMovementsOpen] = useState(false);
  const [importCsvOpen, setImportCsvOpen] = useState(false);
  const [printLabelsOpen, setPrintLabelsOpen] = useState(false);
  const [offlineCenterOpen, setOfflineCenterOpen] = useState(false);
  const isOnline = useOnlineStatus();

  const {
    activeTab,
    navState,
    transitionDirection,
    transitionNonce,
    navigateToTab,
    navigateBack,
  } = useStage8Navigation({
    initialTab: 'dashboard',
    resetKey: activeBusinessId,
  });

  useRegisterLevel3Back(switcherOpen, 'app-business-switcher', () =>
    setSwitcherOpen(false)
  );
  useRegisterLevel3Back(productModalOpen, 'app-product-modal', () => {
    setProductModalOpen(false);
    setEditingProduct(null);
  });
  useRegisterLevel3Back(Boolean(stockModalProduct), 'app-stock-modal', () =>
    setStockModalProduct(null)
  );
  useRegisterLevel3Back(Boolean(deletingProduct), 'app-delete-product-modal', () =>
    setDeletingProduct(null)
  );
  useRegisterLevel3Back(bulkPriceOpen, 'app-bulk-price-modal', () =>
    setBulkPriceOpen(false)
  );
  useRegisterLevel3Back(categoriesOpen, 'app-categories-modal', () =>
    setCategoriesOpen(false)
  );
  useRegisterLevel3Back(movementsOpen, 'app-movements-modal', () =>
    setMovementsOpen(false)
  );
  useRegisterLevel3Back(importCsvOpen, 'app-import-csv-modal', () =>
    setImportCsvOpen(false)
  );
  useRegisterLevel3Back(printLabelsOpen, 'app-print-labels-modal', () =>
    setPrintLabelsOpen(false)
  );

  if (fatalError) {
    throw fatalError;
  }

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setMemberships([]);
        setMembershipsLoaded(false);
        setLiveMemberSelf(undefined);
        setBusiness(null);
        setSettings(null);
        setProducts([]);
        setCategories([]);
        setClients([]);
        setSuppliers([]);
        setSales([]);
        setOrders([]);
        setCashSessions([]);
        setPurchases([]);
        setExpenses([]);
        setModuleCounts(null);
        setPersistedAlerts([]);
        setSubscription(null);
        setMemberCount(1);
        setSupplierSchedules([]);
        setShoppingList([]);
        setSupplyProfiles([]);
        setAnalyticsPref(null);
        setCommunications([]);
        setPendingCommDraft(null);
        setEmployees([]);
        setWorkSchedules([]);
        setAttendanceRecords([]);
        setStaffRequests([]);
        setStaffTasks([]);
        setStaffTaskTemplates([]);
        setStaffPayments([]);
        setStaffNotifications([]);
        setStaffLaborEstimations([]);
        setLaborScaleOverrides([]);
        setFiscalProfile(null);
        setTaxObligations([]);
        setMarketCompetitors([]);
        setCompetitorPrices([]);
        setFatalError(null);
      }
    });
    return unsub;
  }, []);

  const uid = user?.uid ?? null;
  const isVerified = Boolean(user?.emailVerified);

  // Sync user profile and subscribe to memberships once verified
  useEffect(() => {
    if (!authReady || !uid || !isVerified || !user) return;
    syncUserProfile(user).catch((err) => {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    });

    const unsub = subscribeUserMemberships(
      uid,
      (list) => {
        setMemberships(list.filter((m) => m.active));
        setMembershipsLoaded(true);
      },
      (err) => setFatalError(err)
    );
    return unsub;
  }, [authReady, uid, isVerified, user, verificationTick]);

  // Keep activeBusinessId synchronized with available memberships
  useEffect(() => {
    if (!membershipsLoaded) return;
    if (memberships.length === 0) {
      setActiveBusinessId(null);
      return;
    }
    const stillValid = memberships.some((m) => m.businessId === activeBusinessId);
    if (!stillValid) {
      const nextId = memberships[0].businessId;
      setActiveBusinessId(nextId);
      try {
        localStorage.setItem(ACTIVE_BUSINESS_STORAGE_KEY, nextId);
      } catch {
        // ignore storage restrictions
      }
    }
  }, [memberships, membershipsLoaded, activeBusinessId]);

  const selectBusiness = useCallback((id: string) => {
    setActiveBusinessId(id);
    try {
      localStorage.setItem(ACTIVE_BUSINESS_STORAGE_KEY, id);
    } catch {
      // ignore
    }
  }, []);

  const refreshBusinessDetail = useCallback(async () => {
    if (!activeBusinessId) return;
    const detail = await loadBusinessDetail(activeBusinessId);
    setBusiness(detail.business);
    setSettings(detail.settings);
  }, [activeBusinessId]);

  const refreshCounts = useCallback(async () => {
    if (!activeBusinessId) return;
    const counts = await fetchPreparedModuleCounts(activeBusinessId);
    setModuleCounts(counts);
  }, [activeBusinessId]);

  // Live authoritative RBAC subscription on /businesses/{activeBusinessId}/members/{uid}
  useEffect(() => {
    if (!authReady || !uid || !isVerified || !activeBusinessId) {
      setLiveMemberSelf(undefined);
      return;
    }
    setLiveMemberSelf(undefined);
    const unsub = subscribeBusinessMemberSelf(
      activeBusinessId,
      uid,
      (member) => {
        setLiveMemberSelf(member);
        if (!member || !member.active) {
          setMemberships((prev) => prev.filter((m) => m.businessId !== activeBusinessId));
          setBusiness(null);
          setSettings(null);
        }
      },
      () => {
        // Ignore transient offline reads; if permission-denied, revoke access cleanly
        setLiveMemberSelf(undefined);
      }
    );
    return unsub;
  }, [authReady, uid, isVerified, activeBusinessId]);

  const activeMembership = useMemo(
    () => memberships.find((m) => m.businessId === activeBusinessId) ?? null,
    [memberships, activeBusinessId]
  );
  const activeRole =
    liveMemberSelf && liveMemberSelf.active && liveMemberSelf.businessId === activeBusinessId
      ? liveMemberSelf.role
      : liveMemberSelf === null || (liveMemberSelf && !liveMemberSelf.active)
        ? null
        : (activeMembership?.role ?? null);
  const hasOperationalAccess = activeRole ? canAccessOperationalModules(activeRole) : false;

  // Enforce strict role landing & route isolation for 'employee'
  useEffect(() => {
    if (!activeRole) return;
    if (
      !canAccessOperationalModules(activeRole) &&
      activeTab !== 'staff' &&
      activeTab !== 'copilot' &&
      activeTab !== 'help'
    ) {
      navigateToTab('staff');
    }
  }, [activeRole, activeTab, navigateToTab]);

  // Subscribe to business collections when activeBusinessId & role are ready
  useEffect(() => {
    if (!authReady || !uid || !isVerified || !activeBusinessId || !activeRole) return;

    let cancelled = false;
    const isOperational = canAccessOperationalModules(activeRole);
    setLoadingProducts(isOperational);

    refreshBusinessDetail().catch((err) => {
      if (!cancelled) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      }
    });

    const handleSubError = (err: Error) => {
      if (!cancelled) setFatalError(err);
    };

    const unsubSubscription = subscribeBusinessSubscription(
      activeBusinessId,
      setSubscription,
      (err) => console.warn('Suscripción:', err.message)
    );

    const unsubEmployees = subscribeEmployees(
      activeBusinessId,
      activeRole,
      uid,
      setEmployees,
      (err) => console.warn('Personal:', err.message)
    );
    const unsubWorkSchedules = subscribeWorkSchedules(
      activeBusinessId,
      activeRole,
      uid,
      setWorkSchedules,
      (err) => console.warn('Horarios:', err.message)
    );
    const unsubAttendance = subscribeAttendanceRecords(
      activeBusinessId,
      activeRole,
      uid,
      setAttendanceRecords,
      (err) => console.warn('Asistencia:', err.message)
    );
    const unsubStaffRequests = subscribeStaffRequests(
      activeBusinessId,
      activeRole,
      uid,
      setStaffRequests,
      (err) => console.warn('Solicitudes personal:', err.message)
    );
    const unsubStaffTasks = subscribeStaffTasks(
      activeBusinessId,
      activeRole,
      uid,
      setStaffTasks,
      (err) => console.warn('Tareas personal:', err.message)
    );
    const unsubStaffTaskTemplates = subscribeStaffTaskTemplates(
      activeBusinessId,
      activeRole,
      setStaffTaskTemplates,
      (err) => console.warn('Plantillas personal:', err.message)
    );
    const unsubStaffPayments = subscribeStaffPayments(
      activeBusinessId,
      activeRole,
      setStaffPayments,
      (err) => console.warn('Pagos personal:', err.message)
    );
    const unsubStaffNotifications = subscribeStaffNotifications(
      activeBusinessId,
      activeRole,
      uid,
      setStaffNotifications,
      (err) => console.warn('Notificaciones personal:', err.message)
    );
    const unsubLaborEstimations = subscribeLaborEstimations(
      activeBusinessId,
      activeRole,
      setStaffLaborEstimations,
      (err) => console.warn('Estimaciones laborales:', err.message)
    );
    const unsubLaborScaleOverrides = subscribeLaborScaleOverrides(
      activeBusinessId,
      activeRole,
      setLaborScaleOverrides,
      (err) => console.warn('Escalas locales:', err.message)
    );

    if (!isOperational) {
      setProducts([]);
      setCategories([]);
      setClients([]);
      setSuppliers([]);
      setSales([]);
      setOrders([]);
      setCashSessions([]);
      setPurchases([]);
      setExpenses([]);
      setModuleCounts(null);
      setPersistedAlerts([]);
      setSupplierSchedules([]);
      setShoppingList([]);
      setSupplyProfiles([]);
      setAnalyticsPref(null);
      setCommunications([]);
      setFiscalProfile(null);
      setTaxObligations([]);
      setMarketCompetitors([]);
      setCompetitorPrices([]);
      setLoadingProducts(false);

      return () => {
        cancelled = true;
        unsubSubscription();
        unsubEmployees();
        unsubWorkSchedules();
        unsubAttendance();
        unsubStaffRequests();
        unsubStaffTasks();
        unsubStaffTaskTemplates();
        unsubStaffPayments();
        unsubStaffNotifications();
        unsubLaborEstimations();
        unsubLaborScaleOverrides();
      };
    }

    refreshCounts().catch((err) => {
      if (!cancelled) {
        console.warn('Error cargando conteos de módulos:', err);
      }
    });

    const unsubProducts = subscribeProducts(
      activeBusinessId,
      (list) => {
        setProducts(list);
        setLoadingProducts(false);
      },
      handleSubError
    );
    const unsubCategories = subscribeCategories(activeBusinessId, setCategories, handleSubError);
    const unsubClients = subscribeClients(activeBusinessId, setClients, handleSubError);
    const unsubSuppliers = subscribeSuppliers(activeBusinessId, setSuppliers, handleSubError);
    const unsubSales = subscribeRecentSales(activeBusinessId, setSales, handleSubError);
    const unsubOrders = subscribeOrders(activeBusinessId, setOrders, handleSubError);
    const unsubCash = subscribeCashSessions(activeBusinessId, setCashSessions, handleSubError);
    const unsubPurchases = subscribePurchases(activeBusinessId, setPurchases, handleSubError);
    const unsubExpenses = subscribeExpenses(activeBusinessId, setExpenses, handleSubError);
    const unsubAlerts = subscribeAlerts(
      activeBusinessId,
      setPersistedAlerts,
      (err) => console.warn('Alertas:', err.message)
    );
    const unsubSchedules = subscribeSupplierSchedules(
      activeBusinessId,
      setSupplierSchedules,
      (err) => console.warn('Calendario de proveedores:', err.message)
    );
    const unsubShopping = subscribeShoppingList(
      activeBusinessId,
      setShoppingList,
      (err) => console.warn('Lista de compras:', err.message)
    );
    const unsubSupplyProfiles = subscribeSupplyProfiles(
      activeBusinessId,
      setSupplyProfiles,
      (err) => console.warn('Consumos de insumos:', err.message)
    );
    const unsubCommunications = subscribeCommunications(
      activeBusinessId,
      setCommunications,
      (err) => console.warn('Comunicaciones:', err.message)
    );
    const unsubFiscalProfile = subscribeFiscalProfile(
      activeBusinessId,
      setFiscalProfile,
      (err) => console.warn('Perfil fiscal:', err.message)
    );
    const unsubTaxObligations = subscribeTaxObligations(
      activeBusinessId,
      setTaxObligations,
      (err) => console.warn('Vencimientos fiscales:', err.message)
    );
    const unsubMarketCompetitors = subscribeMarketCompetitors(
      activeBusinessId,
      setMarketCompetitors,
      (err) => console.warn('Competidores de mercado:', err.message)
    );
    const unsubCompetitorPrices = subscribeCompetitorPrices(
      activeBusinessId,
      setCompetitorPrices,
      (err) => console.warn('Precios de mercado:', err.message)
    );

    fetchAnalyticsPreference(activeBusinessId, uid)
      .then((pref) => {
        if (!cancelled) setAnalyticsPref(pref);
      })
      .catch(() => {
        // non-fatal
      });

    listBusinessMembers(activeBusinessId)
      .then((list) => {
        if (!cancelled) {
          setMemberCount(Math.max(1, list.filter((m) => m.active).length));
        }
      })
      .catch(() => {
        // non-fatal
      });

    return () => {
      cancelled = true;
      unsubProducts();
      unsubCategories();
      unsubClients();
      unsubSuppliers();
      unsubSales();
      unsubOrders();
      unsubCash();
      unsubPurchases();
      unsubExpenses();
      unsubAlerts();
      unsubSubscription();
      unsubSchedules();
      unsubShopping();
      unsubSupplyProfiles();
      unsubCommunications();
      unsubFiscalProfile();
      unsubTaxObligations();
      unsubMarketCompetitors();
      unsubCompetitorPrices();
      unsubEmployees();
      unsubWorkSchedules();
      unsubAttendance();
      unsubStaffRequests();
      unsubStaffTasks();
      unsubStaffTaskTemplates();
      unsubStaffPayments();
      unsubStaffNotifications();
      unsubLaborEstimations();
      unsubLaborScaleOverrides();
    };
  }, [authReady, uid, isVerified, activeBusinessId, activeRole, refreshBusinessDetail, refreshCounts]);

  const openCashSession = useMemo(
    () => cashSessions.find((s) => s.status === 'open') ?? null,
    [cashSessions]
  );

  const offlineController = useOfflineContingency({
    businessId: business?.id ?? null,
    businessName: business?.name ?? '',
    currency: business?.currency ?? 'ARS',
    lowStockThreshold: business?.lowStockThreshold ?? 5,
    userId: uid,
    role: activeRole ?? undefined,
    isOnline,
    products,
    clients,
    openCashSession,
    onSyncCompleted: refreshCounts,
  });

  const salesWithProvisionalOffline = useMemo(
    () => [...offlineController.provisionalPendingSales, ...sales],
    [offlineController.provisionalPendingSales, sales]
  );

  const lowStockAlertCount = useMemo(() => {
    if (!business || !hasOperationalAccess) return 0;
    const metrics = computeDashboardMetrics(products, business.lowStockThreshold);
    return metrics.outOfStockCount + metrics.lowStockCount;
  }, [products, business, hasOperationalAccess]);

  const effectiveModuleCounts = useMemo<PreparedModuleCounts>(
    () =>
      moduleCounts ?? {
        clients: clients.length,
        suppliers: suppliers.length,
        sales: sales.length,
        cashSessions: cashSessions.length,
        purchases: purchases.length,
        expenses: expenses.length,
        orders: orders.length,
      },
    [
      moduleCounts,
      clients.length,
      suppliers.length,
      sales.length,
      cashSessions.length,
      purchases.length,
      expenses.length,
      orders.length,
    ]
  );

  const mergedAlerts = useMemo(() => {
    if (!business || !hasOperationalAccess) return [];
    const candidates = generateSmartAlertCandidates({
      products,
      clients,
      expenses,
      purchases,
      orders,
      cashSessions,
      sales,
      subscription,
      memberCount,
      lowStockThreshold: business.lowStockThreshold,
      currency: business.currency,
      staffRequests,
      staffTasks,
      attendanceRecords,
      taxObligations,
    });
    return mergeAlertsWithPersistedState(candidates, persistedAlerts);
  }, [
    business,
    hasOperationalAccess,
    products,
    clients,
    expenses,
    purchases,
    orders,
    cashSessions,
    sales,
    subscription,
    memberCount,
    persistedAlerts,
    staffRequests,
    staffTasks,
    attendanceRecords,
    taxObligations,
  ]);

  const unreadAlertCount = useMemo(
    () => mergedAlerts.filter((a) => a.status === 'unread').length,
    [mergedAlerts]
  );

  const [pendingLuxyQuestion, setPendingLuxyQuestion] = useState<string | null>(null);

  const businessHealthReport = useMemo(() => {
    if (!business || !hasOperationalAccess) return null;
    const canSeePayroll = canViewStaffEconomics(activeMembership?.role);
    return computeBusinessHealthReport({
      business,
      products,
      sales,
      expenses,
      purchases,
      clients,
      cashSessions,
      supplierSchedules,
      taxObligations,
      fiscalProfile,
      employees,
      attendanceRecords,
      staffTasks,
      staffRequests,
      staffPayments: canSeePayroll ? staffPayments : [],
      competitors: marketCompetitors,
      competitorPrices,
      canViewPayroll: canSeePayroll,
      pendingOfflineCount: offlineController.pendingCount,
    });
  }, [
    business,
    hasOperationalAccess,
    activeMembership?.role,
    products,
    sales,
    expenses,
    purchases,
    clients,
    cashSessions,
    supplierSchedules,
    taxObligations,
    fiscalProfile,
    employees,
    attendanceRecords,
    staffTasks,
    staffRequests,
    staffPayments,
    marketCompetitors,
    competitorPrices,
    offlineController.pendingCount,
  ]);

  const handleOpenCommunicationDraft = useCallback(
    (draft: CopilotCommunicationDraft) => {
      setPendingCommDraft(draft);
      navigateToTab('communications');
    },
    [navigateToTab]
  );

  if (!authReady) {
    return (
      <SplashScreen
        stageLabel="Iniciando sesión segura..."
        progressPct={25}
      />
    );
  }

  if (!user) {
    return (
      <AuthView
        unverifiedUser={null}
        onVerificationConfirmed={async () => {
          setVerificationTick((v) => v + 1);
        }}
      />
    );
  }

  if (!user.emailVerified) {
    return (
      <AuthView
        unverifiedUser={user}
        onVerificationConfirmed={async () => {
          setUser(auth.currentUser);
          setVerificationTick((v) => v + 1);
        }}
      />
    );
  }

  if (!membershipsLoaded) {
    return (
      <SplashScreen
        stageLabel="Cargando tus comercios..."
        progressPct={60}
      />
    );
  }

  if (memberships.length === 0) {
    return (
      <BusinessOnboardingView
        user={user}
        onCreated={(id) => {
          selectBusiness(id);
        }}
      />
    );
  }

  if (!business || !activeMembership) {
    return (
      <SplashScreen
        stageLabel={`Abriendo ${activeMembership?.businessName || 'tu comercio'}...`}
        progressPct={88}
      />
    );
  }

  return (
    <>
      <AppShell
        user={user}
        business={business}
        role={activeMembership.role}
        activeTab={activeTab}
        navState={navState}
        transitionDirection={transitionDirection}
        transitionNonce={transitionNonce}
        lowStockAlertCount={lowStockAlertCount}
        unreadAlertCount={unreadAlertCount}
        onSelectTab={navigateToTab}
        onNavigateBack={navigateBack}
        onOpenBusinessSwitcher={() => setSwitcherOpen(true)}
        onLogout={() => void logoutUser()}
        networkStatus={offlineController.networkStatus}
        pendingOfflineCount={offlineController.pendingCount}
        conflictOfflineCount={offlineController.conflictCount}
        errorOfflineCount={offlineController.errorCount}
        onOpenOfflineCenter={() => setOfflineCenterOpen(true)}
      >
        {/* Level 1 views stay mounted per business so searches, filters, sub-tabs & scroll survive swipes */}
        {hasOperationalAccess && (
          <div key={business.id}>
            <PersistentLevel1Slot active={activeTab === 'dashboard'}>
              <DashboardView
                business={business}
                role={activeMembership.role}
                products={products}
                sales={sales}
                cashSessions={cashSessions}
                orders={orders}
                expenses={expenses}
                moduleCounts={effectiveModuleCounts}
                unreadAlertCount={unreadAlertCount}
                loadingProducts={loadingProducts}
                healthReport={businessHealthReport}
                onNavigateTab={navigateToTab}
                onQuickNewProduct={() => {
                  setEditingProduct(null);
                  setProductModalOpen(true);
                }}
                onQuickBulkPrice={() => setBulkPriceOpen(true)}
                onQuickAdjustStock={(product) => setStockModalProduct(product)}
              />
            </PersistentLevel1Slot>

            <PersistentLevel1Slot active={activeTab === 'products'}>
              <ProductsView
                business={business}
                role={activeMembership.role}
                products={products}
                categories={categories}
                loading={loadingProducts}
                onNewProduct={() => {
                  setEditingProduct(null);
                  setProductModalOpen(true);
                }}
                onEditProduct={(product) => {
                  setEditingProduct(product);
                  setProductModalOpen(true);
                }}
                onAdjustStock={(product) => setStockModalProduct(product)}
                onDeleteProduct={(product) => setDeletingProduct(product)}
                onOpenBulkPrice={() => setBulkPriceOpen(true)}
                onOpenCategories={() => setCategoriesOpen(true)}
                onOpenMovements={() => setMovementsOpen(true)}
                onOpenImportCsv={() => setImportCsvOpen(true)}
                onOpenPrintLabels={() => setPrintLabelsOpen(true)}
              />
            </PersistentLevel1Slot>

            <PersistentLevel1Slot active={activeTab === 'sales'}>
              <SalesPosView
                business={business}
                userId={user.uid}
                role={activeMembership.role}
                products={offlineController.effectiveProducts}
                categories={categories}
                clients={clients}
                employees={employees}
                sales={salesWithProvisionalOffline}
                orders={orders}
                openCashSession={openCashSession}
                isOnline={isOnline}
                onQueueOfflineSale={offlineController.queueSaleOffline}
                onOpenOfflineCenter={() => setOfflineCenterOpen(true)}
                onNavigateTab={navigateToTab}
                onRefreshCounts={refreshCounts}
              />
            </PersistentLevel1Slot>

            <PersistentLevel1Slot active={activeTab === 'cash'}>
              <CashFinanceView
                business={business}
                userId={user.uid}
                userDisplayName={user.displayName || user.email || undefined}
                role={activeMembership.role}
                products={offlineController.effectiveProducts}
                suppliers={suppliers}
                cashSessions={cashSessions}
                purchases={purchases}
                expenses={expenses}
                sales={salesWithProvisionalOffline}
                isOnline={isOnline}
                onQueueOfflineCashMovement={offlineController.queueCashMovementOffline}
                onQueueOfflineExpense={offlineController.queueExpenseOffline}
                onOpenOfflineCenter={() => setOfflineCenterOpen(true)}
                onRefreshCounts={refreshCounts}
                onNavigateTab={navigateToTab}
              />
            </PersistentLevel1Slot>

            <PersistentLevel1Slot active={activeTab === 'more'}>
              <PreparedModulesView
                business={business}
                settings={settings}
                userId={user.uid}
                role={activeMembership.role}
                clients={clients}
                suppliers={suppliers}
                categories={categories}
                products={products}
                sales={sales}
                purchases={purchases}
                expenses={expenses}
                orders={orders}
                openCashSession={openCashSession}
                onBusinessUpdated={refreshBusinessDetail}
                onCountsRefresh={refreshCounts}
                onNavigateTab={navigateToTab}
                onOpenCommunicationDraft={handleOpenCommunicationDraft}
              />
            </PersistentLevel1Slot>
          </div>
        )}

        {/* Level 2 secondary views */}
        {hasOperationalAccess && activeTab === 'reports' && (
          <ReportsFinanceView
            business={business}
            settings={settings}
            role={activeMembership.role}
            products={products}
            sales={sales}
            purchases={purchases}
            expenses={expenses}
            clients={clients}
            cashSessions={cashSessions}
            employees={canViewStaffEconomics(activeMembership.role) ? employees : []}
            onNavigateTab={navigateToTab}
          />
        )}

        {hasOperationalAccess && activeTab === 'finances' && (
          <FinancialIntelligenceView
            business={business}
            userId={user.uid}
            role={activeMembership.role}
            products={products}
            sales={sales}
            cashSessions={cashSessions}
            purchases={purchases}
            expenses={expenses}
            supplierSchedules={supplierSchedules}
            clients={clients}
            staffPayments={canViewStaffEconomics(activeMembership.role) ? staffPayments : []}
            fiscalProfile={fiscalProfile}
            taxObligations={taxObligations}
            onNavigateTab={navigateToTab}
          />
        )}

        {hasOperationalAccess && activeTab === 'health' && businessHealthReport && (
          <BusinessHealthView
            business={business}
            role={activeMembership.role}
            report={businessHealthReport}
            onNavigateTab={navigateToTab}
            onAskLuxyAboutHealth={() => {
              setPendingLuxyQuestion('¿Cómo viene la salud general de mi negocio?');
              navigateToTab('copilot');
            }}
          />
        )}

        {hasOperationalAccess && activeTab === 'intelligence' && (
          <CommercialIntelligenceView
            business={business}
            userId={user.uid}
            role={activeMembership.role}
            sales={sales}
            products={products}
            clients={clients}
            initialPreference={analyticsPref}
            suppliers={suppliers}
            schedules={supplierSchedules}
            supplyProfiles={supplyProfiles}
            shoppingList={shoppingList}
            competitors={marketCompetitors}
            competitorPrices={competitorPrices}
            onOpenCommunicationDraft={handleOpenCommunicationDraft}
          />
        )}

        {hasOperationalAccess && activeTab === 'purchasing' && (
          <PurchasingPlannerView
            business={business}
            userId={user.uid}
            role={activeMembership.role}
            products={products}
            suppliers={suppliers}
            purchases={purchases}
            sales={sales}
            schedules={supplierSchedules}
            shoppingList={shoppingList}
            supplyProfiles={supplyProfiles}
            openCashSession={openCashSession}
            onRefreshCounts={refreshCounts}
          />
        )}

        {activeTab === 'staff' && (
          <StaffManagementView
            business={business}
            userId={user.uid}
            userDisplayName={user.displayName || user.email || 'Usuario'}
            role={activeMembership.role}
            subscription={subscription}
            employees={employees}
            schedules={workSchedules}
            attendanceRecords={attendanceRecords}
            requests={staffRequests}
            tasks={staffTasks}
            taskTemplates={staffTaskTemplates}
            payments={staffPayments}
            laborEstimations={canViewStaffEconomics(activeMembership.role) ? staffLaborEstimations : []}
            laborScaleOverrides={canViewStaffEconomics(activeMembership.role) ? laborScaleOverrides : []}
            notifications={staffNotifications}
            sales={sales}
            openCashSession={openCashSession}
            onNavigateTab={navigateToTab}
            onOpenCommunicationDraft={
              hasOperationalAccess ? handleOpenCommunicationDraft : undefined
            }
          />
        )}

        {activeTab === 'copilot' && (
          <CopilotView
            business={business}
            products={hasOperationalAccess ? products : []}
            sales={hasOperationalAccess ? sales : []}
            expenses={hasOperationalAccess ? expenses : []}
            purchases={hasOperationalAccess ? purchases : []}
            clients={hasOperationalAccess ? clients : []}
            orders={hasOperationalAccess ? orders : []}
            cashSessions={hasOperationalAccess ? cashSessions : []}
            alerts={mergedAlerts}
            suppliers={hasOperationalAccess ? suppliers : []}
            supplierSchedules={hasOperationalAccess ? supplierSchedules : []}
            shoppingList={hasOperationalAccess ? shoppingList : []}
            communications={hasOperationalAccess ? communications : []}
            role={activeMembership.role}
            userId={user.uid}
            employees={employees}
            workSchedules={workSchedules}
            attendanceRecords={attendanceRecords}
            staffRequests={staffRequests}
            staffTasks={staffTasks}
            staffPayments={canViewStaffEconomics(activeMembership.role) ? staffPayments : []}
            fiscalProfile={hasOperationalAccess ? fiscalProfile : null}
            taxObligations={hasOperationalAccess ? taxObligations : []}
            marketCompetitors={hasOperationalAccess ? marketCompetitors : []}
            competitorPrices={hasOperationalAccess ? competitorPrices : []}
            supplyProfiles={hasOperationalAccess ? supplyProfiles : []}
            pendingOfflineCount={offlineController.pendingCount}
            initialQuestion={pendingLuxyQuestion}
            onConsumeInitialQuestion={() => setPendingLuxyQuestion(null)}
            onNavigateTab={navigateToTab}
            onOpenCommunicationDraft={
              hasOperationalAccess ? handleOpenCommunicationDraft : undefined
            }
          />
        )}

        {hasOperationalAccess && activeTab === 'communications' && (
          <CommunicationsCenterView
            business={business}
            userId={user.uid}
            role={activeMembership.role}
            clients={clients}
            suppliers={suppliers}
            products={products}
            orders={orders}
            employees={employees}
            communications={communications}
            initialDraft={pendingCommDraft}
            onConsumeInitialDraft={() => setPendingCommDraft(null)}
          />
        )}

        {hasOperationalAccess && activeTab === 'alerts' && (
          <AlertsCenterView
            business={business}
            alerts={mergedAlerts}
            onNavigateTab={navigateToTab}
          />
        )}

        {hasOperationalAccess && activeTab === 'plans' && (
          <SubscriptionsAuditView
            business={business}
            userId={user.uid}
            role={activeMembership.role}
            productCount={products.length}
            memberCount={memberCount}
            subscription={subscription}
          />
        )}

        {activeTab === 'help' && <HelpCenterView />}
      </AppShell>

      <BusinessSwitcherModal
        open={switcherOpen}
        user={user}
        memberships={memberships}
        activeBusinessId={activeBusinessId}
        onSelect={selectBusiness}
        onClose={() => setSwitcherOpen(false)}
      />

      {hasOperationalAccess && (
        <>
          <ProductFormModal
            open={productModalOpen}
            businessId={business.id}
            userId={user.uid}
            actorRole={activeMembership.role}
            currency={business.currency}
            defaultLowThreshold={business.lowStockThreshold}
            categories={categories}
            editingProduct={editingProduct}
            onClose={() => {
              setProductModalOpen(false);
              setEditingProduct(null);
            }}
            onRequestAdjustStock={(product) => setStockModalProduct(product)}
          />

          <StockAdjustModal
            product={stockModalProduct}
            businessId={business.id}
            userId={user.uid}
            actorRole={activeMembership.role}
            onClose={() => setStockModalProduct(null)}
          />

          <BulkPriceModal
            open={bulkPriceOpen}
            businessId={business.id}
            userId={user.uid}
            actorRole={activeMembership.role}
            currency={business.currency}
            products={products}
            categories={categories}
            onClose={() => setBulkPriceOpen(false)}
          />

          <CategoriesModal
            open={categoriesOpen}
            businessId={business.id}
            role={activeMembership.role}
            categories={categories}
            onClose={() => setCategoriesOpen(false)}
          />

          <MovementsHistoryModal
            open={movementsOpen}
            businessId={business.id}
            onClose={() => setMovementsOpen(false)}
          />

          <ConfirmDeleteProductModal
            product={deletingProduct}
            businessId={business.id}
            onClose={() => setDeletingProduct(null)}
          />

          <ImportProductsModal
            open={importCsvOpen}
            businessId={business.id}
            userId={user.uid}
            currency={business.currency}
            defaultLowThreshold={business.lowStockThreshold}
            categories={categories}
            onClose={() => setImportCsvOpen(false)}
          />

          <PrintLabelsModal
            open={printLabelsOpen}
            businessName={business.name}
            currency={business.currency}
            defaultLowThreshold={business.lowStockThreshold}
            products={products}
            categories={categories}
            onClose={() => setPrintLabelsOpen(false)}
          />

          <OfflineContingencyModal
            open={offlineCenterOpen}
            onClose={() => setOfflineCenterOpen(false)}
            currency={business.currency}
            controller={offlineController}
          />
        </>
      )}
    </>
  );
}

function DevIsolatedTestHarness() {
  const initialQueryRole: MemberRole = (() => {
    if (typeof window === 'undefined') return 'owner';
    const rawRole = new URLSearchParams(window.location.search).get('role');
    if (
      rawRole === 'owner' ||
      rawRole === 'admin' ||
      rawRole === 'manager' ||
      rawRole === 'cashier' ||
      rawRole === 'employee'
    ) {
      return rawRole;
    }
    return 'owner';
  })();

  const initialQueryPlan: OfficialSubscriptionPlanId = (() => {
    if (typeof window === 'undefined') return 'free';
    const rawPlan = new URLSearchParams(window.location.search).get('plan');
    if (
      rawPlan === 'free' ||
      rawPlan === 'premium' ||
      rawPlan === 'professional' ||
      rawPlan === 'business' ||
      rawPlan === 'corporate'
    ) {
      return rawPlan;
    }
    return 'free';
  })();

  const initialQueryTab = (() => {
    if (typeof window === 'undefined') {
      return initialQueryRole === 'employee' ? ('staff' as AppTab) : ('dashboard' as AppTab);
    }
    const raw = new URLSearchParams(window.location.search).get('tab') as NavTabId | null;
    if (initialQueryRole === 'employee') {
      if (raw === 'staff' || raw === 'copilot' || raw === 'help') {
        return raw;
      }
      return 'staff' as AppTab;
    }
    if (
      raw &&
      (isPrimaryTab(raw) ||
        raw === 'reports' ||
        raw === 'finances' ||
        raw === 'health' ||
        raw === 'intelligence' ||
        raw === 'purchasing' ||
        raw === 'staff' ||
        raw === 'copilot' ||
        raw === 'communications' ||
        raw === 'alerts' ||
        raw === 'plans' ||
        raw === 'help')
    ) {
      return raw;
    }
    return 'dashboard' as AppTab;
  })();

  const isolatedHasOperational = canAccessOperationalModules(initialQueryRole);

  const {
    activeTab,
    navState,
    transitionDirection,
    transitionNonce,
    navigateToTab,
    navigateBack,
  } = useStage8Navigation({
    initialTab: initialQueryTab,
    resetKey: `dev-isolated-${initialQueryRole}`,
  });

  const [volumeTier, setVolumeTier] = useState<30 | 100 | 500 | 1250>(100);
  const now = useMemo(() => new Date(), []);
  const todayIso = useMemo(() => getTodayIsoDate(now), [now]);
  const tomorrowIso = useMemo(
    () => formatIsoDateLocal(new Date(now.getTime() + 86400000)),
    [now]
  );
  const yesterdayIso = useMemo(
    () => formatIsoDateLocal(new Date(now.getTime() - 86400000)),
    [now]
  );
  const mondayIso = useMemo(() => getMondayIso(todayIso), [todayIso]);

  const [shoppingList, setShoppingList] = useState<ShoppingListItem[]>(() => [
    {
      id: 'iso-shop-1',
      name: 'Café Molido 500g',
      productId: 'sim-p1',
      category: 'Café e infusiones',
      acquisitionType: 'production',
      quantity: 12,
      unit: 'u',
      supplierId: 'iso-sup-1',
      supplierName: 'Distribuidora Sur',
      estimatedCost: 38400,
      plannedDate: mondayIso,
      priority: undefined as never,
      notes: 'Consumo de barra semanal',
      status: 'pending',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    } as ShoppingListItem,
  ]);

  const mockBusiness: Business = useMemo(
    () => ({
      id: 'dev-isolated-biz',
      name: 'Comercio Demo Aislado',
      branchName: 'Laboratorio DEV',
      currency: 'ARS',
      timezone: 'America/Argentina/Buenos_Aires',
      lowStockThreshold: 8,
      ownerId: 'dev-harness',
      active: true,
      createdAt: now,
      updatedAt: now,
    }),
    [now]
  );

  const mockUser = useMemo(
    () =>
      ({
        uid: 'dev-harness',
        displayName:
          initialQueryRole === 'employee' ? 'Valeria Gómez (Empleado)' : 'Modo Pruebas DEV',
        email: 'aislado@local.test',
        emailVerified: true,
      }) as User,
    [initialQueryRole]
  );

  const mockSuppliers: Supplier[] = useMemo(
    () => [
      {
        id: 'iso-sup-1',
        name: 'Distribuidora Sur',
        phone: '+54 9 11 5555-1000',
        deliveryDays: 'Lun y Jue',
        leadTimeDays: 2,
        active: true,
        createdBy: 'dev-harness',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'iso-sup-2',
        name: 'Tostadores del Centro',
        phone: '+54 9 11 5555-2200',
        deliveryDays: 'Mié',
        leadTimeDays: 3,
        active: true,
        createdBy: 'dev-harness',
        createdAt: now,
        updatedAt: now,
      },
    ],
    [now]
  );

  const mockPurchases: Purchase[] = useMemo(
    () => [
      {
        id: 'iso-pur-1',
        supplierId: 'iso-sup-1',
        supplierName: 'Distribuidora Sur',
        total: 38400,
        status: 'registered',
        paymentStatus: 'pending',
        notes: 'Reposición programada en camino',
        createdAt: now,
        createdBy: 'dev-harness',
      },
    ],
    [now]
  );

  const [schedules, setSchedules] = useState<SupplierSchedule[]>(() => [
    {
      id: 'iso-sch-1',
      supplierId: 'iso-sup-1',
      supplierName: 'Distribuidora Sur',
      orderDate: mondayIso,
      expectedDeliveryDate: mondayIso,
      status: 'ordered',
      items: [
        {
          name: 'Café Molido 500g',
          productId: 'sim-p1',
          quantity: 10,
          unit: 'u',
          estimatedUnitCost: 3200,
        },
      ],
      reminderText: 'Confirmar remito antes del mediodía',
      createdAt: now,
      createdBy: 'dev-harness',
      updatedAt: now,
    },
  ]);

  const supplyProfiles: SupplyConsumptionProfile[] = useMemo(
    () => [
      {
        id: 'iso-sup-prof-1',
        itemName: 'Vaso térmico 8oz (insumo)',
        productId: 'sim-p3',
        acquisitionType: 'production',
        unit: 'pack',
        dailyConsumption: 1.5,
        preferredSupplierId: 'iso-sup-1',
        preferredSupplierName: 'Distribuidora Sur',
        leadTimeDays: 2,
        updatedBy: 'dev-harness',
        createdAt: now,
        updatedAt: now,
      },
    ],
    [now]
  );

  const isolatedScenario = useMemo(
    () =>
      generateIsolatedTestSalesScenario({
        dailyBuyersTarget: volumeTier,
        days: 14,
        now,
      }),
    [volumeTier, now]
  );

  // Stage 9 Isolated Staff State
  const [isolatedEmployees, setIsolatedEmployees] = useState<Employee[]>(() => [
    {
      id: 'emp-1',
      fullName: 'Valeria Gómez',
      phone: '+54 9 11 4444-1001',
      email: 'valeria@comercio.test',
      jobRole: 'Encargada de turno',
      hireDate: '2025-03-01',
      workdayType: 'full_time',
      regularSchedule: '08:00 a 16:00',
      status: 'active',
      internalNotes: 'Referente de apertura mañana.',
      linkedUserId: 'dev-harness',
      linkedUserEmail: 'aislado@local.test',
      agreedBaseRemuneration: 420000,
      agreedPayFrequency: 'monthly',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'emp-2',
      fullName: 'Lucas Pereyra',
      phone: '+54 9 11 4444-1002',
      email: 'lucas@comercio.test',
      jobRole: 'Cajero POS',
      hireDate: '2025-06-15',
      workdayType: 'full_time',
      regularSchedule: '09:00 a 17:00',
      status: 'active',
      internalNotes: 'Cierre de caja turno tarde.',
      agreedBaseRemuneration: 360000,
      agreedPayFrequency: 'monthly',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'emp-3',
      fullName: 'Sofía Benítez',
      phone: '+54 9 11 4444-1003',
      jobRole: 'Reposición y depósito',
      hireDate: '2025-09-01',
      workdayType: 'part_time',
      regularSchedule: '10:00 a 14:00',
      status: 'on_leave',
      internalNotes: 'Licencia programada hasta fin de semana.',
      agreedBaseRemuneration: 185000,
      agreedPayFrequency: 'biweekly',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const [isolatedWorkSchedules, setIsolatedWorkSchedules] = useState<WorkSchedule[]>(() => [
    {
      id: 'ws-1',
      employeeId: 'emp-1',
      employeeName: 'Valeria Gómez',
      linkedUserId: 'dev-harness',
      dateIso: todayIso,
      startTime: '08:00',
      endTime: '16:00',
      breakMinutes: 30,
      shiftRole: 'Apertura Salón y Barra',
      notes: 'Apertura de local',
      changeHistory: [],
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ws-2',
      employeeId: 'emp-2',
      employeeName: 'Lucas Pereyra',
      dateIso: todayIso,
      startTime: '09:00',
      endTime: '17:00',
      breakMinutes: 30,
      shiftRole: 'Caja principal',
      notes: 'Turno caja',
      changeHistory: [],
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ws-3',
      employeeId: 'emp-1',
      employeeName: 'Valeria Gómez',
      linkedUserId: 'dev-harness',
      dateIso: tomorrowIso,
      startTime: '09:00',
      endTime: '17:00',
      breakMinutes: 30,
      shiftRole: 'Salón y Barra',
      changeHistory: [],
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const [isolatedAttendance, setIsolatedAttendance] = useState<AttendanceRecord[]>(() => [
    {
      id: 'att-1',
      employeeId: 'emp-2',
      employeeName: 'Lucas Pereyra',
      workDateIso: todayIso,
      scheduleId: 'ws-2',
      scheduledStartTime: '09:00',
      checkInAt: new Date(now.getTime() - 2 * 3600000),
      originalCheckInAt: new Date(now.getTime() - 2 * 3600000),
      workedMinutes: 0,
      lateMinutes: 12,
      status: 'open',
      correctionStatus: 'none',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'att-2',
      employeeId: 'emp-1',
      employeeName: 'Valeria Gómez',
      linkedUserId: 'dev-harness',
      workDateIso: yesterdayIso,
      scheduledStartTime: '08:00',
      checkInAt: new Date(`${yesterdayIso}T08:02:00`),
      checkOutAt: new Date(`${yesterdayIso}T16:45:00`),
      originalCheckInAt: new Date(`${yesterdayIso}T08:02:00`),
      originalCheckOutAt: new Date(`${yesterdayIso}T16:45:00`),
      workedMinutes: 523,
      lateMinutes: 0,
      status: 'completed',
      correctionRequestedAt: now,
      correctionReason: 'Me quedé cerrando inventario hasta las 18:00 sin fichar salida',
      correctionRequestedCheckOut: '18:00',
      correctionStatus: 'pending',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const [isolatedStaffRequests, setIsolatedStaffRequests] = useState<StaffRequest[]>(() => [
    {
      id: 'req-1',
      employeeId: 'emp-2',
      employeeName: 'Lucas Pereyra',
      type: 'day_off',
      startDateIso: tomorrowIso,
      endDateIso: tomorrowIso,
      reason: 'Trámite personal por la tarde',
      status: 'pending',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'req-2',
      employeeId: 'emp-1',
      employeeName: 'Valeria Gómez',
      linkedUserId: 'dev-harness',
      type: 'shift_swap',
      startDateIso: todayIso,
      endDateIso: todayIso,
      targetEmployeeId: 'emp-2',
      targetEmployeeName: 'Lucas Pereyra',
      reason: 'Cobertura de apertura',
      status: 'approved',
      reviewedBy: 'dev-harness',
      reviewedAt: now,
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const [isolatedStaffTasks, setIsolatedStaffTasks] = useState<StaffTask[]>(() => [
    {
      id: 'task-1',
      title: 'Control de vencimientos y reposición de barra',
      instructions: 'Revisar lote semanal y completar lista de faltantes antes de las 14:00.',
      assigneeEmployeeIds: ['emp-1', 'emp-2'],
      assigneeNames: ['Valeria Gómez', 'Lucas Pereyra'],
      assigneeUserIds: ['dev-harness'],
      dueDateIso: yesterdayIso,
      dueTime: '14:00',
      priority: 'high',
      status: 'pending',
      checklist: [
        { id: 'c1', label: 'Verificar lácteos y café', done: true },
        { id: 'c2', label: 'Registrar observaciones en planilla', done: false },
      ],
      categoryTag: 'Apertura',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'task-2',
      title: 'Arqueo de apertura de caja',
      assigneeEmployeeIds: ['emp-1'],
      assigneeNames: ['Valeria Gómez'],
      assigneeUserIds: ['dev-harness'],
      dueDateIso: todayIso,
      priority: 'medium',
      status: 'completed',
      checklist: [{ id: 'c3', label: 'Contar cambio inicial', done: true }],
      categoryTag: 'Cierre',
      completedAt: now,
      completedBy: 'dev-harness',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const [isolatedTaskTemplates, setIsolatedTaskTemplates] = useState<StaffTaskTemplate[]>(() =>
    mergeTaskTemplates([]).map((t) => ({ ...t, updatedBy: 'dev-harness', createdAt: now, updatedAt: now }))
  );

  const [isolatedStaffPayments, setIsolatedStaffPayments] = useState<StaffPayment[]>(() => [
    {
      id: 'spay-1',
      employeeId: 'emp-1',
      employeeName: 'Valeria Gómez',
      conceptType: 'advance',
      description: 'Adelanto quincenal acordado',
      amount: 55000,
      paymentDate: todayIso,
      status: 'paid',
      paymentMethod: 'transfer',
      notes: 'Adelanto quincenal acordado',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'spay-2',
      employeeId: 'emp-2',
      employeeName: 'Lucas Pereyra',
      conceptType: 'salary',
      description: 'Liquidación mensual de referencia',
      amount: 360000,
      paymentDate: todayIso,
      status: 'pending',
      paymentMethod: 'transfer',
      notes: 'Liquidación mensual pendiente',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const [isolatedStaffNotifications, setIsolatedStaffNotifications] = useState<StaffNotification[]>(
    () => [
      {
        id: 'notif-1',
        dedupKey: 'iso-notif-1',
        targetEmployeeId: 'emp-1',
        targetUserId: 'dev-harness',
        recipientScope: 'employee',
        category: 'task_assigned',
        title: 'Tarea asignada: Control de vencimientos',
        message: 'Tenés una tarea prioritaria asignada con Valeria Gómez y Lucas Pereyra.',
        read: false,
        createdAt: now,
      },
      {
        id: 'notif-2',
        dedupKey: 'iso-notif-2',
        recipientScope: 'admin',
        category: 'staff_alert',
        title: 'Solicitud pendiente de Lucas Pereyra',
        message: 'Día libre solicitado para mañana.',
        read: false,
        createdAt: now,
      },
    ]
  );

  const [isolatedLaborEstimations, setIsolatedLaborEstimations] = useState<StaffLaborEstimation[]>([]);
  const [isolatedLaborScaleOverrides, setIsolatedLaborScaleOverrides] = useState<LaborScaleOverride[]>([]);
  const [isolatedFiscalProfile, setIsolatedFiscalProfile] = useState<BusinessFiscalProfile | null>(() => ({
    id: 'current',
    taxRegime: 'monotributo',
    monotributoCategory: 'D',
    jurisdiction: 'buenos_aires_arba',
    iibbCondition: 'local',
    hasEmployees: true,
    cuitLastDigit: 4,
    monthlyRecurringFixedEstimate: 420000,
    initialCashReserve: 185000,
    notes: 'Encuadre orientativo demo DEV.',
    updatedBy: 'dev-harness',
    createdAt: now,
    updatedAt: now,
  }));
  const [isolatedTaxObligations, setIsolatedTaxObligations] = useState<TaxObligationRecord[]>(() => [
    {
      id: 'iso-tax-mono-1',
      title: 'Cuota Monotributo Cat. D',
      category: 'monotributo',
      periodLabel: todayIso.slice(0, 7),
      dueDate: formatIsoDateLocal(new Date(now.getTime() + 5 * 86400000)),
      estimatedAmount: 36800,
      status: 'pending',
      officialPortalUrl: 'https://monotributo.afip.gob.ar',
      notes: 'Cuota mensual orientativa',
      updatedBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'iso-tax-f931-1',
      title: 'Cargas Sociales Empleador (F.931 + ART)',
      category: 'cargas_sociales_f931',
      periodLabel: todayIso.slice(0, 7),
      dueDate: formatIsoDateLocal(new Date(now.getTime() + 10 * 86400000)),
      estimatedAmount: 145000,
      status: 'pending',
      officialPortalUrl: 'https://www.afip.gob.ar/declaracionenlinea/',
      updatedBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const isolatedFinancialHandlers: FinancialIsolatedHandlers = useMemo(
    () => ({
      onSaveFiscalProfile: (profile) => setIsolatedFiscalProfile(profile),
      onSeedTaxObligations: (items) =>
        setIsolatedTaxObligations((prev) => {
          const existingIds = new Set(prev.map((x) => x.id));
          return [...prev, ...items.filter((i) => !existingIds.has(i.id))];
        }),
      onUpsertTaxObligation: (item) =>
        setIsolatedTaxObligations((prev) => {
          const exists = prev.some((x) => x.id === item.id);
          return exists ? prev.map((x) => (x.id === item.id ? item : x)) : [item, ...prev];
        }),
      onUpdateTaxStatus: (id, status, paidAtIso) =>
        setIsolatedTaxObligations((prev) =>
          prev.map((x) => (x.id === id ? { ...x, status, paidAtIso, updatedAt: new Date() } : x))
        ),
      onDeleteTaxObligation: (id) =>
        setIsolatedTaxObligations((prev) => prev.filter((x) => x.id !== id)),
    }),
    []
  );

  const [isolatedComms, setIsolatedComms] = useState<CommunicationRecord[]>(() => [
    {
      id: 'iso-comm-1',
      recipientType: 'client',
      recipientId: isolatedScenario.clients[0]?.id,
      recipientName: isolatedScenario.clients[0]?.name || 'Cliente Demo',
      recipientPhone: isolatedScenario.clients[0]?.phone || '+54 9 11 5555-3001',
      category: 'debt',
      templateKey: 'debt_reminder',
      channel: 'whatsapp',
      subject: 'Recordatorio de saldo pendiente',
      message: 'Hola! Te recordamos tu saldo en cuenta corriente en Comercio Demo Aislado.',
      status: 'prepared',
      dedupSignature: buildCommunicationDedupSignature({
        recipientType: 'client',
        recipientId: isolatedScenario.clients[0]?.id,
        recipientName: isolatedScenario.clients[0]?.name || 'Cliente Demo',
        category: 'debt',
        templateKey: 'debt_reminder',
      }),
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
  ]);
  const [isolatedDraft, setIsolatedDraft] = useState<CopilotCommunicationDraft | null>(null);
  const [isolatedSub, setIsolatedSub] = useState<BusinessSubscription>(() => {
    const planMax = STAFF_PLAN_LIMITS[initialQueryPlan];
    return {
      id: 'current',
      planId: initialQueryPlan,
      status: initialQueryPlan === 'free' ? 'free' : 'active',
      billingCycle: initialQueryPlan === 'free' ? 'free' : 'monthly',
      ...(initialQueryPlan === 'corporate' ? { corporateStaffLimit: planMax } : {}),
      startedAt: mondayIso,
      updatedBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    };
  });

  const [isolatedProductPriceOverrides, setIsolatedProductPriceOverrides] = useState<Record<string, number>>({});
  const isolatedProducts = useMemo(
    () =>
      isolatedScenario.products.map((p) =>
        isolatedProductPriceOverrides[p.id] !== undefined
          ? { ...p, salePrice: isolatedProductPriceOverrides[p.id] }
          : p
      ),
    [isolatedScenario.products, isolatedProductPriceOverrides]
  );
  const isolatedClients = isolatedScenario.clients;
  const [isolatedCompetitors, setIsolatedCompetitors] = useState<MarketCompetitor[]>(() => [
    {
      id: 'iso-comp-1',
      name: 'Supermercado del Parque',
      zoneOrChannel: 'Zona Centro',
      websiteUrl: 'https://ejemplo-mercado-local.ar',
      active: true,
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'iso-comp-2',
      name: 'Almacén Avenida',
      zoneOrChannel: 'Avenida Principal',
      active: true,
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
  ]);
  const [isolatedCompetitorPrices, setIsolatedCompetitorPrices] = useState<CompetitorPriceEntry[]>(() => [
    {
      id: 'iso-cp-1',
      competitorId: 'iso-comp-1',
      competitorName: 'Supermercado del Parque',
      productId: isolatedScenario.products[0]?.id || 'sim-p1',
      productName: isolatedScenario.products[0]?.name || 'Café Molido 500g',
      competitorPrice: Math.round((isolatedScenario.products[0]?.salePrice || 5200) * 0.94),
      ownPriceSnapshot: isolatedScenario.products[0]?.salePrice || 5200,
      observedDate: todayIso,
      sourceType: 'manual',
      sourceLabel: 'Relevamiento semanal en góndola',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'iso-cp-2',
      competitorId: 'iso-comp-2',
      competitorName: 'Almacén Avenida',
      productId: isolatedScenario.products[1]?.id || 'sim-p2',
      productName: isolatedScenario.products[1]?.name || 'Yerba Mate 1kg',
      competitorPrice: Math.round((isolatedScenario.products[1]?.salePrice || 3800) * 1.08),
      ownPriceSnapshot: isolatedScenario.products[1]?.salePrice || 3800,
      observedDate: todayIso,
      sourceType: 'receipt_quote',
      sourceLabel: 'Lista de precios publicada',
      createdBy: 'dev-harness',
      createdAt: now,
      updatedAt: now,
    },
  ]);
  const [isolatedReplayedSales, setIsolatedReplayedSales] = useState<Sale[]>([]);
  const [isolatedCreatedSales, setIsolatedCreatedSales] = useState<Sale[]>([]);
  const [isolatedCreatedSaleItems, setIsolatedCreatedSaleItems] = useState<Record<string, SaleItem[]>>({});
  const [isolatedCashSessions, setIsolatedCashSessions] = useState<CashSession[]>(() => [
    {
      id: 'iso-sess-morning',
      openedBy: 'dev-harness',
      openedByName: 'Valeria Gómez',
      openedAt: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 15, 0),
      openingAmount: 10000,
      shiftType: 'morning',
      shiftLabel: 'Turno mañana',
      closedBy: 'dev-harness',
      closedByName: 'Valeria Gómez',
      closedAt: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 13, 0, 0),
      expectedAmount: 18500,
      closingAmount: 18500,
      physicalCountProvided: true,
      status: 'closed',
      createdAt: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 15, 0),
      updatedAt: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 13, 0, 0),
    },
  ]);
  const [isolatedCashMovements, setIsolatedCashMovements] = useState<CashMovement[]>([]);
  const isolatedOpenCashSession = useMemo(
    () => isolatedCashSessions.find((s) => s.status === 'open') ?? null,
    [isolatedCashSessions]
  );

  const [isolatedOfflineCenterOpen, setIsolatedOfflineCenterOpen] = useState(false);
  const isolatedIsOnline = useOnlineStatus();

  const isolatedBaseSales = useMemo(
    () =>
      isolatedScenario.sales.map((s, idx) =>
        idx % 3 === 0
          ? { ...s, attributedEmployeeId: 'emp-1', attributedEmployeeName: 'Valeria Gómez' }
          : idx % 3 === 1
            ? { ...s, attributedEmployeeId: 'emp-2', attributedEmployeeName: 'Lucas Pereyra' }
            : s
      ),
    [isolatedScenario.sales]
  );

  const isolatedOfflineController = useOfflineContingency({
    businessId: mockBusiness.id,
    businessName: mockBusiness.name,
    currency: mockBusiness.currency,
    lowStockThreshold: mockBusiness.lowStockThreshold,
    userId: 'dev-harness',
    role: initialQueryRole,
    isOnline: isolatedIsOnline,
    products: isolatedProducts,
    clients: isolatedClients,
    openCashSession: isolatedOpenCashSession,
    isolatedMode: true,
    onIsolatedReplaySale: (op) => {
      if (op.payload.kind !== 'sale') return;
      const input = op.payload.input;
      const ts = new Date();
      setIsolatedReplayedSales((prev) =>
        prev.some((s) => s.id === op.targetDocId)
          ? prev
          : [
              {
                id: op.targetDocId,
                saleNumber: input.saleNumber,
                clientId: input.clientId,
                clientName: input.clientName,
                paymentMethod: input.paymentMethod,
                paymentSplits: input.paymentSplits,
                cashSessionId: input.cashSessionId,
                creditPendingAmount: input.creditPendingAmount,
                subtotal: input.subtotal,
                discount: input.discount,
                total: input.total,
                status: 'completed',
                notes: input.notes,
                createdBy: 'dev-harness',
                createdAt: ts,
                updatedAt: ts,
              },
              ...prev,
            ]
      );
    },
  });

  const handleIsolatedCreateSale = useCallback(
    async (input: ValidatedSaleInput, openCashSessionId: string | null) => {
      const ts = new Date();
      const saleId = `iso-sale-${Date.now()}`;
      const sessionIdToUse = input.cashSessionId || openCashSessionId || undefined;
      const entries = extractSalePaymentEntries({
        paymentMethod: input.paymentMethod,
        total: input.total,
        paymentSplits: input.paymentSplits,
      });
      const cashPortion = roundMoney(
        entries.filter((e) => e.method === 'cash').reduce((acc, e) => acc + e.amount, 0)
      );
      const newSale: Sale = {
        id: saleId,
        saleNumber: input.saleNumber,
        clientId: input.clientId,
        clientName: input.clientName,
        attributedEmployeeId: input.attributedEmployeeId,
        attributedEmployeeName: input.attributedEmployeeName,
        paymentMethod: input.paymentMethod,
        paymentSplits: input.paymentSplits,
        cashSessionId: sessionIdToUse,
        creditPendingAmount: input.creditPendingAmount,
        subtotal: input.subtotal,
        discount: input.discount,
        total: input.total,
        status: 'completed',
        notes: input.notes,
        createdBy: 'dev-harness',
        createdAt: ts,
        updatedAt: ts,
      };
      setIsolatedCreatedSales((prev) => [newSale, ...prev]);
      setIsolatedCreatedSaleItems((prev) => ({
        ...prev,
        [saleId]: input.items,
      }));
      const cashRecorded = Boolean(sessionIdToUse && cashPortion > 0);
      if (cashRecorded && sessionIdToUse) {
        setIsolatedCashMovements((prev) => [
          {
            id: `iso-cmv-${Date.now()}`,
            sessionId: sessionIdToUse,
            type: 'income',
            amount: cashPortion,
            description: `Venta ${input.saleNumber}${cashPortion < input.total ? ' (efectivo)' : ''}`,
            referenceType: 'sale',
            referenceId: saleId,
            accountType: 'cash_drawer',
            paymentMethod: input.paymentMethod,
            movementKind: 'sale_income',
            settlementStatus: 'available',
            createdBy: 'dev-harness',
            createdAt: ts,
          },
          ...prev,
        ]);
      }
      return { saleId, cashRecorded };
    },
    []
  );

  const isolatedSales = useMemo(
    () => [
      ...isolatedOfflineController.provisionalPendingSales,
      ...isolatedCreatedSales,
      ...isolatedReplayedSales,
      ...isolatedBaseSales,
    ],
    [
      isolatedOfflineController.provisionalPendingSales,
      isolatedCreatedSales,
      isolatedReplayedSales,
      isolatedBaseSales,
    ]
  );
  const isolatedSaleItemsBySaleId = useMemo(() => {
    const map: Record<string, SaleItem[]> = { ...isolatedCreatedSaleItems };
    for (const entry of isolatedScenario.salesWithItems) {
      map[entry.sale.id] = entry.items;
    }
    return map;
  }, [isolatedCreatedSaleItems, isolatedScenario.salesWithItems]);
  const isolatedSalesWithItems = useMemo(
    () =>
      isolatedScenario.salesWithItems.map((entry, idx) => {
        const attributedSale = isolatedBaseSales[idx] ?? entry.sale;
        return { sale: attributedSale, items: entry.items };
      }),
    [isolatedScenario.salesWithItems, isolatedBaseSales]
  );

  const isolatedStaffHandlers: StaffIsolatedHandlers = useMemo(
    () => ({
      onCreateEmployee: (input) => {
        const ts = new Date();
        const id = `emp-${Date.now()}`;
        setIsolatedEmployees((prev) => [
          {
            id,
            ...input,
            createdBy: 'dev-harness',
            createdAt: ts,
            updatedAt: ts,
          },
          ...prev,
        ]);
      },
      onUpdateEmployee: (employeeId, input) => {
        const ts = new Date();
        setIsolatedEmployees((prev) =>
          prev.map((e) => (e.id === employeeId ? { ...e, ...input, updatedAt: ts } : e))
        );
      },
      onCreateSchedule: (input) => {
        const ts = new Date();
        setIsolatedWorkSchedules((prev) => [
          {
            id: `ws-${Date.now()}`,
            ...input,
            changeHistory: [
              {
                changedAtIso: ts.toISOString(),
                changedBy: 'dev-harness',
                summary: `Turno creado (${input.startTime} - ${input.endTime})`,
              },
            ],
            createdBy: 'dev-harness',
            createdAt: ts,
            updatedAt: ts,
          },
          ...prev,
        ]);
      },
      onUpdateSchedule: (schedule, input) => {
        const ts = new Date();
        const history = appendScheduleChangeHistory(schedule.changeHistory, {
          changedAtIso: ts.toISOString(),
          changedBy: 'dev-harness',
          summary: `Actualizado a ${input.dateIso} ${input.startTime}-${input.endTime}`,
        });
        setIsolatedWorkSchedules((prev) =>
          prev.map((s) =>
            s.id === schedule.id ? { ...s, ...input, changeHistory: history, updatedAt: ts } : s
          )
        );
      },
      onDeleteSchedule: (scheduleId) => {
        setIsolatedWorkSchedules((prev) => prev.filter((s) => s.id !== scheduleId));
      },
      onClockIn: (employee, matchedSchedule, incidentNote) => {
        const ts = new Date();
        const lateMinutes = computeLateMinutes({
          checkInDate: ts,
          workDateIso: todayIso,
          scheduledStartTime: matchedSchedule?.startTime,
        });
        setIsolatedAttendance((prev) => [
          {
            id: `att-${Date.now()}`,
            employeeId: employee.id,
            employeeName: employee.fullName,
            linkedUserId: employee.linkedUserId,
            workDateIso: todayIso,
            scheduleId: matchedSchedule?.id,
            scheduledStartTime: matchedSchedule?.startTime,
            checkInAt: ts,
            originalCheckInAt: ts,
            workedMinutes: 0,
            lateMinutes,
            status: 'open',
            incidentNote,
            correctionStatus: 'none',
            createdBy: 'dev-harness',
            createdAt: ts,
            updatedAt: ts,
          },
          ...prev,
        ]);
      },
      onClockOut: (record, incidentNote) => {
        const ts = new Date();
        const metrics = buildAttendanceCheckOutMetrics({
          record,
          checkOutAt: ts,
        });
        if (!metrics.ok) return;
        setIsolatedAttendance((prev) =>
          prev.map((r) =>
            r.id === record.id
              ? {
                  ...r,
                  checkOutAt: ts,
                  originalCheckOutAt: r.originalCheckOutAt ?? ts,
                  status: metrics.value.status,
                  workedMinutes: metrics.value.workedMinutes,
                  incidentNote: incidentNote ?? r.incidentNote,
                  updatedAt: ts,
                }
              : r
          )
        );
      },
      onRegisterAbsence: (employee, params) => {
        const ts = new Date();
        setIsolatedAttendance((prev) => [
          {
            id: `att-abs-${Date.now()}`,
            employeeId: employee.id,
            employeeName: employee.fullName,
            linkedUserId: employee.linkedUserId,
            workDateIso: params.workDateIso,
            scheduleId: params.matchedSchedule?.id,
            scheduledStartTime: params.matchedSchedule?.startTime,
            status: params.justified ? 'absent_justified' : 'absent_unjustified',
            lateMinutes: 0,
            workedMinutes: 0,
            absenceReason: params.absenceReason,
            correctionStatus: 'none',
            createdBy: 'dev-harness',
            createdAt: ts,
            updatedAt: ts,
          },
          ...prev,
        ]);
      },
      onRequestCorrection: (recordId, input) => {
        const ts = new Date();
        setIsolatedAttendance((prev) =>
          prev.map((r) =>
            r.id === recordId
              ? {
                  ...r,
                  correctionStatus: 'pending',
                  correctionReason: input.correctionReason,
                  correctionRequestedCheckIn: input.correctionRequestedCheckIn,
                  correctionRequestedCheckOut: input.correctionRequestedCheckOut,
                  correctionRequestedAt: ts,
                  originalCheckInAt: r.originalCheckInAt ?? r.checkInAt,
                  originalCheckOutAt: r.originalCheckOutAt ?? r.checkOutAt,
                  updatedAt: ts,
                }
              : r
          )
        );
      },
      onResolveCorrection: (record, decision, resolutionNote) => {
        const ts = new Date();
        const resolution = resolveAttendanceCorrection({
          record,
          decision,
          resolutionNote,
        });
        if (!resolution.ok) return;
        setIsolatedAttendance((prev) =>
          prev.map((r) =>
            r.id === record.id
              ? {
                  ...r,
                  ...resolution.value,
                  reviewedBy: 'dev-harness',
                  reviewedAt: ts,
                  updatedAt: ts,
                }
              : r
          )
        );
      },
      onCreateRequest: (input) => {
        const ts = new Date();
        setIsolatedStaffRequests((prev) => [
          {
            id: `req-${Date.now()}`,
            ...input,
            status: 'pending',
            createdBy: 'dev-harness',
            createdAt: ts,
            updatedAt: ts,
          },
          ...prev,
        ]);
      },
      onResolveRequest: (req, decision, resolutionNotes) => {
        const ts = new Date();
        setIsolatedStaffRequests((prev) =>
          prev.map((r) =>
            r.id === req.id
              ? {
                  ...r,
                  status: decision,
                  reviewedBy: 'dev-harness',
                  reviewedAt: ts,
                  resolutionNotes,
                  updatedAt: ts,
                }
              : r
          )
        );
      },
      onCancelRequest: (requestId) => {
        const ts = new Date();
        setIsolatedStaffRequests((prev) =>
          prev.map((r) => (r.id === requestId ? { ...r, status: 'cancelled', updatedAt: ts } : r))
        );
      },
      onCreateTask: (input) => {
        const ts = new Date();
        setIsolatedStaffTasks((prev) => [
          {
            id: `task-${Date.now()}`,
            ...input,
            status: 'pending',
            createdBy: 'dev-harness',
            createdAt: ts,
            updatedAt: ts,
          },
          ...prev,
        ]);
      },
      onUpdateTaskProgress: (taskId, patch) => {
        const ts = new Date();
        setIsolatedStaffTasks((prev) =>
          prev.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: patch.status,
                  checklist: patch.checklist,
                  completedAt: patch.status === 'completed' ? ts : undefined,
                  completedBy: patch.status === 'completed' ? 'dev-harness' : undefined,
                  updatedAt: ts,
                }
              : t
          )
        );
      },
      onSaveTaskTemplate: (tpl) => {
        const ts = new Date();
        setIsolatedTaskTemplates((prev) => {
          const exists = prev.some((p) => p.id === tpl.id);
          if (exists) {
            return prev.map((p) =>
              p.id === tpl.id ? { ...p, ...tpl, updatedBy: 'dev-harness', updatedAt: ts } : p
            );
          }
          return [{ ...tpl, updatedBy: 'dev-harness', updatedAt: ts }, ...prev];
        });
      },
      onCreatePayment: (input, options) => {
        const ts = new Date();
        const id = `spay-${Date.now()}`;
        setIsolatedStaffPayments((prev) => [
          {
            id,
            ...input,
            ...(options.linkCashMovement ? { linkedCashMovementId: `cash-mv-${id}` } : {}),
            ...(options.linkExpense ? { linkedExpenseId: `exp-${id}` } : {}),
            createdBy: 'dev-harness',
            createdAt: ts,
            updatedAt: ts,
          },
          ...prev,
        ]);
      },
      onLinkPaymentAccounting: (payment, options) => {
        const ts = new Date();
        setIsolatedStaffPayments((prev) =>
          prev.map((p) =>
            p.id === payment.id
              ? {
                  ...p,
                  ...(options.linkCashMovement && !p.linkedCashMovementId
                    ? { linkedCashMovementId: `cash-mv-${p.id}` }
                    : {}),
                  ...(options.linkExpense && !p.linkedExpenseId
                    ? { linkedExpenseId: `exp-${p.id}` }
                    : {}),
                  updatedAt: ts,
                }
              : p
          )
        );
      },
      onUpdatePaymentStatus: (paymentId, status) => {
        const ts = new Date();
        setIsolatedStaffPayments((prev) =>
          prev.map((p) => (p.id === paymentId ? { ...p, status, updatedAt: ts } : p))
        );
      },
      onMarkNotificationRead: (notificationId) => {
        setIsolatedStaffNotifications((prev) =>
          prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n))
        );
      },
      onSaveLaborEstimation: (draft) => {
        const ts = new Date();
        setIsolatedLaborEstimations((prev) => [
          {
            ...draft,
            id: `lab-est-${Date.now()}`,
            createdBy: 'dev-harness',
            createdAt: ts,
            updatedAt: ts,
          },
          ...prev,
        ]);
      },
      onDeleteLaborEstimation: (estimationId) => {
        setIsolatedLaborEstimations((prev) => prev.filter((e) => e.id !== estimationId));
      },
      onSaveScaleOverride: (input) => {
        const ts = new Date();
        setIsolatedLaborScaleOverrides((prev) => {
          if (input.existingId) {
            return prev.map((o) =>
              o.id === input.existingId
                ? {
                    ...o,
                    basicSalary: input.basicSalary,
                    nonRemunerativeFixed: input.nonRemunerativeFixed,
                    validFrom: input.validFrom,
                    validTo: input.validTo,
                    sourceReference: input.sourceReference,
                    updatedBy: 'dev-harness',
                    updatedAt: ts,
                  }
                : o
            );
          }
          return [
            {
              id: `lab-ovr-${Date.now()}`,
              cctId: input.cctId,
              categoryId: input.categoryId,
              basicSalary: input.basicSalary,
              nonRemunerativeFixed: input.nonRemunerativeFixed,
              validFrom: input.validFrom,
              validTo: input.validTo,
              sourceReference: input.sourceReference,
              updatedBy: 'dev-harness',
              createdAt: ts,
              updatedAt: ts,
            },
            ...prev,
          ];
        });
      },
      onDeleteScaleOverride: (overrideId) => {
        setIsolatedLaborScaleOverrides((prev) => prev.filter((o) => o.id !== overrideId));
      },
    }),
    [todayIso]
  );

  const isolatedAlerts = useMemo(
    () =>
      isolatedHasOperational
        ? mergeAlertsWithPersistedState(
            generateSmartAlertCandidates({
              products: isolatedProducts,
              clients: isolatedClients,
              expenses: [],
              purchases: mockPurchases,
              orders: [],
              cashSessions: isolatedCashSessions,
              sales: isolatedSales,
              subscription: isolatedSub,
              memberCount: 2,
              lowStockThreshold: mockBusiness.lowStockThreshold,
              currency: mockBusiness.currency,
              staffRequests: isolatedStaffRequests,
              staffTasks: isolatedStaffTasks,
              attendanceRecords: isolatedAttendance,
              taxObligations: isolatedTaxObligations,
            }),
            []
          )
        : [],
    [
      isolatedHasOperational,
      isolatedProducts,
      isolatedClients,
      mockPurchases,
      isolatedCashSessions,
      isolatedSales,
      isolatedSub,
      mockBusiness,
      isolatedStaffRequests,
      isolatedStaffTasks,
      isolatedAttendance,
      isolatedTaxObligations,
    ]
  );

  const [isolatedLuxyQuestion, setIsolatedLuxyQuestion] = useState<string | null>(null);

  const isolatedHealthReport = useMemo(() => {
    if (!isolatedHasOperational) return null;
    const canSeePayroll = canViewStaffEconomics(initialQueryRole);
    return computeBusinessHealthReport({
      business: mockBusiness,
      products: isolatedProducts,
      sales: isolatedSales,
      salesWithItems: isolatedSalesWithItems,
      expenses: [],
      purchases: mockPurchases,
      clients: isolatedClients,
      cashSessions: isolatedCashSessions,
      supplierSchedules: schedules,
      taxObligations: isolatedTaxObligations,
      fiscalProfile: isolatedFiscalProfile,
      employees: isolatedEmployees,
      attendanceRecords: isolatedAttendance,
      staffTasks: isolatedStaffTasks,
      staffRequests: isolatedStaffRequests,
      staffPayments: canSeePayroll ? isolatedStaffPayments : [],
      competitors: isolatedCompetitors,
      competitorPrices: isolatedCompetitorPrices,
      canViewPayroll: canSeePayroll,
      pendingOfflineCount: isolatedOfflineController.pendingCount,
    });
  }, [
    isolatedHasOperational,
    initialQueryRole,
    mockBusiness,
    isolatedProducts,
    isolatedSales,
    isolatedSalesWithItems,
    mockPurchases,
    isolatedClients,
    isolatedCashSessions,
    schedules,
    isolatedTaxObligations,
    isolatedFiscalProfile,
    isolatedEmployees,
    isolatedAttendance,
    isolatedStaffTasks,
    isolatedStaffRequests,
    isolatedStaffPayments,
    isolatedCompetitors,
    isolatedCompetitorPrices,
    isolatedOfflineController.pendingCount,
  ]);

  return (
    <AppShell
      user={mockUser}
      business={mockBusiness}
      role={initialQueryRole}
      activeTab={activeTab}
      navState={navState}
      transitionDirection={transitionDirection}
      transitionNonce={transitionNonce}
      lowStockAlertCount={isolatedHasOperational ? 2 : 0}
      unreadAlertCount={
        isolatedHasOperational ? isolatedAlerts.filter((a) => a.status === 'unread').length : 0
      }
      onSelectTab={navigateToTab}
      onNavigateBack={navigateBack}
      onOpenBusinessSwitcher={() => {}}
      onLogout={() => {}}
      networkStatus={isolatedOfflineController.networkStatus}
      pendingOfflineCount={isolatedOfflineController.pendingCount}
      conflictOfflineCount={isolatedOfflineController.conflictCount}
      errorOfflineCount={isolatedOfflineController.errorCount}
      onOpenOfflineCenter={() => setIsolatedOfflineCenterOpen(true)}
    >
      <div className="mb-4 rounded-2xl border border-blue-200 bg-blue-50/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="text-xs text-[#1E3A8A]">
          <span className="font-bold">Entorno de prueba aislado (solo DEV, sin lecturas ni escrituras en Firestore):</span>{' '}
          Rol <span data-testid="isolated-role-badge" className="font-bold">{initialQueryRole}</span> · Plan{' '}
          <span data-testid="isolated-plan-badge" className="font-bold">{isolatedSub.planId}</span>
          {isolatedHasOperational && (
            <>
              {' '}
              · Stock real protegido ({isolatedProducts.reduce((a, p) => a + p.stock, 0)} u.) · Compras reales:{' '}
              <span data-testid="isolated-purchases-count">{mockPurchases.length}</span>
            </>
          )}
        </div>
        {isolatedHasOperational && (
          <div className="flex flex-wrap items-center gap-1.5">
            {([30, 100, 500, 1250] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setVolumeTier(tier)}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold border cursor-pointer ${
                  volumeTier === tier
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'bg-white text-[#1E3A8A] border-blue-200 hover:bg-blue-100'
                }`}
              >
                Simular {tier}/día
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Persistent Level 1 views in Isolated Sandbox */}
      {isolatedHasOperational && (
        <>
          <PersistentLevel1Slot active={activeTab === 'dashboard'}>
            <DashboardView
              business={mockBusiness}
              role={initialQueryRole}
              products={isolatedProducts}
              sales={isolatedSales}
              cashSessions={isolatedCashSessions}
              orders={[]}
              expenses={[]}
              moduleCounts={{
                clients: isolatedClients.length,
                suppliers: mockSuppliers.length,
                sales: isolatedSales.length,
                cashSessions: isolatedCashSessions.length,
                purchases: mockPurchases.length,
                expenses: 0,
                orders: 0,
              }}
              unreadAlertCount={isolatedAlerts.filter((a) => a.status === 'unread').length}
              loadingProducts={false}
              healthReport={isolatedHealthReport}
              onNavigateTab={navigateToTab}
              onQuickNewProduct={() => {}}
              onQuickBulkPrice={() => {}}
              onQuickAdjustStock={() => {}}
            />
          </PersistentLevel1Slot>

          <PersistentLevel1Slot active={activeTab === 'products'}>
            <ProductsView
              business={mockBusiness}
              role={initialQueryRole}
              products={isolatedProducts}
              categories={[]}
              loading={false}
              onNewProduct={() => {}}
              onEditProduct={() => {}}
              onAdjustStock={() => {}}
              onDeleteProduct={() => {}}
              onOpenBulkPrice={() => {}}
              onOpenCategories={() => {}}
              onOpenMovements={() => {}}
              onOpenImportCsv={() => {}}
              onOpenPrintLabels={() => {}}
            />
          </PersistentLevel1Slot>

          <PersistentLevel1Slot active={activeTab === 'sales'}>
            <SalesPosView
              business={mockBusiness}
              userId="dev-harness"
              role={initialQueryRole}
              products={isolatedOfflineController.effectiveProducts}
              categories={[]}
              clients={isolatedClients}
              employees={isolatedEmployees}
              sales={isolatedSales}
              orders={[]}
              openCashSession={isolatedOpenCashSession}
              isOnline={isolatedIsOnline}
              isolatedMode
              isolatedSaleItemsBySaleId={isolatedSaleItemsBySaleId}
              onIsolatedCreateSale={handleIsolatedCreateSale}
              onQueueOfflineSale={isolatedOfflineController.queueSaleOffline}
              onOpenOfflineCenter={() => setIsolatedOfflineCenterOpen(true)}
              onNavigateTab={navigateToTab}
              onRefreshCounts={async () => {}}
            />
          </PersistentLevel1Slot>

          <PersistentLevel1Slot active={activeTab === 'cash'}>
            <CashFinanceView
              business={mockBusiness}
              userId="dev-harness"
              userDisplayName="Valeria Gómez"
              role={initialQueryRole}
              products={isolatedOfflineController.effectiveProducts}
              suppliers={mockSuppliers}
              cashSessions={isolatedCashSessions}
              purchases={mockPurchases}
              expenses={[]}
              sales={isolatedSales}
              isOnline={isolatedIsOnline}
              isolatedMode
              isolatedMovements={isolatedCashMovements}
              isolatedSaleItemsBySaleId={isolatedSaleItemsBySaleId}
              onIsolatedOpenSession={(payload) => {
                const ts = new Date();
                setIsolatedCashSessions((prev) => [
                  {
                    id: `iso-sess-${Date.now()}`,
                    openedBy: 'dev-harness',
                    openedByName: payload.openedByName,
                    openedAt: ts,
                    openingAmount: payload.openingAmount,
                    shiftType: payload.shiftType,
                    shiftLabel: payload.shiftLabel,
                    previousSessionId: payload.previousSessionId,
                    previousClosingAmount: payload.previousClosingAmount,
                    status: 'open',
                    createdAt: ts,
                    updatedAt: ts,
                  },
                  ...prev,
                ]);
              }}
              onIsolatedCreateMovement={(input) => {
                const ts = new Date();
                setIsolatedCashMovements((prev) => [
                  {
                    id: `iso-cmv-${Date.now()}`,
                    sessionId: input.sessionId,
                    type: input.type,
                    amount: input.amount,
                    description: input.description,
                    referenceType: input.referenceType,
                    referenceId: input.referenceId,
                    accountType: input.accountType,
                    targetAccountType: input.targetAccountType,
                    paymentMethod: input.paymentMethod,
                    movementKind: input.movementKind,
                    settlementStatus: input.settlementStatus,
                    createdBy: 'dev-harness',
                    createdAt: ts,
                  },
                  ...prev,
                ]);
              }}
              onIsolatedCloseSession={(payload) => {
                const ts = new Date();
                setIsolatedCashSessions((prev) =>
                  prev.map((s) =>
                    s.id === payload.sessionId
                      ? {
                          ...s,
                          status: 'closed',
                          closedBy: 'dev-harness',
                          closedByName: payload.closedByName,
                          closedAt: ts,
                          expectedAmount: payload.expectedAmount,
                          closingAmount: payload.closingAmount ?? undefined,
                          physicalCountProvided: payload.physicalCountProvided,
                          closingNotes: payload.closingNotes,
                          autoSummarySnapshot: payload.autoSummarySnapshot,
                          updatedAt: ts,
                        }
                      : s
                  )
                );
              }}
              onQueueOfflineCashMovement={isolatedOfflineController.queueCashMovementOffline}
              onQueueOfflineExpense={isolatedOfflineController.queueExpenseOffline}
              onOpenOfflineCenter={() => setIsolatedOfflineCenterOpen(true)}
              onRefreshCounts={async () => {}}
              onNavigateTab={navigateToTab}
            />
          </PersistentLevel1Slot>

          <PersistentLevel1Slot active={activeTab === 'more'}>
            <PreparedModulesView
              business={mockBusiness}
              settings={null}
              userId="dev-harness"
              role={initialQueryRole}
              clients={isolatedClients}
              suppliers={mockSuppliers}
              categories={[]}
              products={isolatedProducts}
              sales={isolatedSales}
              purchases={mockPurchases}
              expenses={[]}
              orders={[]}
              openCashSession={isolatedOpenCashSession}
              onBusinessUpdated={async () => {}}
              onCountsRefresh={async () => {}}
              onNavigateTab={navigateToTab}
              onOpenCommunicationDraft={(draft) => {
                setIsolatedDraft(draft);
                navigateToTab('communications');
              }}
              isolatedMode
            />
          </PersistentLevel1Slot>
        </>
      )}

      {isolatedHasOperational && activeTab === 'reports' && (
        <ReportsFinanceView
          business={mockBusiness}
          settings={null}
          role={initialQueryRole}
          products={isolatedProducts}
          sales={isolatedSales}
          purchases={mockPurchases}
          expenses={[]}
          clients={isolatedClients}
          cashSessions={isolatedCashSessions}
          employees={canViewStaffEconomics(initialQueryRole) ? isolatedEmployees : []}
          onNavigateTab={navigateToTab}
        />
      )}

      {isolatedHasOperational && activeTab === 'finances' && (
        <FinancialIntelligenceView
          business={mockBusiness}
          userId="dev-harness"
          role={initialQueryRole}
          products={isolatedProducts}
          sales={isolatedSales}
          cashSessions={isolatedCashSessions}
          purchases={mockPurchases}
          expenses={[]}
          supplierSchedules={schedules}
          clients={isolatedClients}
          staffPayments={canViewStaffEconomics(initialQueryRole) ? isolatedStaffPayments : []}
          fiscalProfile={isolatedFiscalProfile}
          taxObligations={isolatedTaxObligations}
          onNavigateTab={navigateToTab}
          isolatedMode
          isolatedHandlers={isolatedFinancialHandlers}
        />
      )}

      {isolatedHasOperational && activeTab === 'health' && isolatedHealthReport && (
        <BusinessHealthView
          business={mockBusiness}
          role={initialQueryRole}
          report={isolatedHealthReport}
          onNavigateTab={navigateToTab}
          onAskLuxyAboutHealth={() => {
            setIsolatedLuxyQuestion('¿Cómo viene la salud general de mi negocio?');
            navigateToTab('copilot');
          }}
        />
      )}

      {isolatedHasOperational && activeTab === 'intelligence' && (
        <CommercialIntelligenceView
          business={mockBusiness}
          userId="dev-harness"
          role={initialQueryRole}
          sales={isolatedSales}
          products={isolatedProducts}
          clients={isolatedClients}
          initialPreference={{
            userId: 'dev-harness',
            chartMode: 'line',
            scaleMode: '100',
            period: 'weekly',
            metric: 'buyers',
            comparePrevious: true,
            updatedBy: 'dev-harness',
          }}
          suppliers={mockSuppliers}
          schedules={schedules}
          supplyProfiles={supplyProfiles}
          shoppingList={shoppingList}
          competitors={isolatedCompetitors}
          competitorPrices={isolatedCompetitorPrices}
          onOpenCommunicationDraft={(draft) => {
            setIsolatedDraft(draft);
            navigateToTab('communications');
          }}
          isolatedMode
          isolatedSalesWithItems={isolatedSalesWithItems}
          onIsolatedAddShoppingItem={(item) => setShoppingList((prev) => [item, ...prev])}
          onIsolatedUpdateProductPrice={(productId, newSalePrice) =>
            setIsolatedProductPriceOverrides((prev) => ({ ...prev, [productId]: newSalePrice }))
          }
          onIsolatedAddCompetitor={(comp) => setIsolatedCompetitors((prev) => [comp, ...prev])}
          onIsolatedLogCompetitorPrice={(entry) =>
            setIsolatedCompetitorPrices((prev) => [entry, ...prev])
          }
          onIsolatedDeleteCompetitorPrice={(entryId) =>
            setIsolatedCompetitorPrices((prev) => prev.filter((x) => x.id !== entryId))
          }
        />
      )}

      {isolatedHasOperational && activeTab === 'purchasing' && (
        <PurchasingPlannerView
          business={mockBusiness}
          userId="dev-harness"
          role={initialQueryRole}
          products={isolatedProducts}
          suppliers={mockSuppliers}
          purchases={mockPurchases}
          sales={isolatedSales}
          schedules={schedules}
          shoppingList={shoppingList}
          supplyProfiles={supplyProfiles}
          openCashSession={null}
          onRefreshCounts={async () => {}}
          isolatedMode
          onIsolatedAddShoppingItem={(item) => setShoppingList((prev) => [item, ...prev])}
          onIsolatedDeleteShoppingItem={(id) =>
            setShoppingList((prev) => prev.filter((item) => item.id !== id))
          }
          onIsolatedAddSchedule={(schedule) => setSchedules((prev) => [schedule, ...prev])}
        />
      )}

      {activeTab === 'staff' && (
        <StaffManagementView
          business={mockBusiness}
          userId="dev-harness"
          userDisplayName={mockUser.displayName || 'Modo Pruebas DEV'}
          role={initialQueryRole}
          subscription={isolatedSub}
          employees={isolatedEmployees}
          schedules={isolatedWorkSchedules}
          attendanceRecords={isolatedAttendance}
          requests={isolatedStaffRequests}
          tasks={isolatedStaffTasks}
          taskTemplates={isolatedTaskTemplates}
          payments={isolatedStaffPayments}
          laborEstimations={canViewStaffEconomics(initialQueryRole) ? isolatedLaborEstimations : []}
          laborScaleOverrides={canViewStaffEconomics(initialQueryRole) ? isolatedLaborScaleOverrides : []}
          notifications={isolatedStaffNotifications}
          sales={isolatedHasOperational ? isolatedSales : []}
          salesWithItems={isolatedHasOperational ? isolatedSalesWithItems : []}
          openCashSession={null}
          onNavigateTab={navigateToTab}
          onOpenCommunicationDraft={
            isolatedHasOperational
              ? (draft) => {
                  setIsolatedDraft(draft);
                  navigateToTab('communications');
                }
              : undefined
          }
          isolatedMode
          isolatedHandlers={isolatedStaffHandlers}
        />
      )}

      {activeTab === 'copilot' && (
        <CopilotView
          business={mockBusiness}
          products={isolatedHasOperational ? isolatedProducts : []}
          sales={isolatedHasOperational ? isolatedSales : []}
          expenses={[]}
          purchases={isolatedHasOperational ? mockPurchases : []}
          clients={isolatedHasOperational ? isolatedClients : []}
          orders={[]}
          cashSessions={[]}
          alerts={isolatedAlerts}
          suppliers={isolatedHasOperational ? mockSuppliers : []}
          supplierSchedules={isolatedHasOperational ? schedules : []}
          shoppingList={isolatedHasOperational ? shoppingList : []}
          communications={isolatedHasOperational ? isolatedComms : []}
          role={initialQueryRole}
          userId="dev-harness"
          employees={isolatedEmployees}
          workSchedules={isolatedWorkSchedules}
          attendanceRecords={isolatedAttendance}
          staffRequests={isolatedStaffRequests}
          staffTasks={isolatedStaffTasks}
          staffPayments={canViewStaffEconomics(initialQueryRole) ? isolatedStaffPayments : []}
          fiscalProfile={isolatedHasOperational ? isolatedFiscalProfile : null}
          taxObligations={isolatedHasOperational ? isolatedTaxObligations : []}
          marketCompetitors={isolatedHasOperational ? isolatedCompetitors : []}
          competitorPrices={isolatedHasOperational ? isolatedCompetitorPrices : []}
          supplyProfiles={isolatedHasOperational ? supplyProfiles : []}
          pendingOfflineCount={isolatedOfflineController.pendingCount}
          initialQuestion={isolatedLuxyQuestion}
          onConsumeInitialQuestion={() => setIsolatedLuxyQuestion(null)}
          onNavigateTab={navigateToTab}
          onOpenCommunicationDraft={
            isolatedHasOperational
              ? (draft) => {
                  setIsolatedDraft(draft);
                  navigateToTab('communications');
                }
              : undefined
          }
          isolatedMode
          isolatedSalesWithItems={isolatedHasOperational ? isolatedSalesWithItems : []}
        />
      )}

      {isolatedHasOperational && activeTab === 'communications' && (
        <CommunicationsCenterView
          business={mockBusiness}
          userId="dev-harness"
          role={initialQueryRole}
          clients={isolatedClients}
          suppliers={mockSuppliers}
          products={isolatedProducts}
          orders={[]}
          employees={isolatedEmployees}
          communications={isolatedComms}
          initialDraft={isolatedDraft}
          onConsumeInitialDraft={() => setIsolatedDraft(null)}
          isolatedMode
          onIsolatedCreateCommunication={(rec) => setIsolatedComms((prev) => [rec, ...prev])}
          onIsolatedConfirmSent={(commId) =>
            setIsolatedComms((prev) =>
              prev.map((c) =>
                c.id === commId
                  ? { ...c, status: 'sent', confirmedSentBy: 'dev-harness', confirmedSentAt: new Date() }
                  : c
              )
            )
          }
        />
      )}

      {isolatedHasOperational && activeTab === 'alerts' && (
        <AlertsCenterView
          business={mockBusiness}
          alerts={isolatedAlerts}
          onNavigateTab={navigateToTab}
        />
      )}

      {isolatedHasOperational && activeTab === 'plans' && (
        <SubscriptionsAuditView
          business={mockBusiness}
          userId="dev-harness"
          role={initialQueryRole}
          productCount={isolatedProducts.length}
          memberCount={2}
          subscription={isolatedSub}
          isolatedMode
          onIsolatedSaveSubscription={setIsolatedSub}
        />
      )}

      {activeTab === 'help' && <HelpCenterView />}

      <OfflineContingencyModal
        open={isolatedOfflineCenterOpen}
        onClose={() => setIsolatedOfflineCenterOpen(false)}
        currency={mockBusiness.currency}
        controller={isolatedOfflineController}
      />
    </AppShell>
  );
}

export default function App() {
  const params =
    import.meta.env.DEV && typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : null;
  const isIsolatedDevHarness = params?.get('isolated_test_harness') === '1';
  const isSplashPreview = params?.get('splash_preview') === '1';

  return (
    <ErrorBoundary>
      <NavigationBackProvider>
        {isSplashPreview ? (
          <SplashScreen stageLabel="Iniciando Comercio..." progressPct={68} />
        ) : isIsolatedDevHarness ? (
          <DevIsolatedTestHarness />
        ) : (
          <AppContent />
        )}
      </NavigationBackProvider>
    </ErrorBoundary>
  );
}
