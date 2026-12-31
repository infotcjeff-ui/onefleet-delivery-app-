import * as XLSX from "xlsx";
import { hkDate } from "@/lib/driver-flow";
import {
  isCompletedStatus,
  isTransitStatus,
  type DispatchRecord,
} from "@/lib/console/dispatch-sync";

export type DailyTrendDatum = {
  date: string;
  label: string;
  total: number;
  completed: number;
  transit: number;
  pending: number;
  cancelled: number;
};

export type DistributionDatum = {
  key: string;
  label: string;
  count: number;
  percent: number;
  color: string;
};

export type ExportSheetSelection = {
  detail: boolean;
  summary: boolean;
  trend: boolean;
  distribution: boolean;
};

export const DEFAULT_EXPORT_SHEETS: ExportSheetSelection = {
  detail: true,
  summary: true,
  trend: true,
  distribution: true,
};

export const BLUE_SHADES = ["#1d4ed8", "#3b82f6", "#60a5fa", "#93c5fd", "#cbd5e1"];

export type ReportExportPayload = {
  rows: DispatchRecord[];
  rangeLabel: string;
  driverLabel: string;
  statusLabel: string;
  warehouseLabel: string;
  evidenceLabel?: string;
  searchQuery: string;
  resolveWarehouse: (row: DispatchRecord) => string;
  stats: {
    total: number;
    completed: number;
    transit: number;
    pending: number;
    cancelled: number;
    evidenceCount: number;
    successRate: string;
    evidenceRate: string;
  };
  dailyTrend: DailyTrendDatum[];
  statusDistribution: DistributionDatum[];
  sheets?: ExportSheetSelection;
};

function parseYmdUtc(ymd: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isFinite(date.getTime()) ? date : null;
}

function formatYmdUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysYmd(ymd: string, delta: number): string {
  const d = parseYmdUtc(ymd);
  if (!d) return ymd;
  d.setUTCDate(d.getUTCDate() + delta);
  return formatYmdUtc(d);
}

export function diffDaysInclusive(start: string, end: string): number {
  const s = parseYmdUtc(start);
  const e = parseYmdUtc(end);
  if (!s || !e || e < s) return 0;
  return Math.floor((e.getTime() - s.getTime()) / 86_400_000) + 1;
}

export function getRowDateYmd(row: DispatchRecord): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(row.dispatchDate)) return row.dispatchDate;
  if (row.createdAt) {
    const parsed = Date.parse(row.createdAt);
    if (Number.isFinite(parsed)) return hkDate(new Date(parsed));
  }
  return "";
}

export function computeDispatchStats(list: DispatchRecord[]) {
  const total = list.length;
  const completed = list.filter((r) => isCompletedStatus(r.status)).length;
  const cancelled = list.filter((r) => r.status === "已取消").length;
  const transit = list.filter((r) => isTransitStatus(r.status) || r.status === "已送達").length;
  const pending = list.filter((r) => !isCompletedStatus(r.status) && r.status !== "已取消" && !isTransitStatus(r.status) && r.status !== "已送達").length;
  const evidenceCount = list.filter(
    (r) => isCompletedStatus(r.status) && (r.hasEvidence || r.completionPhoto || r.signature),
  ).length;
  const missingEvidence = completed - evidenceCount;
  const activeTotal = total - cancelled;
  const successRateNum = activeTotal > 0 ? (completed / activeTotal) * 100 : 0;
  const evidenceRateNum = completed > 0 ? (evidenceCount / completed) * 100 : 0;
  return {
    total,
    completed,
    cancelled,
    transit,
    pending,
    evidenceCount,
    missingEvidence,
    successRateNum,
    successRate: successRateNum.toFixed(1),
    evidenceRate: evidenceRateNum.toFixed(1),
  };
}

