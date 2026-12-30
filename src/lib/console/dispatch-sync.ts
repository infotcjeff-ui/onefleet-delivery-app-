"use client";

import { useCallback, useEffect, useState } from "react";
import { DAILY_DISPATCHES_KEY, DELIVERY_TEMPLATES_KEY, type DailyDispatch, type DeliveryTemplate } from "@/lib/console/deliveries";
import type { FleetVehicle } from "@/lib/console/vehicles";
import { dispatchRequest, type Detail, type Job } from "@/lib/driver-flow";
import { cachedJson, invalidateCache, peekCached, setCached } from "@/lib/console/client-cache";

/**
 * Client-side bridge between the dispatch server (source of truth) and the
 * legacy rows that older builds kept in localStorage. Templates stay local.
 */

export type DispatchExtras = {
  stage?: string;
  pickupAddress?: string;
  phone?: string;
  pickupPhone?: string;
  cod?: number;
  pickedUpAt?: string;
  transitStartedAt?: string;
  deliveredAt?: string;
  signedAt?: string;
  pickupPhoto?: string;
  gpsPlateNumber?: string;
  plate?: string;
};

export type DispatchRecord = Omit<DailyDispatch, "status"> & DispatchExtras & {
  status: string;
  localOnly?: boolean;
};
export type DispatchJob = Job & DispatchExtras;
export type DispatchDetail = Detail & DispatchExtras;

export const DISPATCH_STATUSES = ["全部", "待處理", "已分配", "已取貨", "運送中", "已送達", "已完成", "已取消"] as const;
export type DispatchStatusFilter = (typeof DISPATCH_STATUSES)[number];

export function isCompletedStatus(status?: string) {
  return status === "已完成" || status === "已簽收";
}
export function isTransitStatus(status?: string) {
  return status === "已取貨" || status === "運送中";
}
export function isPendingStatus(status?: string) {
  return status === "待處理" || status === "已分配";
}

export function dispatchStatusClass(status?: string) {
  if (isCompletedStatus(status)) return "status-done";
  if (status === "已取貨") return "status-picked";
  if (status === "運送中" || status === "已送達") return "status-transit";
  if (status === "已分配") return "status-assigned";
  return "status-pending";
}

/** Templates intentionally stay on this device; only daily dispatches sync. */
export function readLocalTemplates(): DeliveryTemplate[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const rows = JSON.parse(localStorage.getItem(DELIVERY_TEMPLATES_KEY) ?? "[]");
    return Array.isArray(rows) ? rows.filter((row): row is DeliveryTemplate => !!row && typeof row === "object" && typeof row.id === "string") : [];
  } catch {
    return [];
  }
}

export function saveLocalTemplates(templates: DeliveryTemplate[]) {
  localStorage.setItem(DELIVERY_TEMPLATES_KEY, JSON.stringify(templates));
  window.dispatchEvent(new CustomEvent("onefleet:deliveries-updated", { detail: { key: DELIVERY_TEMPLATES_KEY } }));
}

export function readLocalRows(): DispatchRecord[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const rows = JSON.parse(localStorage.getItem(DAILY_DISPATCHES_KEY) ?? "[]");
    if (!Array.isArray(rows)) return [];
    // Legacy rows can miss fields newer screens assume; normalize instead of crashing.
    return rows
      .filter((row): row is DispatchRecord => !!row && typeof row === "object" && typeof row.id === "string")
      .map((row) => ({
        ...row,
        dispatchDate: String(row.dispatchDate || (row as { date?: string }).date || ""),
        time: String(row.time || ""),
        items: Array.isArray(row.items) ? row.items : [],
        sender: String(row.sender || ""),
        recipient: String(row.recipient || ""),
        address: String(row.address || ""),
        driver: String(row.driver || ""),
      }));
  } catch {
    return [];
  }
}

