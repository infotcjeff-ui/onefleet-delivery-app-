"use client";

import { ConsoleToast } from "@/components/layout/console-toast";

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminConsoleShell } from "@/components/layout/admin-console-shell";
import { fleetApi, fleetBase, fleetLink, fleetReturn, restoreFleetScroll } from "@/lib/fleet-client";
import { cachedJson, peekCached } from "@/lib/console/client-cache";
import { AlertTriangle, ArrowLeft, CheckCircle2, Eye, FileText, Loader2, MoreVertical, Pencil, Plus, RefreshCw, RotateCcw, Search, Trash2, Truck, X } from "lucide-react";
import VehicleEditor from "./VehicleEditor";
import styles from "./list.module.css";

export type FleetKind = "vehicles" | "insurance" | "licence";
type ExpiryStatus = "expired" | "expiring" | "ok" | "missing";
type TenantOption = { id: string; name: string };
type InsurerOption = { id: string; name: string };

export type FleetVehicle = {
  id: string;
  tenantId: string;
  tenantName?: string;
  licensePlate: string;
  make?: string;
  model?: string;
  status?: string;
  year?: number | null;
  colour?: string | null;
  vehicleClass?: string | null;
  bodyType?: string | null;
  gpsDeviceId?: string | null;
  gpsPlateNumber?: string | null;
  remarks?: string | null;
  chassisNumber?: string | null;
  engineNumber?: string | null;
  typeApprovalNumber?: string | null;
  cylinderCapacity?: number | null;
  ratedPower?: number | null;
  originCountry?: string | null;
  seatingCapacity?: number | null;
  standingCapacity?: number | null;
  grossWeight?: number | null;
  dimensionsLength?: number | null;
  dimensionsWidth?: number | null;
  dimensionsHeight?: number | null;
  permittedGrossCombinedWeight?: number | null;
  permittedLuggageWeight?: number | null;
  permittedAxleWeights?: string | null;
  previousOwners?: number | null;
  registrationDate?: string | null;
  dateRegisteredAsOwner?: string | null;
  taxPaid?: number | null;
  firstRegistrationTaxableValue?: number | null;
  taxExemptAccessoriesValue?: number | null;
  taxExemptWarrantyValue?: number | null;
  licenceConditions?: string | null;
  driver?: string | null;
  capacityKg?: number | null;
  photoIds?: string[];
  mainImageId?: string | null;
  insuranceEndDate?: string | null;
  licenseEndDate?: string | null;
  gpsOnline?: boolean | null;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
};

export type FleetInsurance = {
  id: string;
  tenantId: string;
  tenantName?: string;
  vehicleId: string;
  licensePlate?: string;
  make?: string;
  model?: string;
  insurerId?: string | null;
  provider?: string | null;
  policyNumber?: string | null;
  coverageType?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  premium?: number | null;
  ncdPercentage?: number | null;
  excess?: number | null;
  namedDrivers?: string[];
  documentPath?: string | null;
  documentId?: string | null;
  documentMimeType?: string | null;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
};

export type FleetLicence = {
  id: string;
  tenantId: string;
  tenantName?: string;
  vehicleId: string;
  licensePlate?: string;
  make?: string;
  model?: string;
  licenceType?: string | null;
  licenceNumber?: string | null;
  issuingAuthority?: string | null;
  issueDate?: string | null;
  expiryDate?: string | null;
  fee?: number | null;
  notes?: string | null;
  documentPath?: string | null;
  documentId?: string | null;
  documentMimeType?: string | null;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
};

type ChildStats = { total: number; expired: number; expiring: number; ok: number };
type VehicleStats = { total: number; bound: number; online: number; offline: number; alerts: number; cached?: boolean } & Partial<ChildStats>;
export type FleetStats = (ChildStats & Partial<VehicleStats>) | null;
type FleetRow = FleetVehicle | FleetInsurance | FleetLicence;

type ListResponse = { items?: FleetRow[]; total?: number; stats?: FleetStats | null };
type OptionsResponse = { tenants?: TenantOption[]; insurers?: InsurerOption[] };

type ListConfig = {
  kind: FleetKind;
  title: string;
  shellTitle: string;
  eyebrow: string;
  caption: string;
  endpoint: string;
  detailBase: string;
  addHref: string;
  addLabel: string;
  entity: string;
  hasGps: boolean;
  hasTypeFilter: boolean;
  tabs: { value: string; label: string }[];
  searchPlaceholder: string;
};

const STATUS_LABELS: Record<string, string> = { AVAILABLE: "可租用", RENTED: "已出租", MAINTENANCE: "維修中", RETIRED: "已報廢" };
const STATUS_TONES: Record<string, string> = { AVAILABLE: "success", RENTED: "info", MAINTENANCE: "warning", RETIRED: "neutral" };
const LICENCE_TYPES: { value: string; label: string }[] = [
  { value: "Vehicle Licence", label: "車輛牌照" },
  { value: "Movement Permit", label: "臨時通行證（T 牌）" },
  { value: "Closed Road Permit", label: "禁區通行證" },
];

const configs: Record<FleetKind, ListConfig> = {
  vehicles: {
    kind: "vehicles",
    title: "車輛",
    shellTitle: "車輛管理",
    eyebrow: "車隊管理",
    caption: "管理車輛資料、保險及牌簿到期狀態",
    endpoint: "/api/fleet/vehicles",
    detailBase: "/api/fleet/vehicles",
    addHref: `${fleetBase}/add`,
    addLabel: "新增車輛",
    entity: "車輛",
    hasGps: true,
    hasTypeFilter: false,
    tabs: [
      { value: "all", label: "全部" },
      { value: "AVAILABLE", label: "可租用" },
      { value: "RENTED", label: "已出租" },
      { value: "MAINTENANCE", label: "維修中" },
      { value: "RETIRED", label: "已報廢" },
    ],
    searchPlaceholder: "搜尋車牌／品牌／型號",
  },
  insurance: {
    kind: "insurance",
    title: "保險",
    shellTitle: "車輛保險",
    eyebrow: "車隊管理",
    caption: "查看車隊保單及續保期限",
    endpoint: "/api/fleet/insurance",
    detailBase: "/api/fleet/insurance",
    addHref: `${fleetBase}/insurance/add`,
    addLabel: "新增保單",
    entity: "保單",
    hasGps: false,
    hasTypeFilter: false,
    tabs: [
      { value: "all", label: "全部" },
      { value: "expired", label: "已過期" },
      { value: "expiring", label: "30 天內到期" },
      { value: "ok", label: "有效" },
    ],
    searchPlaceholder: "搜尋車牌／品牌／型號／保險公司／保單號碼",
  },
  licence: {
    kind: "licence",
    title: "牌簿",
    shellTitle: "車輛牌簿",
    eyebrow: "車隊管理",
    caption: "管理車輛牌簿及續牌期限",
    endpoint: "/api/fleet/licence",
    detailBase: "/api/fleet/licence",
    addHref: `${fleetBase}/licence/add`,
    addLabel: "新增牌簿",
    entity: "牌簿",
    hasGps: false,
    hasTypeFilter: true,
    tabs: [
      { value: "all", label: "全部" },
      { value: "expired", label: "已過期" },
      { value: "expiring", label: "30 天內到期" },
      { value: "ok", label: "有效" },
    ],
    searchPlaceholder: "搜尋車牌／品牌／型號／牌照編號／簽發機關／類型",
  },
};

const PAGE_SIZE = 25;

type Filters = { search: string; tenantId: string; status: string; gps: string; type: string; vehicleId: string; page: number; trash: boolean };

function defaultFilters(): Filters {
  return { search: "", tenantId: "", status: "all", gps: "all", type: "all", vehicleId: "", page: 1, trash: false };
}

