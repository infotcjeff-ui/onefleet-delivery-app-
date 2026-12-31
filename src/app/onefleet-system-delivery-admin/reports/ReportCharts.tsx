"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import styles from "./reports.module.css";
import type { DailyTrendDatum, DistributionDatum } from "./export-reports-excel";

export type DonutMode = "status" | "warehouse" | "driver";

function computeNiceScale(maxValue: number) {
  if (maxValue <= 0) return { max: 4, ticks: [0, 1, 2, 3, 4] };
  const targetSteps = 4;
  const rawStep = maxValue / targetSteps;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let step: number;
  if (norm <= 1) step = 1 * mag;
  else if (norm <= 2) step = 2 * mag;
  else if (norm <= 2.5) step = Math.max(1, Math.ceil(2.5 * mag));
  else if (norm <= 5) step = 5 * mag;
  else step = 10 * mag;
  step = Math.max(1, Math.ceil(step));
  const max = Math.ceil(maxValue / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= max; v += step) ticks.push(v);
  if (ticks[ticks.length - 1] < max) ticks.push(max);
  return { max: ticks[ticks.length - 1], ticks };
}

function formatTickValue(value: number) {
  if (value >= 1000) {
    const k = value / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return String(value);
}

export function TrendComparisonChart({
  data,
  unit = "單",
}: {
  data: DailyTrendDatum[];
  unit?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const gradientId = useId().replace(/:/g, "");
  const [size, setSize] = useState({ width: 640, height: 248 });
  const [showCompleted, setShowCompleted] = useState(true);
  const [showTotal, setShowTotal] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        setSize({ width: Math.round(rect.width), height: Math.max(230, Math.round(rect.height || 248)) });
      }
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const padLeft = 48;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const plotW = Math.max(40, size.width - padLeft - padRight);
  const plotH = Math.max(40, size.height - padTop - padBottom);

  const maxVal = useMemo(() => {
    let max = 0;
    for (const d of data) {
      if (showTotal && d.total > max) max = d.total;
      if (showCompleted && d.completed > max) max = d.completed;
    }
    return max;
  }, [data, showCompleted, showTotal]);

  const { max: yMax, ticks: yTicks } = useMemo(() => computeNiceScale(maxVal), [maxVal]);

  const xFor = (index: number) =>
    data.length <= 1 ? padLeft + plotW / 2 : padLeft + (index / (data.length - 1)) * plotW;
  const yFor = (val: number) => padTop + plotH - (yMax > 0 ? (val / yMax) * plotH : 0);

  const completedLine = useMemo(
    () => data.map((d, i) => `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(d.completed).toFixed(1)}`).join(" "),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, plotW, plotH, yMax],
  );

  const totalLine = useMemo(
    () => data.map((d, i) => `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(d.total).toFixed(1)}`).join(" "),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, plotW, plotH, yMax],
  );

  const completedArea = useMemo(() => {
    if (!data.length) return "";
    const baseline = padTop + plotH;
    const firstX = xFor(0).toFixed(1);
    const lastX = xFor(data.length - 1).toFixed(1);
    return `${completedLine} L${lastX},${baseline.toFixed(1)} L${firstX},${baseline.toFixed(1)} Z`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedLine, data.length, plotW, plotH]);

  const xLabelIndices = useMemo(() => {
    if (data.length <= 1) return data.map((_, i) => i);
    const maxLabels = Math.max(2, Math.min(7, Math.floor(plotW / 72)));
    if (data.length <= maxLabels) return data.map((_, i) => i);
    const step = (data.length - 1) / (maxLabels - 1);
    const result = new Set<number>();
    for (let i = 0; i < maxLabels; i++) result.add(Math.round(i * step));
    return [...result].sort((a, b) => a - b);
  }, [data, plotW]);

  const hovered = hoverIdx !== null ? data[hoverIdx] : null;
  const hoverX = hoverIdx !== null ? xFor(hoverIdx) : 0;
  const tooltipOnLeft = hoverX > size.width * 0.62;

  function handlePointerMove(event: React.MouseEvent<SVGRectElement>) {
    if (!data.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = event.clientX - rect.left;
    const clamped = Math.max(0, Math.min(rect.width, relX));
    if (data.length === 1) {
      setHoverIdx(0);
      return;
    }
    const idx = Math.round((clamped / rect.width) * (data.length - 1));
    setHoverIdx(Math.max(0, Math.min(data.length - 1, idx)));
  }

  return (
    <section className={styles.chartCard} aria-label="派單與完成趨勢對比">
      <div className={styles.chartHeader}>
        <h3 className={styles.chartTitle}>派單與完成趨勢對比</h3>
        <div className={styles.legendPills}>
          <button
            type="button"
            className={`${styles.legendPill} ${styles.legendPillBlue} ${!showCompleted ? styles.legendPillMuted : ""}`}
            aria-pressed={showCompleted}
            onClick={() => setShowCompleted((v) => (v && !showTotal ? v : !v))}
          >
            已完成 (藍色)
          </button>
          <button
            type="button"
            className={`${styles.legendPill} ${styles.legendPillGray} ${!showTotal ? styles.legendPillMuted : ""}`}
            aria-pressed={showTotal}
            onClick={() => setShowTotal((v) => (v && !showCompleted ? v : !v))}
          >
            總派單 (灰色)
          </button>
        </div>
      </div>

      <div className={styles.trendContainer} ref={containerRef}>
        {data.length === 0 ? (
          <div className={styles.chartEmpty}>此日期範圍內沒有可繪製的派單紀錄</div>
        ) : (
          <>
            <svg
              width={size.width}
              height={size.height}
              viewBox={`0 0 ${size.width} ${size.height}`}
              role="img"
              aria-label={`派單與完成趨勢折線圖，共 ${data.length} 天`}
              style={{ display: "block", width: "100%", height: "100%" }}
            >
              <defs>
                <linearGradient id={`area-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563eb" stopOpacity="0.16" />
                  <stop offset="70%" stopColor="#3b82f6" stopOpacity="0.06" />
                  <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Horizontal grid lines + Y-axis labels */}
              {yTicks.map((tick, idx) => {
                const y = yFor(tick);
                const isTop = idx === yTicks.length - 1;
                return (
                  <g key={tick}>
                    <line
                      x1={padLeft}
                      x2={size.width - padRight}
                      y1={y}
                      y2={y}
                      stroke={tick === 0 ? "#cbd5e1" : "#eef2f6"}
                      strokeWidth="1"
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 4}
                      textAnchor="end"
                      fontSize="11"
                      fill="#64748b"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {formatTickValue(tick)}{isTop ? ` ${unit}` : ""}
                    </text>
                  </g>
                );
              })}

              {/* Area fill for Completed (blue) */}
              {showCompleted && data.length > 1 && (
                <path d={completedArea} fill={`url(#area-${gradientId})`} />
              )}

              {/* Total line (slate gray) */}
              {showTotal && data.length > 1 && (
                <path
                  d={totalLine}
                  fill="none"
                  stroke="#94a3b8"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {/* Completed line (blue) */}
              {showCompleted && data.length > 1 && (
                <path
                  d={completedLine}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {/* Single-point markers when only 1 day exists */}
              {data.length === 1 && (
                <>
                  {showTotal && <circle cx={xFor(0)} cy={yFor(data[0].total)} r="4.5" fill="#94a3b8" />}
                  {showCompleted && <circle cx={xFor(0)} cy={yFor(data[0].completed)} r="5" fill="#2563eb" />}
                </>
              )}

              {/* X-axis date ticks */}
              {xLabelIndices.map((idx) => (
                <text
                  key={data[idx].date}
                  x={xFor(idx)}
                  y={size.height - 8}
                  textAnchor={
                    idx === 0 && data.length > 1
                      ? "start"
                      : idx === data.length - 1 && data.length > 1
                        ? "end"
                        : "middle"
                  }
                  fontSize="11"
                  fill="#64748b"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {data[idx].label}
                </text>
              ))}

              {/* Hover guide + active points */}
              {hoverIdx !== null && hovered && (
                <g pointerEvents="none">
                  <line
                    x1={hoverX}
                    x2={hoverX}
                    y1={padTop}
                    y2={padTop + plotH}
                    stroke="#cbd5e1"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                  {showTotal && (
                    <circle
                      cx={hoverX}
                      cy={yFor(hovered.total)}
                      r="4.5"
                      fill="#ffffff"
                      stroke="#64748b"
                      strokeWidth="2"
                    />
                  )}
                  {showCompleted && (
                    <circle
                      cx={hoverX}
                      cy={yFor(hovered.completed)}
                      r="5"
                      fill="#ffffff"
                      stroke="#2563eb"
                      strokeWidth="2.5"
                    />
                  )}
                </g>
              )}

              {/* Transparent pointer hit layer */}
              <rect
                x={padLeft}
                y={padTop}
                width={plotW}
                height={plotH}
                fill="transparent"
                onMouseMove={handlePointerMove}
                onMouseLeave={() => setHoverIdx(null)}
              />
            </svg>

            {hovered && (
              <div
                className={styles.trendTooltip}
                style={
                  tooltipOnLeft
                    ? { left: Math.max(8, hoverX - 172) }
                    : { left: Math.min(size.width - 166, hoverX + 14) }
                }
              >
                <div className={styles.tooltipDate}>{hovered.date}</div>
                <div className={styles.tooltipRow}>
                  <span className={styles.tooltipDotLabel}>
                    <span className={styles.tooltipDot} style={{ background: "#94a3b8" }} />
                    總派單
                  </span>
                  <span className={styles.tooltipVal}>{hovered.total} {unit}</span>
                </div>
                <div className={styles.tooltipRow}>
                  <span className={styles.tooltipDotLabel}>
                    <span className={styles.tooltipDot} style={{ background: "#2563eb" }} />
                    已完成
                  </span>
                  <span className={styles.tooltipVal}>{hovered.completed} {unit}</span>
                </div>
                <div className={styles.tooltipRow}>
                  <span className={styles.tooltipDotLabel}>
                    <span className={styles.tooltipDot} style={{ background: "#60a5fa" }} />
                    運送中／待處理
                  </span>
                  <span className={styles.tooltipVal}>{hovered.transit + hovered.pending} {unit}</span>
                </div>
                {hovered.cancelled > 0 && (
                  <div className={styles.tooltipRow}>
                    <span className={styles.tooltipDotLabel}>
                      <span className={styles.tooltipDot} style={{ background: "#cbd5e1" }} />
                      已取消
                    </span>
                    <span className={styles.tooltipVal}>{hovered.cancelled} {unit}</span>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function DistributionDonutChart({
  title,
  centerLabel,
  total,
  unit = "單",
  segments,
  mode,
  onModeChange,
}: {
  title: string;
  centerLabel: string;
  total: number;
  unit?: string;
  segments: DistributionDatum[];
  mode: DonutMode;
  onModeChange: (next: DonutMode) => void;
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const active = segments.find((seg) => seg.key === activeKey) ?? null;

  const size = 184;
  const strokeWidth = 22;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const gap = segments.length > 1 ? 2.5 : 0;

  const arcs = useMemo(() => {
    const startOffsets = segments.map((_, idx) =>
      segments
        .slice(0, idx)
        .reduce((acc, prev) => acc + (total > 0 ? (prev.count / total) * circumference : 0), 0),
    );
    return segments.map((seg, idx) => {
      const ratio = total > 0 ? seg.count / total : 0;
      const rawLength = ratio * circumference;
      const visibleLength = Math.max(0, rawLength - gap);
      return { seg, visibleLength, offset: -startOffsets[idx] };
    });
  }, [segments, total, circumference, gap]);

  return (
    <section className={styles.chartCard} aria-label={title}>
      <div className={styles.chartHeader}>
        <h3 className={styles.chartTitle}>{title}</h3>
        <div className={styles.modeTabs} role="tablist" aria-label="佔比分類維度">
          {([
            ["status", "狀態"],
            ["warehouse", "倉庫"],
            ["driver", "司機"],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={mode === key}
              className={`${styles.modeTab} ${mode === key ? styles.modeTabActive : ""}`}
              onClick={() => {
                setActiveKey(null);
                onModeChange(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {total === 0 || segments.length === 0 ? (
        <div className={styles.chartEmpty}>此篩選範圍內暫無分布資料</div>
      ) : (
        <div className={styles.donutBody}>
          <div className={styles.donutStage}>
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${title} 圓環圖`}>
              <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke="#f1f5f9"
                strokeWidth={strokeWidth}
              />
              <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
                {arcs.map(({ seg, visibleLength, offset }) => {
                  const isActive = activeKey === seg.key;
                  const dimmed = activeKey !== null && !isActive;
                  return (
                    <circle
                      key={seg.key}
                      cx={size / 2}
                      cy={size / 2}
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth={isActive ? strokeWidth + 3 : strokeWidth}
                      strokeDasharray={`${visibleLength} ${circumference}`}
                      strokeDashoffset={offset}
                      opacity={dimmed ? 0.45 : 1}
                      style={{ cursor: "pointer", transition: "stroke-width 0.16s ease, opacity 0.16s ease" }}
                      onMouseEnter={() => setActiveKey(seg.key)}
                      onMouseLeave={() => setActiveKey(null)}
                    />
                  );
                })}
              </g>
            </svg>
            <div className={styles.donutCenter}>
              <span className={styles.donutCenterLabel}>{active ? active.label : centerLabel}</span>
              <strong className={styles.donutCenterValue}>
                {(active ? active.count : total).toLocaleString("zh-HK")} {unit}
              </strong>
              {active && (
                <span className={styles.donutCenterLabel} style={{ marginTop: 2, fontSize: 11 }}>
                  {active.percent.toFixed(1)}%
                </span>
              )}
            </div>
          </div>

          <div className={styles.donutLegend}>
            {segments.map((seg) => (
              <button
                key={seg.key}
                type="button"
                className={`${styles.donutLegendItem} ${activeKey === seg.key ? styles.donutLegendItemActive : ""}`}
                onMouseEnter={() => setActiveKey(seg.key)}
                onMouseLeave={() => setActiveKey(null)}
                onFocus={() => setActiveKey(seg.key)}
                onBlur={() => setActiveKey(null)}
              >
                <span className={styles.donutLegendDot} style={{ background: seg.color }} />
                <span>
                  {seg.label} ({Math.round(seg.percent)}%)
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