/** Server rows win by id; local rows that the server does not know stay visible as local-only. */
export function mergeDispatchRows(server: DispatchRecord[], local: DispatchRecord[]): DispatchRecord[] {
  const merged = new Map<string, DispatchRecord>();
  for (const row of local) if (row?.id) merged.set(row.id, { ...row, localOnly: true });
  for (const job of server) {
    if (!job?.id) continue;
    const legacy = merged.get(job.id);
    const base = legacy ?? job;
    // Server values win, but blank server fields keep legacy detail (address, phone…).
    const filled = Object.fromEntries(Object.entries(job).map(([key, value]) => [key, value ?? (base as Record<string, unknown>)[key]])) as DispatchRecord;
    merged.set(job.id, { ...filled, localOnly: false, templateId: job.templateId || legacy?.templateId || "" });
  }
  return [...merged.values()];
}

export function forgetLocalRows(ids: string[]) {
  const removed = new Set(ids);
  const keep = readLocalRows().filter((row) => !removed.has(row.id));
  localStorage.setItem(DAILY_DISPATCHES_KEY, JSON.stringify(keep));
  window.dispatchEvent(new CustomEvent("onefleet:deliveries-updated", { detail: { key: DAILY_DISPATCHES_KEY } }));
}

const DISPATCH_KEY = "dispatch:jobs";
const DISPATCH_TTL = 15_000;

export function fetchDispatchRows() {
  return cachedJson(DISPATCH_KEY, () => dispatchRequest<{ jobs: DispatchJob[] }>(), DISPATCH_TTL);
}

export function fetchDispatchDetail(id: string) {
  return dispatchRequest<DispatchDetail>(id);
}

/**
 * Admin mutations push only the changed rows and then refresh from the server.
 * `legacy` is reserved for an explicit import of local-only rows.
 */
export function pushDispatchRows(rows: DispatchRecord[], legacy = false) {
  invalidateCache("dispatch:");
  return dispatchRequest<{ ok?: boolean }>("", legacy ? { rows, legacy: true } : { rows });
}

export function vehicleDispatchFields(vehicle?: FleetVehicle | null) {
  if (!vehicle) return { plate: undefined, gpsPlateNumber: undefined };
  return { plate: vehicle.plate, gpsPlateNumber: vehicle.gpsPlateNumber || vehicle.plate };
}

/**
 * Server-first feed for read-only admin screens: the server list is primary,
 * legacy local rows are merged as local-only, and the feed polls quietly.
 */
export function useDispatchFeed(pollMs = 15000) {
  const [rows, setRows] = useState<DispatchRecord[]>(() => {
    const hit = peekCached<{ jobs: DispatchJob[] }>(DISPATCH_KEY, DISPATCH_TTL);
    return hit ? mergeDispatchRows(hit.jobs as DispatchRecord[], readLocalRows()) : [];
  });
  const [serverRows, setServerRows] = useState<DispatchRecord[]>(() => {
    const hit = peekCached<{ jobs: DispatchJob[] }>(DISPATCH_KEY, DISPATCH_TTL);
    return hit ? (hit.jobs as DispatchRecord[]) : [];
  });
  const [message, setMessage] = useState("");
  const [ready, setReady] = useState(() => peekCached<{ jobs: DispatchJob[] }>(DISPATCH_KEY, DISPATCH_TTL) !== undefined);
  const refresh = useCallback(async (force = true) => {
    try {
      const { jobs } = force
        ? await cachedJson(DISPATCH_KEY, () => dispatchRequest<{ jobs: DispatchJob[] }>(), DISPATCH_TTL, true)
        : await fetchDispatchRows();
      const next = jobs as DispatchRecord[];
      setServerRows(next);
      setRows(mergeDispatchRows(next, readLocalRows()));
      setMessage("");
    } catch (error) {
      setRows(mergeDispatchRows([], readLocalRows()));
      setMessage(error instanceof Error ? error.message : "同步失敗，暫只顯示本機配送單");
    } finally {
      setReady(true);
    }
  }, []);
  useEffect(() => {
    void refresh(false);
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(true); }, pollMs);
    const onFocus = () => void refresh(true);
    const onStorage = () => void refresh(false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh, pollMs]);
  return { rows, serverRows, message, ready, refresh };
}

export type PodEvidence = {
  pickup?: string;
  completion?: string;
  signature?: string;
  deliveredAt?: string;
  signedAt?: string;
};

