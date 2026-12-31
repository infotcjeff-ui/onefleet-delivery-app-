"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Clock3, Download, MapPin, Package, Route, Trash2, Truck, X } from "lucide-react";
import { PlannerButton } from "@/components/shared/planner-button";
import { dispatchStatusClass, isCompletedStatus, type DispatchRecord } from "@/lib/console/dispatch-sync";
import { isLocalDispatch } from "@/lib/local-dispatch";
import type { FleetVehicle } from "@/lib/console/vehicles";
import { isRowLocked } from "./lib/dispatch-types";
import { avatarToneFor, csvCell, extractRegion, formatKg, loadBarColor, summarizeCargo } from "./lib/dispatch-helpers";
import styles from "./dispatch.module.css";

export type DriverSummary = {
  driver: string;
  label: string;
  account: string;
  company: string;
  plate: string;
  vehicle?: FleetVehicle;
  zoneLabel: string;
  rows: DispatchRecord[];
  totalOrders: number;
  totalQty: number;
  totalWeightKg: number;
  hasWeight: boolean;
  capacityKg: number | null;
  loadPct: number | null;
  isUnassigned: boolean;
};

type DrawerProps = {
  summary: DriverSummary | null;
  selectedDate: string;
  today: string;
  escapeBlocked: boolean;
  onClose: () => void;
  onOpenDetail: (row: DispatchRecord, trigger?: HTMLButtonElement | null) => void;
  onAdjustRow: (row: DispatchRecord) => void;
  onRemoveAssignment: (row: DispatchRecord) => void;
  onPlannerSaved: (date: string) => void;
};