function parseFilters(kind: FleetKind): Filters {
  if (typeof window === "undefined") return defaultFilters();
  const params = new URLSearchParams(window.location.search);
  const page = Number(params.get("page"));
  const allowed = configs[kind].tabs.map((tab) => tab.value);
  const status = params.get("status") || "all";
  const gps = params.get("gps") || "all";
  return {
    search: params.get("search") || "",
    tenantId: params.get("tenantId") || "",
    status: allowed.includes(status) ? status : "all",
    gps: gps === "online" || gps === "offline" ? gps : "all",
    type: params.get("type") || "all",
    vehicleId: params.get("vehicleId") || "",
    page: Number.isFinite(page) && page > 0 ? Math.floor(page) : 1,
    trash: params.get("trash") === "1",
  };
}

function writeFilters(filters: Filters) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  const set = (key: string, value: string) => {
    if (value) params.set(key, value);
    else params.delete(key);
  };
  set("search", filters.search.trim());
  set("tenantId", filters.tenantId);
  set("status", filters.status !== "all" ? filters.status : "");
  set("gps", filters.gps !== "all" ? filters.gps : "");
  set("type", filters.type !== "all" ? filters.type : "");
  set("vehicleId", filters.vehicleId);
  set("trash", filters.trash ? "1" : "");
  set("page", filters.page > 1 ? String(filters.page) : "");
  const query = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
}

function buildQuery(filters: Filters, pageSize: number) {
  const params = new URLSearchParams({ page: String(filters.page), pageSize: String(pageSize) });
  if (filters.search.trim()) params.set("search", filters.search.trim());
  if (filters.tenantId) params.set("tenantId", filters.tenantId);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.gps !== "all") params.set("gps", filters.gps);
  if (filters.type !== "all") params.set("type", filters.type);
  if (filters.vehicleId) params.set("vehicleId", filters.vehicleId);
  if (filters.trash) params.set("trash", "1");
  return params.toString();
}

function plateOf(kind: FleetKind, row: FleetRow) {
  if (kind === "vehicles") {
    const vehicle = row as FleetVehicle;
    return { plate: vehicle.licensePlate || "（未設定車牌）", make: vehicle.make || "", model: vehicle.model || "" };
  }
  const child = row as FleetInsurance | FleetLicence;
  return { plate: child.licensePlate || "（未知車牌）", make: child.make || "", model: child.model || "" };
}

function vehicleIdOf(kind: FleetKind, row: FleetRow) {
  if (kind === "vehicles") return row.id;
  return (row as FleetInsurance).vehicleId || "";
}

function rowTenant(row: FleetRow) {
  return row.tenantName || row.tenantId || "—";
}

function fmtDate(value: string | null | undefined) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit" }).format(parsed);
}

function fmtDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("zh-HK", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(parsed);
}

function daysLeft(value: string | null | undefined) {
  if (!value) return null;
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return null;
  return Math.floor((time - Date.now()) / 86_400_000);
}

function expiryStatus(value: string | null | undefined): ExpiryStatus {
  const days = daysLeft(value);
  if (days === null) return "missing";
  if (days < 0) return "expired";
  if (days < 30) return "expiring";
  return "ok";
}

function expiryLabel(value: string | null | undefined) {
  const days = daysLeft(value);
  if (days === null) return "未知";
  if (days < 0) return `已過期 ${Math.abs(days)} 天`;
  if (days === 0) return "今日到期（不足一天）";
  if (days < 30) return `${days} 天後到期`;
  return "有效";
}

const STATUS_TONE: Record<ExpiryStatus, string> = { expired: "danger", expiring: "warning", ok: "success", missing: "neutral" };
const STATUS_TEXT: Record<ExpiryStatus, string> = { expired: "已過期", expiring: "即將到期", ok: "有效", missing: "未知" };

function money(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `HK$${value.toLocaleString("en-HK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function numberOrDash(value: number | null | undefined, suffix = "") {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toLocaleString("en-HK")}${suffix}`;
}

function textOrDash(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

function licenceTypeLabel(value: string | null | undefined) {
  if (!value) return "—";
  return LICENCE_TYPES.find((item) => item.value === value)?.label || value;
}

function mediaUrl(id: string) {
  return `/api/fleet/media/${encodeURIComponent(id)}`;
}

function rowSummary(kind: FleetKind, row: FleetRow) {
  if (kind === "insurance") {
    const policy = row as FleetInsurance;
    return [policy.provider || "未填公司", policy.policyNumber || "無保單號碼"];
  }
  if (kind === "licence") {
    const licence = row as FleetLicence;
    return [licenceTypeLabel(licence.licenceType), licence.licenceNumber || "無牌照編號"];
  }
  const vehicle = row as FleetVehicle;
  return [STATUS_LABELS[vehicle.status || ""] || vehicle.status || "未設定", [vehicle.make, vehicle.model].filter(Boolean).join(" ")];
}

function unwrapRow(payload: unknown): FleetRow | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  const inner = record.item ?? record.data ?? record.record;
  if (inner && typeof inner === "object") return inner as FleetRow;
  if (typeof record.id === "string") return record as FleetRow;
  return null;
}