/** Proof fields newer drivers may attach; older proofs simply lack them. */
export type ProofMeta = {
  at?: string;
  image?: string;
  locationError?: string;
  receipt?: string;
  reason?: string;
  source?: string;
  submittedAt?: string;
  receivedAt?: string;
  syncedAt?: string;
  capturedAt?: string;
  eventId?: string;
};
export type ProofException = { stage: string; label: string; message: string };

const proofStages = ['pickup', 'awaiting_transit', 'in_transit', 'signature'] as const;
const proofLabels: Record<string, string> = { pickup: '取貨', awaiting_transit: '開始運輸', in_transit: '送達', signature: '簽收' };
const timeFields = ['capturedAt', 'submittedAt', 'receivedAt', 'syncedAt'] as const;
const timeLabels: Record<string, string> = { capturedAt: '拍攝', submittedAt: '提交', receivedAt: '接收', syncedAt: '同步', at: '記錄' };

function proofOf(value: unknown): ProofMeta | undefined {
  return value && typeof value === 'object' ? (value as ProofMeta) : undefined;
}
function time(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Read-only checks over stored proofs: missing metadata, impossible timestamp
 * order and a receipt without an image. Admin detail shows these so a driver
 * can be asked to re-submit instead of silently accepting incomplete evidence.
 */
export function proofExceptions(detail?: DispatchDetail | null): ProofException[] {
  const events = (detail?.events ?? {}) as Record<string, unknown>;
  const result: ProofException[] = [];
  for (const stage of proofStages) {
    const proof = proofOf(events[stage]);
    if (!proof) continue;
    const label = proofLabels[stage];
    const push = (message: string) => result.push({ stage, label, message });
    if (!proof.eventId) push('憑證缺少 eventId，可能來自舊版本。');
    if (proof.receipt && !proof.image) push('有收據編號但沒有照片。');
    if (proof.reason && !proof.locationError) push(`回報原因「${proof.reason}」但沒有定位錯誤代碼。`);
    let previous: { field: string; value: number } | undefined;
    for (const field of timeFields) {
      const value = time(proof[field]);
      if (value === undefined) continue;
      if (previous && value < previous.value) push(`${timeLabels[field]}時間早於${timeLabels[previous.field]}時間。`);
      previous = { field, value };
    }
    const at = time(proof.at);
    if (at !== undefined && previous && at < previous.value - 60_000) push('記錄時間早於提交時間超過 1 分鐘。');
    if (proof.locationError && !proof.image) push('定位失敗且沒有照片，此階段證據不完整。');
  }
  return result;
}

/** Only render evidence sources that cannot execute script: data images, the private proof route, or http(s). */
export function safeEvidenceSrc(value?: string): string | undefined {
  if (!value) return undefined;
  if (/^data:image\/(png|jpeg|webp);base64,/.test(value)) return value;
  if (/^\/api\/proof-media\/[A-Za-z0-9._\/-]+$/.test(value) && !value.includes('..')) return value;
  if (/^https?:\/\//i.test(value)) return value;
  return undefined;
}

/** POD evidence is read from the server Detail endpoint, never from list rows. */
export function podEvidence(detail?: DispatchDetail | null): PodEvidence {
  return {
    pickup: safeEvidenceSrc(detail?.pickupPhoto || detail?.events?.pickup?.image),
    completion: safeEvidenceSrc(detail?.completionPhoto || detail?.events?.in_transit?.image),
    signature: safeEvidenceSrc(detail?.signature || detail?.events?.signature?.image),
    deliveredAt: detail?.deliveredAt || detail?.events?.in_transit?.at,
    signedAt: detail?.signedAt || detail?.events?.signature?.at,
  };
}

/** Receipt / source metadata of each stored proof, for the admin detail view. */
export function proofMeta(detail?: DispatchDetail | null): { stage: string; proof: ProofMeta }[] {
  const events = (detail?.events ?? {}) as Record<string, unknown>;
  return proofStages.flatMap((stage) => {
    const proof = proofOf(events[stage]);
    return proof ? [{ stage, proof }] : [];
  });
}