export function DriverDispatchDrawer({
  summary,
  selectedDate,
  today,
  escapeBlocked,
  onClose,
  onOpenDetail,
  onAdjustRow,
  onRemoveAssignment,
  onPlannerSaved,
}: DrawerProps) {
  const [mounted, setMounted] = useState(false);
  const [lastSummary, setLastSummary] = useState<DriverSummary | null>(null);
  const isOpen = Boolean(summary);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (summary) setLastSummary(summary);
  }, [summary]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !escapeBlocked) {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, escapeBlocked, onClose]);

  if (!mounted) return null;

  const data = summary ?? lastSummary;
  const tone = data ? avatarToneFor(data.driver) : null;
  const barPct = data?.loadPct !== null && data?.loadPct !== undefined ? Math.min(100, Math.max(0, data.loadPct)) : (data?.hasWeight ? 100 : 0);
  const barColor = data ? loadBarColor(data.loadPct, data.hasWeight || data.totalOrders > 0) : "#CBD5E1";

  function exportManifest() {
    if (!data) return;
    const headers = ["順序", "單號", "日期", "時窗", "狀態", "地區", "收件人", "送貨地址", "貨品摘要", "總件數", "重量(kg)", "司機", "車牌"];
    const lines = data.rows.map((row, idx) => {
      const cargo = summarizeCargo(row.items);
      const region = extractRegion(row.address);
      const itemsText = row.items.map((item) => `${item.name}×${item.quantity}${item.unit ?? ""}`).join(" / ");
      return [
        row.stopSequence ?? idx + 1,
        row.id,
        row.dispatchDate,
        row.time || "",
        row.status,
        region,
        row.recipient,
        row.address,
        itemsText,
        cargo.totalQty,
        cargo.hasWeight ? cargo.totalWeightKg : "",
        data.label,
        data.plate,
      ].map(csvCell).join(",");
    });
    const csv = `\uFEFF${headers.map(csvCell).join(",")}\r\n${lines.join("\r\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeName = `${selectedDate}_${data.label}_派車單.csv`.replace(/[\\/:*?"<>|]/g, "_");
    link.href = url;
    link.download = safeName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return createPortal(
    <>
      <div
        className={`${styles.drawerBackdrop} ${isOpen ? styles.drawerBackdropOpen : ""}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={`${styles.drawerPanel} ${isOpen ? styles.drawerPanelOpen : ""}`}
        role="dialog"
        aria-modal="true"
        aria-hidden={!isOpen}
        aria-label={data ? `${data.label} 派單明細` : "司機派單明細"}
        data-testid="driver-dispatch-drawer"
      >
        {data && tone && (
          <>
            <header className={styles.drawerHeader}>
              <div className={styles.drawerHeaderMain}>
                <span
                  className={styles.drawerAvatar}
                  style={{ backgroundColor: tone.bg, color: tone.fg, borderColor: tone.border }}
                  aria-hidden="true"
                >
                  {data.label.slice(0, 1)}
                </span>
                <div className={styles.drawerIdentity}>
                  <div className={styles.drawerNameRow}>
                    <h2 className={styles.drawerTitle}>{data.label}</h2>
                    {!data.isUnassigned && (
                      <span className={styles.plateChip}>
                        <Truck size={11} aria-hidden="true" />
                        {data.plate}
                      </span>
                    )}
                  </div>
                  <div className={styles.drawerMetaRow}>
                    <span className={styles.zoneTag}>{data.zoneLabel}</span>
                    {data.company ? <span className={styles.drawerSubMeta}>{data.company}</span> : null}
                    {data.account && !data.isUnassigned ? (
                      <span className={`${styles.drawerSubMeta} ${styles.tabular}`}>{data.account}</span>
                    ) : null}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className={styles.drawerCloseBtn}
                onClick={onClose}
                aria-label="關閉司機派單抽屜"
                data-testid="drawer-close-btn"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <section className={styles.drawerSummary} aria-label="當日派單與載重摘要">
              <div className={styles.drawerLoadTop}>
                <span className={styles.drawerLoadLabel}>當日載重進度（{selectedDate}）</span>
                <span className={`${styles.drawerLoadValue} ${styles.tabular}`}>
                  {data.capacityKg !== null ? (
                    <>
                      <strong>{formatKg(data.totalWeightKg)}</strong> / {formatKg(data.capacityKg)}
                      <span className={styles.drawerLoadPct}> ({data.loadPct ?? 0}%)</span>
                    </>
                  ) : data.hasWeight ? (
                    <>
                      <strong>{formatKg(data.totalWeightKg)}</strong>
                      <span className={styles.drawerLoadPct}> · 未設定上限</span>
                    </>
                  ) : (
                    <span className={styles.drawerLoadPct}>未填貨重資料</span>
                  )}
                </span>
              </div>
              <div className={styles.progressTrack} aria-hidden="true">
                <div
                  className={styles.progressFill}
                  style={{ width: `${data.capacityKg !== null ? barPct : data.hasWeight ? 40 : 0}%`, backgroundColor: barColor }}
                />
              </div>
              <div className={styles.drawerKpiGrid}>
                <div className={styles.drawerKpiItem}>
                  <span className={styles.drawerKpiLabel}>總單數</span>
                  <strong className={`${styles.drawerKpiValue} ${styles.tabular}`}>{data.totalOrders}</strong>
                </div>
                <div className={styles.drawerKpiItem}>
                  <span className={styles.drawerKpiLabel}>總件數</span>
                  <strong className={`${styles.drawerKpiValue} ${styles.tabular}`}>{data.totalQty.toLocaleString("en-US")}</strong>
                </div>
                <div className={styles.drawerKpiItem}>
                  <span className={styles.drawerKpiLabel}>裝載率</span>
                  <strong className={`${styles.drawerKpiValue} ${styles.tabular}`}>
                    {data.loadPct !== null ? `${data.loadPct}%` : "—"}
                  </strong>
                </div>
              </div>
            </section>

            <div className={styles.drawerBody}>
              {data.rows.length > 0 ? (
                data.rows.map((row, index) => {
                  const seq = row.stopSequence ?? index + 1;
                  const region = extractRegion(row.address);
                  const cargo = summarizeCargo(row.items);
                  const locked = isRowLocked(row);
                  const local = isLocalDispatch(row.id);
                  const completed = isCompletedStatus(row.status);
                  const canRemove = !data.isUnassigned && !locked && !completed && row.status !== "已取消" && !local;
                  const canAdjust = !locked && !local && row.status !== "已取消";
                  return (
                    <article key={row.id} className={styles.stopCard} data-testid={`drawer-stop-${row.id}`}>
                      <div className={styles.stopCardHeader}>
                        <div className={styles.stopTitleGroup}>
                          <span className={`${styles.stopSeq} ${styles.tabular}`}>{seq}</span>
                          <span className={`${styles.stopOrderId} ${styles.tabular}`}>{row.id}</span>
                          {region && <span className={styles.regionPill}>{region}</span>}
                        </div>
                        <span className={`status-pill ${dispatchStatusClass(row.status)}`}>{row.status}</span>
                      </div>

                      <div className={styles.stopCustomer}>{row.recipient || "未填收件人"}</div>
                      <div className={styles.stopAddress}>
                        <MapPin size={12} aria-hidden="true" />
                        <span>{row.address || "未填送貨地址"}</span>
                      </div>

                      <div className={`${styles.stopMetaGrid} ${styles.tabular}`}>
                        <span className={styles.stopMetaChip}>
                          <Clock3 size={12} aria-hidden="true" />
                          {row.time || "未設定時窗"}
                          {row.estimatedArrival ? `（預 ${row.estimatedArrival}）` : ""}
                        </span>
                        <span className={styles.stopMetaChip}>
                          <Package size={12} aria-hidden="true" />
                          {cargo.qtyText}
                          {cargo.hasWeight ? ` · ${cargo.weightText}` : ""}
                        </span>
                      </div>

                      <div className={styles.stopActions}>
                        <button
                          type="button"
                          className={styles.stopActionLink}
                          onClick={(event) => onOpenDetail(row, event.currentTarget)}
                        >
                          查看詳情
                        </button>
                        {canAdjust && (
                          <button
                            type="button"
                            className={styles.stopActionLink}
                            onClick={() => onAdjustRow(row)}
                          >
                            調整指派
                          </button>
                        )}
                        {canRemove ? (
                          <button
                            type="button"
                            className={styles.stopActionDanger}
                            onClick={() => onRemoveAssignment(row)}
                            data-testid={`drawer-remove-${row.id}`}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                            移除指派
                          </button>
                        ) : locked ? (
                          <span className={styles.stopLockedHint}>已取貨 · 鎖定</span>
                        ) : null}
                      </div>
                    </article>
                  );
                })
              ) : (
                <div className={styles.drawerEmpty}>
                  <Truck size={28} aria-hidden="true" />
                  <strong>當日尚無指派站點</strong>
                  <p>可在左側訂單列表的「指派司機」下拉選單快速指派給此司機。</p>
                </div>
              )}
            </div>

            <footer className={styles.drawerFooter}>
              {!data.isUnassigned ? (
                <PlannerButton
                  portal="admin"
                  date={today}
                  defaultDate={selectedDate}
                  defaultDriver={data.driver}
                  disabled={data.rows.length === 0}
                  triggerLabel="對此司機最佳化路徑（OSRM）"
                  triggerIcon={<Route size={15} aria-hidden="true" />}
                  triggerClassName={styles.drawerPrimaryBtn}
                  onSaved={onPlannerSaved}
                />
              ) : null}
              <button
                type="button"
                className={styles.drawerSecondaryBtn}
                disabled={data.rows.length === 0}
                onClick={exportManifest}
                data-testid="drawer-export-btn"
              >
                <Download size={15} aria-hidden="true" />
                匯出派車單
              </button>
            </footer>
          </>
        )}
      </aside>
    </>,
    document.body,
  );
}
