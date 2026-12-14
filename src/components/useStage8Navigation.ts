import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isPrimaryTab,
  isSecondaryTab,
  popTabNavigation,
  pushTabNavigation,
  type NavTabId,
  type NavigationTransitionDirection,
  type TabNavigationState,
} from '../domain/stage8Navigation';
import { useNavigationBack } from './NavigationBackContext';

interface UseStage8NavigationOptions {
  initialTab?: NavTabId;
  resetKey?: string | null;
}

export function useStage8Navigation(options: UseStage8NavigationOptions = {}) {
  const { initialTab = 'dashboard', resetKey } = options;
  const { hasLevel3Detail, closeTopLevel3 } = useNavigationBack();

  const [navState, setNavState] = useState<TabNavigationState>(() => ({
    activeTab: initialTab,
    stack: isSecondaryTab(initialTab) ? ['more'] : [],
  }));
  const [transitionDirection, setTransitionDirection] =
    useState<NavigationTransitionDirection>('none');
  const [transitionNonce, setTransitionNonce] = useState(0);

  const navStateRef = useRef(navState);
  navStateRef.current = navState;
  const hasLevel3Ref = useRef(hasLevel3Detail);
  hasLevel3Ref.current = hasLevel3Detail;
  const closeTopLevel3Ref = useRef(closeTopLevel3);
  closeTopLevel3Ref.current = closeTopLevel3;

  // Preserve per-tab scroll positions across tab switches without extra queries
  const scrollPositionsRef = useRef<Partial<Record<NavTabId, number>>>({});

  const restoreScrollForTab = useCallback((tab: NavTabId, forceTop = false) => {
    if (typeof window === 'undefined') return;
    const targetY = forceTop ? 0 : (scrollPositionsRef.current[tab] ?? 0);
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: targetY, behavior: 'auto' });
    });
  }, []);

  // Reset navigation cleanly when active business changes
  const prevResetKeyRef = useRef(resetKey);
  useEffect(() => {
    if (prevResetKeyRef.current === resetKey) return;
    prevResetKeyRef.current = resetKey;
    scrollPositionsRef.current = {};
    setNavState({
      activeTab: initialTab,
      stack: isSecondaryTab(initialTab) ? ['more'] : [],
    });
    setTransitionDirection('none');
  }, [resetKey, initialTab]);

  // Push browser history sentinel when opening a Level 3 detail so Android Back closes it first
  const prevLevel3Ref = useRef(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (hasLevel3Detail && !prevLevel3Ref.current) {
      try {
        window.history.pushState({ enbSentinel: 'level3' }, '');
      } catch {
        // ignore restricted history environments
      }
    }
    prevLevel3Ref.current = hasLevel3Detail;
  }, [hasLevel3Detail]);

  const navigateToTab = useCallback(
    (nextTab: NavTabId) => {
      const current = navStateRef.current;
      if (nextTab === current.activeTab) return;

      if (typeof window !== 'undefined') {
        scrollPositionsRef.current[current.activeTab] = window.scrollY;
      }

      const { state: nextState, direction } = pushTabNavigation(current, nextTab);
      navStateRef.current = nextState;
      setNavState(nextState);
      setTransitionDirection(direction);
      setTransitionNonce((n) => n + 1);

      if (typeof window !== 'undefined') {
        const shouldPushHistory =
          isSecondaryTab(nextState.activeTab) ||
          (isPrimaryTab(nextState.activeTab) && nextState.activeTab !== 'dashboard');
        if (shouldPushHistory) {
          try {
            window.history.pushState(
              { enbSentinel: 'tab', tab: nextState.activeTab },
              ''
            );
          } catch {
            // ignore
          }
        }
      }

      // Entering a Level 2 screen starts cleanly at the top; returning to Level 1 restores scroll
      restoreScrollForTab(nextTab, isSecondaryTab(nextTab));
    },
    [restoreScrollForTab]
  );

  const navigateBack = useCallback(() => {
    if (closeTopLevel3Ref.current()) {
      return;
    }

    const current = navStateRef.current;
    if (typeof window !== 'undefined') {
      scrollPositionsRef.current[current.activeTab] = window.scrollY;
    }

    const popped = popTabNavigation(current);
    if (popped.handled) {
      navStateRef.current = popped.state;
      setNavState(popped.state);
      setTransitionDirection(popped.direction);
      setTransitionNonce((n) => n + 1);
      restoreScrollForTab(popped.state.activeTab, false);
      return;
    }

    if (current.activeTab !== 'dashboard') {
      const homeState: TabNavigationState = { activeTab: 'dashboard', stack: [] };
      navStateRef.current = homeState;
      setNavState(homeState);
      setTransitionDirection('backward');
      setTransitionNonce((n) => n + 1);
      restoreScrollForTab('dashboard', false);
    }
  }, [restoreScrollForTab]);

  // Synchronize Android hardware / browser Back button with 3-level hierarchy
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      if (hasLevel3Ref.current && closeTopLevel3Ref.current()) {
        return;
      }

      const current = navStateRef.current;
      const popped = popTabNavigation(current);
      if (popped.handled) {
        navStateRef.current = popped.state;
        setNavState(popped.state);
        setTransitionDirection('backward');
        setTransitionNonce((n) => n + 1);
        restoreScrollForTab(popped.state.activeTab, false);
        return;
      }

      if (current.activeTab !== 'dashboard') {
        const homeState: TabNavigationState = { activeTab: 'dashboard', stack: [] };
        navStateRef.current = homeState;
        setNavState(homeState);
        setTransitionDirection('backward');
        setTransitionNonce((n) => n + 1);
        restoreScrollForTab('dashboard', false);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [restoreScrollForTab]);

  return {
    activeTab: navState.activeTab,
    navState,
    transitionDirection,
    transitionNonce,
    navigateToTab,
    navigateBack,
  };
}
