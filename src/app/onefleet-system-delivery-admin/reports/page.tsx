"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Search,
} from "lucide-react";
import { AdminConsoleShell } from "@/components/layout/admin-console-shell";
import { ConsoleToast } from "@/components/layout/console-toast";
import { useCatalog } from "@/lib/console/catalog";
import {
  DISPATCH_STATUSES,
  fetchDispatchDetail,
  isCompletedStatus,
  podEvidence,
  proofExceptions,
  proofMeta,
  safeEvidenceSrc,
  useDispatchFeed,
  type DispatchDetail,
  type DispatchRecord,
  type DispatchStatusFilter,
  type PodEvidence,
} from "@/lib/console/dispatch-sync";
import { WAREHOUSE_CATALOG_KEY, type WarehouseRow } from "@/lib/console/inventory";
import { hkDate } from "@/lib/driver-flow";
import {
  addDaysYmd,
  BLUE_SHADES,
  buildDailyTrend,
  buildStatusDistribution,
  computeDispatchStats,
  diffDaysInclusive,
  getRowDateYmd,
  type DailyTrendDatum,
  type DistributionDatum,
} from "./export-reports-excel";
import { ExportExcelDialog } from "./ExportExcelDialog";
import {
  DistributionDonutChart,
  TrendComparisonChart,
  type DonutMode,
} from "./ReportCharts";
import styles from "./reports.module.css";

type DateRangeMode = "7d" | "30d" | "month" | "custom" | "all";
type TrendBadgeTone = "success" | "danger" | "warning" | "info" | "neutral";

const UNASSIGNED_DRIVER = "__UNASSIGNED__";
const PAGE_SIZE = 10;

function totalItemQty(row: DispatchRecord): number {
  if (!Array.isArray(row.items)) return 0;
  return row.items.reduce(
    (sum, item) => sum + (Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : 0),
    0,
  );
}

function buildDeltaBadge(
  current: number,
  previous: number,
  compareWord: string,
  hasPrevWindow: boolean,
  isPointDiff = false,
): { badge: string; tone: TrendBadgeTone; caption: string } {
  if (!hasPrevWindow) {
    return { badge: "全部期間", tone: "neutral", caption: "無比較基準" };
  }
  if (isPointDiff) {
    const diff = current - previous;
    if (Math.abs(diff) < 0.05) {
      return { badge: "0.0%", tone: "neutral", caption: compareWord };
    }
    return {
      badge: `${diff > 0 ? "+" : ""}${diff.toFixed(1)}%`,
      tone: diff > 0 ? "success" : "danger",
      caption: compareWord,
    };
  }
  if (previous === 0) {
    if (current === 0) return { badge: "0.0%", tone: "neutral", caption: compareWord };
    return { badge: "本期新增", tone: "info", caption: compareWord };
  }
  const pct = ((current - previous) / previous) * 100;
  if (Math.abs(pct) < 0.05) {
    return { badge: "0.0%", tone: "neutral", caption: compareWord };
  }
  return {
    badge: `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`,
    tone: pct > 0 ? "success" : "danger",
    caption: compareWord,
  };
}

function statusPillClass(status: string) {
  if (isCompletedStatus(status)) return styles.pillDone;
  if (status === "已取貨") return styles.pillPicked;
  if (status === "運送中" || status === "已送達") return styles.pillTransit;
  if (status === "已分配") return styles.pillInfo;
  if (status === "已取消") return styles.pillDanger;
  if (status === "待處理") return styles.pillWarning;
  return styles.pillNeutral;
}

function badgeToneClass(tone: TrendBadgeTone) {
  switch (tone) {
    case "success":
      return styles.kpiBadgeSuccess;
    case "danger":
      return styles.kpiBadgeDanger;
    case "warning":
      return styles.kpiBadgeWarning;
    case "info":
      return styles.kpiBadgeInfo;
    default:
      return styles.kpiBadgeNeutral;
  }
}

