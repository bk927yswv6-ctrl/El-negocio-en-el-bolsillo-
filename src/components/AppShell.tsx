import React from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  CalendarDays,
  ChevronDown,
  HeartPulse,
  HelpCircle,
  Home,
  Landmark,
  LayoutGrid,
  LogOut,
  MessageCircle,
  Package,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import {
  canAccessOperationalModules,
  ROLE_LABELS,
  type Business,
  type MemberRole,
} from '../domain/types';
import {
  isSecondaryTab,
  resolvePrimaryHighlightTab,
  resolveSecondaryOriginTab,
  TAB_LABELS,
  type NavTabId,
  type NavigationTransitionDirection,
  type TabNavigationState,
} from '../domain/stage8Navigation';
import { BrandLogo } from './BrandLogo';
import {
  NetworkSyncButton,
  OfflineIndicator,
  PWAInstallButton,
} from './PWAInstallButton';
import { SwipeNavigationViewport } from './SwipeNavigationViewport';
import type { GlobalNetworkStatus } from '../domain/offlineContingency';

export type AppTab = NavTabId;

interface AppShellProps {
  user: User;
  business: Business;
  role: MemberRole;
  activeTab: AppTab;
  navState?: TabNavigationState;
  transitionDirection?: NavigationTransitionDirection;
  transitionNonce?: number;
  lowStockAlertCount: number;
  unreadAlertCount: number;
  onSelectTab: (tab: AppTab) => void;
  onNavigateBack?: () => void;
  onOpenBusinessSwitcher: () => void;
  onLogout: () => void;
  networkStatus?: GlobalNetworkStatus;
  pendingOfflineCount?: number;
  conflictOfflineCount?: number;
  errorOfflineCount?: number;
  onOpenOfflineCenter?: () => void;
  children: React.ReactNode;
}

type NavItem = { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> };

const DESKTOP_NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Inicio', icon: Home },
  { id: 'products', label: 'Productos', icon: Package },
  { id: 'sales', label: 'Ventas', icon: ShoppingBag },
  { id: 'cash', label: 'Caja', icon: Wallet },
  { id: 'staff', label: 'Personal', icon: Users },
  { id: 'reports', label: 'Reportes', icon: BarChart3 },
  { id: 'finances', label: 'Finanzas', icon: Landmark },
  { id: 'health', label: 'Salud Negocio', icon: HeartPulse },
  { id: 'intelligence', label: 'Inteligencia', icon: TrendingUp },
  { id: 'purchasing', label: 'Plan Compras', icon: CalendarDays },
  { id: 'copilot', label: 'Copiloto Luxy', icon: Sparkles },
  { id: 'communications', label: 'Comunicaciones', icon: MessageCircle },
  { id: 'alerts', label: 'Alertas', icon: Bell },
  { id: 'plans', label: 'Planes y Auditoría', icon: ShieldCheck },
  { id: 'help', label: 'Ayuda', icon: HelpCircle },
  { id: 'more', label: 'Más', icon: LayoutGrid },
];

const EMPLOYEE_DESKTOP_NAV_ITEMS: NavItem[] = [
  { id: 'staff', label: 'Mi Personal', icon: Users },
  { id: 'copilot', label: 'Copiloto Luxy', icon: Sparkles },
  { id: 'help', label: 'Ayuda', icon: HelpCircle },
];

const MOBILE_NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Inicio', icon: Home },
  { id: 'products', label: 'Productos', icon: Package },
  { id: 'sales', label: 'Ventas', icon: ShoppingBag },
  { id: 'cash', label: 'Caja', icon: Wallet },
  { id: 'more', label: 'Más', icon: LayoutGrid },
];

const EMPLOYEE_MOBILE_NAV_ITEMS: NavItem[] = [
  { id: 'staff', label: 'Personal', icon: Users },
  { id: 'copilot', label: 'Luxy', icon: Sparkles },
  { id: 'help', label: 'Ayuda', icon: HelpCircle },
];

