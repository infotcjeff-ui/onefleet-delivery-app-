"use client";

import { useMemo, useState } from "react";
import { Download, FileSpreadsheet, Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DISPATCH_STATUSES,
  isCompletedStatus,
  type DispatchRecord,
  type DispatchStatusFilter,
} from "@/lib/console/dispatch-sync";
import { hkDate } from "@/lib/driver-flow";
import {
  addDaysYmd,
  buildDailyTrend,
  buildStatusDistribution,
  computeDispatchStats,
  DEFAULT_EXPORT_SHEETS,
  exportReportsToExcel,
  getRowDateYmd,
  type ExportSheetSelection,
} from "./export-reports-excel";
import styles from "./reports.module.css";

export type ExportDateMode = "all" | "7d" | "30d" | "month" | "custom";
type EvidenceFilter = "all" | "has" | "missing";

const UNASSIGNED_DRIVER = "__UNASSIGNED__";
const EXPORT_STATUS_LIST = DISPATCH_STATUSES.filter((s) => s !== "全部");

function statusPillClass(status: string) {
  if (isCompletedStatus(status)) return styles.pillDone;
  if (status === "已取貨") return styles.pillPicked;
  if (status === "運送中" || status === "已送達") return styles.pillTransit;
  if (status === "已分配") return styles.pillInfo;
  if (status === "已取消") return styles.pillDanger;
  if (status === "待處理") return styles.pillWarning;
  return styles.pillNeutral;
}

export type ExportExcelDialogProps = {
  open: boolean;
  sessionKey: number;
  onOpenChange: (open: boolean) => void;
  rows: DispatchRecord[];
  warehouseNames: string[];
  resolveWarehouse: (row: DispatchRecord) => string;
  initialDateMode: ExportDateMode;
  initialStart: string;
  initialEnd: string;
  initialDriver: string;
  initialStatus: DispatchStatusFilter;
  initialWarehouse: string;
  initialQuery: string;
  onExported: (count: number, sheetCount: number) => void;
  onError: (message: string) => void;
};