function buildPaginationItems(current: number, totalPages: number): (number | "ellipsis")[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const items: (number | "ellipsis")[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(totalPages - 1, current + 1);
  if (left > 2) items.push("ellipsis");
  for (let i = left; i <= right; i++) items.push(i);
  if (right < totalPages - 1) items.push("ellipsis");
  items.push(totalPages);
  return items;
}

const stamp = (at?: string) => (at ? new Date(at).toLocaleString("zh-HK", { hour12: false }) : "—");

export default function ReportsPage() {
  const { rows, message } = useDispatchFeed();
  const { rows: warehouses } = useCatalog<WarehouseRow>(WAREHOUSE_CATALOG_KEY);

  const [dateMode, setDateMode] = useState<DateRangeMode>("30d");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [draftStart, setDraftStart] = useState("");
  const [draftEnd, setDraftEnd] = useState("");
  const [customOpen, setCustomOpen] = useState(false);

  const [driverFilter, setDriverFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<DispatchStatusFilter>("全部");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [query, setQuery] = useState("");
  const [donutMode, setDonutMode] = useState<DonutMode>("status");
  const [page, setPage] = useState(1);

  const [toast, setToast] = useState<{ text: string; tone: "success" | "error" | "info" } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportSessionKey, setExportSessionKey] = useState(0);
  const [pod, setPod] = useState<{
    id: string;
    detail?: DispatchDetail;
    evidence?: PodEvidence;
    error?: string;
  } | null>(null);

  const customWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!customOpen) return;
    const onDown = (event: MouseEvent) => {
      if (customWrapRef.current && !customWrapRef.current.contains(event.target as Node)) {
        setCustomOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [customOpen]);

  useEffect(() => {
    if (!pod) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPod(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pod]);

  useEffect(() => {
    if (!pod || pod.detail || pod.evidence || pod.error) return;
    let active = true;
    fetchDispatchDetail(pod.id)
      .then((detail) => {
        if (active) {
          setPod((current) =>
            current?.id === detail.id ? { id: detail.id, detail, evidence: podEvidence(detail) } : current,
          );
        }
      })
      .catch((error) => {
        if (active) {
          setPod((current) =>
            current?.id === pod.id
              ? { ...current, error: error instanceof Error ? error.message : "無法讀取簽收資料" }
              : current,
          );
        }
      });
    return () => {
      active = false;
    };
  }, [pod]);

  const warehouseNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const wh of warehouses) {
      if (wh.id && wh.name) map.set(wh.id, wh.name);
    }
    return map;
  }, [warehouses]);

  const resolveWarehouse = (row: DispatchRecord) => {
    if (row.warehouseId) {
      const found = warehouseNameById.get(row.warehouseId);
      if (found) return found;
    }
    return row.sender?.trim() || "未指定倉庫";
  };

  // Compute active date range + equal-length previous period in HKT.
  const dateRange = useMemo(() => {
    const today = hkDate(new Date());
    if (dateMode === "7d") {
      const start = addDaysYmd(today, -6);
      return {
        start,
        end: today,
        prevStart: addDaysYmd(start, -7),
        prevEnd: addDaysYmd(start, -1),
        label: "近 7 日",
        compareWord: "比上期",
      };
    }
    if (dateMode === "30d") {
      const start = addDaysYmd(today, -29);
      return {
        start,
        end: today,
        prevStart: addDaysYmd(start, -30),
        prevEnd: addDaysYmd(start, -1),
        label: "近 30 日",
        compareWord: "比上期",
      };
    }
    if (dateMode === "month") {
      const start = `${today.slice(0, 7)}-01`;
      const prevEnd = addDaysYmd(start, -1);
      const prevStart = `${prevEnd.slice(0, 7)}-01`;
      return {
        start,
        end: today,
        prevStart,
        prevEnd,
        label: "本月",
        compareWord: "比上月",
      };
    }
    if (dateMode === "custom" && (customStart || customEnd)) {
      const start = customStart || "";
      const end = customEnd || "";
      if (start && end && end >= start) {
        const span = diffDaysInclusive(start, end);
        return {
          start,
          end,
          prevStart: addDaysYmd(start, -span),
          prevEnd: addDaysYmd(start, -1),
          label: `${start.slice(5).replace("-", "/")} - ${end.slice(5).replace("-", "/")}`,
          compareWord: "比上期",
        };
      }
      return {
        start,
        end,
        prevStart: "",
        prevEnd: "",
        label: start ? `${start} 起` : `至 ${end}`,
        compareWord: "比上期",
      };
    }
    return {
      start: "",
      end: "",
      prevStart: "",
      prevEnd: "",
      label: "全部日期",
      compareWord: "",
    };
  }, [dateMode, customStart, customEnd]);

  const driverOptions = useMemo(() => {
    const names = new Set<string>();
    let hasUnassigned = false;
    for (const row of rows) {
      const name = row.driver?.trim();
      if (name) names.add(name);
      else hasUnassigned = true;
    }
    return {
      names: [...names].sort((a, b) => a.localeCompare(b, "zh-HK")),
      hasUnassigned,
    };
  }, [rows]);

  const warehouseOptions = useMemo(() => {
    const names = new Set<string>();
    for (const wh of warehouses) {
      if (wh.name?.trim()) names.add(wh.name.trim());
    }
    for (const row of rows) {
      const label = resolveWarehouse(row);
      if (label && label !== "未指定倉庫") names.add(label);
    }
    return [...names].sort((a, b) => a.localeCompare(b, "zh-HK"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warehouses, rows, warehouseNameById]);

  const driverScopedRows = useMemo(() => {
    if (!driverFilter) return rows;
    if (driverFilter === UNASSIGNED_DRIVER) return rows.filter((r) => !r.driver?.trim());
    return rows.filter((r) => r.driver?.trim() === driverFilter);
  }, [rows, driverFilter]);

  const periodRows = useMemo(() => {
    if (!dateRange.start && !dateRange.end) return driverScopedRows;
    return driverScopedRows.filter((row) => {
      const d = getRowDateYmd(row);
      if (!d) return false;
      if (dateRange.start && d < dateRange.start) return false;
      if (dateRange.end && d > dateRange.end) return false;
      return true;
    });
  }, [driverScopedRows, dateRange.start, dateRange.end]);

  const prevPeriodRows = useMemo(() => {
    if (!dateRange.prevStart || !dateRange.prevEnd) return [];
    return driverScopedRows.filter((row) => {
      const d = getRowDateYmd(row);
      if (!d) return false;
      return d >= dateRange.prevStart && d <= dateRange.prevEnd;
    });
  }, [driverScopedRows, dateRange.prevStart, dateRange.prevEnd]);

  const hasPrevWindow = Boolean(dateRange.prevStart && dateRange.prevEnd);
  const stats = useMemo(() => computeDispatchStats(periodRows), [periodRows]);
  const prevStats = useMemo(() => computeDispatchStats(prevPeriodRows), [prevPeriodRows]);

  const totalDelta = useMemo(
    () => buildDeltaBadge(stats.total, prevStats.total, dateRange.compareWord, hasPrevWindow),
    [stats.total, prevStats.total, dateRange.compareWord, hasPrevWindow],
  );
  const completedDelta = useMemo(
    () => buildDeltaBadge(stats.completed, prevStats.completed, dateRange.compareWord, hasPrevWindow),
    [stats.completed, prevStats.completed, dateRange.compareWord, hasPrevWindow],
  );
  const successDelta = useMemo(
    () =>
      buildDeltaBadge(
        stats.successRateNum,
        prevStats.successRateNum,
        dateRange.compareWord,
        hasPrevWindow && prevStats.total > 0,
        true,
      ),
    [stats.successRateNum, prevStats.successRateNum, prevStats.total, dateRange.compareWord, hasPrevWindow],
  );

  // Daily trend series
  const dailyTrend = useMemo<DailyTrendDatum[]>(
    () => buildDailyTrend(periodRows, dateRange.start, dateRange.end),
    [periodRows, dateRange.start, dateRange.end],
  );

  // Distribution donut segments
  const statusDistribution = useMemo<DistributionDatum[]>(
    () => buildStatusDistribution(periodRows),
    [periodRows],
  );

  const donutData = useMemo<{ title: string; centerLabel: string; segments: DistributionDatum[] }>(() => {
    const total = periodRows.length;
    if (donutMode === "status") {
      return { title: "各狀態派單佔比", centerLabel: "總派單", segments: statusDistribution };
    }

    const counts = new Map<string, number>();
    for (const row of periodRows) {
      const key =
        donutMode === "warehouse"
          ? resolveWarehouse(row)
          : row.driver?.trim() || "未指派";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 4);
    const otherCount = sorted.slice(4).reduce((sum, [, c]) => sum + c, 0);
    const grouped = otherCount > 0 ? [...top, ["其他", otherCount] as [string, number]] : top;

    return {
      title: donutMode === "warehouse" ? "各倉庫派單佔比" : "各司機派單佔比",
      centerLabel: "總派單",
      segments: total
        ? grouped.map(([label, count], idx) => ({
            key: `${donutMode}-${label}`,
            label,
            count,
            percent: (count / total) * 100,
            color: BLUE_SHADES[Math.min(idx, BLUE_SHADES.length - 1)],
          }))
        : [],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [donutMode, periodRows, statusDistribution, warehouseNameById]);

  // Table filtered rows
  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...periodRows]
      .sort((a, b) => {
        const dateCmp = getRowDateYmd(b).localeCompare(getRowDateYmd(a));
        if (dateCmp !== 0) return dateCmp;
        return (b.time || "").localeCompare(a.time || "");
      })
      .filter((row) => {
        if (statusFilter !== "全部" && row.status !== statusFilter) return false;
        if (warehouseFilter && resolveWarehouse(row) !== warehouseFilter) return false;
        if (q) {
          const hay = `${row.id} ${row.templateId} ${row.sender} ${row.recipient} ${row.address} ${row.driver} ${resolveWarehouse(row)}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodRows, statusFilter, warehouseFilter, query, warehouseNameById]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageRows = useMemo(
    () => filteredRows.slice(startIdx, startIdx + PAGE_SIZE),
    [filteredRows, startIdx],
  );
  const paginationItems = useMemo(
    () => buildPaginationItems(safePage, totalPages),
    [safePage, totalPages],
  );

  // Reset pagination whenever filters change
  useEffect(() => {
    setPage(1);
  }, [dateMode, customStart, customEnd, driverFilter, statusFilter, warehouseFilter, query]);

  const selectedDriverLabel =
    driverFilter === UNASSIGNED_DRIVER ? "未指派" : driverFilter || "所有司機";

  const hasFiltersOutsideAll =
    dateMode !== "all" || Boolean(driverFilter) || statusFilter !== "全部" || Boolean(warehouseFilter) || Boolean(query.trim());

  function openCustomPopover() {
    setDraftStart(customStart || dateRange.start || addDaysYmd(hkDate(new Date()), -29));
    setDraftEnd(customEnd || dateRange.end || hkDate(new Date()));
    setCustomOpen((open) => !open);
  }

  function applyCustomDates() {
    if (draftStart && draftEnd && draftEnd < draftStart) {
      setCustomStart(draftEnd);
      setCustomEnd(draftStart);
    } else {
      setCustomStart(draftStart);
      setCustomEnd(draftEnd);
    }
    setDateMode("custom");
    setCustomOpen(false);
  }

  function openExportDialog() {
    setExportSessionKey((k) => k + 1);
    setExportOpen(true);
  }

  function resetAllFilters() {
    setDateMode("all");
    setCustomStart("");
    setCustomEnd("");
    setDriverFilter("");
    setStatusFilter("全部");
    setWarehouseFilter("");
    setQuery("");
  }

  const showStart = filteredRows.length === 0 ? 0 : startIdx + 1;
  const showEnd = Math.min(filteredRows.length, startIdx + PAGE_SIZE);

  return (
    <AdminConsoleShell
      title="報表"
      eyebrow="配送管理"
      subtitle="每日派單及簽收分析報表，支援趨勢比較與 Excel 匯出"
    >
      <div className={styles.reportsPage}>
        {message && <ConsoleToast text={message} tone="error" />}
        {toast && (
          <ConsoleToast
            text={toast.text}
            tone={toast.tone}
            onDismiss={() => setToast(null)}
          />
        )}

        {/* ── Top Header Row (matching Image 1) ── */}
        <header className={styles.topBar}>
          <div className={styles.titleGroup}>
            <h2 className={styles.pageTitle}>配送與簽收分析報表</h2>
            <span className={styles.liveBadge}>
              <span className={styles.liveDot} aria-hidden="true" />
              實時更新
            </span>
          </div>

          <div className={styles.controlsGroup}>
            <div className={styles.rangeWrap} ref={customWrapRef}>
              <div className={styles.segmented} role="group" aria-label="日期範圍選擇">
                <button
                  type="button"
                  className={`${styles.segButton} ${dateMode === "7d" ? styles.segButtonActive : ""}`}
                  aria-pressed={dateMode === "7d"}
                  onClick={() => {
                    setDateMode("7d");
                    setCustomOpen(false);
                  }}
                >
                  近 7 日
                </button>
                <span className={styles.segDivider} aria-hidden="true" />
                <button
                  type="button"
                  className={`${styles.segButton} ${dateMode === "30d" ? styles.segButtonActive : ""}`}
                  aria-pressed={dateMode === "30d"}
                  onClick={() => {
                    setDateMode("30d");
                    setCustomOpen(false);
                  }}
                >
                  近 30 日
                </button>
                <span className={styles.segDivider} aria-hidden="true" />
                <button
                  type="button"
                  className={`${styles.segButton} ${dateMode === "month" ? styles.segButtonActive : ""}`}
                  aria-pressed={dateMode === "month"}
                  onClick={() => {
                    setDateMode("month");
                    setCustomOpen(false);
                  }}
                >
                  本月
                </button>
                <span className={styles.segDivider} aria-hidden="true" />
                <button
                  type="button"
                  className={`${styles.segButton} ${dateMode === "custom" || dateMode === "all" ? styles.segButtonActive : ""}`}
                  aria-expanded={customOpen}
                  onClick={openCustomPopover}
                >
                  <span>
                    {dateMode === "all"
                      ? "全部日期"
                      : dateMode === "custom" && (customStart || customEnd)
                        ? dateRange.label
                        : "自訂"}
                  </span>
                  <Calendar size={13} aria-hidden="true" />
                </button>
              </div>

              {customOpen && (
                <div className={styles.customPopover} role="dialog" aria-label="自訂日期範圍">
                  <div className={styles.customPopoverTitle}>自訂日期範圍</div>
                  <div className={styles.customDateRow}>
                    <label>
                      開始日期
                      <input
                        type="date"
                        value={draftStart}
                        onChange={(e) => setDraftStart(e.target.value)}
                      />
                    </label>
                    <label>
                      結束日期
                      <input
                        type="date"
                        value={draftEnd}
                        onChange={(e) => setDraftEnd(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className={styles.customPopoverActions}>
                    <button
                      type="button"
                      className={styles.popoverLinkBtn}
                      onClick={() => {
                        setDateMode("all");
                        setCustomStart("");
                        setCustomEnd("");
                        setCustomOpen(false);
                      }}
                    >
                      顯示全部日期
                    </button>
                    <button
                      type="button"
                      className={styles.popoverApplyBtn}
                      onClick={applyCustomDates}
                    >
                      套用
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className={styles.controlSelectWrap}>
              <select
                className={styles.controlSelect}
                value={driverFilter}
                onChange={(e) => setDriverFilter(e.target.value)}
                aria-label="篩選司機"
              >
                <option value="">所有司機</option>
                {driverOptions.names.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
                {driverOptions.hasUnassigned && (
                  <option value={UNASSIGNED_DRIVER}>未指派</option>
                )}
              </select>
              <ChevronDown size={14} className={styles.controlSelectChevron} aria-hidden="true" />
            </div>

            <button
              type="button"
              className={styles.exportBtn}
              onClick={openExportDialog}
              title="開啟 Excel 匯出選項"
            >
              <Download size={14} aria-hidden="true" />
              <span>匯出 Excel</span>
            </button>
          </div>
        </header>

        {/* ── 4 KPI Summary Cards Row ── */}
        <section className={styles.kpiGrid} aria-label="報表關鍵指標">
          <article className={styles.kpiCard}>
            <span className={styles.kpiLabel}>
              {driverFilter ? `${selectedDriverLabel} 派單總數` : "期間派單總數"}
            </span>
            <div className={styles.kpiValueRow}>
              <strong className={styles.kpiValue}>{stats.total.toLocaleString("zh-HK")}</strong>
              <span className={styles.kpiUnit}>單</span>
            </div>
            <div className={styles.kpiMetaRow}>
              <span className={`${styles.kpiBadge} ${badgeToneClass(totalDelta.tone)}`}>
                {totalDelta.badge}
              </span>
              <span className={styles.kpiCompare}>{totalDelta.caption}</span>
            </div>
          </article>

          <article className={styles.kpiCard}>
            <span className={styles.kpiLabel}>已完成簽收</span>
            <div className={styles.kpiValueRow}>
              <strong className={styles.kpiValue}>{stats.completed.toLocaleString("zh-HK")}</strong>
              <span className={styles.kpiUnit}>單</span>
            </div>
            <div className={styles.kpiMetaRow}>
              <span className={`${styles.kpiBadge} ${badgeToneClass(completedDelta.tone)}`}>
                {completedDelta.badge}
              </span>
              <span className={styles.kpiCompare}>{completedDelta.caption}</span>
            </div>
          </article>

          <article className={styles.kpiCard}>
            <span className={styles.kpiLabel}>派送成功率</span>
            <div className={styles.kpiValueRow}>
              <strong className={styles.kpiValue}>{stats.successRate}</strong>
              <span className={styles.kpiUnit}>%</span>
            </div>
            <div className={styles.kpiMetaRow}>
              <span className={`${styles.kpiBadge} ${badgeToneClass(successDelta.tone)}`}>
                {successDelta.badge}
              </span>
              <span className={styles.kpiCompare}>
                {successDelta.caption} · 憑證覆蓋 {stats.evidenceRate}%
              </span>
            </div>
          </article>

          <article className={styles.kpiCard}>
            <span className={styles.kpiLabel}>待處理／欠憑證</span>
            <div className={styles.kpiValueRow}>
              <strong className={styles.kpiValue}>{stats.pending.toLocaleString("zh-HK")}</strong>
              <span className={styles.kpiUnit}>單</span>
            </div>
            <div className={styles.kpiMetaRow}>
              <span
                className={`${styles.kpiBadge} ${
                  stats.pending > 0 || stats.missingEvidence > 0
                    ? styles.kpiBadgeWarning
                    : styles.kpiBadgeSuccess
                }`}
              >
                {stats.pending > 0 ? "需派送" : stats.missingEvidence > 0 ? "待補憑證" : "狀態正常"}
              </span>
              {stats.missingEvidence > 0 && (
                <span className={styles.kpiCompare}>缺憑證 {stats.missingEvidence} 單</span>
              )}
              {stats.transit > 0 && stats.missingEvidence === 0 && (
                <span className={styles.kpiCompare}>運送中 {stats.transit} 單</span>
              )}
            </div>
          </article>
        </section>

        {/* ── Charts Row (~2:1) ── */}
        <section className={styles.chartsGrid} aria-label="視覺化圖表分析">
          <TrendComparisonChart data={dailyTrend} unit="單" />
          <DistributionDonutChart
            title={donutData.title}
            centerLabel={donutData.centerLabel}
            total={periodRows.length}
            unit="單"
            segments={donutData.segments}
            mode={donutMode}
            onModeChange={setDonutMode}
          />
        </section>

        {/* ── Detail Table Card ── */}
        <section className={styles.tableCard} aria-label="配送明細與簽收紀錄">
          <div className={styles.tableHeader}>
            <h3 className={styles.tableTitle}>配送明細與簽收紀錄</h3>

            <div className={styles.tableTools}>
              <div className={styles.searchWrap}>
                <Search size={14} aria-hidden="true" />
                <input
                  className={styles.searchInput}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜尋派單編號、收件人、地址或司機..."
                  aria-label="搜尋配送明細"
                />
                {query && (
                  <button
                    type="button"
                    className={styles.searchClear}
                    onClick={() => setQuery("")}
                    aria-label="清除搜尋"
                  >
                    ×
                  </button>
                )}
              </div>

              <div className={styles.tableSelectWrap}>
                <select
                  className={styles.tableSelect}
                  value={warehouseFilter}
                  onChange={(e) => setWarehouseFilter(e.target.value)}
                  aria-label="篩選倉庫"
                >
                  <option value="">所有倉庫</option>
                  {warehouseOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={13} className={styles.controlSelectChevron} aria-hidden="true" />
              </div>

              <div className={styles.tableSelectWrap}>
                <select
                  className={styles.tableSelect}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as DispatchStatusFilter)}
                  aria-label="篩選狀態"
                >
                  {DISPATCH_STATUSES.map((item) => (
                    <option key={item} value={item}>
                      {item === "全部" ? "所有狀態" : item}
                    </option>
                  ))}
                </select>
                <ChevronDown size={13} className={styles.controlSelectChevron} aria-hidden="true" />
              </div>
            </div>
          </div>

          <div className={styles.tableScroll}>
            <table className={styles.dataTable}>
              <thead>
                <tr>
                  <th>派單編號</th>
                  <th>路線／收件地址</th>
                  <th>所屬倉庫</th>
                  <th>司機</th>
                  <th className={styles.colRight}>排定日期</th>
                  <th className={styles.colRight}>件數</th>
                  <th className={styles.colCenter}>狀態</th>
                  <th className={styles.colRight}>簽收憑證</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => {
                  const qty = totalItemQty(row);
                  const completed = isCompletedStatus(row.status);
                  const completedAt = row.signedAt || row.completedAt;
                  return (
                    <tr key={row.id}>
                      <td>
                        <div className={styles.idCell}>
                          <span>{row.id}</span>
                          <small>{row.templateId || "本機單"}</small>
                        </div>
                      </td>
                      <td>
                        <div className={styles.routeCell}>
                          <strong>
                            {row.sender || "—"} → {row.recipient || "—"}
                          </strong>
                          <span>{row.address || "—"}</span>
                        </div>
                      </td>
                      <td>
                        <span>{resolveWarehouse(row)}</span>
                        {row.localOnly && (
                          <span className={styles.subText}>本機同步</span>
                        )}
                      </td>
                      <td>
                        {row.driver?.trim() ? (
                          <>
                            <span>{row.driver}</span>
                            {(row.plate || row.gpsPlateNumber) && (
                              <span className={styles.subText}>
                                {row.plate || row.gpsPlateNumber}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className={styles.mutedText}>未指派</span>
                        )}
                      </td>
                      <td className={styles.colRight}>
                        <span>{getRowDateYmd(row) || "—"}</span>
                        <span className={styles.subText}>
                          {row.time || "—"}
                          {row.stopSequence ? ` · 第 ${row.stopSequence} 站` : ""}
                        </span>
                      </td>
                      <td className={styles.colRight}>
                        {qty > 0 ? qty.toLocaleString("zh-HK") : "—"}
                      </td>
                      <td className={styles.colCenter}>
                        <span className={`${styles.statusPill} ${statusPillClass(row.status)}`}>
                          {row.status}
                        </span>
                      </td>
                      <td className={styles.colRight}>
                        {completed ? (
                          <div className={styles.evidenceCell}>
                            <button
                              type="button"
                              className={styles.podBtn}
                              onClick={() => setPod({ id: row.id })}
                            >
                              查看簽收單
                            </button>
                            {completedAt && (
                              <span className={styles.subText}>
                                {new Date(completedAt).toLocaleDateString("zh-HK")}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className={styles.mutedText}>尚未完成</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {filteredRows.length === 0 && (
              <div className={styles.emptyState}>
                <FileSpreadsheet size={26} aria-hidden="true" />
                <strong>沒有符合條件的配送紀錄</strong>
                <p>
                  {dateMode !== "all" && rows.length > 0
                    ? `目前篩選範圍為「${dateRange.label}」，可嘗試切換至「全部日期」或清除條件。`
                    : "調整日期範圍、倉庫、司機、狀態或搜尋關鍵字。"}
                </p>
                {hasFiltersOutsideAll && (
                  <div className={styles.emptyActions}>
                    {dateMode !== "all" && rows.length > 0 && (
                      <button
                        type="button"
                        className="console-button console-button-primary"
                        onClick={() => {
                          setDateMode("all");
                          setCustomStart("");
                          setCustomEnd("");
                        }}
                      >
                        顯示全部日期
                      </button>
                    )}
                    <button
                      type="button"
                      className="console-button"
                      onClick={resetAllFilters}
                    >
                      清除全部條件
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <footer className={styles.tableFooter}>
            <span className={styles.footerSummary}>
              顯示 {showStart} - {showEnd} 條，共 {filteredRows.length.toLocaleString("zh-HK")} 條記錄
            </span>

            <nav className={styles.pagination} aria-label="表格分頁">
              <button
                type="button"
                className={styles.pageBtn}
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="上一頁"
              >
                <ChevronLeft size={14} aria-hidden="true" />
              </button>

              {paginationItems.map((item, idx) =>
                item === "ellipsis" ? (
                  <span key={`e-${idx}`} className={styles.pageEllipsis} aria-hidden="true">
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    className={`${styles.pageBtn} ${item === safePage ? styles.pageBtnActive : ""}`}
                    aria-current={item === safePage ? "page" : undefined}
                    onClick={() => setPage(item)}
                  >
                    {item}
                  </button>
                ),
              )}

              <button
                type="button"
                className={styles.pageBtn}
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="下一頁"
              >
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </nav>
          </footer>
        </section>

        {/* ── Export Excel Options Dialog ── */}
        <ExportExcelDialog
          open={exportOpen}
          sessionKey={exportSessionKey}
          onOpenChange={setExportOpen}
          rows={rows}
          warehouseNames={warehouseOptions}
          resolveWarehouse={resolveWarehouse}
          initialDateMode={dateMode}
          initialStart={dateMode === "custom" ? customStart : dateRange.start}
          initialEnd={dateMode === "custom" ? customEnd : dateRange.end}
          initialDriver={driverFilter}
          initialStatus={statusFilter}
          initialWarehouse={warehouseFilter}
          initialQuery={query}
          onExported={(count, sheetCount) =>
            setToast({
              text: `已匯出 ${count} 筆配送紀錄（共 ${sheetCount} 個工作表）至 Excel`,
              tone: "success",
            })
          }
          onError={(msg) => setToast({ text: msg, tone: "error" })}
        />

        {/* ── POD Evidence Modal (preserved from original reports page) ── */}
        {pod && (
          <div
            className="console-modal-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setPod(null);
            }}
          >
            <section className="console-modal" role="dialog" aria-modal="true" aria-labelledby="pod-title">
              <header>
                <div>
                  <h3 id="pod-title">電子簽收單 POD</h3>
                  <p>{pod.id} · 取貨／送達照片與簽名由伺服器提供</p>
                </div>
                <button type="button" onClick={() => setPod(null)} aria-label="關閉">
                  ×
                </button>
              </header>

              <div className="resource-detail-body" style={{ display: "grid", gap: 12, padding: "18px 22px" }}>
                {pod.error && <p role="alert">{pod.error}</p>}
                {!pod.detail && !pod.error && <p>載入簽收資料…</p>}
                {pod.detail && (
                  <>
                    <div className={styles.podSection}>
                      <div className="resource-detail-row">
                        <span>收件人</span>
                        <strong>{pod.detail.recipient}</strong>
                      </div>
                      <div className="resource-detail-row">
                        <span>地址</span>
                        <strong>{pod.detail.address}</strong>
                      </div>
                      <div className="resource-detail-row">
                        <span>司機</span>
                        <strong>{pod.detail.driver || "—"}</strong>
                      </div>
                      <div className="resource-detail-row">
                        <span>取貨時間</span>
                        <strong>{stamp(pod.detail.pickedUpAt || pod.detail.events?.pickup?.at)}</strong>
                      </div>
                      <div className="resource-detail-row">
                        <span>送達時間</span>
                        <strong>{stamp(pod.evidence?.deliveredAt)}</strong>
                      </div>
                      <div className="resource-detail-row">
                        <span>簽收時間</span>
                        <strong>{stamp(pod.evidence?.signedAt)}</strong>
                      </div>
                    </div>

                    {(() => {
                      const exceptions = proofExceptions(pod.detail);
                      return exceptions.length ? (
                        <section className={styles.podSection}>
                          <h4>憑證異常</h4>
                          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "#b91c1c" }}>
                            {exceptions.map((item, index) => (
                              <li key={index} role="alert">
                                {item.label}：{item.message}
                              </li>
                            ))}
                          </ul>
                        </section>
                      ) : null;
                    })()}

                    {(() => {
                      const meta = proofMeta(pod.detail);
                      return meta.length ? (
                        <section className={styles.podSection}>
                          <h4>憑證來源</h4>
                          {meta.map(({ stage, proof }) => (
                            <div className="resource-detail-row" key={stage}>
                              <span>{stage}</span>
                              <strong>
                                {[
                                  proof.receipt && `收據 ${proof.receipt}`,
                                  proof.source && `來源 ${proof.source}`,
                                  proof.eventId && `事件 ${proof.eventId}`,
                                  proof.capturedAt && `拍攝 ${stamp(proof.capturedAt)}`,
                                  proof.submittedAt && `提交 ${stamp(proof.submittedAt)}`,
                                  proof.receivedAt && `接收 ${stamp(proof.receivedAt)}`,
                                  proof.syncedAt && `同步 ${stamp(proof.syncedAt)}`,
                                  proof.reason && `原因 ${proof.reason}`,
                                ]
                                  .filter(Boolean)
                                  .join(" · ") || "—"}
                              </strong>
                            </div>
                          ))}
                        </section>
                      ) : null;
                    })()}

                    <div className={styles.podImageGrid}>
                      {([
                        ["取貨照片", pod.evidence?.pickup],
                        ["送達照片", pod.evidence?.completion],
                        ["收件人簽名", pod.evidence?.signature],
                      ] as const).map(([label, src]) => (
                        <section key={label} className={styles.podImageCard}>
                          <h4>{label}</h4>
                          {src ? (
                            <img alt={label} src={src} />
                          ) : (
                            <span className={styles.mutedText}>目前沒有可讀取的紀錄</span>
                          )}
                        </section>
                      ))}
                    </div>

                    {pod.detail.comments?.map((comment, index) => {
                      const safeImg = safeEvidenceSrc(comment.image);
                      return (
                        <article key={index} className={styles.podSection}>
                          <small className={styles.mutedText}>{stamp(comment.at)}</small>
                          <p style={{ margin: 0, fontSize: 13 }}>{comment.text}</p>
                          {safeImg && (
                            <img
                              alt="留言圖片"
                              src={safeImg}
                              style={{ maxWidth: "100%", borderRadius: 6 }}
                            />
                          )}
                        </article>
                      );
                    })}
                  </>
                )}
              </div>

              <footer style={{ display: "flex", justifyContent: "flex-end", padding: "12px 20px", borderTop: "1px solid #e2e8f0" }}>
                <button type="button" className="console-button" onClick={() => setPod(null)}>
                  關閉
                </button>
              </footer>
            </section>
          </div>
        )}
      </div>
    </AdminConsoleShell>
  );
}
