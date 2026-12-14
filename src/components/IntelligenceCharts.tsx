import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { TrendingDown, TrendingUp, Minus } from 'lucide-react';
import {
  computeAdaptiveScaleMax,
  computeSmoothSplinePath,
  type IntelligenceBucketPoint,
} from '../domain/stage65Intelligence';
import type {
  AdaptiveScaleMode,
  ChartModality,
  IntelligenceMetric,
  SupportedCurrency,
} from '../domain/types';
import { formatMoney, formatQuantity } from '../domain/validation';

interface IntelligenceChartsProps {
  points: IntelligenceBucketPoint[];
  modality: ChartModality;
  metric: IntelligenceMetric;
  scaleMode: AdaptiveScaleMode;
  trendDirection: 'up' | 'down' | 'flat';
  comparePrevious: boolean;
  currency: SupportedCurrency;
  selectedIndex: number;
  onSelectIndex: (idx: number) => void;
}

function extractPointValue(pt: IntelligenceBucketPoint, metric: IntelligenceMetric): number {
  if (metric === 'buyers') return pt.buyersCount;
  if (metric === 'operations') return pt.operationsCount;
  if (metric === 'profit') return pt.estimatedProfit ?? 0;
  return pt.revenue;
}

function extractPrevValue(pt: IntelligenceBucketPoint, metric: IntelligenceMetric): number {
  if (metric === 'buyers') return pt.previousBuyersCount;
  if (metric === 'operations') return pt.previousOperationsCount;
  if (metric === 'profit') return pt.previousEstimatedProfit ?? 0;
  return pt.previousRevenue;
}

function formatAxisValue(
  val: number,
  metric: IntelligenceMetric,
  currency: SupportedCurrency
): string {
  if (metric === 'revenue' || metric === 'profit') {
    if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
    if (Math.abs(val) >= 1_000) return `${Math.round(val / 1_000)}k`;
    return formatMoney(val, currency);
  }
  return formatQuantity(val);
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return reduced;
}