export function FleetList({ kind }: { kind: FleetKind }) {
  const meta = configs[kind];
  const router = useRouter();
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [searchDraft, setSearchDraft] = useState("");
  const [rows, setRows] = useState<FleetRow[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<FleetStats>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [tenants, setTenants] = useState<TenantOption[]>([]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailRow, setDetailRow] = useState<FleetRow | null>(null);
  const [detailError, setDetailError] = useState("");
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<FleetRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const requestRef = useRef(0);

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  useEffect(() => {
    const sync = () => {
      const next = parseFilters(kind);
      setFilters(next);
      setSearchDraft(next.search);
    };
    sync();
    const params = new URLSearchParams(window.location.search);
    const target = params.get("record") || params.get("focus");
    if (target) setDetailId(target);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [kind]);

  useEffect(() => {
    let active = true;
    cachedJson<OptionsResponse>("fleet:options", () => fleetApi<OptionsResponse>("/api/fleet/options"))
      .then((data) => {
        if (!active) return;
        setTenants(Array.isArray(data.tenants) ? data.tenants : []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchDraft === filters.search) return;
      setFilters((current) => ({ ...current, search: searchDraft, page: 1 }));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchDraft, filters.search]);

  useEffect(() => {
    writeFilters(filters);
  }, [filters]);

  useEffect(() => {
    const requestId = ++requestRef.current;
    const query = buildQuery(filters, PAGE_SIZE);
    const key = `fleet:list:${meta.endpoint}?${query}`;
    const apply = (data: ListResponse) => {
      if (requestRef.current !== requestId) return;
      setRows(Array.isArray(data.items) ? data.items : []);
      setTotal(typeof data.total === "number" ? data.total : Array.isArray(data.items) ? data.items.length : 0);
      setStats(data.stats ?? null);
      setLoading(false);
      restoreFleetScroll();
    };
    const hit = refresh === 0 ? peekCached<ListResponse>(key) : undefined;
    if (hit) {
      apply(hit);
      return;
    }
    setLoading(true);
    setError("");
    cachedJson<ListResponse>(key, () => fleetApi<ListResponse>(`${meta.endpoint}?${query}`), undefined, refresh > 0)
      .then(apply)
      .catch((err: Error) => {
        if (requestRef.current !== requestId) return;
        setRows([]);
        setTotal(0);
        setError(err.message || "載入失敗，請重試。");
        setLoading(false);
      });
    // refresh (manual/after mutation) forces a fresh request; otherwise the short cache is reused.
  }, [meta.endpoint, filters, refresh]);

  useEffect(() => {
    if (!detailId) {
      setDetailRow(null);
      setDetailError("");
      return;
    }
    const local = rows.find((row) => row.id === detailId);
    if (local) {
      setDetailRow(local);
      setDetailError("");
      return;
    }
    let active = true;
    setDetailError("");
    fleetApi(`${meta.detailBase}/${encodeURIComponent(detailId)}`)
      .then((data) => {
        if (active) setDetailRow(unwrapRow(data));
      })
      .catch((err: Error) => {
        if (active) {
          setDetailRow(null);
          setDetailError(err.message || "讀取紀錄失敗。");
        }
      });
    return () => {
      active = false;
    };
  }, [detailId, rows, meta.detailBase]);

  const updateFilters = useCallback((patch: Partial<Filters>, options: { keepPage?: boolean } = {}) => {
    setFilters((current) => ({ ...current, ...patch, page: options.keepPage ? patch.page ?? current.page : 1 }));
  }, []);

  const clearTarget = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete("focus");
    url.searchParams.delete("record");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
  }, []);

  const closeDetail = useCallback(() => {
    setDetailId(null);
    setDetailRow(null);
    clearTarget();
  }, [clearTarget]);

  const goToVehicle = useCallback(
    (vehicleId: string) => {
      if (!vehicleId) return;
      if (kind === "vehicles") {
        setDetailId(vehicleId);
        return;
      }
      router.push(fleetLink(`${fleetBase}?focus=${encodeURIComponent(vehicleId)}`));
    },
    [kind, router],
  );

  const openChildren = useCallback(
    (vehicleId: string, target: "insurance" | "licence") => {
      if (!vehicleId) return;
      router.push(fleetLink(`${fleetBase}/${target}?vehicleId=${encodeURIComponent(vehicleId)}`));
    },
    [router],
  );

  const openAddChild = useCallback(
    (target: "insurance" | "licence", vehicleId: string) => {
      router.push(fleetLink(`${fleetBase}/${target}/add${vehicleId ? `?vehicleId=${encodeURIComponent(vehicleId)}` : ""}`));
    },
    [router],
  );

  const goAdd = useCallback(() => {
    const suffix = filters.vehicleId ? `?vehicleId=${encodeURIComponent(filters.vehicleId)}` : filters.tenantId ? `?tenantId=${encodeURIComponent(filters.tenantId)}` : "";
    router.push(fleetLink(`${meta.addHref}${suffix}`));
  }, [meta.addHref, filters.vehicleId, filters.tenantId, router]);

  const goEdit = useCallback(
    (row: FleetRow) => {
      if (kind === "vehicles") {
        setEditingVehicleId(row.id);
        return;
      }
      router.push(fleetLink(`${fleetBase}/${kind}/${encodeURIComponent(row.id)}/edit`));
    },
    [kind, router],
  );

  const doDelete = useCallback(async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await fleetApi(`${meta.detailBase}/${encodeURIComponent(deleting.id)}`, { method: "DELETE" });
      setNotice({ tone: "success", text: `${meta.entity}已移至垃圾桶，可於垃圾桶還原。` });
      setDeleting(null);
      closeDetail();
      setRefresh((value) => value + 1);
    } catch (err) {
      setNotice({ tone: "error", text: (err as Error).message || "刪除失敗，請重試。" });
    } finally {
      setBusy(false);
    }
  }, [deleting, meta.detailBase, meta.entity, closeDetail]);

  const doRestore = useCallback(
    async (row: FleetRow) => {
      setBusy(true);
      try {
        await fleetApi(`${meta.detailBase}/${encodeURIComponent(row.id)}/restore`, { method: "POST" });
        setNotice({ tone: "success", text: `${meta.entity}已還原。` });
        closeDetail();
        setRefresh((value) => value + 1);
      } catch (err) {
        setNotice({ tone: "error", text: (err as Error).message || "還原失敗，請重試。" });
      } finally {
        setBusy(false);
      }
    },
    [meta.detailBase, meta.entity, closeDetail],
  );

  const clearFilters = useCallback(() => {
    setSearchDraft("");
    setFilters(defaultFilters());
    setDetailId(null);
    setDetailRow(null);
  }, []);

  const hasFilters = Boolean(filters.search || filters.tenantId || filters.status !== "all" || filters.gps !== "all" || filters.type !== "all" || filters.trash || filters.vehicleId);
  const tenantName = (id: string) => tenants.find((tenant) => tenant.id === id)?.name;

  const statCards = useMemo(() => {
    if (kind === "vehicles") {
      const vehicleStats = (stats || {}) as VehicleStats;
      return [
        { label: "總車輛", value: vehicleStats.total, hint: `已綁 GPS ${vehicleStats.bound ?? 0} 輛`, icon: <Truck size={17} />, tone: "" },
        { label: "GPS 在線", value: vehicleStats.online, hint: vehicleStats.cached ? `離線 ${vehicleStats.offline ?? 0}・位置為快取` : `離線 ${vehicleStats.offline ?? 0} 輛`, icon: <CheckCircle2 size={17} />, tone: "blue" },
        { label: "到期提醒", value: vehicleStats.alerts, hint: "已過期＋30 天內到期（保險及牌簿）", icon: <AlertTriangle size={17} />, tone: "amber" },
      ];
    }
    const childStats = (stats || {}) as ChildStats;
    return [
      { label: kind === "insurance" ? "保單總數" : "牌照總數", value: childStats.total, hint: `有效 ${childStats.ok ?? 0} 筆`, icon: <FileText size={17} />, tone: "" },
      { label: "已過期", value: childStats.expired, hint: "剩餘日數小於 0", icon: <AlertTriangle size={17} />, tone: "amber" },
      { label: "30 天內到期", value: childStats.expiring, hint: "剩餘 0–29 天", icon: <CheckCircle2 size={17} />, tone: "blue" },
    ];
  }, [kind, stats]);

  const currentDetail = detailRow && detailRow.id === detailId ? detailRow : detailId ? rows.find((row) => row.id === detailId) ?? null : null;
  const empty = !loading && !error && rows.length === 0;

  return (
    <AdminConsoleShell title={meta.shellTitle} eyebrow={meta.eyebrow} subtitle={meta.caption}>
      <section className={`console-page ${styles.page}`}>
        <div className={`console-page-heading ${styles.pageTools}`}>
          <button className="console-button" type="button" onClick={() => setRefresh((value) => value + 1)} disabled={loading}>
            <RefreshCw size={14} className={loading ? styles.spin : undefined} /> 重新整理
          </button>
        </div>

        {notice && <ConsoleToast {...notice} onDismiss={() => setNotice(null)} />}

        <div className="stats-grid resource-stats">
          {statCards.map((card) => (
            <article className="dispatch-stat" key={card.label}>
              <span className={`dispatch-stat-icon ${card.tone}`}>{card.icon}</span>
              <span>
                <small>{card.label}</small>
                <strong>{typeof card.value === "number" ? card.value.toLocaleString("zh-HK") : "—"}</strong>
                <em>{card.hint}</em>
              </span>
            </article>
          ))}
        </div>

        <section className="resource-list">
          <header className="resource-list-header">
            <div>
              <h3>{kind === "vehicles" ? <Truck size={17} /> : <FileText size={17} />}{meta.title}列表{filters.trash ? "（垃圾桶）" : ""}</h3>
              <small>{loading ? "讀取中…" : `共 ${total.toLocaleString("zh-HK")} 筆`}</small>
            </div>
            <div className={styles.listHeaderActions}>
              {filters.trash ? (
                <button className="console-button" type="button" onClick={() => updateFilters({ trash: false })}>
                  <X size={14} /> 離開垃圾桶
                </button>
              ) : (
                <button className="console-button" type="button" onClick={() => updateFilters({ trash: true })}>
                  <Trash2 size={14} /> 垃圾桶
                </button>
              )}
              {kind === "vehicles" && (
                <>
                  <button
                    className="console-button"
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const makes = [
                        { make: "Toyota", model: "HiAce", bodyType: "輕型貨車", capacityKg: 1000, grossWeight: 2800 },
                        { make: "Isuzu", model: "NPR 75", bodyType: "中型貨車", capacityKg: 3500, grossWeight: 7500 },
                        { make: "Hino", model: "300 Series", bodyType: "密斗貨車", capacityKg: 4000, grossWeight: 8500 },
                        { make: "Mitsubishi Fuso", model: "Canter", bodyType: "尾板貨車", capacityKg: 3000, grossWeight: 5500 },
                        { make: "Mercedes-Benz", model: "Sprinter", bodyType: "冷凍貨車", capacityKg: 1500, grossWeight: 3500 },
                        { make: "Ford", model: "Transit", bodyType: "客貨車", capacityKg: 1200, grossWeight: 3200 },
                      ];
                      const colours = ["白色", "銀色", "深灰", "藍色", "紅色"];
                      const drivers = ["陳大文", "李志豪", "張偉強", "黃家俊", "林浩然", "吳俊傑", "梁文迪", "何嘉朗", "周志明", "鄭宇軒"];
                      const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
                      const randPlate = () => `${letters[Math.floor(Math.random() * letters.length)]}${letters[Math.floor(Math.random() * letters.length)]} ${Math.floor(1000 + Math.random() * 8999)}`;
                      const tenantId = tenants[0]?.id;
                      setBusy(true);
                      try {
                        for (let i = 0; i < 10; i++) {
                          const spec = makes[Math.floor(Math.random() * makes.length)];
                          const plate = randPlate();
                          const year = 2019 + Math.floor(Math.random() * 7);
                          await fleetApi("/api/fleet/vehicles", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              ...(tenantId ? { tenantId } : {}),
                              licensePlate: plate,
                              make: spec.make,
                              model: spec.model,
                              year,
                              colour: colours[Math.floor(Math.random() * colours.length)],
                              bodyType: spec.bodyType,
                              capacityKg: spec.capacityKg,
                              grossWeight: spec.grossWeight,
                              driver: drivers[i % drivers.length],
                              status: "AVAILABLE",
                              remarks: "[測試車輛] 系統自動生成",
                            }),
                          });
                        }
                        setNotice({ tone: "success", text: "已新增 10 輛測試車輛。" });
                        setRefresh((value) => value + 1);
                      } catch (err) {
                        setNotice({ tone: "error", text: err instanceof Error ? err.message : "新增測試車輛失敗。" });
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Plus size={14} /> 新增測試車輛
                  </button>
                  <button
                    className="console-button"
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const list = await fleetApi("/api/fleet/vehicles?limit=500") as { items?: FleetVehicle[]; vehicles?: FleetVehicle[] };
                        const all = list.items ?? list.vehicles ?? [];
                        const targets = all.filter((v) => v.remarks?.includes("[測試車輛]"));
                        if (!targets.length) { setNotice({ tone: "error", text: "目前沒有可刪除的測試車輛。" }); return; }
                        for (const v of targets) {
                          await fleetApi(`/api/fleet/vehicles/${encodeURIComponent(v.id)}`, { method: "DELETE" });
                        }
                        setNotice({ tone: "success", text: `已刪除 ${targets.length} 輛測試車輛。` });
                        setRefresh((value) => value + 1);
                      } catch (err) {
                        setNotice({ tone: "error", text: err instanceof Error ? err.message : "刪除測試車輛失敗。" });
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Trash2 size={14} /> 刪除測試車輛
                  </button>
                </>
              )}
              <button className="console-button console-button-primary" type="button" onClick={goAdd}>
                <Plus size={14} /> {meta.addLabel}
              </button>
            </div>
          </header>

          <div className="resource-tabs" role="tablist" aria-label={`${meta.title}狀態篩選`}>
            {meta.tabs.map((tab) => (
              <button key={tab.value} type="button" role="tab" aria-selected={filters.status === tab.value} className={filters.status === tab.value ? "selected" : ""} onClick={() => updateFilters({ status: tab.value })}>
                {tab.label}
              </button>
            ))}
          </div>

          <div className={styles.toolbar}>
            <label className="search-box">
              <Search size={14} />
              <input aria-label={`搜尋${meta.title}`} placeholder={meta.searchPlaceholder} value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
              {searchDraft ? (
                <button type="button" onClick={() => setSearchDraft("")} aria-label="清除搜尋">
                  ×
                </button>
              ) : null}
            </label>
            <select className={styles.select} aria-label="所屬機構" value={filters.tenantId} onChange={(event) => updateFilters({ tenantId: event.target.value })}>
              <option value="">全部機構</option>
              {tenants.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
              ))}
            </select>
            {meta.hasGps ? (
              <select className={styles.select} aria-label="GPS 狀態" value={filters.gps} onChange={(event) => updateFilters({ gps: event.target.value })}>
                <option value="all">GPS 全部</option>
                <option value="online">GPS 在線</option>
                <option value="offline">GPS 離線</option>
              </select>
            ) : null}
            {meta.hasTypeFilter ? (
              <select className={styles.select} aria-label="牌照類型" value={filters.type} onChange={(event) => updateFilters({ type: event.target.value })}>
                <option value="all">全部類型</option>
                {LICENCE_TYPES.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            ) : null}
            {hasFilters ? (
              <button className="console-button" type="button" onClick={clearFilters}>
                <X size={13} /> 清除篩選
              </button>
            ) : null}
            <span className={styles.toolbarCount}>每頁 {PAGE_SIZE} 筆</span>
          </div>

          {filters.vehicleId ? (
            <div className={styles.trashBanner}>
              <strong>已篩選車輛</strong>
              <span>只顯示此車輛的紀錄。</span>
              <div className={styles.headingActions}>
                <button className="console-button" type="button" onClick={() => router.push(fleetReturn(fleetBase))}>
                  <ArrowLeft size={13} /> 返回
                </button>
                <button className="console-button" type="button" onClick={() => updateFilters({ vehicleId: "" })}>
                  <X size={13} /> 顯示全部
                </button>
              </div>
            </div>
          ) : null}

          {filters.trash ? (
            <div className={styles.trashBanner}>
              <strong>垃圾桶</strong>
              <span>以下資料已移至垃圾桶，可選擇還原。移至垃圾桶不會一併刪除相關保險、牌簿或 GPS 綁定。</span>
            </div>
          ) : null}

          {loading ? (
            <div className={styles.loading} role="status">
              <Loader2 size={16} className={styles.spin} /> 正在載入{meta.title}資料…
            </div>
          ) : error ? (
            <div className={styles.errorBox} role="alert">
              <AlertTriangle size={20} />
              <p>{error}</p>
              <button className="console-button" type="button" onClick={() => setRefresh((value) => value + 1)}>
                <RefreshCw size={13} /> 重試
              </button>
            </div>
          ) : (
            <div className="resource-table-wrap">
              <table className={`delivery-table resource-table ${styles.table} ${kind === "vehicles" ? styles.tableVehicles : styles.tableChildren}`}>
                <thead>{kind === "vehicles" ? <VehicleHead /> : kind === "insurance" ? <InsuranceHead /> : <LicenceHead />}</thead>
                <tbody>
                  {rows.map((row) => (
                    <Row
                      key={row.id}
                      kind={kind}
                      row={row}
                      trash={filters.trash}
                      onOpen={() => setDetailId(row.id)}
                      onDelete={() => setDeleting(row)}
                      onRestore={() => doRestore(row)}
                      onVehicle={() => goToVehicle(vehicleIdOf(kind, row))}
                      onEdit={() => goEdit(row)}
                      onChildren={openChildren}
                      busy={busy}
                    />
                  ))}
                </tbody>
              </table>
              {empty ? (
                <div className="dispatch-empty">
                  <span>{filters.trash ? "🗑" : hasFilters ? "🔎" : "📄"}</span>
                  <strong>{filters.trash ? "垃圾桶是空的" : hasFilters ? "沒有符合條件的資料" : `尚未有${meta.title}資料`}</strong>
                  <p>{filters.trash ? "移至垃圾桶的紀錄會顯示在這裡。" : hasFilters ? "調整搜尋或篩選條件，或清除篩選。" : `新增第一筆${meta.title}資料，開始管理。`}</p>
                  {hasFilters ? (
                    <button className="console-button" type="button" onClick={clearFilters}>清除篩選</button>
                  ) : (
                    <button className="console-button console-button-primary" type="button" onClick={goAdd}>＋ {meta.addLabel}</button>
                  )}
                </div>
              ) : null}
            </div>
          )}

          <footer className="dispatch-list-footer">
            <span>顯示 {rows.length.toLocaleString("zh-HK")} / {total.toLocaleString("zh-HK")} 筆{filters.trash ? "（垃圾桶）" : ""}</span>
            <div className={styles.pager}>
              <button type="button" disabled={filters.page <= 1 || loading} onClick={() => updateFilters({ page: filters.page - 1 }, { keepPage: true })}>上一頁</button>
              <span>第 {filters.page} / {pageCount} 頁</span>
              <button type="button" disabled={filters.page >= pageCount || loading} onClick={() => updateFilters({ page: filters.page + 1 }, { keepPage: true })}>下一頁</button>
            </div>
          </footer>
        </section>
      </section>

      {detailId && currentDetail ? (
        <DetailDrawer
          kind={kind}
          row={currentDetail}
          trash={filters.trash}
          tenantLabel={tenantName(currentDetail.tenantId) || rowTenant(currentDetail)}
          busy={busy}
          onClose={closeDetail}
          onEdit={() => goEdit(currentDetail)}
          onDelete={() => setDeleting(currentDetail)}
          onRestore={() => doRestore(currentDetail)}
          onVehicle={() => goToVehicle(vehicleIdOf(kind, currentDetail))}
          onChildren={openChildren}
          onAddChild={openAddChild}
        />
      ) : detailId && detailError ? (
        <div className="console-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDetail(); }}>
          <section className="console-modal delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="fleet-detail-error" style={{ maxWidth: 420 }}>
            <header>
              <div>
                <h3 id="fleet-detail-error">無法開啟紀錄</h3>
                <p>{detailError}</p>
              </div>
              <button type="button" onClick={closeDetail} aria-label="關閉">×</button>
            </header>
            <footer>
              <button className="console-button" type="button" onClick={closeDetail}>關閉</button>
            </footer>
          </section>
        </div>
      ) : null}

      {editingVehicleId ? (
        <div
          className={styles.editModalBackdrop}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditingVehicleId(null);
          }}
        >
          <div className={styles.editModal} role="dialog" aria-modal="true" aria-label="編輯車輛">
            <div className={styles.editModalBody}>
              <VehicleEditor
                id={editingVehicleId}
                embedded
                onClose={() => setEditingVehicleId(null)}
                onSaved={() => {
                  setEditingVehicleId(null);
                  setNotice({ tone: "success", text: "車輛資料已更新。" });
                  setRefresh((value) => value + 1);
                }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {deleting ? (
        <div className="console-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setDeleting(null); }}>
          <section className="console-modal delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="fleet-delete-title" style={{ maxWidth: 460 }}>
            <header>
              <div>
                <h3 id="fleet-delete-title">移至垃圾桶</h3>
                <p>確定要將「{plateOf(kind, deleting).plate} · {rowSummary(kind, deleting).join("・")}」移至垃圾桶？</p>
              </div>
              <button type="button" onClick={() => setDeleting(null)} aria-label="關閉" disabled={busy}>×</button>
            </header>
            <div style={{ padding: "12px 22px", color: "#64748b", fontSize: 11, lineHeight: 1.6 }}>
              {kind === "vehicles" ? "車輛會軟刪除；其保險、牌簿與 GPS 綁定不會一併刪除，之後可在垃圾桶還原。" : `此${meta.entity}會軟刪除，相關車輛不會受影響，之後可在垃圾桶還原。`}
            </div>
            <footer>
              <button className="console-button" type="button" onClick={() => setDeleting(null)} disabled={busy}>取消</button>
              <button className="console-button" type="button" onClick={doDelete} disabled={busy} style={{ borderColor: "#dc2626", background: "#dc2626", color: "#fff" }}>
                {busy ? <Loader2 size={13} className={styles.spin} /> : <Trash2 size={13} />} 移至垃圾桶
              </button>
            </footer>
          </section>
        </div>
      ) : null}
    </AdminConsoleShell>
  );
}

