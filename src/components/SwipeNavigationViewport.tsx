import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  classifyTouchGesture,
  computeSwipeVisualOffsetPx,
  detectAxisLock,
  getAdjacentPrimaryTab,
  isEdgeExclusionTouch,
  isPrimaryTab,
  isSecondaryTab,
  resolveHorizontalSwipeAction,
  shouldBlockGestureElement,
  type NavTabId,
  type NavigationTransitionDirection,
} from '../domain/stage8Navigation';
import { useNavigationBack } from './NavigationBackContext';

interface SwipeNavigationViewportProps {
  activeTab: NavTabId;
  tabStack: NavTabId[];
  transitionDirection: NavigationTransitionDirection;
  transitionNonce: number;
  onSwitchPrimaryTab: (targetTab: NavTabId) => void;
  onPopSecondary: () => void;
  children: React.ReactNode;
}

function isDomTouchBlocked(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;

  // Immediate check on active focused input if user is interacting near form fields
  let current: Element | null = target;
  while (current) {
    const tag = current.tagName.toUpperCase();
    const role = current.getAttribute('role');
    const gestureIgnoreAttr = current.getAttribute('data-gesture-ignore');
    const isContentEditable =
      current instanceof HTMLElement ? current.isContentEditable : false;

    const style =
      current instanceof HTMLElement ? window.getComputedStyle(current) : null;
    const overflowX = style?.overflowX ?? '';
    const isHorizontalScroller =
      (overflowX === 'auto' || overflowX === 'scroll') &&
      current.scrollWidth > current.clientWidth + 4;

    const isDialog =
      role === 'dialog' ||
      role === 'alertdialog' ||
      current.getAttribute('aria-modal') === 'true';

    // Allow SVG icons inside normal cards, but block interactive data-viz SVGs and chart wrappers
    const isInteractiveChart =
      tag === 'CANVAS' ||
      current.hasAttribute('data-chart-mode') ||
      current.classList.contains('recharts-wrapper') ||
      (tag === 'SVG' &&
        (current.getAttribute('role') === 'img' || current.clientWidth > 180));

    const isControl =
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      tag === 'OPTION' ||
      tag === 'LABEL' ||
      tag === 'CANVAS' ||
      role === 'slider' ||
      role === 'spinbutton' ||
      role === 'tablist' ||
      role === 'tab';

    if (
      shouldBlockGestureElement({
        tagName: tag,
        isContentEditable,
        role,
        gestureIgnoreAttr,
        insideDialog: isDialog,
        insideHorizontalScrollable: isHorizontalScroller || isInteractiveChart,
        insideInteractiveControl: isControl,
      })
    ) {
      return true;
    }

    current = current.parentElement;
  }

  return false;
}