const NavSilhouetteIcon: React.FC<{ id: AppTab; active: boolean }> = ({ id, active }) => {
  const common = {
    viewBox: '0 0 24 24',
    className: `w-5 h-5 shrink-0 transition-transform duration-200 ${active ? 'scale-110' : ''}`,
    'aria-hidden': true as const,
  };
  const stroke = '#111111';
  const fill = '#FFFFFF';
  const sw = 1.75;

  switch (id) {
    case 'dashboard':
      return (
        <svg {...common}>
          <path
            d="M3 10.5L12 3l9 7.5V20a1.5 1.5 0 0 1-1.5 1.5H15v-6h-6v6H4.5A1.5 1.5 0 0 1 3 20v-9.5z"
            fill={fill}
            stroke={stroke}
            strokeWidth={sw}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'products':
      return (
        <svg {...common}>
          <path
            d="M12 2.5L20.5 7v10L12 21.5 3.5 17V7L12 2.5z"
            fill={fill}
            stroke={stroke}
            strokeWidth={sw}
            strokeLinejoin="round"
          />
          <path
            d="M3.5 7L12 11.5 20.5 7M12 11.5v10"
            fill="none"
            stroke={stroke}
            strokeWidth={sw}
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'sales':
      return (
        <svg {...common}>
          <path
            d="M6 7.5h12l1.5 13a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1L6 7.5z"
            fill={fill}
            stroke={stroke}
            strokeWidth={sw}
            strokeLinejoin="round"
          />
          <path
            d="M9 7.5V6a3 3 0 0 1 6 0v1.5"
            fill="none"
            stroke={stroke}
            strokeWidth={sw}
            strokeLinecap="round"
          />
        </svg>
      );
    case 'cash':
      return (
        <svg {...common}>
          <rect
            x="2.5"
            y="5"
            width="19"
            height="14"
            rx="3"
            fill={fill}
            stroke={stroke}
            strokeWidth={sw}
          />
          <path
            d="M15.5 10h6v4h-6a2 2 0 0 1 0-4z"
            fill="#E0F2FE"
            stroke={stroke}
            strokeWidth={sw}
            strokeLinejoin="round"
          />
          <circle cx="16.5" cy="12" r="1" fill={stroke} />
        </svg>
      );
    case 'staff':
      return (
        <svg {...common}>
          <circle cx="9.5" cy="8" r="3.2" fill={fill} stroke={stroke} strokeWidth={sw} />
          <path
            d="M3.5 19.5c0-3 2.7-5 6-5s6 2 6 5H3.5z"
            fill={fill}
            stroke={stroke}
            strokeWidth={sw}
            strokeLinejoin="round"
          />
          <circle cx="16.8" cy="9" r="2.3" fill={fill} stroke={stroke} strokeWidth={sw} />
          <path
            d="M16.5 14.8c2.2.3 4 1.9 4 4.7h-3.2"
            fill="none"
            stroke={stroke}
            strokeWidth={sw}
            strokeLinecap="round"
          />
        </svg>
      );
    case 'copilot':
      return (
        <svg {...common}>
          <path
            d="M12 2.5l2.1 5.9 5.9 2.1-5.9 2.1-2.1 5.9-2.1-5.9-5.9-2.1 5.9-2.1L12 2.5z"
            fill={fill}
            stroke={stroke}
            strokeWidth={sw}
            strokeLinejoin="round"
          />
          <circle cx="19" cy="18.5" r="1.6" fill={fill} stroke={stroke} strokeWidth={1.4} />
        </svg>
      );
    case 'help':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" fill={fill} stroke={stroke} strokeWidth={sw} />
          <path
            d="M9.6 9.5a2.5 2.5 0 0 1 4.7 1c0 1.5-2.3 2-2.3 3.4"
            fill="none"
            stroke={stroke}
            strokeWidth={sw}
            strokeLinecap="round"
          />
          <circle cx="12" cy="17.2" r="1" fill={stroke} />
        </svg>
      );
    case 'more':
    default:
      return (
        <svg {...common}>
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" fill={fill} stroke={stroke} strokeWidth={sw} />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" fill={fill} stroke={stroke} strokeWidth={sw} />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" fill={fill} stroke={stroke} strokeWidth={sw} />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" fill={fill} stroke={stroke} strokeWidth={sw} />
        </svg>
      );
  }
};

export const AppShell: React.FC<AppShellProps> = ({
  user,
  business,
  role,
  activeTab,
  navState,
  transitionDirection = 'none',
  transitionNonce = 0,
  lowStockAlertCount,
  unreadAlertCount,
  onSelectTab,
  onNavigateBack,
  onOpenBusinessSwitcher,
  onLogout,
  networkStatus = 'online',
  pendingOfflineCount = 0,
  conflictOfflineCount = 0,
  errorOfflineCount = 0,
  onOpenOfflineCenter,
  children,
}) => {
  const effectiveNavState: TabNavigationState = navState ?? {
    activeTab,
    stack: [],
  };
  const isEmployeePortalOnly = !canAccessOperationalModules(role);
  const desktopItems = isEmployeePortalOnly ? EMPLOYEE_DESKTOP_NAV_ITEMS : DESKTOP_NAV_ITEMS;
  const mobileItems = isEmployeePortalOnly ? EMPLOYEE_MOBILE_NAV_ITEMS : MOBILE_NAV_ITEMS;
  const highlightedMobilePrimary = resolvePrimaryHighlightTab(effectiveNavState);
  const inSecondaryView = isSecondaryTab(activeTab) && !(isEmployeePortalOnly && activeTab === 'staff');
  const secondaryOriginTab = isEmployeePortalOnly ? 'staff' : resolveSecondaryOriginTab(effectiveNavState);
  const secondaryOriginLabel = TAB_LABELS[secondaryOriginTab] ?? 'Más';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B] flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="px-5 py-5 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <BrandLogo variant="mark" className="h-11 w-11" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#1E3A8A] truncate">
                El Negocio en el Bolsillo
              </div>
              <div className="text-xs text-slate-500">Spark · Cloud Firestore</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenBusinessSwitcher}
            className="mt-4 w-full flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-left hover:bg-blue-50/50 hover:border-blue-200 transition min-h-[44px] cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#1E293B] truncate">
                {business.name}
              </div>
              <div className="text-xs text-slate-500 truncate">
                {business.branchName ? `${business.branchName} · ` : ''}
                {ROLE_LABELS[role]}
              </div>
            </div>
            <ChevronDown className="h-4 w-4 text-slate-500 shrink-0" />
          </button>
        </div>

        <nav
          className="flex-1 overflow-y-auto px-3 py-4 space-y-1"
          aria-label="Navegación principal"
        >
          {desktopItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition min-h-[44px] whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-[#2563EB] ring-1 ring-blue-200/80'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#1E293B]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-5 w-5 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'products' && lowStockAlertCount > 0 && (
                  <span className="text-xs font-bold tabular-nums text-amber-700">
                    {lowStockAlertCount}
                  </span>
                )}
                {item.id === 'alerts' && unreadAlertCount > 0 && (
                  <span className="text-xs font-bold tabular-nums text-red-600">
                    {unreadAlertCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-2.5">
          {onOpenOfflineCenter && (
            <NetworkSyncButton
              status={networkStatus}
              pendingCount={pendingOfflineCount}
              conflictCount={conflictOfflineCount}
              errorCount={errorOfflineCount}
              onClick={onOpenOfflineCenter}
            />
          )}
          <PWAInstallButton />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 truncate">
                {user.displayName || 'Comerciante'}
              </div>
              <div className="text-xs text-slate-500 truncate">{user.email}</div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
              className="h-10 w-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 shrink-0 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Compact Header (< 60px) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenBusinessSwitcher}
          className="flex items-center gap-2.5 min-w-0 rounded-xl px-2 py-1.5 hover:bg-slate-100 min-h-[44px] cursor-pointer"
        >
          <BrandLogo variant="mark" className="h-9 w-9" />
          <div className="min-w-0 text-left">
            <div className="text-sm font-bold text-[#1E3A8A] truncate leading-tight">
              {business.name}
            </div>
            <div className="text-[11px] text-slate-500 truncate leading-tight">
              {business.branchName ? `${business.branchName} · ` : ''}
              {ROLE_LABELS[role]}
            </div>
          </div>
          <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {onOpenOfflineCenter && (
            <NetworkSyncButton
              compact
              status={networkStatus}
              pendingCount={pendingOfflineCount}
              conflictCount={conflictOfflineCount}
              errorCount={errorOfflineCount}
              onClick={onOpenOfflineCenter}
            />
          )}
          {!isEmployeePortalOnly && (
            <button
              type="button"
              onClick={() => onSelectTab('alerts')}
              aria-label={
                unreadAlertCount > 0
                  ? `Alertas inteligentes (${unreadAlertCount} sin leer)`
                  : 'Alertas inteligentes'
              }
              title="Alertas inteligentes"
              className={`relative h-11 w-11 rounded-xl flex items-center justify-center hover:bg-slate-100 shrink-0 cursor-pointer ${
                activeTab === 'alerts' ? 'text-[#2563EB] bg-blue-50' : 'text-slate-600'
              }`}
            >
              <Bell className="h-5 w-5" />
              {unreadAlertCount > 0 && (
                <span className="absolute top-1.5 right-1.5 text-[10px] font-extrabold leading-none text-red-600 tabular-nums">
                  {unreadAlertCount > 9 ? '9+' : unreadAlertCount}
                </span>
              )}
            </button>
          )}
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onLogout}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            className="h-11 w-11 rounded-xl flex items-center justify-center text-slate-600 hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Main Content with Generous Bottom Clearance for Floating Nav */}
      <main className="flex-1 min-w-0 w-full lg:pl-64 pb-28 lg:pb-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 min-w-0">
          <OfflineIndicator
            status={networkStatus}
            pendingCount={pendingOfflineCount}
            conflictCount={conflictOfflineCount}
            errorCount={errorOfflineCount}
            onOpenCenter={onOpenOfflineCenter}
          />

          {/* Level 2 Contextual Return Bar */}
          {inSecondaryView && (
            <div
              data-testid="level2-back-bar"
              className="no-print mb-4 flex items-center justify-between gap-3 rounded-2xl bg-white border border-slate-200/90 px-3 py-2 shadow-xs"
            >
              <button
                type="button"
                data-testid="level2-back-button"
                onClick={() => (onNavigateBack ? onNavigateBack() : onSelectTab(secondaryOriginTab))}
                className="inline-flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-semibold text-[#2563EB] hover:bg-blue-50 transition min-h-[40px] cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" />
                <span>Volver a {secondaryOriginLabel}</span>
              </button>
              <span className="text-xs font-medium text-slate-500 truncate pr-1">
                {TAB_LABELS[activeTab]}
              </span>
            </div>
          )}

          <SwipeNavigationViewport
            activeTab={activeTab}
            tabStack={effectiveNavState.stack}
            transitionDirection={transitionDirection}
            transitionNonce={transitionNonce}
            onSwitchPrimaryTab={(target) => onSelectTab(target)}
            onPopSecondary={() =>
              onNavigateBack ? onNavigateBack() : onSelectTab(secondaryOriginTab)
            }
          >
            {children}
          </SwipeNavigationViewport>
        </div>
      </main>

      {/* ENB Floating Cobalt Rounded-Rectangle Mobile Bottom Bar (~92% width, elevated) */}
      <nav
        aria-label="Navegación móvil"
        data-testid="floating-bottom-nav"
        className={`lg:hidden fixed left-1/2 -translate-x-1/2 bottom-[max(0.75rem,env(safe-area-inset-bottom))] w-[92%] max-w-[430px] z-30 rounded-[22px] bg-[#2563EB] border-[1.5px] border-[#111111] shadow-[0_10px_28px_-6px_rgba(30,58,138,0.45),0_2px_8px_-2px_rgba(17,17,17,0.18)] px-1.5 py-1.5 grid ${
          isEmployeePortalOnly ? 'grid-cols-3' : 'grid-cols-5'
        }`}
      >
        {mobileItems.map((item) => {
          const active = isEmployeePortalOnly
            ? activeTab === item.id
            : highlightedMobilePrimary === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`floating-nav-${item.id}`}
              data-active={active ? 'true' : 'false'}
              aria-current={activeTab === item.id ? 'page' : undefined}
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-[16px] px-1 py-1 text-[11px] whitespace-nowrap transition-colors duration-200 ease-out cursor-pointer select-none ${
                active
                  ? 'bg-[#1E3A8A]/45 text-white font-bold'
                  : 'text-white/90 font-medium hover:bg-white/10 hover:text-white'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1 rounded-full transition-all duration-200 ${
                  active ? 'w-5 bg-[#38BDF8] opacity-100' : 'w-0 bg-transparent opacity-0'
                }`}
              />
              <span className="mt-0.5 flex items-center justify-center">
                <NavSilhouetteIcon id={item.id} active={active} />
              </span>
              <span className="leading-tight tracking-[-0.01em] text-white">{item.label}</span>

              {item.id === 'products' && lowStockAlertCount > 0 && (
                <span className="absolute top-1 right-1.5 min-w-[16px] px-1 text-[10px] font-extrabold leading-tight text-[#111111] bg-amber-300 border border-[#111111] rounded-full tabular-nums">
                  {lowStockAlertCount > 99 ? '99+' : lowStockAlertCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