function VehicleHead() {
  return (
    <tr>
      <th>車牌／車輛</th>
      <th>所屬機構</th>
      <th>類別／車身</th>
      <th>年份／顏色</th>
      <th>載重</th>
      <th>狀態</th>
      <th>司機</th>
      <th>保險／牌簿到期</th>
      <th>GPS</th>
      <th style={{ textAlign: "center", width: 56 }}>操作</th>
    </tr>
  );
}

function InsuranceHead() {
  return (
    <tr>
      <th>車牌／車輛</th>
      <th>所屬機構</th>
      <th>保險公司</th>
      <th>保單號碼</th>
      <th>保障</th>
      <th>到期日</th>
      <th style={{ textAlign: "right" }}>保費（HKD）</th>
      <th>文件</th>
      <th style={{ textAlign: "center", width: 56 }}>操作</th>
    </tr>
  );
}

function LicenceHead() {
  return (
    <tr>
      <th>車牌／車輛</th>
      <th>所屬機構</th>
      <th>類型</th>
      <th>牌照編號</th>
      <th>簽發機關</th>
      <th>到期日</th>
      <th style={{ textAlign: "right" }}>費用（HKD）</th>
      <th>文件</th>
      <th style={{ textAlign: "center", width: 56 }}>操作</th>
    </tr>
  );
}