export function ExportExcelDialog(props: ExportExcelDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className={styles.exportDialogContent}>
        {props.open && <ExportDialogInner key={props.sessionKey} {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function ExportDialogInner({
  onOpenChange,
  rows,
  warehouseNames,
  resolveWarehouse,
  initialDateMode,
  initialStart,
  initialEnd,
  initialDriver,
  initialStatus,
  initialWarehouse,
  initialQuery,
  onExported,
  onError,
}: ExportExcelDialogProps) {
  const [dateMode, setDateMode] = useState<ExportDateMode>(initialDateMode);
  const [customStart, setCustomStart] = useState(
    initialStart || addDaysYmd(hkDate(new Date()), -29),
  );
  const [customEnd, setCustomEnd] = useState(initialEnd || hkDate(new Date()));

  // Multi-select sets: empty = all selected (treated as no restriction? No — explicit selection is clearer!)
  const [selectedStatuses, setSelectedStatuses] = useState<Set<string>>(() =>
    initialStatus !== "全部" ? new Set([initialStatus]) : new Set(EXPORT_STATUS_LIST),
  );

  const driverList = useMemo(() => {
    const counts = new Map<string, number>();
    let unassignedCount = 0;
    for (const row of rows) {
      const name = row.driver?.trim();
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
      else unassignedCount += 1;
    }
    const items = [...counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], "zh-HK"))
      .map(([value, count]) => ({ value, label: value, count }));
    if (unassignedCount > 0) {
      items.push({ value: UNASSIGNED_DRIVER, label: "未指派", count: unassignedCount });
    }
    return items;
  }, [rows]);

  const warehouseList = useMemo(() => {
    const counts = new Map<string, number>();
    for (const name of warehouseNames) {
      if (name.trim()) counts.set(name.trim(), 0);
    }
    for (const row of rows) {
      const label = resolveWarehouse(row);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], "zh-HK"))
      .map(([value, count]) => ({ value, label: value, count }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, warehouseNames]);

  const allDriverValues = useMemo(() => driverList.map((d) => d.value), [driverList]);
  const allWarehouseValues = useMemo(() => warehouseList.map((w) => w.value), [warehouseList]);

  const [selectedDrivers, setSelectedDrivers] = useState<Set<string>>(() =>
    initialDriver ? new Set([initialDriver]) : new Set(allDriverValues),
  );
  const [selectedWarehouses, setSelectedWarehouses] = useState<Set<string>>(() =>
    initialWarehouse ? new Set([initialWarehouse]) : new Set(allWarehouseValues),
  );
  const [evidenceFilter, setEvidenceFilter] = useState<EvidenceFilter>("all");
  const [orderSearch, setOrderSearch] = useState(initialQuery);
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set());
  const [sheets, setSheets] = useState<ExportSheetSelection>(() => ({ ...DEFAULT_EXPORT_SHEETS }));

  const dateBounds = useMemo(() => {
    const today = hkDate(new Date());
    if (dateMode === "7d") {
      return { start: addDaysYmd(today, -6), end: today, label: "近 7 日" };
    }
    if (dateMode === "30d") {
      return { start: addDaysYmd(today, -29), end: today, label: "近 30 日" };
    }
    if (dateMode === "month") {
      return { start: `${today.slice(0, 7)}-01`, end: today, label: "本月" };
    }
    if (dateMode === "custom") {
      const s = customStart && customEnd && customEnd < customStart ? customEnd : customStart;
      const e = customStart && customEnd && customEnd < customStart ? customStart : customEnd;
      const label =
        s && e
          ? `${s.slice(5).replace("-", "/")} - ${e.slice(5).replace("-", "/")}`
          : s
            ? `${s} 起`
            : e
              ? `至 ${e}`
              : "全部日期";
      return { start: s, end: e, label };
    }
    return { start: "", end: "", label: "全部日期" };
  }, [dateMode, customStart, customEnd]);

  // Candidate rows after date / status / driver / warehouse / evidence / search filters
  const candidateRows = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return [...rows]
      .sort((a, b) => {
        const dateCmp = getRowDateYmd(b).localeCompare(getRowDateYmd(a));
        if (dateCmp !== 0) return dateCmp;
        return (b.time || "").localeCompare(a.time || "");
      })
      .filter((row) => {
        if (dateBounds.start || dateBounds.end) {
          const d = getRowDateYmd(row);
          if (!d) return false;
          if (dateBounds.start && d < dateBounds.start) return false;
          if (dateBounds.end && d > dateBounds.end) return false;
        }
        if (!selectedStatuses.has(row.status)) return false;

        const driverVal = row.driver?.trim() || UNASSIGNED_DRIVER;
        if (!selectedDrivers.has(driverVal)) return false;

        const whVal = resolveWarehouse(row);
        if (!selectedWarehouses.has(whVal)) return false;

        if (evidenceFilter !== "all") {
          const hasEvidence = Boolean(
            isCompletedStatus(row.status) && (row.hasEvidence || row.completionPhoto || row.signature),
          );
          if (evidenceFilter === "has" && !hasEvidence) return false;
          if (evidenceFilter === "missing" && hasEvidence) return false;
        }

        if (q) {
          const hay = `${row.id} ${row.templateId} ${row.sender} ${row.recipient} ${row.address} ${row.driver} ${whVal}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, dateBounds, selectedStatuses, selectedDrivers, selectedWarehouses, evidenceFilter, orderSearch]);

  const finalRows = useMemo(
    () => candidateRows.filter((row) => !excludedIds.has(row.id)),
    [candidateRows, excludedIds],
  );

  const selectedSheetCount = Object.values(sheets).filter(Boolean).length;

  function toggleSet(
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    value: string,
  ) {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  function resetToCurrentFilters() {
    setDateMode(initialDateMode);
    setCustomStart(initialStart || addDaysYmd(hkDate(new Date()), -29));
    setCustomEnd(initialEnd || hkDate(new Date()));
    setSelectedStatuses(
      initialStatus !== "全部" ? new Set([initialStatus]) : new Set(EXPORT_STATUS_LIST),
    );
    setSelectedDrivers(initialDriver ? new Set([initialDriver]) : new Set(allDriverValues));
    setSelectedWarehouses(initialWarehouse ? new Set([initialWarehouse]) : new Set(allWarehouseValues));
    setEvidenceFilter("all");
    setOrderSearch(initialQuery);
    setExcludedIds(new Set());
    setSheets({ ...DEFAULT_EXPORT_SHEETS });
  }

  function handleConfirmExport() {
    if (finalRows.length === 0 || selectedSheetCount === 0) return;

    const statusLabel =
      selectedStatuses.size === EXPORT_STATUS_LIST.length
        ? "所有狀態"
        : [...selectedStatuses].join("、");
    const driverLabel =
      selectedDrivers.size === allDriverValues.length
        ? "所有司機"
        : driverList
            .filter((d) => selectedDrivers.has(d.value))
            .map((d) => d.label)
            .join("、") || "未選擇";
    const warehouseLabel =
      selectedWarehouses.size === allWarehouseValues.length
        ? "所有倉庫"
        : [...selectedWarehouses].join("、") || "未選擇";
    const evidenceLabel =
      evidenceFilter === "has"
        ? "已有完成憑證"
        : evidenceFilter === "missing"
          ? "欠缺完成憑證"
          : "全部";

    try {
      exportReportsToExcel({
        rows: finalRows,
        rangeLabel: dateBounds.label,
        driverLabel,
        statusLabel,
        warehouseLabel,
        evidenceLabel,
        searchQuery: orderSearch.trim(),
        resolveWarehouse,
        stats: computeDispatchStats(finalRows),
        dailyTrend: buildDailyTrend(finalRows, dateBounds.start, dateBounds.end),
        statusDistribution: buildStatusDistribution(finalRows),
        sheets,
      });
      onOpenChange(false);
      onExported(finalRows.length, selectedSheetCount);
    } catch (error) {
      onError(error instanceof Error ? `匯出失敗：${error.message}` : "匯出 Excel 失敗，請重試");
    }
  }

  return (
    <>
      <DialogHeader className={styles.exportDialogHeader}>
        <DialogTitle className={styles.exportDialogTitleRow}>
          <span className={styles.exportDialogIcon} aria-hidden="true">
            <FileSpreadsheet size={17} />
          </span>
          <span>匯出 Excel 選項</span>
        </DialogTitle>
        <DialogDescription style={{ fontSize: 12.5, color: "#64748b", marginTop: 2 }}>
          選擇要匯出的日期範圍、狀態、司機、倉庫、特定派單與工作表，確認後將下載 .xlsx 報表。
        </DialogDescription>
      </DialogHeader>

      <div className={styles.exportDialogBody}>
        {/* 1. Date Range */}
        <section className={styles.exportSection}>
          <div className={styles.exportSectionHead}>
            <span className={styles.exportSectionTitle}>日期範圍</span>
            <span className={styles.exportSectionCount}>{dateBounds.label}</span>
          </div>
          <div className={styles.exportDateControls}>
            {([
              ["all", "全部日期"],
              ["7d", "近 7 日"],
              ["30d", "近 30 日"],
              ["month", "本月"],
              ["custom", "自訂範圍"],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`${styles.checkChip} ${dateMode === key ? styles.checkChipActive : ""}`}
                onClick={() => setDateMode(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {dateMode === "custom" && (
            <div className={styles.exportDateInputs}>
              <label>
                開始
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                />
              </label>
              <span style={{ color: "#94a3b8", fontSize: 12 }}>至</span>
              <label>
                結束
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                />
              </label>
            </div>
          )}
        </section>

        {/* 2. Status + Evidence */}
        <section className={styles.exportSection}>
          <div className={styles.exportSectionHead}>
            <span className={styles.exportSectionTitle}>
              訂單狀態
              <span className={styles.exportSectionCount}>
                （已選 {selectedStatuses.size} / {EXPORT_STATUS_LIST.length}）
              </span>
            </span>
            <span className={styles.exportQuickActions}>
              <button
                type="button"
                className={styles.exportLinkBtn}
                onClick={() => setSelectedStatuses(new Set(EXPORT_STATUS_LIST))}
              >
                全選
              </button>
              <button
                type="button"
                className={`${styles.exportLinkBtn} ${styles.exportLinkBtnMuted}`}
                onClick={() => setSelectedStatuses(new Set())}
              >
                清除
              </button>
            </span>
          </div>
          <div className={styles.chipGroup}>
            {EXPORT_STATUS_LIST.map((status) => {
              const active = selectedStatuses.has(status);
              return (
                <button
                  key={status}
                  type="button"
                  aria-pressed={active}
                  className={`${styles.checkChip} ${active ? styles.checkChipActive : ""}`}
                  onClick={() => toggleSet(setSelectedStatuses, status)}
                >
                  {status}
                </button>
              );
            })}
          </div>

          <div className={styles.exportSectionHead} style={{ marginTop: 4, paddingTop: 10, borderTop: "1px solid #f1f5f9" }}>
            <span className={styles.exportSectionTitle}>完成憑證篩選</span>
            <div className={styles.chipGroup}>
              {([
                ["all", "全部"],
                ["has", "已有憑證"],
                ["missing", "欠缺憑證"],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`${styles.checkChip} ${evidenceFilter === val ? styles.checkChipActive : ""}`}
                  onClick={() => setEvidenceFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 3. Drivers & Warehouses */}
        <div className={styles.exportTwoCol}>
          <section className={styles.exportSection}>
            <div className={styles.exportSectionHead}>
              <span className={styles.exportSectionTitle}>
                司機
                <span className={styles.exportSectionCount}>
                  （{selectedDrivers.size}/{allDriverValues.length}）
                </span>
              </span>
              <span className={styles.exportQuickActions}>
                <button
                  type="button"
                  className={styles.exportLinkBtn}
                  onClick={() => setSelectedDrivers(new Set(allDriverValues))}
                >
                  全選
                </button>
                <button
                  type="button"
                  className={`${styles.exportLinkBtn} ${styles.exportLinkBtnMuted}`}
                  onClick={() => setSelectedDrivers(new Set())}
                >
                  清除
                </button>
              </span>
            </div>
            {driverList.length === 0 ? (
              <div className={styles.orderPickEmpty}>目前沒有司機資料</div>
            ) : (
              <div className={styles.checkGrid}>
                {driverList.map((d) => {
                  const checked = selectedDrivers.has(d.value);
                  return (
                    <label
                      key={d.value}
                      className={`${styles.checkItem} ${checked ? styles.checkItemActive : ""}`}
                    >
                      <span className={styles.checkItemLeft}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSet(setSelectedDrivers, d.value)}
                        />
                        <span title={d.label}>{d.label}</span>
                      </span>
                      <span className={styles.checkChipCount}>{d.count}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </section>

          <section className={styles.exportSection}>
            <div className={styles.exportSectionHead}>
              <span className={styles.exportSectionTitle}>
                倉庫
                <span className={styles.exportSectionCount}>
                  （{selectedWarehouses.size}/{allWarehouseValues.length}）
                </span>
              </span>
              <span className={styles.exportQuickActions}>
                <button
                  type="button"
                  className={styles.exportLinkBtn}
                  onClick={() => setSelectedWarehouses(new Set(allWarehouseValues))}
                >
                  全選
                </button>
                <button
                  type="button"
                  className={`${styles.exportLinkBtn} ${styles.exportLinkBtnMuted}`}
                  onClick={() => setSelectedWarehouses(new Set())}
                >
                  清除
                </button>
              </span>
            </div>
            {warehouseList.length === 0 ? (
              <div className={styles.orderPickEmpty}>目前沒有倉庫資料</div>
            ) : (
              <div className={styles.checkGrid}>
                {warehouseList.map((w) => {
                  const checked = selectedWarehouses.has(w.value);
                  return (
                    <label
                      key={w.value}
                      className={`${styles.checkItem} ${checked ? styles.checkItemActive : ""}`}
                    >
                      <span className={styles.checkItemLeft}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSet(setSelectedWarehouses, w.value)}
                        />
                        <span title={w.label}>{w.label}</span>
                      </span>
                      <span className={styles.checkChipCount}>{w.count}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* 4. Individual Order Selection */}
        <section className={styles.exportSection}>
          <div className={styles.exportSectionHead}>
            <span className={styles.exportSectionTitle}>
              選擇特定派單
              <span className={styles.exportSectionCount}>
                （已勾選 {finalRows.length} / {candidateRows.length} 筆）
              </span>
            </span>
            <span className={styles.exportQuickActions}>
              <button
                type="button"
                className={styles.exportLinkBtn}
                onClick={() => {
                  setExcludedIds((prev) => {
                    const next = new Set(prev);
                    for (const r of candidateRows) next.delete(r.id);
                    return next;
                  });
                }}
              >
                全選符合條件
              </button>
              <button
                type="button"
                className={`${styles.exportLinkBtn} ${styles.exportLinkBtnMuted}`}
                onClick={() => {
                  setExcludedIds((prev) => {
                    const next = new Set(prev);
                    for (const r of candidateRows) next.add(r.id);
                    return next;
                  });
                }}
              >
                全部取消
              </button>
            </span>
          </div>

          <div className={styles.orderSearchRow}>
            <Search size={14} aria-hidden="true" />
            <input
              value={orderSearch}
              onChange={(e) => setOrderSearch(e.target.value)}
              placeholder="搜尋派單編號、收件人、地址、司機或倉庫..."
              aria-label="搜尋欲匯出的派單"
            />
            {orderSearch && (
              <button
                type="button"
                className={styles.searchClear}
                onClick={() => setOrderSearch("")}
                aria-label="清除搜尋"
              >
                ×
              </button>
            )}
          </div>

          <div className={styles.orderPickList}>
            {candidateRows.length === 0 ? (
              <div className={styles.orderPickEmpty}>目前條件下沒有符合的派單</div>
            ) : (
              candidateRows.map((row) => {
                const checked = !excludedIds.has(row.id);
                return (
                  <label key={row.id} className={styles.orderPickRow}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setExcludedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(row.id)) next.delete(row.id);
                          else next.add(row.id);
                          return next;
                        });
                      }}
                    />
                    <span className={styles.orderPickId}>
                      <span>{row.id}</span>
                      <small>
                        {getRowDateYmd(row) || "—"} · {row.driver?.trim() || "未指派"}
                      </small>
                    </span>
                    <span className={styles.orderPickRoute}>
                      <strong>
                        {resolveWarehouse(row)} → {row.recipient || "—"}
                      </strong>
                      <small>{row.address || "—"}</small>
                    </span>
                    <span className={`${styles.statusPill} ${statusPillClass(row.status)}`}>
                      {row.status}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </section>

        {/* 5. Worksheets */}
        <section className={styles.exportSection}>
          <div className={styles.exportSectionHead}>
            <span className={styles.exportSectionTitle}>匯出工作表內容</span>
            <span className={styles.exportSectionCount}>至少選擇 1 項</span>
          </div>
          <div className={styles.sheetGrid}>
            {([
              ["detail", "配送明細"],
              ["summary", "統計摘要"],
              ["trend", "每日趨勢"],
              ["distribution", "狀態分布"],
            ] as const).map(([key, label]) => {
              const checked = sheets[key];
              return (
                <label
                  key={key}
                  className={`${styles.sheetCard} ${checked ? styles.sheetCardActive : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSheets((prev) => ({ ...prev, [key]: !prev[key] }))
                    }
                  />
                  <span>{label}</span>
                </label>
              );
            })}
          </div>
        </section>
      </div>

      <footer className={styles.exportDialogFooter}>
        <span className={styles.exportFooterSummary}>
          將匯出 <strong>{finalRows.length.toLocaleString("zh-HK")}</strong> 筆派單 ·{" "}
          <strong>{selectedSheetCount}</strong> 個工作表
        </span>
        <div className={styles.exportFooterActions}>
          <button
            type="button"
            className="console-button"
            onClick={resetToCurrentFilters}
          >
            重置篩選
          </button>
          <button
            type="button"
            className="console-button"
            onClick={() => onOpenChange(false)}
          >
            取消
          </button>
          <button
            type="button"
            className={styles.exportPrimaryBtn}
            disabled={finalRows.length === 0 || selectedSheetCount === 0}
            onClick={handleConfirmExport}
          >
            <Download size={14} aria-hidden="true" />
            <span>確認匯出 Excel</span>
          </button>
        </div>
      </footer>
    </>
  );
}
