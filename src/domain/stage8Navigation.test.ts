import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTouchGesture,
  computeSwipeVisualOffsetPx,
  detectAxisLock,
  getAdjacentPrimaryTab,
  INITIAL_NAVIGATION_STATE,
  isEdgeExclusionTouch,
  popTabNavigation,
  PRIMARY_TAB_ORDER,
  pushTabNavigation,
  resolveHorizontalSwipeAction,
  resolveNavigationHierarchyLevel,
  resolvePrimaryHighlightTab,
  resolveSecondaryOriginTab,
  shouldBlockGestureElement,
} from './stage8Navigation';

test('Etapa 8: orden estricto de los 5 apartados principales y navegación bidireccional', () => {
  assert.deepEqual(PRIMARY_TAB_ORDER, ['dashboard', 'products', 'sales', 'cash', 'more']);

  assert.equal(getAdjacentPrimaryTab('dashboard', 'prev'), null);
  assert.equal(getAdjacentPrimaryTab('dashboard', 'next'), 'products');
  assert.equal(getAdjacentPrimaryTab('products', 'next'), 'sales');
  assert.equal(getAdjacentPrimaryTab('sales', 'next'), 'cash');
  assert.equal(getAdjacentPrimaryTab('cash', 'next'), 'more');
  assert.equal(getAdjacentPrimaryTab('more', 'next'), null);

  assert.equal(getAdjacentPrimaryTab('more', 'prev'), 'cash');
  assert.equal(getAdjacentPrimaryTab('cash', 'prev'), 'sales');
  assert.equal(getAdjacentPrimaryTab('sales', 'prev'), 'products');
  assert.equal(getAdjacentPrimaryTab('products', 'prev'), 'dashboard');
});

test('Etapa 8: pila jerárquica de Nivel 1 -> Nivel 2 -> retorno coherente al padre', () => {
  const s1 = pushTabNavigation(INITIAL_NAVIGATION_STATE, 'more');
  assert.equal(s1.state.activeTab, 'more');
  assert.equal(s1.direction, 'forward');
  assert.deepEqual(s1.state.stack, []);

  // Más -> Informes (Nivel 2)
  const s2 = pushTabNavigation(s1.state, 'reports');
  assert.equal(s2.state.activeTab, 'reports');
  assert.equal(s2.direction, 'forward');
  assert.deepEqual(s2.state.stack, ['more']);
  assert.equal(resolveSecondaryOriginTab(s2.state), 'more');
  assert.equal(resolvePrimaryHighlightTab(s2.state), 'more');
  assert.equal(
    resolveNavigationHierarchyLevel({ activeTab: s2.state.activeTab, hasLevel3Detail: false }),
    2
  );

  // En Nivel 2 (Informes): deslizar a la derecha vuelve a Más, deslizar a la izquierda NO salta arbitrariamente
  assert.deepEqual(
    resolveHorizontalSwipeAction({
      activeTab: s2.state.activeTab,
      stack: s2.state.stack,
      hasLevel3Detail: false,
      direction: 'left',
    }),
    { type: 'none' }
  );
  assert.deepEqual(
    resolveHorizontalSwipeAction({
      activeTab: s2.state.activeTab,
      stack: s2.state.stack,
      hasLevel3Detail: false,
      direction: 'right',
    }),
    { type: 'pop_secondary' }
  );

  // Volver desde Nivel 2 restaura exactamente Más
  const popped = popTabNavigation(s2.state);
  assert.equal(popped.handled, true);
  assert.equal(popped.direction, 'backward');
  assert.equal(popped.state.activeTab, 'more');
  assert.deepEqual(popped.state.stack, []);
});

test('Etapa 8: retorno multinivel (Inicio -> Copiloto Luxy -> Comunicaciones -> Atrás -> Copiloto -> Atrás -> Inicio)', () => {
  const s1 = pushTabNavigation(INITIAL_NAVIGATION_STATE, 'copilot');
  const s2 = pushTabNavigation(s1.state, 'communications');
  assert.deepEqual(s2.state.stack, ['dashboard', 'copilot']);

  const back1 = popTabNavigation(s2.state);
  assert.equal(back1.state.activeTab, 'copilot');
  assert.deepEqual(back1.state.stack, ['dashboard']);

  const back2 = popTabNavigation(back1.state);
  assert.equal(back2.state.activeTab, 'dashboard');
  assert.deepEqual(back2.state.stack, []);

  // En Nivel 1 Inicio ya no hay pop secundario
  const back3 = popTabNavigation(back2.state);
  assert.equal(back3.handled, false);
});