export function buildDailyTrend(rows: DispatchRecord[], start?: string, end?: string): DailyTrendDatum[] {
  const bucket = new Map<string, DailyTrendDatum>();
  const ensure = (date: string) => {
    let item = bucket.get(date);
    if (!item) {
      item = {
        date,
        label: `${date.slice(5, 7)}/${date.slice(8, 10)}`,
        total: 0,
        completed: 0,
        transit: 0,
        pending: 0,
        cancelled: 0,
      };
      bucket.set(date, item);
    }
    return item;
  };

  if (start && end) {
    const span = diffDaysInclusive(start, end);
    if (span > 0 && span <= 92) {
      let cursor = start;
      for (let i = 0; i < span; i++) {
        ensure(cursor);
        cursor = addDaysYmd(cursor, 1);
      }
    }
  }

  for (const row of rows) {
    const d = getRowDateYmd(row);
    if (!d) continue;
    const entry = ensure(d);
    entry.total += 1;
    if (isCompletedStatus(row.status)) entry.completed += 1;
    else if (row.status === "已取消") entry.cancelled += 1;
    else if (isTransitStatus(row.status) || row.status === "已送達") entry.transit += 1;
    else entry.pending += 1;
  }

  return [...bucket.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function buildStatusDistribution(rows: DispatchRecord[]): DistributionDatum[] {
  const total = rows.length;
  if (!total) return [];
  const stats = computeDispatchStats(rows);
  const raw = [
    { key: "completed", label: "已完成", count: stats.completed, color: BLUE_SHADES[0] },
    { key: "transit", label: "運送中", count: stats.transit, color: BLUE_SHADES[1] },
    { key: "pending", label: "待處理", count: stats.pending, color: BLUE_SHADES[2] },
    { key: "cancelled", label: "已取消", count: stats.cancelled, color: BLUE_SHADES[4] },
  ];
  return raw
    .filter((item) => item.count > 0)
    .map((item) => ({ ...item, percent: (item.count / total) * 100 }));
}

const formatDateTime = (value?: string) => {
  if (!value) return "";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  return new Date(parsed).toLocaleString("zh-HK", { hour12: false });
};

const totalItemQty = (row: DispatchRecord) =>
  Array.isArray(row.items)
    ? row.items.reduce((sum, item) => sum + (Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : 0), 0)
    : 0;

const formatItemsSummary = (row: DispatchRecord) =>
  Array.isArray(row.items) && row.items.length
    ? row.items
        .map((item) => `${item.name || "貨品"} × ${item.quantity ?? 0}${item.unit || ""}`)
        .join("；")
    : "";

function computeColWidths(rows: Record<string, unknown>[], minWidth = 10, maxWidth = 42) {
  if (!rows.length) return [];
  const headers = Object.keys(rows[0]);
  return headers.map((header) => {
    let width = visualLength(header);
    for (const row of rows) {
      const len = visualLength(row[header]);
      if (len > width) width = len;
    }
    return { wch: Math.min(maxWidth, Math.max(minWidth, width + 3)) };
  });
}

function visualLength(value: unknown): number {
  const str = value == null ? "" : String(value);
  let len = 0;
  for (const ch of str) {
    len += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? 2 : 1;
  }
  return len;
}

export function exportReportsToExcel(payload: ReportExportPayload) {
  const sheets = payload.sheets ?? DEFAULT_EXPORT_SHEETS;
  const workbook = XLSX.utils.book_new();
  const exportedAt = new Date().toLocaleString("zh-HK", { hour12: false });

  if (sheets.detail) {
    const detailRows = payload.rows.map((row) => {
      const completed = isCompletedStatus(row.status);
      const hasEvidence = Boolean(row.hasEvidence || row.completionPhoto || row.signature);
      return {
        "派單編號": row.id,
        "來源永久單": row.templateId || "本機單",
        "派單日期": row.dispatchDate || "",
        "排定時間": row.time || "",
        "狀態": row.status,
        "司機": row.driver?.trim() || "未指派",
        "車牌": row.plate || row.gpsPlateNumber || "",
        "所屬倉庫": payload.resolveWarehouse(row),
        "寄件方": row.sender || "",
        "收件人": row.recipient || "",
        "送貨地址": row.address || "",
        "貨品總件數": totalItemQty(row),
        "貨品明細": formatItemsSummary(row),
        "代收金額 (HK$)": typeof row.cod === "number" && Number.isFinite(row.cod) ? row.cod : "",
        "站點序號": row.stopSequence ?? "",
        "取貨時間": formatDateTime(row.pickedUpAt),
        "送達時間": formatDateTime(row.deliveredAt),
        "完成／簽收時間": formatDateTime(row.signedAt || row.completedAt),
        "完成憑證": completed ? (hasEvidence ? "已有憑證" : "欠缺憑證") : "尚未完成",
        "資料來源": row.localOnly ? "本機" : "伺服器",
        "備註": row.notes || "",
      };
    });

    const detailSheet = detailRows.length
      ? XLSX.utils.json_to_sheet(detailRows)
      : XLSX.utils.aoa_to_sheet([["目前篩選條件下沒有配送紀錄"]]);
    detailSheet["!cols"] = computeColWidths(detailRows);
    XLSX.utils.book_append_sheet(workbook, detailSheet, "配送明細");
  }

  if (sheets.summary) {
    const summaryRows = [
      { "項目": "匯出時間", "數值": exportedAt },
      { "項目": "日期範圍", "數值": payload.rangeLabel },
      { "項目": "司機篩選", "數值": payload.driverLabel },
      { "項目": "狀態篩選", "數值": payload.statusLabel },
      { "項目": "倉庫篩選", "數值": payload.warehouseLabel },
      { "項目": "完成憑證篩選", "數值": payload.evidenceLabel || "全部" },
      { "項目": "搜尋關鍵字", "數值": payload.searchQuery || "無" },
      { "項目": "派單總數 (單)", "數值": payload.stats.total },
      { "項目": "已完成簽收 (單)", "數值": payload.stats.completed },
      { "項目": "運送中／已取貨／已送達 (單)", "數值": payload.stats.transit },
      { "項目": "待處理／已分配 (單)", "數值": payload.stats.pending },
      { "項目": "已取消 (單)", "數值": payload.stats.cancelled },
      { "項目": "派送成功率 (%)", "數值": `${payload.stats.successRate}%` },
      { "項目": "已有完成憑證 (單)", "數值": payload.stats.evidenceCount },
      { "項目": "憑證覆蓋率 (%)", "數值": `${payload.stats.evidenceRate}%` },
    ];
    const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
    summarySheet["!cols"] = [{ wch: 28 }, { wch: 34 }];
    XLSX.utils.book_append_sheet(workbook, summarySheet, "統計摘要");
  }

  if (sheets.trend) {
    const trendRows = payload.dailyTrend.map((d) => ({
      "日期": d.date,
      "派單總數": d.total,
      "已完成": d.completed,
      "運送中": d.transit,
      "待處理": d.pending,
      "已取消": d.cancelled,
    }));
    const trendSheet = trendRows.length
      ? XLSX.utils.json_to_sheet(trendRows)
      : XLSX.utils.aoa_to_sheet([["沒有每日趨勢資料"]]);
    trendSheet["!cols"] = computeColWidths(trendRows, 12, 20);
    XLSX.utils.book_append_sheet(workbook, trendSheet, "每日趨勢");
  }

  if (sheets.distribution) {
    const distRows = payload.statusDistribution.map((s) => ({
      "分類": s.label,
      "數量 (單)": s.count,
      "佔比 (%)": `${s.percent.toFixed(1)}%`,
    }));
    const distSheet = distRows.length
      ? XLSX.utils.json_to_sheet(distRows)
      : XLSX.utils.aoa_to_sheet([["沒有分布資料"]]);
    distSheet["!cols"] = computeColWidths(distRows, 14, 24);
    XLSX.utils.book_append_sheet(workbook, distSheet, "狀態分布");
  }

  const safeRange = payload.rangeLabel.replace(/[\\/:*?"<>|\s]+/g, "-");
  const stamp = hkDate(new Date()).replace(/-/g, "");
  XLSX.writeFile(workbook, `OneFleet-配送報表-${safeRange}-${stamp}.xlsx`);
}