export const IntelligenceCharts: React.FC<IntelligenceChartsProps> = ({
  points,
  modality,
  metric,
  scaleMode,
  trendDirection,
  comparePrevious,
  currency,
  selectedIndex,
  onSelectIndex,
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const uid = useId().replace(/:/g, '');

  const values = useMemo(
    () => points.map((pt) => extractPointValue(pt, metric)),
    [points, metric]
  );
  const prevValues = useMemo(
    () => (comparePrevious ? points.map((pt) => extractPrevValue(pt, metric)) : []),
    [points, metric, comparePrevious]
  );

  const scaleResult = useMemo(
    () =>
      computeAdaptiveScaleMax(
        comparePrevious ? [...values, ...prevValues] : values,
        scaleMode
      ),
    [values, prevValues, scaleMode, comparePrevious]
  );

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const activeIdx =
    hoveredIdx !== null && hoveredIdx < points.length
      ? hoveredIdx
      : Math.min(selectedIndex, Math.max(0, points.length - 1));
  const activePoint = points[activeIdx] ?? null;

  const isDownTrend = trendDirection === 'down';
  const strokeHex = isDownTrend ? '#dc2626' : '#16a34a';
  const glowColor = isDownTrend ? 'rgba(220, 38, 38, 0.32)' : 'rgba(22, 163, 74, 0.32)';
  const areaTopHex = isDownTrend ? '#ef4444' : '#22c55e';

  // SVG Layout dimensions (responsive viewBox)
  const SVG_W = 760;
  const SVG_H = 260;
  const PAD_L = 58;
  const PAD_R = 24;
  const PAD_T = 20;
  const PAD_B = 36;
  const PLOT_W = SVG_W - PAD_L - PAD_R;
  const PLOT_H = SVG_H - PAD_T - PAD_B;
  const BASELINE_Y = PAD_T + PLOT_H;

  const coords = useMemo(() => {
    const count = points.length;
    if (count === 0) return [];
    const maxVal = Math.max(1, scaleResult.effectiveMax);
    return points.map((pt, idx) => {
      const val = extractPointValue(pt, metric);
      const x =
        count === 1
          ? PAD_L + PLOT_W / 2
          : PAD_L + (idx / (count - 1)) * PLOT_W;
      const clampedRatio = Math.max(0, Math.min(1.05, val / maxVal));
      const y = BASELINE_Y - clampedRatio * PLOT_H;
      return { x, y, val };
    });
  }, [points, metric, scaleResult.effectiveMax, PLOT_W, PLOT_H, BASELINE_Y]);

  const splinePath = useMemo(
    () => computeSmoothSplinePath(coords, PAD_T - 4, BASELINE_Y),
    [coords, BASELINE_Y]
  );

  const areaPath = useMemo(() => {
    if (coords.length === 0 || !splinePath) return '';
    if (coords.length === 1) {
      const c = coords[0];
      return `M ${c.x.toFixed(2)} ${BASELINE_Y} L ${c.x.toFixed(2)} ${c.y.toFixed(2)} Z`;
    }
    const first = coords[0];
    const last = coords[coords.length - 1];
    return `${splinePath} L ${last.x.toFixed(2)} ${BASELINE_Y.toFixed(2)} L ${first.x.toFixed(2)} ${BASELINE_Y.toFixed(2)} Z`;
  }, [coords, splinePath, BASELINE_Y]);

  // Progressive line draw & traveling directional arrow animation
  const pathRef = useRef<SVGPathElement | null>(null);
  const [drawProgress, setDrawProgress] = useState(1);
  const [pathTotalLen, setPathTotalLen] = useState(0);
  const [arrowPose, setArrowPose] = useState<{ x: number; y: number; angle: number } | null>(
    null
  );

  useEffect(() => {
    if (modality !== 'line' || coords.length < 2) {
      setDrawProgress(1);
      setArrowPose(null);
      return;
    }

    const pathEl = pathRef.current;
    if (!pathEl) return;

    const totalLen = pathEl.getTotalLength();
    setPathTotalLen(totalLen);

    const computePose = (dist: number) => {
      const safeDist = Math.max(0, Math.min(totalLen, dist));
      const pEnd = pathEl.getPointAtLength(safeDist);
      const pPrev = pathEl.getPointAtLength(Math.max(0, safeDist - 4));
      const angle = (Math.atan2(pEnd.y - pPrev.y, pEnd.x - pPrev.x) * 180) / Math.PI;
      return { x: pEnd.x, y: pEnd.y, angle };
    };

    if (reducedMotion || totalLen <= 0) {
      setDrawProgress(1);
      setArrowPose(computePose(totalLen));
      return;
    }

    let rafId = 0;
    const startTs = performance.now();
    const duration = 850;
    setDrawProgress(0);

    const step = (nowTs: number) => {
      const rawT = Math.min(1, (nowTs - startTs) / duration);
      // Cubic ease-out for organic drawing speed
      const eased = 1 - Math.pow(1 - rawT, 3);
      setDrawProgress(eased);
      setArrowPose(computePose(totalLen * eased));
      if (rawT < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [modality, splinePath, coords.length, reducedMotion]);

  // Bar animation key on data/mode changes
  const [barAnimReady, setBarAnimReady] = useState(true);
  useEffect(() => {
    if (modality !== 'bar' || reducedMotion) {
      setBarAnimReady(true);
      return;
    }
    setBarAnimReady(false);
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => setBarAnimReady(true));
    });
    return () => cancelAnimationFrame(id);
  }, [modality, points, metric, scaleMode, reducedMotion]);

  const refFloorY =
    scaleResult.referenceFloor !== null && scaleResult.exceededReference
      ? BASELINE_Y -
        Math.min(1, scaleResult.referenceFloor / Math.max(1, scaleResult.effectiveMax)) * PLOT_H
      : null;

  return (
    <div className="space-y-4">
      {/* Main Chart Canvas — Crisp White Surface */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            {trendDirection === 'up' && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                <TrendingUp className="h-4 w-4" />
                Tendencia ascendente
              </span>
            )}
            {trendDirection === 'down' && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-600">
                <TrendingDown className="h-4 w-4" />
                Tendencia descendente
              </span>
            )}
            {trendDirection === 'flat' && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600">
                <Minus className="h-4 w-4" />
                Comportamiento estable
              </span>
            )}
            <span className="text-xs text-slate-400">·</span>
            <span className="text-xs text-slate-500 tabular-nums">
              Máx. real: {formatAxisValue(scaleResult.dataMax, metric, currency)}
            </span>
          </div>

          {scaleResult.exceededReference && scaleResult.referenceFloor !== null && (
            <div className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1 tabular-nums">
              Supera referencia ({formatQuantity(scaleResult.referenceFloor)}) → escala ampliada a{' '}
              {formatQuantity(scaleResult.effectiveMax)} sin recortar datos
            </div>
          )}
        </div>

        <div
          key={modality}
          data-gesture-ignore="true"
          className="w-full overflow-x-auto transition-opacity duration-300"
          data-chart-mode={modality}
          data-scale-effective-max={scaleResult.effectiveMax}
        >
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            className="w-full min-w-[520px] h-auto select-none"
            data-chart-mode={modality}
            data-scale-effective-max={scaleResult.effectiveMax}
            data-max-observed={scaleResult.dataMax}
            role="img"
            aria-label={
              modality === 'line'
                ? 'Gráfico de líneas ascendentes y descendentes de actividad comercial'
                : 'Gráfico de barras verticales estilo analítica'
            }
          >
            <defs>
              <linearGradient id={`area-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={areaTopHex} stopOpacity="0.26" />
                <stop offset="100%" stopColor={areaTopHex} stopOpacity="0.02" />
              </linearGradient>
              <filter id={`glow-${uid}`} x="-15%" y="-15%" width="130%" height="130%">
                <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor={glowColor} />
              </filter>
            </defs>

            {/* Horizontal Grid Lines + Y Scale Ticks */}
            {scaleResult.ticks.map((tickVal, idx) => {
              const ratio = tickVal / Math.max(1, scaleResult.effectiveMax);
              const yPos = BASELINE_Y - ratio * PLOT_H;
              const isBaseline = idx === 0;
              return (
                <g key={`${idx}-${tickVal}`}>
                  <line
                    x1={PAD_L}
                    y1={yPos}
                    x2={SVG_W - PAD_R}
                    y2={yPos}
                    stroke={isBaseline ? '#94a3b8' : '#e2e8f0'}
                    strokeWidth={isBaseline ? 1.5 : 1}
                  />
                  <text
                    x={PAD_L - 8}
                    y={yPos + 4}
                    textAnchor="end"
                    fontSize="11"
                    fontFamily="JetBrains Mono, monospace"
                    fill="#64748b"
                  >
                    {formatAxisValue(tickVal, metric, currency)}
                  </text>
                </g>
              );
            })}

            {/* Adaptive Scale Reference Floor Line when exceeded */}
            {refFloorY !== null && scaleResult.referenceFloor !== null && (
              <g>
                <line
                  x1={PAD_L}
                  y1={refFloorY}
                  x2={SVG_W - PAD_R}
                  y2={refFloorY}
                  stroke="#3b82f6"
                  strokeWidth="1"
                  strokeDasharray="5 4"
                />
                <text
                  x={SVG_W - PAD_R - 4}
                  y={refFloorY - 5}
                  textAnchor="end"
                  fontSize="10"
                  fontWeight="600"
                  fill="#2563eb"
                >
                  Ref. {formatQuantity(scaleResult.referenceFloor)}
                </text>
              </g>
            )}

            {/* MODE A: ORGANIC LINE CHART */}
            {modality === 'line' && points.length > 0 && (
              <g>
                {/* Vertical dotted guidelines connecting every data node to the X-axis */}
                {coords.map((c, idx) => (
                  <line
                    key={`guide-${points[idx].key}`}
                    x1={c.x}
                    y1={c.y}
                    x2={c.x}
                    y2={BASELINE_Y}
                    stroke={idx === activeIdx ? '#94a3b8' : '#cbd5e1'}
                    strokeWidth={idx === activeIdx ? 1.4 : 1}
                    strokeDasharray="3 3"
                  />
                ))}

                {/* Soft Gradient Area Below Curve */}
                {areaPath && (
                  <path
                    d={areaPath}
                    fill={`url(#area-${uid})`}
                    style={{
                      opacity: Math.max(0.15, drawProgress),
                      transition: reducedMotion ? 'none' : 'opacity 180ms ease-out',
                    }}
                  />
                )}

                {/* Luminous Smooth Spline Curve */}
                {splinePath && (
                  <path
                    ref={pathRef}
                    d={splinePath}
                    fill="none"
                    stroke={strokeHex}
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter={`url(#glow-${uid})`}
                    strokeDasharray={pathTotalLen > 0 ? pathTotalLen : undefined}
                    strokeDashoffset={
                      pathTotalLen > 0 ? pathTotalLen * (1 - drawProgress) : undefined
                    }
                  />
                )}

                {/* Traveling Directional Arrow */}
                {arrowPose && coords.length >= 2 && (
                  <g
                    transform={`translate(${arrowPose.x.toFixed(2)}, ${arrowPose.y.toFixed(2)}) rotate(${arrowPose.angle.toFixed(1)})`}
                  >
                    <polygon
                      points="7,0 -5,-5 -2,0 -5,5"
                      fill={strokeHex}
                      stroke="#ffffff"
                      strokeWidth="1"
                    />
                  </g>
                )}

                {/* Visible Data Points + X Labels */}
                {coords.map((c, idx) => {
                  const pt = points[idx];
                  const isActive = idx === activeIdx;
                  return (
                    <g key={`node-${pt.key}`}>
                      {pt.shortLabel && (
                        <text
                          x={c.x}
                          y={BASELINE_Y + 20}
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight={isActive ? '700' : '500'}
                          fill={isActive ? '#1E293B' : '#64748b'}
                        >
                          {pt.shortLabel}
                        </text>
                      )}
                      {/* Invisible enlarged hit target for touch/click */}
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={14}
                        fill="transparent"
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        onClick={() => onSelectIndex(idx)}
                      />
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={isActive ? 5.5 : 4}
                        fill="#ffffff"
                        stroke={strokeHex}
                        strokeWidth={isActive ? 3 : 2.2}
                        pointerEvents="none"
                      />
                    </g>
                  );
                })}
              </g>
            )}

            {/* MODE B: GOOGLE ANALYTICS STYLE VERTICAL BAR CHART */}
            {modality === 'bar' && points.length > 0 && (
              <g>
                {points.map((pt, idx) => {
                  const slotW = PLOT_W / Math.max(1, points.length);
                  const barGroupW = Math.min(44, slotW * 0.64);
                  const centerX = PAD_L + idx * slotW + slotW / 2;
                  const maxVal = Math.max(1, scaleResult.effectiveMax);
                  const curVal = extractPointValue(pt, metric);
                  const prevVal = comparePrevious ? extractPrevValue(pt, metric) : 0;

                  const curH = Math.max(curVal > 0 ? 3 : 0, Math.min(PLOT_H, (curVal / maxVal) * PLOT_H));
                  const prevH = Math.max(prevVal > 0 ? 2 : 0, Math.min(PLOT_H, (prevVal / maxVal) * PLOT_H));

                  const isActive = idx === activeIdx;
                  const showPrevBar = comparePrevious && prevVal > 0;
                  const mainW = showPrevBar ? barGroupW * 0.56 : barGroupW;
                  const prevW = showPrevBar ? barGroupW * 0.36 : 0;
                  const mainX = showPrevBar ? centerX - barGroupW / 2 + prevW + 2 : centerX - mainW / 2;
                  const prevX = centerX - barGroupW / 2;

                  const mainFill = isActive ? '#1d4ed8' : '#2563eb';
                  const delayMs = reducedMotion ? 0 : Math.min(350, idx * 28);

                  return (
                    <g
                      key={`bar-${pt.key}`}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onClick={() => onSelectIndex(idx)}
                    >
                      {/* Full column hit surface */}
                      <rect
                        x={PAD_L + idx * slotW}
                        y={PAD_T}
                        width={slotW}
                        height={PLOT_H}
                        fill={isActive ? 'rgba(37, 99, 235, 0.05)' : 'transparent'}
                      />

                      {showPrevBar && (
                        <rect
                          x={prevX}
                          y={BASELINE_Y - prevH}
                          width={prevW}
                          height={prevH}
                          rx="3"
                          fill="#cbd5e1"
                          style={{
                            transformOrigin: `${prevX}px ${BASELINE_Y}px`,
                            transform: barAnimReady ? 'scaleY(1)' : 'scaleY(0)',
                            transition: reducedMotion
                              ? 'none'
                              : `transform 420ms cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms`,
                          }}
                        />
                      )}

                      <rect
                        x={mainX}
                        y={BASELINE_Y - curH}
                        width={mainW}
                        height={curH}
                        rx="4"
                        fill={mainFill}
                        style={{
                          transformOrigin: `${mainX}px ${BASELINE_Y}px`,
                          transform: barAnimReady ? 'scaleY(1)' : 'scaleY(0)',
                          transition: reducedMotion
                            ? 'none'
                            : `transform 460ms cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms`,
                        }}
                      />

                      {pt.shortLabel && (
                        <text
                          x={centerX}
                          y={BASELINE_Y + 20}
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight={isActive ? '700' : '500'}
                          fill={isActive ? '#1E293B' : '#64748b'}
                        >
                          {pt.shortLabel}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            )}
          </svg>
        </div>

        {/* Interactive Point / Period Inspection Strip */}
        {activePoint && (
          <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div>
              <div className="text-slate-500 font-medium">Período seleccionado</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {activePoint.periodLabel}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-medium">Compradores POS</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {formatQuantity(activePoint.buyersCount)}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {activePoint.identifiedBuyersCount} identif. · {activePoint.anonymousOperationsCount} sin ficha
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-medium">Operaciones</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {formatQuantity(activePoint.operationsCount)}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                Previo: {formatQuantity(activePoint.previousOperationsCount)}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-medium">Ingresos</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {formatMoney(activePoint.revenue, currency)}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {activePoint.estimatedProfit !== null
                  ? `Ganancia est.: ${formatMoney(activePoint.estimatedProfit, currency)}`
                  : 'Ganancia: analizá costos'}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-medium">Vs. período anterior</div>
              <div
                className={`mt-0.5 text-sm font-bold tabular-nums ${
                  activePoint.deltaPct === null
                    ? 'text-slate-500'
                    : activePoint.deltaAmount >= 0
                      ? 'text-emerald-700'
                      : 'text-red-600'
                }`}
              >
                {activePoint.deltaPct !== null
                  ? `${activePoint.deltaAmount >= 0 ? '+' : ''}${activePoint.deltaPct}%`
                  : 'Sin referencia previa'}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                Dif.: {activePoint.deltaAmount >= 0 ? '+' : ''}
                {metric === 'revenue' || metric === 'profit'
                  ? formatMoney(activePoint.deltaAmount, currency)
                  : formatQuantity(activePoint.deltaAmount)}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
