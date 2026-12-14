export type NavTabId =
  | 'dashboard'
  | 'products'
  | 'sales'
  | 'cash'
  | 'reports'
  | 'finances'
  | 'health'
  | 'intelligence'
  | 'purchasing'
  | 'copilot'
  | 'communications'
  | 'staff'
  | 'alerts'
  | 'plans'
  | 'help'
  | 'more';

export type PrimaryNavTab = 'dashboard' | 'products' | 'sales' | 'cash' | 'more';

export const PRIMARY_TAB_ORDER: readonly PrimaryNavTab[] = [
  'dashboard',
  'products',
  'sales',
  'cash',
  'more',
];

export const SECONDARY_TABS: readonly NavTabId[] = [
  'reports',
  'finances',
  'health',
  'intelligence',
  'purchasing',
  'copilot',
  'communications',
  'staff',
  'alerts',
  'plans',
  'help',
];

export const TAB_LABELS: Record<NavTabId, string> = {
  dashboard: 'Inicio',
  products: 'Productos',
  sales: 'Ventas',
  cash: 'Caja',
  more: 'Más',
  reports: 'Reportes e IVA',
  finances: 'Inteligencia Financiera',
  health: 'Salud del Negocio',
  intelligence: 'Inteligencia Comercial',
  purchasing: 'Plan Compras',
  copilot: 'Copiloto Luxy',
  communications: 'Comunicaciones',
  staff: 'Personal',
  alerts: 'Alertas',
  plans: 'Planes y Auditoría',
  help: 'Ayuda',
};

export type NavigationTransitionDirection = 'forward' | 'backward' | 'none';
export type HorizontalSwipeDirection = 'left' | 'right';
export type GestureClassification = 'left' | 'right' | 'vertical' | 'none';
export type NavigationHierarchyLevel = 1 | 2 | 3;

export interface TabNavigationState {
  activeTab: NavTabId;
  stack: NavTabId[];
}

export const INITIAL_NAVIGATION_STATE: TabNavigationState = {
  activeTab: 'dashboard',
  stack: [],
};

export function isPrimaryTab(tab: NavTabId): tab is PrimaryNavTab {
  return (PRIMARY_TAB_ORDER as readonly string[]).includes(tab);
}

export function isSecondaryTab(tab: NavTabId): boolean {
  return (SECONDARY_TABS as readonly string[]).includes(tab);
}

export function getPrimaryTabIndex(tab: NavTabId): number {
  return (PRIMARY_TAB_ORDER as readonly string[]).indexOf(tab);
}

export function getAdjacentPrimaryTab(
  current: NavTabId,
  direction: 'next' | 'prev'
): PrimaryNavTab | null {
  const idx = getPrimaryTabIndex(current);
  if (idx === -1) return null;
  const nextIdx = direction === 'next' ? idx + 1 : idx - 1;
  if (nextIdx < 0 || nextIdx >= PRIMARY_TAB_ORDER.length) return null;
  return PRIMARY_TAB_ORDER[nextIdx];
}

export function getLevel1TransitionDirection(
  fromTab: NavTabId,
  toTab: NavTabId
): NavigationTransitionDirection {
  if (fromTab === toTab) return 'none';
  const fromIdx = getPrimaryTabIndex(fromTab);
  const toIdx = getPrimaryTabIndex(toTab);
  if (fromIdx !== -1 && toIdx !== -1) {
    return toIdx > fromIdx ? 'forward' : 'backward';
  }
  if (isSecondaryTab(fromTab) && isPrimaryTab(toTab)) {
    return 'backward';
  }
  if (isPrimaryTab(fromTab) && isSecondaryTab(toTab)) {
    return 'forward';
  }
  return 'forward';
}

export function pushTabNavigation(
  state: TabNavigationState,
  nextTab: NavTabId
): { state: TabNavigationState; direction: NavigationTransitionDirection } {
  if (nextTab === state.activeTab) {
    return { state, direction: 'none' };
  }

  if (isPrimaryTab(nextTab)) {
    return {
      state: {
        activeTab: nextTab,
        stack: [],
      },
      direction: getLevel1TransitionDirection(state.activeTab, nextTab),
    };
  }

  // Secondary tab (Level 2): push current tab onto return stack cleanly (capped at 8)
  const prevTop = state.stack[state.stack.length - 1];
  const nextStack =
    prevTop === state.activeTab
      ? state.stack
      : [...state.stack, state.activeTab].slice(-8);

  return {
    state: {
      activeTab: nextTab,
      stack: nextStack,
    },
    direction: 'forward',
  };
}

export function popTabNavigation(state: TabNavigationState): {
  state: TabNavigationState;
  direction: NavigationTransitionDirection;
  handled: boolean;
} {
  if (state.stack.length > 0) {
    const nextStack = state.stack.slice(0, -1);
    const parentTab = state.stack[state.stack.length - 1];
    return {
      state: {
        activeTab: parentTab,
        stack: nextStack,
      },
      direction: 'backward',
      handled: true,
    };
  }

  if (isSecondaryTab(state.activeTab)) {
    return {
      state: {
        activeTab: 'more',
        stack: [],
      },
      direction: 'backward',
      handled: true,
    };
  }

  return {
    state,
    direction: 'none',
    handled: false,
  };
}

export function resolveSecondaryOriginTab(state: TabNavigationState): NavTabId {
  if (state.stack.length > 0) {
    return state.stack[state.stack.length - 1];
  }
  return 'more';
}

export function resolvePrimaryHighlightTab(state: TabNavigationState): PrimaryNavTab {
  if (isPrimaryTab(state.activeTab)) {
    return state.activeTab;
  }
  const root = state.stack.find((t) => isPrimaryTab(t));
  return root && isPrimaryTab(root) ? root : 'more';
}