function PlateCell({ plate, make, model, imageId, onOpen }: { plate: string; make: string; model: string; imageId?: string | null; onOpen: () => void }) {
  return (
    <div className={styles.plate}>
      {imageId ? <img className={styles.thumb} src={mediaUrl(imageId)} alt="" loading="lazy" /> : <span className={styles.thumbFallback} aria-hidden="true"><Truck size={14} /></span>}
      <button type="button" className={styles.plateButton} onClick={onOpen}>
        <span>{plate}</span>
        <small>{[make, model].filter(Boolean).join(" ") || "—"}</small>
      </button>
    </div>
  );
}

function ExpiryCell({ value }: { value: string | null | undefined }) {
  const status = expiryStatus(value);
  return (
    <div className={styles.expiryCell}>
      <span>{value ? fmtDate(value) : "—"}</span>
      {value ? <span className={`console-pill tone-${STATUS_TONE[status]}`}>{STATUS_TEXT[status]}</span> : null}
    </div>
  );
}

function GpsCell({ online, bound }: { online: boolean | null | undefined; bound?: boolean }) {
  if (bound === false || online === null || online === undefined) {
    return <span className="unassigned-text">未綁定</span>;
  }
  return <span className={`console-pill tone-${online ? "success" : "danger"}`}>{online ? "在線" : "離線"}</span>;
}

function DocCell({ documentId, mimeType, documentPath }: { documentId?: string | null; mimeType?: string | null; documentPath?: string | null }) {
  if (documentId) {
    return (
      <a className={styles.docLink} href={mediaUrl(documentId)} target="_blank" rel="noreferrer">
        <FileText size={12} /> {mimeType === "application/pdf" ? "PDF" : "圖片"}
      </a>
    );
  }
  if (documentPath) return <span className={styles.muted}>文件不可用</span>;
  return <span className={styles.muted}>無文件</span>;
}