export const SwipeNavigationViewport: React.FC<SwipeNavigationViewportProps> = ({
  activeTab,
  tabStack,
  transitionDirection,
  transitionNonce,
  onSwitchPrimaryTab,
  onPopSecondary,
  children,
}) => {
  const { hasLevel3Detail } = useNavigationBack();
  const [dragOffsetPx, setDragOffsetPx] = useState(0);

  const gestureRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startTime: number;
    lockedAxis: 'x' | 'y' | null;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startTime: 0,
    lockedAxis: null,
  });

  const canSwipeLeft =
    !hasLevel3Detail &&
    isPrimaryTab(activeTab) &&
    getAdjacentPrimaryTab(activeTab, 'next') !== null;

  const canSwipeRight =
    !hasLevel3Detail &&
    (isSecondaryTab(activeTab) ||
      (isPrimaryTab(activeTab) && getAdjacentPrimaryTab(activeTab, 'prev') !== null));

  const resetGesture = useCallback(() => {
    gestureRef.current.active = false;
    gestureRef.current.lockedAxis = null;
    setDragOffsetPx(0);
  }, []);

  // Reset drag offset on tab switch
  useEffect(() => {
    resetGesture();
  }, [activeTab, transitionNonce, resetGesture]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length !== 1 || hasLevel3Detail) {
        resetGesture();
        return;
      }

      // Only activate gesture navigation on mobile / tablet touch widths (< 1024px)
      if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
        return;
      }

      const touch = e.touches[0];
      const viewportW = typeof window !== 'undefined' ? window.innerWidth : 390;

      // Respect Android/iOS OS system edge back gestures
      if (isEdgeExclusionTouch(touch.clientX, viewportW)) {
        resetGesture();
        return;
      }

      // Ignore touches starting on inputs, charts, dialogs, or horizontal tables
      if (isDomTouchBlocked(e.target)) {
        resetGesture();
        return;
      }

      // Also avoid capturing while user is actively focused on a text input/textarea
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT' ||
          (activeEl instanceof HTMLElement && activeEl.isContentEditable))
      ) {
        resetGesture();
        return;
      }

      gestureRef.current = {
        active: true,
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: performance.now(),
        lockedAxis: null,
      };
    },
    [hasLevel3Detail, resetGesture]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g.active || e.touches.length !== 1) return;

      const touch = e.touches[0];
      const dx = touch.clientX - g.startX;
      const dy = touch.clientY - g.startY;

      if (g.lockedAxis === null) {
        const nextLock = detectAxisLock({ dx, dy });
        if (nextLock === null) return;
        g.lockedAxis = nextLock;
      }

      // If vertical scroll won, immediately yield completely to native scrolling
      if (g.lockedAxis === 'y') {
        g.active = false;
        setDragOffsetPx(0);
        return;
      }

      const offset = computeSwipeVisualOffsetPx({
        dx,
        lockedAxis: g.lockedAxis,
        canSwipeLeft,
        canSwipeRight,
      });
      setDragOffsetPx(offset);
    },
    [canSwipeLeft, canSwipeRight]
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g.active) {
        setDragOffsetPx(0);
        return;
      }

      const touch = e.changedTouches[0];
      if (!touch) {
        resetGesture();
        return;
      }

      const dx = touch.clientX - g.startX;
      const dy = touch.clientY - g.startY;
      const durationMs = Math.max(1, performance.now() - g.startTime);
      const wasLockedY = g.lockedAxis === 'y';

      resetGesture();
      if (wasLockedY) return;

      const classified = classifyTouchGesture({ dx, dy, durationMs });
      if (classified !== 'left' && classified !== 'right') {
        return;
      }

      const resolution = resolveHorizontalSwipeAction({
        activeTab,
        stack: tabStack,
        hasLevel3Detail,
        direction: classified,
      });

      if (resolution.type === 'switch_primary') {
        onSwitchPrimaryTab(resolution.targetTab);
      } else if (resolution.type === 'pop_secondary') {
        onPopSecondary();
      }
    },
    [
      activeTab,
      tabStack,
      hasLevel3Detail,
      onSwitchPrimaryTab,
      onPopSecondary,
      resetGesture,
    ]
  );

  const animTargetRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (transitionNonce <= 0 || transitionDirection === 'none') return;
    const el = animTargetRef.current;
    if (!el) return;
    el.classList.remove('enb-nav-enter-forward', 'enb-nav-enter-backward');
    // Force style reflow once so consecutive swipes replay the compositor animation cleanly
    void el.offsetWidth;
    el.classList.add(
      transitionDirection === 'forward' ? 'enb-nav-enter-forward' : 'enb-nav-enter-backward'
    );
  }, [activeTab, transitionDirection, transitionNonce]);

  return (
    <div
      data-testid="swipe-navigation-viewport"
      data-active-tab={activeTab}
      data-nav-level={hasLevel3Detail ? '3' : isSecondaryTab(activeTab) ? '2' : '1'}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={resetGesture}
      className="min-w-0 touch-pan-y"
    >
      <div
        ref={animTargetRef}
        style={
          dragOffsetPx !== 0
            ? {
                transform: `translate3d(${dragOffsetPx}px, 0, 0)`,
                transition: 'none',
              }
            : undefined
        }
      >
        {children}
      </div>
    </div>
  );
};