export function resolveNavigationHierarchyLevel(params: {
  activeTab: NavTabId;
  hasLevel3Detail: boolean;
}): NavigationHierarchyLevel {
  if (params.hasLevel3Detail) return 3;
  if (isSecondaryTab(params.activeTab)) return 2;
  return 1;
}

export type HorizontalSwipeResolution =
  | { type: 'none' }
  | { type: 'pop_secondary' }
  | { type: 'switch_primary'; targetTab: PrimaryNavTab };

export function resolveHorizontalSwipeAction(params: {
  activeTab: NavTabId;
  stack: NavTabId[];
  hasLevel3Detail: boolean;
  direction: HorizontalSwipeDirection;
}): HorizontalSwipeResolution {
  // Level 3 overlays/details block background lateral switching
  if (params.hasLevel3Detail) {
    return { type: 'none' };
  }

  // Level 2 screens: right swipe returns cleanly to parent; left swipe never jumps arbitrarily
  if (isSecondaryTab(params.activeTab)) {
    if (params.direction === 'right') {
      return { type: 'pop_secondary' };
    }
    return { type: 'none' };
  }

  // Level 1 primary tabs: bidirectional navigation strictly following PRIMARY_TAB_ORDER
  const target = getAdjacentPrimaryTab(
    params.activeTab,
    params.direction === 'left' ? 'next' : 'prev'
  );
  if (!target) {
    return { type: 'none' };
  }
  return { type: 'switch_primary', targetTab: target };
}

export interface TouchGestureClassificationInput {
  dx: number;
  dy: number;
  durationMs: number;
  deadzonePx?: number;
  minDistancePx?: number;
  quickFlickDistancePx?: number;
  quickFlickMinVelocityPxPerMs?: number;
  horizontalRatioThreshold?: number;
}

export function classifyTouchGesture(
  input: TouchGestureClassificationInput
): GestureClassification {
  const {
    dx,
    dy,
    durationMs,
    deadzonePx = 12,
    minDistancePx = 50,
    quickFlickDistancePx = 34,
    quickFlickMinVelocityPxPerMs = 0.38,
    horizontalRatioThreshold = 1.45,
  } = input;

  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  if (absX < deadzonePx && absY < deadzonePx) {
    return 'none';
  }

  // Vertical scrolling wins whenever vertical travel is significant relative to horizontal
  if (absY >= absX || absX < absY * horizontalRatioThreshold) {
    return 'vertical';
  }

  const safeDuration = Math.max(1, durationMs);
  const velocity = absX / safeDuration;
  const passedThreshold =
    absX >= minDistancePx ||
    (absX >= quickFlickDistancePx && velocity >= quickFlickMinVelocityPxPerMs);

  if (!passedThreshold) {
    return 'none';
  }

  return dx < 0 ? 'left' : 'right';
}

export function detectAxisLock(params: {
  dx: number;
  dy: number;
  deadzonePx?: number;
  ratioThreshold?: number;
}): 'x' | 'y' | null {
  const { dx, dy, deadzonePx = 10, ratioThreshold = 1.35 } = params;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < deadzonePx && absY < deadzonePx) return null;
  if (absY >= absX) return 'y';
  return absX >= absY * ratioThreshold ? 'x' : 'y';
}

export function isEdgeExclusionTouch(
  clientX: number,
  viewportWidth: number,
  edgeMarginPx = 22
): boolean {
  if (viewportWidth <= 0) return false;
  return clientX <= edgeMarginPx || clientX >= viewportWidth - edgeMarginPx;
}

export function computeSwipeVisualOffsetPx(params: {
  dx: number;
  lockedAxis: 'x' | 'y' | null;
  canSwipeLeft: boolean;
  canSwipeRight: boolean;
  maxVisualOffsetPx?: number;
}): number {
  const { dx, lockedAxis, canSwipeLeft, canSwipeRight, maxVisualOffsetPx = 52 } = params;
  if (lockedAxis !== 'x' || dx === 0) return 0;

  const movingLeft = dx < 0;
  const allowed = movingLeft ? canSwipeLeft : canSwipeRight;
  const factor = allowed ? 0.35 : 0.12;
  const raw = dx * factor;
  const limit = allowed ? maxVisualOffsetPx : Math.round(maxVisualOffsetPx * 0.3);
  return Math.max(-limit, Math.min(limit, Math.round(raw)));
}

export interface GestureElementBlockDescriptor {
  tagName: string;
  isContentEditable?: boolean;
  role?: string | null;
  gestureIgnoreAttr?: string | null;
  insideDialog?: boolean;
  insideHorizontalScrollable?: boolean;
  insideInteractiveControl?: boolean;
}

const BLOCKED_INPUT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'CANVAS']);
const BLOCKED_ROLES = new Set([
  'slider',
  'spinbutton',
  'scrollbar',
  'dialog',
  'alertdialog',
  'tablist',
  'tab',
]);

export function shouldBlockGestureElement(desc: GestureElementBlockDescriptor): boolean {
  const tag = desc.tagName.toUpperCase();
  if (BLOCKED_INPUT_TAGS.has(tag)) return true;
  if (desc.isContentEditable) return true;
  if (desc.gestureIgnoreAttr === 'true') return true;
  if (desc.insideDialog) return true;
  if (desc.insideHorizontalScrollable) return true;
  if (desc.insideInteractiveControl) return true;
  if (desc.role && BLOCKED_ROLES.has(desc.role.toLowerCase())) return true;
  return false;
}