function RowActions({ trash, onOpen, onEdit, onDelete, onRestore, busy }: { trash: boolean; onOpen: () => void; onEdit: () => void; onDelete: () => void; onRestore: () => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className={styles.actionMenuWrap} ref={wrapRef}>
      <button
        type="button"
        className={styles.actionMenuBtn}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="操作選單"
        title="操作"
      >
        <MoreVertical size={15} />
      </button>
      {open ? (
        <div className={styles.actionMenu} role="menu">
          <button
            type="button"
            role="menuitem"
            className={styles.actionMenuItem}
            onClick={() => {
              setOpen(false);
              onOpen();
            }}
          >
            <Eye size={13} /> 查看詳情
          </button>
          {trash ? (
            <button
              type="button"
              role="menuitem"
              className={`${styles.actionMenuItem} ${styles.actionMenuRestore}`}
              disabled={busy}
              onClick={() => {
                setOpen(false);
                onRestore();
              }}
            >
              <RotateCcw size={13} /> 還原
            </button>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                className={styles.actionMenuItem}
                onClick={() => {
                  setOpen(false);
                  onEdit();
                }}
              >
                <Pencil size={13} /> 編輯
              </button>
              <button
                type="button"
                role="menuitem"
                className={`${styles.actionMenuItem} ${styles.actionMenuDanger}`}
                onClick={() => {
                  setOpen(false);
                  onDelete();
                }}
              >
                <Trash2 size={13} /> 移至垃圾桶
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Row({
  kind,
  row,
  trash,
  onOpen,
  onDelete,
  onRestore,
  onVehicle,
  onEdit,
  onChildren,
  busy,
}: {
  kind: FleetKind;
  row: FleetRow;
  trash: boolean;
  onOpen: () => void;
  onDelete: () => void;
  onRestore: () => void;
  onVehicle: () => void;
  onEdit: () => void;
  onChildren: (vehicleId: string, target: "insurance" | "licence") => void;
  busy: boolean;
}) {
  const plate = plateOf(kind, row);
  const actions = <RowActions trash={trash} onOpen={onOpen} onEdit={onEdit} onDelete={onDelete} onRestore={onRestore} busy={busy} />;

  if (kind === "vehicles") {
    const vehicle = row as FleetVehicle;
    return (
      <tr>
        <td>
          <PlateCell plate={plate.plate} make={plate.make} model={plate.model} imageId={vehicle.mainImageId} onOpen={onOpen} />
        </td>
        <td className={styles.wrap}>{rowTenant(row)}</td>
        <td>
          {vehicle.vehicleClass || vehicle.bodyType ? (
            <>
              <span>{vehicle.vehicleClass || "—"}</span>
              {vehicle.bodyType ? <small className={styles.sub}>{vehicle.bodyType}</small> : null}
            </>
          ) : (
            "—"
          )}
        </td>
        <td>
          {vehicle.year || vehicle.colour ? (
            <>
              <span>{vehicle.year || "—"}</span>
              {vehicle.colour ? <small className={styles.sub}>{vehicle.colour}</small> : null}
            </>
          ) : (
            "—"
          )}
        </td>
        <td>
          {vehicle.capacityKg != null || vehicle.grossWeight != null ? (
            <>
              <span>{numberOrDash(vehicle.capacityKg, " kg")}</span>
              {vehicle.grossWeight != null ? <small className={styles.sub}>總重 {numberOrDash(vehicle.grossWeight, " kg")}</small> : null}
            </>
          ) : (
            "—"
          )}
        </td>
        <td>
          <span className={`console-pill tone-${STATUS_TONES[vehicle.status || ""] || "neutral"}`}>{STATUS_LABELS[vehicle.status || ""] || vehicle.status || "—"}</span>
        </td>
        <td>{vehicle.driver || <span className="unassigned-text">未指派</span>}</td>
        <td>
          <div className={styles.expiryStack}>
            <button type="button" className={styles.expiryLink} data-tone={expiryStatus(vehicle.insuranceEndDate)} onClick={() => onChildren(vehicle.id, "insurance")} title="查看此車全部保險紀錄">
              保險 <small>{fmtDate(vehicle.insuranceEndDate)}</small>
            </button>
            <button type="button" className={styles.expiryLink} data-tone={expiryStatus(vehicle.licenseEndDate)} onClick={() => onChildren(vehicle.id, "licence")} title="查看此車全部牌簿紀錄">
              牌簿 <small>{fmtDate(vehicle.licenseEndDate)}</small>
            </button>
          </div>
        </td>
        <td>
          <GpsCell online={vehicle.gpsOnline} bound={Boolean(vehicle.gpsDeviceId || vehicle.gpsPlateNumber)} />
        </td>
        <td style={{ textAlign: "center" }}>{actions}</td>
      </tr>
    );
  }

  if (kind === "insurance") {
    const policy = row as FleetInsurance;
    return (
      <tr>
        <td>
          <PlateCell plate={plate.plate} make={plate.make} model={plate.model} onOpen={onVehicle} />
        </td>
        <td className={styles.wrap}>{rowTenant(row)}</td>
        <td className={styles.wrap}>{policy.provider || "—"}</td>
        <td className="delivery-id">{policy.policyNumber || "—"}</td>
        <td>{policy.coverageType === "COMPREHENSIVE" ? "全保" : policy.coverageType === "THIRD_PARTY" ? "三保" : policy.coverageType || "—"}</td>
        <td><ExpiryCell value={policy.endDate} /></td>
        <td className={styles.money}>{money(policy.premium)}</td>
        <td><DocCell documentId={policy.documentId} mimeType={policy.documentMimeType} documentPath={policy.documentPath} /></td>
        <td>{actions}</td>
      </tr>
    );
  }

  const licence = row as FleetLicence;
  return (
    <tr>
      <td>
        <PlateCell plate={plate.plate} make={plate.make} model={plate.model} onOpen={onVehicle} />
      </td>
      <td className={styles.wrap}>{rowTenant(row)}</td>
      <td className={styles.wrap}>{licenceTypeLabel(licence.licenceType)}</td>
      <td className="delivery-id">{licence.licenceNumber || "—"}</td>
      <td className={styles.wrap}>{licence.issuingAuthority || "—"}</td>
      <td><ExpiryCell value={licence.expiryDate} /></td>
      <td className={styles.money}>{money(licence.fee)}</td>
      <td><DocCell documentId={licence.documentId} mimeType={licence.documentMimeType} documentPath={licence.documentPath} /></td>
      <td>{actions}</td>
    </tr>
  );
}

function Field({ label, value, full = false }: { label: string; value: ReactNode; full?: boolean }) {
  return (
    <div className={`${styles.detailField} ${full ? styles.detailFieldFull : ""}`}>
      <span>{label}</span>
      <strong>{value === null || value === undefined || value === "" ? "—" : value}</strong>
    </div>
  );
}

function Gallery({ photoIds, mainImageId }: { photoIds?: string[]; mainImageId?: string | null }) {
  const ids = useMemo(() => {
    const list = Array.isArray(photoIds) ? photoIds.filter(Boolean) : [];
    return mainImageId && !list.includes(mainImageId) ? [mainImageId, ...list] : list;
  }, [photoIds, mainImageId]);
  const [active, setActive] = useState<string | null>(mainImageId || ids[0] || null);
  if (ids.length === 0) return null;
  const current = active && ids.includes(active) ? active : ids[0];
  return (
    <div className={styles.gallery}>
      <a href={mediaUrl(current)} target="_blank" rel="noreferrer" title="開啟原圖">
        <img className={styles.galleryMain} src={mediaUrl(current)} alt="車輛相片" />
      </a>
      {ids.length > 1 ? (
        <div className={styles.galleryThumbs}>
          {ids.map((id) => (
            <a key={id} href={mediaUrl(id)} target="_blank" rel="noreferrer" onClick={(event) => { event.preventDefault(); setActive(id); }} title={id === mainImageId ? "主圖" : "查看相片"}>
              <img className={styles.galleryThumb} src={mediaUrl(id)} alt="" loading="lazy" />
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function DocumentPreview({ documentId, mimeType }: { documentId?: string | null; mimeType?: string | null }) {
  if (!documentId) return null;
  const url = mediaUrl(documentId);
  if (mimeType?.startsWith("image/")) {
    return (
      <a href={url} target="_blank" rel="noreferrer">
        <img className={styles.docThumb} src={url} alt="文件預覽" />
      </a>
    );
  }
  return (
    <a className={styles.docLink} href={url} target="_blank" rel="noreferrer">
      <FileText size={13} /> 開啟文件{mimeType ? `（${mimeType}）` : ""}
    </a>
  );
}

function ChildSection({ kind, vehicleId, title, onAddChild, onOpenChild }: { kind: "insurance" | "licence"; vehicleId: string; title: string; onAddChild: (kind: "insurance" | "licence", vehicleId: string) => void; onOpenChild: (kind: "insurance" | "licence", id: string) => void }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; items: (FleetInsurance | FleetLicence)[]; error: string } | null>(null);
  const requestKey = `${kind}:${vehicleId}:${attempt}`;
  const settled = result && result.key === requestKey ? result : null;
  const loading = !settled;
  const items = settled?.items ?? [];
  const error = settled?.error ?? "";

  useEffect(() => {
    let active = true;
    const key = `${kind}:${vehicleId}:${attempt}`;
    fleetApi<ListResponse>(`/api/fleet/${kind}?vehicleId=${encodeURIComponent(vehicleId)}&all=1`)
      .then((data) => {
        if (!active) return;
        setResult({ key, items: (Array.isArray(data.items) ? data.items : []) as (FleetInsurance | FleetLicence)[], error: "" });
      })
      .catch((err: Error) => {
        if (!active) return;
        setResult({ key, items: [], error: err.message || "載入失敗。" });
      });
    return () => {
      active = false;
    };
  }, [kind, vehicleId, attempt]);

  return (
    <section className={styles.detailSection}>
      <div className={styles.detailSectionHead}>
        <h4>{title}</h4>
        <small>{loading ? "讀取中…" : `${items.length} 筆`}</small>
      </div>
      {loading ? (
        <p className={styles.childEmpty}>正在載入…</p>
      ) : error ? (
        <p className={styles.inlineError}>
          {error}
          <button type="button" className={styles.linkButton} onClick={() => setAttempt((value) => value + 1)}>重試</button>
        </p>
      ) : items.length === 0 ? (
        <p className={styles.childEmpty}>此車輛沒有未刪除的{title}。</p>
      ) : (
        <div className={styles.childList}>
          {items.map((item) => {
            const policy = item as FleetInsurance;
            const licence = item as FleetLicence;
            const date = kind === "insurance" ? policy.endDate : licence.expiryDate;
            return (
              <div className={styles.childRow} key={item.id}>
                <div className={styles.childTop}>
                  <span className={styles.childTitle}>{kind === "insurance" ? `${policy.provider || "未填公司"} · ${policy.policyNumber || "無保單號碼"}` : `${licenceTypeLabel(licence.licenceType)} · ${licence.licenceNumber || "無牌照編號"}`}</span>
                  <span className={`console-pill tone-${STATUS_TONE[expiryStatus(date)]}`}>{STATUS_TEXT[expiryStatus(date)]}</span>
                </div>
                <div className={styles.childMeta}>
                  <span>到期 {fmtDate(date)}</span>
                  <span>{kind === "insurance" ? money(policy.premium) : money(licence.fee)}</span>
                  {kind === "insurance" ? <span>{policy.coverageType === "COMPREHENSIVE" ? "全保" : policy.coverageType === "THIRD_PARTY" ? "三保" : policy.coverageType || "—"}</span> : <span>{licence.issuingAuthority || "無簽發機關"}</span>}
                </div>
                <div className={styles.childActions}>
                  <DocCell documentId={item.documentId} mimeType={item.documentMimeType} documentPath={item.documentPath} />
                  <button type="button" className={styles.linkButton} onClick={() => onOpenChild(kind, item.id)}>查看紀錄</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <button type="button" className={styles.addChild} onClick={() => onAddChild(kind, vehicleId)}>
        ＋ 新增{title}
      </button>
    </section>
  );
}

function DetailDrawer({
  kind,
  row,
  trash,
  tenantLabel,
  busy,
  onClose,
  onEdit,
  onDelete,
  onRestore,
  onVehicle,
  onChildren,
  onAddChild,
}: {
  kind: FleetKind;
  row: FleetRow;
  trash: boolean;
  tenantLabel: string;
  busy: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRestore: () => void;
  onVehicle: () => void;
  onChildren: (vehicleId: string, target: "insurance" | "licence") => void;
  onAddChild: (target: "insurance" | "licence", vehicleId: string) => void;
}) {
  const router = useRouter();
  const childVehicleId = vehicleIdOf(kind, row);
  const openChild = (childKind: "insurance" | "licence", id: string) => {
    router.push(fleetLink(`${fleetBase}/${childKind}?record=${encodeURIComponent(id)}`));
  };
  const plate = plateOf(kind, row);

  return (
    <div className="resource-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside className={`resource-drawer ${styles.detailDrawer}`} role="dialog" aria-modal="true" aria-labelledby="fleet-detail-title">
        <header>
          <div>
            <span className="console-eyebrow">{configs[kind].title}詳情</span>
            <h3 id="fleet-detail-title">{plate.plate} · {[plate.make, plate.model].filter(Boolean).join(" ") || "—"}</h3>
            <small>{row.id}</small>
          </div>
          <button type="button" onClick={onClose} aria-label="關閉">
            <X size={18} />
          </button>
        </header>
        <div className="resource-detail-body">
          {kind === "vehicles" ? (
            <VehicleDetail vehicle={row as FleetVehicle} tenantLabel={tenantLabel} onChildren={onChildren} />
          ) : kind === "insurance" ? (
            <InsuranceDetail policy={row as FleetInsurance} tenantLabel={tenantLabel} onVehicle={onVehicle} />
          ) : (
            <LicenceDetail licence={row as FleetLicence} tenantLabel={tenantLabel} onVehicle={onVehicle} />
          )}
          {childVehicleId ? <ChildSection kind="insurance" vehicleId={childVehicleId} title="保險紀錄" onAddChild={onAddChild} onOpenChild={openChild} /> : null}
          {childVehicleId ? <ChildSection kind="licence" vehicleId={childVehicleId} title="牌簿紀錄" onAddChild={onAddChild} onOpenChild={openChild} /> : null}
          <p className={styles.detailFooterMeta}>
            建立 {fmtDateTime(row.createdAt)}・更新 {fmtDateTime(row.updatedAt)}
            {row.deletedAt ? `・已於 ${fmtDateTime(row.deletedAt)} 移至垃圾桶` : ""}
          </p>
        </div>
        <footer>
          {trash ? (
            <button className="console-button" type="button" onClick={onRestore} disabled={busy}>
              <RotateCcw size={14} /> 還原
            </button>
          ) : (
            <button className="console-button" type="button" onClick={onDelete} disabled={busy}>
              <Trash2 size={14} /> 移至垃圾桶
            </button>
          )}
          <button className="console-button" type="button" onClick={onEdit} disabled={trash}>
            <Pencil size={14} /> 編輯
          </button>
          <button className="console-button console-button-primary" type="button" onClick={onClose}>關閉</button>
        </footer>
      </aside>
    </div>
  );
}

function VehicleDetail({ vehicle, tenantLabel, onChildren }: { vehicle: FleetVehicle; tenantLabel: string; onChildren: (vehicleId: string, target: "insurance" | "licence") => void }) {
  const bound = Boolean(vehicle.gpsDeviceId || vehicle.gpsPlateNumber);
  return (
    <>
      <section className={styles.detailSection}>
        <Gallery photoIds={vehicle.photoIds} mainImageId={vehicle.mainImageId} />
        <div className={styles.detailGrid}>
          <Field label="車牌號碼" value={vehicle.licensePlate} />
          <Field label="所屬機構" value={tenantLabel} />
          <Field label="品牌／型號" value={[vehicle.make, vehicle.model].filter(Boolean).join(" ")} />
          <Field label="狀態" value={<span className={`console-pill tone-${STATUS_TONES[vehicle.status || ""] || "neutral"}`}>{STATUS_LABELS[vehicle.status || ""] || vehicle.status || "—"}</span>} />
          <Field label="出廠年份" value={textOrDash(vehicle.year)} />
          <Field label="顏色" value={textOrDash(vehicle.colour)} />
          <Field label="車輛類別" value={textOrDash(vehicle.vehicleClass)} />
          <Field label="車身類型" value={textOrDash(vehicle.bodyType)} />
          <Field label="司機" value={vehicle.driver || "未指派"} />
          <Field label="載重" value={numberOrDash(vehicle.capacityKg, " kg")} />
        </div>
      </section>

      <section className={styles.detailSection}>
        <div className={styles.detailSectionHead}>
          <h4>到期日</h4>
          <small>車輛摘要取各類最晚到期日</small>
        </div>
        <div className={styles.detailGrid}>
          <Field label="保險到期" value={<button type="button" className={styles.expiryLink} data-tone={expiryStatus(vehicle.insuranceEndDate)} onClick={() => onChildren(vehicle.id, "insurance")}>{fmtDate(vehicle.insuranceEndDate)} <small>{expiryLabel(vehicle.insuranceEndDate)}</small></button>} />
          <Field label="牌簿到期" value={<button type="button" className={styles.expiryLink} data-tone={expiryStatus(vehicle.licenseEndDate)} onClick={() => onChildren(vehicle.id, "licence")}>{fmtDate(vehicle.licenseEndDate)} <small>{expiryLabel(vehicle.licenseEndDate)}</small></button>} />
        </div>
      </section>

      <section className={styles.detailSection}>
        <div className={styles.detailSectionHead}>
          <h4>GPS</h4>
          <small>{bound ? (vehicle.gpsOnline === null || vehicle.gpsOnline === undefined ? "狀態未知" : vehicle.gpsOnline ? "在線" : "離線") : "未綁定"}</small>
        </div>
        <div className={styles.detailGrid}>
          <Field label="GPS 設備 ID" value={textOrDash(vehicle.gpsDeviceId)} />
          <Field label="平台車牌" value={textOrDash(vehicle.gpsPlateNumber)} />
          <Field label="即時狀態" value={<GpsCell online={vehicle.gpsOnline} bound={bound} />} />
        </div>
      </section>

      <section className={styles.detailSection}>
        <div className={styles.detailSectionHead}><h4>規格</h4></div>
        <div className={styles.detailGrid}>
          <Field label="底盤號碼" value={textOrDash(vehicle.chassisNumber)} />
          <Field label="引擎號碼" value={textOrDash(vehicle.engineNumber)} />
          <Field label="類型批准編號" value={textOrDash(vehicle.typeApprovalNumber)} />
          <Field label="來源國家" value={textOrDash(vehicle.originCountry)} />
          <Field label="汽缸容量" value={numberOrDash(vehicle.cylinderCapacity)} />
          <Field label="額定功率（kW）" value={numberOrDash(vehicle.ratedPower)} />
          <Field label="座位" value={numberOrDash(vehicle.seatingCapacity)} />
          <Field label="企位" value={numberOrDash(vehicle.standingCapacity)} />
          <Field label="總重量（kg）" value={numberOrDash(vehicle.grossWeight)} />
          <Field label="長 × 寬 × 高（mm）" value={`${textOrDash(vehicle.dimensionsLength)} × ${textOrDash(vehicle.dimensionsWidth)} × ${textOrDash(vehicle.dimensionsHeight)}`} />
          <Field label="許可總組合重量" value={numberOrDash(vehicle.permittedGrossCombinedWeight)} />
          <Field label="許可行李重量" value={numberOrDash(vehicle.permittedLuggageWeight)} />
          <Field label="許可軸重" value={textOrDash(vehicle.permittedAxleWeights)} full />
          <Field label="前車主數" value={numberOrDash(vehicle.previousOwners)} />
          <Field label="首次登記日期" value={fmtDate(vehicle.registrationDate)} />
          <Field label="登記為車主日期" value={fmtDate(vehicle.dateRegisteredAsOwner)} />
        </div>
      </section>

      <section className={styles.detailSection}>
        <div className={styles.detailSectionHead}><h4>財務</h4></div>
        <div className={styles.detailGrid}>
          <Field label="已繳稅款" value={money(vehicle.taxPaid)} />
          <Field label="首次登記應課稅價值" value={money(vehicle.firstRegistrationTaxableValue)} />
          <Field label="免稅配件價值" value={money(vehicle.taxExemptAccessoriesValue)} />
          <Field label="免稅保養價值" value={money(vehicle.taxExemptWarrantyValue)} />
          <Field label="牌照條件" value={textOrDash(vehicle.licenceConditions)} full />
          <Field label="備註" value={textOrDash(vehicle.remarks)} full />
        </div>
      </section>
    </>
  );
}

function InsuranceDetail({ policy, tenantLabel, onVehicle }: { policy: FleetInsurance; tenantLabel: string; onVehicle: () => void }) {
  return (
    <section className={styles.detailSection}>
      <div className={styles.detailSectionHead}>
        <h4>保單資料</h4>
        <span className={`console-pill tone-${STATUS_TONE[expiryStatus(policy.endDate)]}`}>{STATUS_TEXT[expiryStatus(policy.endDate)]}</span>
      </div>
      <div className={styles.detailGrid}>
        <Field label="車輛" value={<button type="button" className={styles.linkButton} onClick={onVehicle}>{policy.licensePlate || "查看車輛"}{policy.make || policy.model ? ` · ${[policy.make, policy.model].filter(Boolean).join(" ")}` : ""}</button>} />
        <Field label="所屬機構" value={tenantLabel} />
        <Field label="保險公司" value={textOrDash(policy.provider)} />
        <Field label="保險公司 ID" value={textOrDash(policy.insurerId)} />
        <Field label="保單號碼" value={textOrDash(policy.policyNumber)} />
        <Field label="保障類型" value={policy.coverageType === "COMPREHENSIVE" ? "全保" : policy.coverageType === "THIRD_PARTY" ? "三保" : textOrDash(policy.coverageType)} />
        <Field label="開始日" value={fmtDate(policy.startDate)} />
        <Field label="到期日" value={`${fmtDate(policy.endDate)}（${expiryLabel(policy.endDate)}）`} />
        <Field label="年度保費" value={money(policy.premium)} />
        <Field label="無索償折扣（NCD）" value={policy.ncdPercentage === null || policy.ncdPercentage === undefined ? "—" : `${policy.ncdPercentage}%`} />
        <Field label="自負額" value={money(policy.excess)} />
        <Field label="指定司機" value={Array.isArray(policy.namedDrivers) && policy.namedDrivers.length ? <span className={styles.chips}>{policy.namedDrivers.map((name) => <span className={styles.chip} key={name}>{name}</span>)}</span> : "—"} full />
        <Field label="保單備註" value={textOrDash(policy.notes)} full />
        <Field label="文件" value={<DocumentPreview documentId={policy.documentId} mimeType={policy.documentMimeType} />} full />
        {policy.documentPath ? <Field label="文件路徑" value={policy.documentPath} full /> : null}
      </div>
    </section>
  );
}

function LicenceDetail({ licence, tenantLabel, onVehicle }: { licence: FleetLicence; tenantLabel: string; onVehicle: () => void }) {
  return (
    <section className={styles.detailSection}>
      <div className={styles.detailSectionHead}>
        <h4>牌簿資料</h4>
        <span className={`console-pill tone-${STATUS_TONE[expiryStatus(licence.expiryDate)]}`}>{STATUS_TEXT[expiryStatus(licence.expiryDate)]}</span>
      </div>
      <div className={styles.detailGrid}>
        <Field label="車輛" value={<button type="button" className={styles.linkButton} onClick={onVehicle}>{licence.licensePlate || "查看車輛"}{licence.make || licence.model ? ` · ${[licence.make, licence.model].filter(Boolean).join(" ")}` : ""}</button>} />
        <Field label="所屬機構" value={tenantLabel} />
        <Field label="類型" value={licenceTypeLabel(licence.licenceType)} />
        <Field label="牌照編號" value={textOrDash(licence.licenceNumber)} />
        <Field label="簽發機關" value={textOrDash(licence.issuingAuthority)} />
        <Field label="簽發日" value={fmtDate(licence.issueDate)} />
        <Field label="到期日" value={`${fmtDate(licence.expiryDate)}（${expiryLabel(licence.expiryDate)}）`} />
        <Field label="牌照費用" value={money(licence.fee)} />
        <Field label="備註" value={textOrDash(licence.notes)} full />
        <Field label="文件" value={<DocumentPreview documentId={licence.documentId} mimeType={licence.documentMimeType} />} full />
        {licence.documentPath ? <Field label="文件路徑" value={licence.documentPath} full /> : null}
      </div>
    </section>
  );
}