test('Etapa 8: Nivel 3 abierto bloquea cambio lateral de pestañas de fondo', () => {
  assert.equal(
    resolveNavigationHierarchyLevel({ activeTab: 'more', hasLevel3Detail: true }),
    3
  );
  assert.deepEqual(
    resolveHorizontalSwipeAction({
      activeTab: 'products',
      stack: [],
      hasLevel3Detail: true,
      direction: 'left',
    }),
    { type: 'none' }
  );
  assert.deepEqual(
    resolveHorizontalSwipeAction({
      activeTab: 'reports',
      stack: ['more'],
      hasLevel3Detail: true,
      direction: 'right',
    }),
    { type: 'none' }
  );
});

test('Etapa 8: clasificación de gestos táctiles respeta scroll vertical y rechaza diagonales ambiguas', () => {
  // Micro movimiento debajo de zona muerta
  assert.equal(classifyTouchGesture({ dx: -8, dy: 4, durationMs: 120 }), 'none');

  // Scroll vertical puro
  assert.equal(classifyTouchGesture({ dx: 6, dy: -110, durationMs: 220 }), 'vertical');

  // Gesto diagonal ambiguo (|dy| demasiado alto respecto a |dx|)
  assert.equal(classifyTouchGesture({ dx: -68, dy: -55, durationMs: 250 }), 'vertical');
  assert.equal(detectAxisLock({ dx: 24, dy: 20 }), 'y');

  // Deslizamiento horizontal claro hacia izquierda y derecha
  assert.equal(classifyTouchGesture({ dx: -72, dy: 10, durationMs: 240 }), 'left');
  assert.equal(classifyTouchGesture({ dx: 66, dy: -12, durationMs: 210 }), 'right');

  // Flick rápido pero claro (> 34px en < 90ms)
  assert.equal(classifyTouchGesture({ dx: -40, dy: 6, durationMs: 80 }), 'left');

  // Movimiento lento demasiado corto no dispara navegación
  assert.equal(classifyTouchGesture({ dx: -36, dy: 4, durationMs: 420 }), 'none');
});

test('Etapa 8: exclusión de bordes de sistema Android y desplazamiento elástico visual', () => {
  assert.equal(isEdgeExclusionTouch(10, 390), true);
  assert.equal(isEdgeExclusionTouch(380, 390), true);
  assert.equal(isEdgeExclusionTouch(180, 390), false);

  // Offset visual suave en dirección permitida vs amortiguado en tope
  const leftAllowed = computeSwipeVisualOffsetPx({
    dx: -90,
    lockedAxis: 'x',
    canSwipeLeft: true,
    canSwipeRight: false,
  });
  assert.ok(leftAllowed < 0 && leftAllowed >= -52);

  const rightBlocked = computeSwipeVisualOffsetPx({
    dx: 90,
    lockedAxis: 'x',
    canSwipeLeft: true,
    canSwipeRight: false,
  });
  assert.ok(rightBlocked > 0 && rightBlocked <= 16);

  assert.equal(
    computeSwipeVisualOffsetPx({
      dx: -90,
      lockedAxis: 'y',
      canSwipeLeft: true,
      canSwipeRight: true,
    }),
    0
  );
});

test('Etapa 8: bloqueo de gestos en inputs, tablas horizontales, gráficos y modales', () => {
  assert.equal(shouldBlockGestureElement({ tagName: 'input' }), true);
  assert.equal(shouldBlockGestureElement({ tagName: 'textarea' }), true);
  assert.equal(shouldBlockGestureElement({ tagName: 'select' }), true);
  assert.equal(
    shouldBlockGestureElement({ tagName: 'div', isContentEditable: true }),
    true
  );
  assert.equal(
    shouldBlockGestureElement({ tagName: 'div', gestureIgnoreAttr: 'true' }),
    true
  );
  assert.equal(
    shouldBlockGestureElement({ tagName: 'div', insideHorizontalScrollable: true }),
    true
  );
  assert.equal(
    shouldBlockGestureElement({ tagName: 'div', insideDialog: true }),
    true
  );
  assert.equal(
    shouldBlockGestureElement({ tagName: 'div', role: 'slider' }),
    true
  );
  assert.equal(
    shouldBlockGestureElement({ tagName: 'canvas' }),
    true
  );
  assert.equal(
    shouldBlockGestureElement({ tagName: 'div', role: 'tablist' }),
    true
  );
  assert.equal(
    shouldBlockGestureElement({ tagName: 'section' }),
    false
  );
});
