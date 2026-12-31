"use client";

import { ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar as CalendarIcon,
  ChevronRight,
  Ellipsis,
  FileSpreadsheet,
  PenLine,
  Printer,
  Search,
  Truck,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { PlannerButton } from "@/components/shared/planner-button";
import { DispatchCalendar } from "@/components/shared/dispatch-calendar";
import { AdminConsoleShell, useShellNotifications } from "@/components/layout/admin-console-shell";
import { ConsoleToast } from "@/components/layout/console-toast";
import { invalidateCache } from "@/lib/console/client-cache";
import { DELIVERY_TEMPLATES_KEY, type DeliveryTemplate } from "@/lib/console/deliveries";
import { loadFleet, type FleetVehicle } from "@/lib/console/vehicles";
import {
  DISPATCH_STATUSES,
  fetchDispatchRows,
  forgetLocalRows,
  isCompletedStatus,
  mergeDispatchRows,
  pushDispatchRows,
  readLocalRows,
  vehicleDispatchFields,
  type DispatchRecord,
} from "@/lib/console/dispatch-sync";
import { isLocalDispatch, localDispatchHost } from "@/lib/local-dispatch";
import { hkDate } from "@/lib/driver-flow";
import { cn } from "@/lib/utils";
import { AssignDispatchDialog, jobFromRow, jobFromTemplate } from "./AssignDispatchDialog";
import { DriverDispatchDrawer, type DriverSummary } from "./DriverDispatchDrawer";
import { ExcelImportDialog } from "./ExcelImportDialog";
import { TemplateEditorDialog, type NewRecipientInput } from "./TemplateEditorDialog";
import { useCatalogSync, useDispatchResources, useTemplateCatalog } from "./lib/use-dispatch-catalogs";
import { isRowLocked, type AssignJobInput, type ExtendedDispatchRecord } from "./lib/dispatch-types";
import { pickupDiscrepancies } from "./lib/dispatch-validation";
import { avatarToneFor, extractRegion, formatKg, loadBarColor, summarizeCargo } from "./lib/dispatch-helpers";
import styles from "./dispatch.module.css";

const statuses = DISPATCH_STATUSES;
const todayValue = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

type Message = { text: string; tone: "success" | "error" };

function statusBadgeClass(status?: string) {
  if (isCompletedStatus(status)) return styles.statusDonePill;
  if (status === "已取消") return styles.statusCancelPill;
  if (status === "已取貨") return styles.statusPickedPill;
  if (status === "運送中" || status === "已送達") return styles.statusTransitPill;
  if (status === "已分配") return styles.statusAssignedPill;
  return styles.statusPendingPill;
}

function shortDate(dateStr?: string) {
  if (!dateStr) return "";
  const parts = dateStr.split("-");
  return parts.length === 3 ? `${parts[1]}-${parts[2]}` : dateStr;
}

export default function DispatchPage() {
  const router = useRouter();
  const [drivers, setDrivers] = useState<string[]>([]);
  const [orderUsers, setOrderUsers] = useState<{ account: string; name: string; company: string; active: number; role: string }[]>([]);
  const today = useMemo(() => todayValue(), []);
  const { templates, ready, error: templateError, saveTemplates, refreshTemplates } = useTemplateCatalog();
  const { warehouses, inventory, customers, saveInventory, saveCustomers, ready: resourcesReady, error: resourceError, refresh: refreshResources } = useDispatchResources();
  const [dailyDispatches, setDailyDispatches] = useState<DispatchRecord[]>([]);
  const [sandbox, setSandbox] = useState<DispatchRecord[] | null>(null);
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);

  useEffect(() => {
    if (process.env.NODE_ENV !== "development" || !localDispatchHost(window.location.host)) return;
    const refresh = async () => {
      if (document.hidden || revision.current % 2) return;
      const version = revision.current;
      try {
        const response = await fetch("/api/local-dispatch", { cache: "no-store" });
        const data = response.ok ? await response.json() : null;
        if (version === revision.current && (data || response.status === 403 || response.status === 404)) setSandbox(data?.jobs ?? null);
      } catch { /* Keep the last snapshot until the next refresh. */ }
    };
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    window.addEventListener("onefleet:route-saved", refresh);
    return () => {
      revision.current += 2;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("onefleet:route-saved", refresh);
    };
  }, []);

  async function executeChangeTests(remove: boolean) {
    if (!sandbox || revision.current % 2) return;
    revision.current++;
    setBusy(true);
    try {
      const response = await fetch("/api/local-dispatch", {
        method: remove ? "DELETE" : "POST",
        headers: remove ? { "If-Match": String(sandbox.length) } : {},
      });
      const data = await response.json();
      if (!response.ok) return setMessage({ text: data.error || "操作失敗。", tone: "error" });
      setSandbox(data.jobs);
      if (!remove) {
        selectDate(hkDate(new Date()));
        setFilter("全部");
        setRegionFilter("全部");
        setQuery("");
        setSelectedTemplateIds([]);
      }
      setMessage({ text: `已${remove ? "刪除" : "新增"} ${data.count} 張測試配送單。`, tone: "success" });
    } catch {
      setMessage({ text: "無法確認操作結果，請重新整理。", tone: "error" });
    } finally {
      revision.current++;
      setBusy(false);
    }
  }

  function changeTests(remove: boolean) {
    if (!sandbox || revision.current % 2) return;
    if (remove && !sandbox.length) return setMessage({ text: "目前沒有測試配送單。", tone: "error" });
    askConfirm({
      title: remove ? "刪除測試配送單" : "新增測試配送單",
      description: remove
        ? `確定刪除全部 ${sandbox.length} 張測試配送單及相關指派紀錄？此操作無法復原。`
        : "確定新增 10 張測試配送單並自動指派司機？",
      confirmLabel: remove ? "確認刪除" : "確認新增",
      destructive: remove,
      onConfirm: () => executeChangeTests(remove),
    });
  }

  const allDispatches = sandbox?.length ? [...sandbox, ...dailyDispatches] : dailyDispatches;
  const [vehicles, setVehicles] = useState<FleetVehicle[]>([]);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([]);
  const [editingTemplate, setEditingTemplate] = useState<DeliveryTemplate | null>(null);
  const [creatingTemplate, setCreatingTemplate] = useState(false);
  const [choosingOrderMode, setChoosingOrderMode] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const [assignJobs, setAssignJobs] = useState<AssignJobInput[] | null>(null);
  const [filter, setFilter] = useState<(typeof statuses)[number]>("全部");
  const [regionFilter, setRegionFilter] = useState<string>("全部");
  const [listTab, setListTab] = useState<"templates" | "completed">("templates");
  const [completedQuery, setCompletedQuery] = useState("");
  const [driverFilterMode, setDriverFilterMode] = useState<"all" | "assigned">("all");
  const [activeDriverKey, setActiveDriverKey] = useState<string | null>(null);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = detailId ? allDispatches.find((row) => row.id === detailId) : undefined;
  const detailWarehouse = detail && warehouses.find((item) => item.id === detail.warehouseId);
  const [query, setQuery] = useState("");
  const [selectedDate, setSelectedDate] = useState(today);
  const [year, monthNumber, selectedDay] = selectedDate.split("-").map(Number);
  const [message, setMessage] = useState<Message | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel?: string;
    destructive?: boolean;
    onConfirm: () => void | Promise<void>;
  } | null>(null);
  const askConfirm = (config: NonNullable<typeof confirmState>) => setConfirmState(config);
  const [loadingDrivers, setLoadingDrivers] = useState(true);
  const [driversError, setDriversError] = useState("");
  const shellNotifications = useShellNotifications();
  const pushNotification = shellNotifications?.pushNotification;
  const removeNotification = shellNotifications?.removeNotification;

  useEffect(() => {
    if (!pushNotification || !removeNotification) return;
    if (driversError) {
      pushNotification({
        id: "dispatch-drivers-error",
        title: `${driversError} 指派前請重新整理。`,
        tone: "error",
      });
    } else {
      removeNotification("dispatch-drivers-error");
    }
  }, [driversError, pushNotification, removeNotification]);

  useEffect(() => {
    let active = true;
    fetch("/api/users", { cache: "no-store" })
      .then((response) => response.json())
      .then(({ users }) => {
        if (!active) return;
        setDrivers(
          users
            ? users
                .filter((user: { active: number; role: string }) => user.active && user.role === "Driver")
                .map((user: { account: string }) => user.account)
            : [],
        );
        setOrderUsers(users ?? []);
        setDriversError("");
      })
      .catch(() => {
        if (active) setDriversError("無法載入司機帳號。");
      })
      .finally(() => {
        if (active) setLoadingDrivers(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    void loadFleet()
      .then(setVehicles)
      .catch(() => setMessage({ text: "車輛載入失敗，請重新整理。", tone: "error" }));
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = () =>
      fetchDispatchRows()
        .then(({ jobs }) => {
          if (active) setDailyDispatches(mergeDispatchRows(jobs as DispatchRecord[], readLocalRows()));
        })
        .catch(() => {
          if (active) setDailyDispatches(mergeDispatchRows([], readLocalRows()));
        });
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 15000);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  useCatalogSync(async (key) => {
    if (!key) await Promise.all([refreshTemplates(), refreshResources()]);
    else if (key === DELIVERY_TEMPLATES_KEY) await refreshTemplates();
    else await refreshResources();
  });

  const saving = useRef(false);
  async function reloadDailyRows() {
    const { jobs } = await fetchDispatchRows();
    setDailyDispatches(mergeDispatchRows(jobs as DispatchRecord[], readLocalRows()));
  }

  async function commitRows(changed: DispatchRecord[], note: string): Promise<boolean> {
    if (saving.current) return false;
    saving.current = true;
    let saved = false;
    try {
      await pushDispatchRows(changed);
      saved = true;
      setMessage({ text: note, tone: "success" });
      await Promise.all([reloadDailyRows(), refreshResources()]);
      return true;
    } catch (error) {
      setMessage({
        text: saved ? `${note}，但重新載入失敗，請勿重複派單。` : `同步失敗：${error instanceof Error ? error.message : "請檢查網絡。"}`,
        tone: "error",
      });
      return false;
    } finally {
      saving.current = false;
    }
  }

  const userByAccount = useMemo(() => {
    const map = new Map<string, { account: string; name: string; company: string; active: number; role: string }>();
    for (const user of orderUsers) {
      if (user.account) map.set(user.account, user);
    }
    return map;
  }, [orderUsers]);

  const driverNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const user of orderUsers) {
      if (user.account && user.name) map.set(user.account, user.name);
    }
    return map;
  }, [orderUsers]);

  const driverLabel = (account?: string) => (account ? driverNameMap.get(account) || account : "未指派");

  const dateDispatchesByTemplate = useMemo(() => {
    const map = new Map<string, DispatchRecord[]>();
    for (const row of allDispatches) {
      if (row.dispatchDate !== selectedDate || row.status === "已取消") continue;
      const list = map.get(row.templateId) ?? [];
      list.push(row);
      map.set(row.templateId, list);
    }
    return map;
  }, [allDispatches, selectedDate]);

  const activeDateDispatches = useMemo(
    () => allDispatches.filter((row) => row.dispatchDate === selectedDate && row.status !== "已取消"),
    [allDispatches, selectedDate],
  );

  // Header KPI statistics derived strictly from live data for the selected date
  const headerStats = useMemo(() => {
    const pending = activeDateDispatches.filter((row) => !row.driver || row.status === "待處理").length;
    const transit = activeDateDispatches.filter((row) => ["已分配", "已取貨", "運送中", "已送達"].includes(row.status)).length;
    const completed = activeDateDispatches.filter((row) => isCompletedStatus(row.status)).length;
    const undispatchedTemplates = templates.filter((tpl) => !dateDispatchesByTemplate.has(tpl.id)).length;
    return {
      pendingCount: pending + undispatchedTemplates,
      undispatchedTemplates,
      dailyPending: pending,
      transitCount: transit,
      completedCount: completed,
      totalCount: activeDateDispatches.length,
    };
  }, [activeDateDispatches, templates, dateDispatchesByTemplate]);

  // Dynamic region options extracted from all visible templates & completed orders
  const availableRegions = useMemo(() => {
    const set = new Set<string>();
    for (const row of templates) {
      const r = extractRegion(row.address);
      if (r) set.add(r);
    }
    for (const row of sandbox ?? []) {
      const r = extractRegion(row.address);
      if (r) set.add(r);
    }
    for (const row of allDispatches) {
      const r = extractRegion(row.address);
      if (r) set.add(r);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "zh-HK"));
  }, [templates, sandbox, allDispatches]);

  const filteredTemplates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((row) => {
      const haystack = `${row.deliveryId ?? ""} ${row.id} ${row.sender} ${row.recipient} ${row.address} ${row.items.map((item) => item.name).join(" ")}`.toLowerCase();
      if (q && !haystack.includes(q)) return false;
      if (regionFilter !== "全部" && extractRegion(row.address) !== regionFilter) return false;
      if (filter !== "全部") {
        const latest = dateDispatchesByTemplate.get(row.id)?.[0];
        if (filter === "待處理") {
          if (latest && latest.status !== "待處理") return false;
        } else if (!latest || latest.status !== filter) {
          return false;
        }
      }
      return true;
    });
  }, [templates, query, regionFilter, filter, dateDispatchesByTemplate]);

  const testTemplates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (sandbox ?? []).filter((row) => {
      const haystack = `${row.templateId} ${row.id} ${row.sender} ${row.recipient} ${row.address} ${row.items.map((i) => i.name).join(" ")}`.toLowerCase();
      if (q && !haystack.includes(q)) return false;
      if (regionFilter !== "全部" && extractRegion(row.address) !== regionFilter) return false;
      if (filter !== "全部" && row.status !== filter) return false;
      return true;
    });
  }, [sandbox, query, regionFilter, filter]);

  const completedDispatches = useMemo(
    () =>
      allDispatches
        .filter((row) => isCompletedStatus(row.status))
        .sort((a, b) => (b.dispatchDate || "").localeCompare(a.dispatchDate || "") || (b.updatedAt || b.time || "").localeCompare(a.updatedAt || a.time || "")),
    [allDispatches],
  );

  const filteredCompletedDispatches = useMemo(() => {
    const q = completedQuery.trim().toLowerCase();
    return completedDispatches.filter((row) => {
      if (q) {
        const haystack = `${row.id} ${row.templateId} ${row.sender} ${row.recipient} ${row.address} ${row.driver} ${driverNameMap.get(row.driver) ?? ""} ${row.dispatchDate} ${row.items.map((item) => item.name).join(" ")}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      if (regionFilter !== "全部" && extractRegion(row.address) !== regionFilter) return false;
      if (filter !== "全部" && row.status !== filter) return false;
      return true;
    });
  }, [completedDispatches, completedQuery, regionFilter, filter, driverNameMap]);

  // Build driver summaries for the right column & slide-over drawer
  const driverSummaries = useMemo<DriverSummary[]>(() => {
    const rowsByDriver = new Map<string, DispatchRecord[]>();
    for (const row of activeDateDispatches) {
      const key = row.driver || "__unassigned__";
      const list = rowsByDriver.get(key) ?? [];
      list.push(row);
      rowsByDriver.set(key, list);
    }

    const driverKeys = new Set<string>(drivers);
    for (const key of rowsByDriver.keys()) driverKeys.add(key);

    const list: DriverSummary[] = Array.from(driverKeys).map((driverKey) => {
      const isUnassigned = driverKey === "__unassigned__";
      const rows = [...(rowsByDriver.get(driverKey) ?? [])].sort(
        (a, b) => (a.stopSequence ?? Infinity) - (b.stopSequence ?? Infinity) || (a.time || "").localeCompare(b.time || ""),
      );
      const user = !isUnassigned ? userByAccount.get(driverKey) : undefined;
      const label = isUnassigned ? "未指派" : driverLabel(driverKey);

      let vehicle: FleetVehicle | undefined;
      for (const row of rows) {
        if (row.vehicleId) {
          vehicle = vehicles.find((v) => v.id === row.vehicleId);
          if (vehicle) break;
        }
      }
      if (!vehicle && !isUnassigned) {
        vehicle = vehicles.find((v) => v.driver === driverKey || v.driver === label);
      }

      const rowPlate = rows.find((r) => r.plate)?.plate;
      const plate = vehicle?.plate || rowPlate || (isUnassigned ? "—" : "未指定車輛");
      const capacityKg = typeof vehicle?.capacityKg === "number" && vehicle.capacityKg > 0 ? vehicle.capacityKg : null;

      let totalQty = 0;
      let totalWeightKg = 0;
      let hasWeight = false;
      const zoneSet = new Set<string>();
      for (const row of rows) {
        const cargo = summarizeCargo(row.items);
        totalQty += cargo.totalQty;
        if (cargo.hasWeight) {
          hasWeight = true;
          totalWeightKg += cargo.totalWeightKg;
        }
        const region = extractRegion(row.address);
        if (region) zoneSet.add(region);
      }

      const zoneLabel = isUnassigned
        ? "待指派訂單"
        : zoneSet.size > 0
          ? Array.from(zoneSet).slice(0, 3).join(" / ")
          : rows.length > 0
            ? "未標示地區"
            : "機動待命";

      const loadPct = capacityKg !== null ? Math.round((totalWeightKg / capacityKg) * 100) : null;

      return {
        driver: driverKey,
        label,
        account: isUnassigned ? "" : driverKey,
        company: user?.company || "",
        plate,
        vehicle,
        zoneLabel,
        rows,
        totalOrders: rows.length,
        totalQty,
        totalWeightKg,
        hasWeight,
        capacityKg,
        loadPct,
        isUnassigned,
      };
    });

    return list.sort((a, b) => {
      if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1;
      if (b.totalOrders !== a.totalOrders) return b.totalOrders - a.totalOrders;
      return a.label.localeCompare(b.label, "zh-HK");
    });
  }, [activeDateDispatches, drivers, vehicles, userByAccount, driverNameMap]);

  const visibleDriverSummaries = useMemo(
    () => (driverFilterMode === "assigned" ? driverSummaries.filter((d) => d.totalOrders > 0) : driverSummaries),
    [driverSummaries, driverFilterMode],
  );

  const activeDriverSummary = useMemo(
    () => (activeDriverKey ? driverSummaries.find((d) => d.driver === activeDriverKey) ?? null : null),
    [driverSummaries, activeDriverKey],
  );

  const assignedStopsCount = activeDateDispatches.filter((r) => Boolean(r.driver)).length;

  // Calendar dot markers (month view)
  const monthPrefix = selectedDate.slice(0, 7);
  const monthDispatches = allDispatches.filter((row) => row.dispatchDate.startsWith(monthPrefix) && row.status !== "已取消");
  const byDate = new Map<string, { assigned: number; pending: number; completed: number }>();
  for (const row of monthDispatches) {
    const group = isCompletedStatus(row.status) ? "completed" : row.driver ? "assigned" : "pending";
    const counts = byDate.get(row.dispatchDate) ?? { assigned: 0, pending: 0, completed: 0 };
    counts[group]++;
    byDate.set(row.dispatchDate, counts);
  }

  function getCalendarDay(date: string) {
    const counts = byDate.get(date);
    const descriptionParts: string[] = [];
    const dots: { id: string; color: string }[] = [];
    if (counts?.assigned) {
      descriptionParts.push(`已排單 ${counts.assigned} 張`);
      dots.push({ id: "assigned", color: selectedDate === date ? "#60A5FA" : "#2563EB" });
    }
    if (counts?.pending) {
      descriptionParts.push(`待派單 ${counts.pending} 張`);
      dots.push({ id: "pending", color: selectedDate === date ? "#FBBF24" : "#F59E0B" });
    }
    if (counts?.completed) {
      descriptionParts.push(`已完成 ${counts.completed} 張`);
      dots.push({ id: "completed", color: selectedDate === date ? "#34D399" : "#10B981" });
    }
    return { dots, description: descriptionParts.join("，") || "暫無派單" };
  }

  async function saveTemplateRow(row: DeliveryTemplate, newRecipient?: NewRecipientInput) {
    let rowToSave = row;
    let savedCustomer = false;
    let updatedCustomer = false;
    if (newRecipient) {
      const name = newRecipient.name.trim();
      const address = newRecipient.address.trim();
      const phone = newRecipient.phone?.trim() ?? "";
      const norm = (value?: string) => (value ?? "").trim().toLowerCase();
      const matched = customers.find((item) => norm(item.name) === norm(name) && norm(item.address) === norm(address));
      if (matched) {
        rowToSave = { ...rowToSave, customerId: matched.id };
        const needsTypeUpgrade = matched.type === "寄件人";
        const needsPhone = Boolean(phone && !matched.phone?.trim());
        if (needsTypeUpgrade || needsPhone) {
          const timestamp = new Date().toISOString();
          const nextCustomers = customers.map((item) =>
            item.id === matched.id
              ? {
                  ...item,
                  ...(needsTypeUpgrade ? { type: "兩者" } : {}),
                  ...(needsPhone ? { phone } : {}),
                  updated: timestamp,
                }
              : item,
          );
          try {
            await saveCustomers(nextCustomers);
            updatedCustomer = true;
          } catch (error) {
            setMessage({ text: `儲存客戶資料失敗：${error instanceof Error ? error.message : "請檢查網絡。"}`, tone: "error" });
            return false;
          }
        }
      } else {
        const existingIds = new Set(customers.map((item) => item.id));
        const suffix = `${String(Date.now()).slice(-6)}${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
        let newId = `CUST-${suffix}`;
        while (existingIds.has(newId)) {
          newId = `CUST-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        }
        const newCustomer = {
          id: newId,
          name,
          type: "收件人",
          phone,
          address,
          updated: new Date().toISOString(),
        };
        try {
          await saveCustomers([newCustomer, ...customers]);
          savedCustomer = true;
          rowToSave = { ...rowToSave, customerId: newId };
        } catch (error) {
          setMessage({ text: `儲存客戶資料失敗：${error instanceof Error ? error.message : "請檢查網絡。"}`, tone: "error" });
          return false;
        }
      }
    }
    const exists = templates.some((item) => item.id === rowToSave.id);
    const next = exists ? templates.map((item) => (item.id === rowToSave.id ? rowToSave : item)) : [rowToSave, ...templates];
    const customerNote = savedCustomer ? "（已儲存至客戶頁面）" : updatedCustomer ? "（已更新客戶資料）" : "";
    let inventoryNote = "";
    try {
      await saveTemplates(next);
      if (!exists && rowToSave.items.length > 0) {
        const deductById = new Map<string, number>();
        for (const item of rowToSave.items) {
          const stockId = item.inventoryId;
          const qty = Number(item.quantity) || 0;
          if (stockId && qty > 0) deductById.set(stockId, (deductById.get(stockId) ?? 0) + qty);
        }
        if (deductById.size > 0) {
          const updatedAt = new Date().toISOString();
          const nextInventory = inventory.map((stock) => {
            const deduct = deductById.get(stock.id);
            if (!deduct) return stock;
            return {
              ...stock,
              quantity: Math.max(0, (Number(stock.quantity) || 0) - deduct),
              updated: updatedAt,
            };
          });
          await saveInventory(nextInventory);
          inventoryNote = "（已扣除庫存）";
        }
      }
      setMessage({
        text: exists ? `已更新配送單：${rowToSave.deliveryId || rowToSave.id}${customerNote}` : `訂單已建立：${rowToSave.id}${customerNote}${inventoryNote}`,
        tone: "success",
      });
      setCreatingTemplate(false);
      setEditingTemplate(null);
      setSelectedTemplateIds([]);
      return true;
    } catch (error) {
      setMessage({ text: `儲存失敗：${error instanceof Error ? error.message : "請檢查網絡。"}`, tone: "error" });
      return false;
    }
  }

  async function importTemplateRows(rows: DeliveryTemplate[]) {
    if (!rows.length) return false;
    try {
      await saveTemplates([...rows, ...templates]);
      setMessage({ text: `已成功從 Excel 匯入 ${rows.length} 筆訂單`, tone: "success" });
      setSelectedTemplateIds([]);
      return true;
    } catch (error) {
      setMessage({ text: `匯入失敗：${error instanceof Error ? error.message : "請檢查網絡。"}`, tone: "error" });
      return false;
    }
  }

  function duplicateFor(templateIds: string[]) {
    return dailyDispatches.filter((row) => templateIds.includes(row.templateId) && row.dispatchDate === selectedDate && row.status !== "已取消");
  }

  function openAssignForTemplates(ids: string[], preselectedDriver?: string) {
    const rows = templates.filter((row) => ids.includes(row.id));
    if (!rows.length) return;
    const buildJobs = () =>
      rows.map((tpl) => {
        const job = jobFromTemplate(tpl);
        if (preselectedDriver) {
          job.driver = preselectedDriver;
          const matchedVehicle = vehicles.find((v) => v.driver === preselectedDriver || v.driver === driverLabel(preselectedDriver));
          if (matchedVehicle) job.vehicleId = matchedVehicle.id;
        }
        return job;
      });
    if (!preselectedDriver && duplicateFor(rows.map((row) => row.id)).length) {
      askConfirm({
        title: "確認加派",
        description: `所選配送單在 ${selectedDate} 已有派單，仍要加派嗎？`,
        confirmLabel: "仍要加派",
        onConfirm: () => setAssignJobs(buildJobs()),
      });
      return;
    }
    setAssignJobs(buildJobs());
  }

  function openAssignForRow(row: DispatchRecord) {
    if (isRowLocked(row)) {
      setMessage({ text: `${row.id} 已取貨，不可再修改派單。`, tone: "error" });
      return;
    }
    setAssignJobs([jobFromRow(row as ExtendedDispatchRecord)]);
  }

  // Inline quick driver select handler reusing existing commitRows / cancelDispatch / AssignDispatchDialog logic
  function handleInlineDriverChange(template: DeliveryTemplate, latestDispatch: DispatchRecord | undefined, nextDriver: string) {
    if (latestDispatch && isRowLocked(latestDispatch)) {
      setMessage({ text: `${latestDispatch.id} 已取貨，不可修改司機。`, tone: "error" });
      return;
    }
    if (!nextDriver) {
      if (latestDispatch && !isLocalDispatch(latestDispatch.id)) {
        cancelDispatch(latestDispatch);
      }
      return;
    }
    if (latestDispatch && !isLocalDispatch(latestDispatch.id)) {
      if (latestDispatch.driver === nextDriver) return;
      const matchedVehicle = vehicles.find((v) => v.driver === nextDriver || v.driver === driverLabel(nextDriver));
      const updated: DispatchRecord = {
        ...latestDispatch,
        driver: nextDriver,
        vehicleId: matchedVehicle?.id ?? latestDispatch.vehicleId,
        status: "已分配",
        updatedAt: new Date().toISOString(),
        ...vehicleDispatchFields(matchedVehicle),
      };
      void commitRows([updated], `已將 ${latestDispatch.id} 改派給 ${driverLabel(nextDriver)}`);
      return;
    }
    openAssignForTemplates([template.id], nextDriver);
  }

  function printDeliveryNote(row: DeliveryTemplate) {
    const matched =
      allDispatches.find((item) => item.templateId === row.id && item.status !== "已取消") ??
      allDispatches.find((item) => item.templateId === row.id);
    if (!matched) {
      setMessage({
        text: `配送單 ${row.deliveryId || row.id} 尚未產生派單紀錄，請先指派後再列印送貨單。`,
        tone: "error",
      });
      return;
    }
    router.push(`/onefleet-system-delivery-admin/dispatch/${encodeURIComponent(matched.id)}/delivery-note`);
  }

  async function submitAssignments(rows: ExtendedDispatchRecord[]) {
    const ok = await commitRows(rows, rows.length > 1 ? `已指派 ${rows.length} 張配送單至 ${selectedDate}` : `已更新 ${rows[0].id}`);
    if (ok) {
      setAssignJobs(null);
      setSelectedTemplateIds([]);
    }
    return ok;
  }

  function deleteTemplate(row: DeliveryTemplate) {
    askConfirm({
      title: `永久刪除配送單「${row.deliveryId || row.id}」？`,
      description: "永久刪除後無法復原。若已有每日派單，其歷史快照會保留。仍要刪除嗎？",
      confirmLabel: "永久刪除",
      destructive: true,
      onConfirm: async () => {
        try {
          await saveTemplates(templates.filter((item) => item.id !== row.id));
          setSelectedTemplateIds((ids) => ids.filter((id) => id !== row.id));
          setOpenMenuId(null);
          setMessage({ text: `已刪除配送單：${row.deliveryId || row.id}`, tone: "success" });
        } catch (error) {
          setMessage({ text: `刪除失敗：${error instanceof Error ? error.message : "請檢查網絡。"}`, tone: "error" });
        }
      },
    });
  }

  function batchDelete() {
    if (!selectedTemplateIds.length) return;
    askConfirm({
      title: `永久刪除已選的 ${selectedTemplateIds.length} 張配送單？`,
      description: "永久刪除後無法復原。已建立的每日派單快照仍會保留。",
      confirmLabel: "永久刪除",
      destructive: true,
      onConfirm: async () => {
        try {
          await saveTemplates(templates.filter((row) => !selectedTemplateIds.includes(row.id)));
          setSelectedTemplateIds([]);
          setOpenMenuId(null);
          setMessage({ text: "已批次刪除配送單", tone: "success" });
        } catch (error) {
          setMessage({ text: `批次刪除失敗：${error instanceof Error ? error.message : "請檢查網絡。"}`, tone: "error" });
        }
      },
    });
  }

  function cancelDispatch(row: DispatchRecord) {
    if (isCompletedStatus(row.status) || row.status === "已取消" || isRowLocked(row)) return;
    askConfirm({
      title: `移除指派 ${row.id}`,
      description: `確定取消 ${row.id} 這筆當日指派？永久單主檔不會受影響。`,
      confirmLabel: "確認移除",
      destructive: true,
      onConfirm: async () => {
        const timestamp = new Date().toISOString();
        await commitRows(
          [{ ...row, status: "已取消", cancelledAt: timestamp, updatedAt: timestamp } as DispatchRecord],
          `已移除 ${row.id} 的指派`,
        );
      },
    });
  }

  function importLocalRow(row: DispatchRecord) {
    askConfirm({
      title: `匯入本機派單 ${row.id}`,
      description: `將本機派單 ${row.id} 匯入伺服器？伺服器上已有的同號派單不會被覆寫。`,
      confirmLabel: "確認匯入",
      onConfirm: async () => {
        try {
          await pushDispatchRows([row], true);
          forgetLocalRows([row.id]);
          await reloadDailyRows();
          setMessage({ text: `已匯入 ${row.id} 並清理本機資料`, tone: "success" });
        } catch (error) {
          setMessage({ text: error instanceof Error ? `匯入失敗：${error.message}` : "匯入失敗，請檢查網絡。", tone: "error" });
        }
      },
    });
  }

  function selectDate(date: string) {
    setSelectedDate(date);
  }

  function changeMonth(delta: number) {
    const lastDay = new Date(year, monthNumber + delta, 0);
    const day = Math.min(selectedDay, lastDay.getDate());
    selectDate(`${lastDay.getFullYear()}-${String(lastDay.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }

  function handlePlannerSaved(date: string) {
    selectDate(date);
    setFilter("全部");
    setMessage({ tone: "success", text: `${date} 配送順序已儲存` });
    invalidateCache("dispatch:");
    void reloadDailyRows().catch(() => setMessage({ tone: "error", text: "已儲存排序，請重新整理派單列表。" }));
    if (sandbox) window.dispatchEvent(new Event("onefleet:route-saved"));
  }

  const catalogError = templateError || resourceError;
  const anyModalOpen = Boolean(detail || choosingOrderMode || importingExcel || creatingTemplate || editingTemplate || confirmState || assignJobs);

  return (
    <AdminConsoleShell title="派單" eyebrow="配送管理" subtitle="訂單主檔管理與每日派發">
      <section className={styles.workspaceRoot} data-testid="dispatch-page">
        {catalogError && (
          <ConsoleToast
            tone="error"
            text={`資料載入失敗：${catalogError}`}
            testId="catalog-error"
            onRetry={() => void Promise.all([refreshTemplates(), refreshResources()])}
          />
        )}
        {message && (
          <ConsoleToast tone={message.tone} text={message.text} onDismiss={() => setMessage(null)} testId="dispatch-message" />
        )}

        {/* 1. Header Bar (Fixed height, rounded white card) */}
        <header className={styles.headerBar}>
          <div className={styles.headerLeft}>
            <span className={styles.brandMark} aria-hidden="true">
              <Truck size={18} />
            </span>
            <div className={styles.brandGroup}>
              <h2 className={styles.brandTitle}>OneFleet Dispatch</h2>
              <span className={styles.brandDivider} aria-hidden="true" />
              <span className={styles.brandSubtitle}>企業派單調度中心</span>
            </div>
            <div className={styles.statPills} aria-label="當日配送狀態統計">
              <span
                className={cn(styles.statPill, styles.statPillPending)}
                title={`${selectedDate} 待處理派單 ${headerStats.dailyPending} 筆，未派單配送單 ${headerStats.undispatchedTemplates} 筆`}
              >
                <span className={styles.statDot} style={{ backgroundColor: "#F59E0B" }} aria-hidden="true" />
                待指派 <strong>{headerStats.pendingCount}</strong>
              </span>
              <span className={cn(styles.statPill, styles.statPillTransit)} title={`${selectedDate} 配送中／已分配`}>
                <span className={styles.statDot} style={{ backgroundColor: "#2563EB" }} aria-hidden="true" />
                配送中 <strong>{headerStats.transitCount}</strong>
              </span>
              <span className={cn(styles.statPill, styles.statPillDone)} title={`${selectedDate} 已完成`}>
                <span className={styles.statDot} style={{ backgroundColor: "#10B981" }} aria-hidden="true" />
                已完成 <strong>{headerStats.completedCount}</strong>
              </span>
              <span className={styles.statPill} title={`${selectedDate} 當日總單數`}>
                {selectedDate === today ? "今日總單數" : "當日總單數"} <strong>{headerStats.totalCount}</strong>
              </span>
            </div>
          </div>

          <div className={styles.headerRight}>
            {sandbox && (
              <>
                <button
                  type="button"
                  className={styles.headerSandboxBtn}
                  disabled={busy}
                  onClick={() => void changeTests(false)}
                >
                  新增測試單
                </button>
                <button
                  type="button"
                  className={styles.headerSandboxBtn}
                  disabled={busy}
                  onClick={() => void changeTests(true)}
                >
                  刪除測試單
                </button>
              </>
            )}
            <PlannerButton
              portal="admin"
              date={today}
              defaultDate={selectedDate}
              triggerLabel="VROOM + OSRM 智慧排單"
              triggerIcon={<Zap size={14} aria-hidden="true" />}
              triggerClassName={styles.plannerBtn}
              onSaved={handlePlannerSaved}
            />
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => setChoosingOrderMode(true)}
              data-testid="new-template"
            >
              ＋ 新增訂單
            </button>
          </div>
        </header>

        {/* 2. Main Content Two-Column Container (flex-1 min-h-0 gap-4) */}
        <div className={styles.mainGrid}>
          {/* Left Column: Orders List Panel */}
          <section className={styles.leftPanel} aria-label="訂單列表面板">
            {/* Top Toolbar */}
            <div className={styles.panelToolbar}>
              <div className={styles.tabGroup} role="tablist" aria-label="配送單檢視切換">
                <button
                  type="button"
                  role="tab"
                  aria-selected={listTab === "templates"}
                  onClick={() => setListTab("templates")}
                  className={cn(styles.tabBtn, listTab === "templates" && styles.tabBtnActive)}
                  data-testid="tab-templates"
                >
                  配送單列表
                  <span className={styles.tabBadge}>{templates.length + (sandbox?.length ?? 0)}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={listTab === "completed"}
                  onClick={() => {
                    setListTab("completed");
                    setSelectedTemplateIds([]);
                  }}
                  className={cn(styles.tabBtn, listTab === "completed" && styles.tabBtnActive)}
                  data-testid="tab-completed"
                >
                  已完成配送單
                  <span className={styles.tabBadge}>{completedDispatches.length}</span>
                </button>
              </div>

              <div className={styles.filterControls}>
                <div className={styles.searchField}>
                  <Search size={14} aria-hidden="true" />
                  <input
                    value={listTab === "templates" ? query : completedQuery}
                    onChange={(event) => {
                      if (listTab === "templates") {
                        setQuery(event.target.value);
                        setSelectedTemplateIds([]);
                      } else {
                        setCompletedQuery(event.target.value);
                      }
                    }}
                    placeholder={listTab === "templates" ? "搜尋單號、客戶、地址..." : "搜尋單號、日期、客戶或司機..."}
                    aria-label={listTab === "templates" ? "搜尋配送單" : "搜尋已完成配送單"}
                  />
                  {(listTab === "templates" ? query : completedQuery) && (
                    <button
                      type="button"
                      className={styles.searchClearBtn}
                      onClick={() => {
                        if (listTab === "templates") {
                          setQuery("");
                          setSelectedTemplateIds([]);
                        } else {
                          setCompletedQuery("");
                        }
                      }}
                      aria-label="清除搜尋"
                    >
                      ×
                    </button>
                  )}
                </div>

                <select
                  className={styles.filterSelect}
                  value={regionFilter}
                  onChange={(event) => setRegionFilter(event.target.value)}
                  aria-label="地區篩選"
                >
                  <option value="全部">全部地區</option>
                  {availableRegions.map((region) => (
                    <option key={region} value={region}>
                      {region}
                    </option>
                  ))}
                </select>

                <select
                  className={styles.filterSelect}
                  value={filter}
                  onChange={(event) => setFilter(event.target.value as (typeof statuses)[number])}
                  aria-label="狀態篩選"
                >
                  {statuses.map((status) => (
                    <option key={status} value={status}>
                      {status === "全部" ? "全部狀態" : status}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {listTab === "templates" ? (
              <>
                {selectedTemplateIds.length > 0 && (
                  <div className={styles.batchBar} role="region" aria-label="批次操作">
                    <div className={styles.batchMeta}>
                      <span className={styles.batchCount}>
                        已選 <strong>{selectedTemplateIds.length}</strong> 筆
                      </span>
                      <button type="button" className={styles.batchClear} onClick={() => setSelectedTemplateIds([])}>
                        取消選取
                      </button>
                    </div>
                    <div className={styles.batchButtons}>
                      <button type="button" className={styles.batchDeleteBtn} onClick={batchDelete}>
                        刪除
                      </button>
                      <button
                        type="button"
                        className={styles.batchAssignBtn}
                        onClick={() => openAssignForTemplates(selectedTemplateIds)}
                        data-testid="batch-assign"
                      >
                        指派司機
                      </button>
                    </div>
                  </div>
                )}

                <div className={styles.tableScrollArea}>
                  <table className={styles.ordersTable}>
                    <thead>
                      <tr>
                        <th className={styles.colCheck}>
                          <input
                            type="checkbox"
                            aria-label="全選篩選結果"
                            disabled={!filteredTemplates.length}
                            ref={(input) => {
                              if (input) {
                                input.indeterminate =
                                  selectedTemplateIds.length > 0 && selectedTemplateIds.length < filteredTemplates.length;
                              }
                            }}
                            checked={filteredTemplates.length > 0 && filteredTemplates.length === selectedTemplateIds.length}
                            onChange={(event) =>
                              setSelectedTemplateIds(event.target.checked ? filteredTemplates.map((row) => row.id) : [])
                            }
                          />
                        </th>
                        <th className={styles.colOrderId}>單號 / 日期</th>
                        <th>客戶 / 收貨地點</th>
                        <th className={styles.colCargo}>貨量 / 重量</th>
                        <th className={styles.colWindow}>時窗</th>
                        <th className={styles.colStatus}>狀態</th>
                        <th className={styles.colDriver}>指派司機</th>
                        <th className={styles.colAction}>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {testTemplates.map((row) => {
                        const region = extractRegion(row.address);
                        const cargo = summarizeCargo(row.items);
                        return (
                          <tr key={row.id}>
                            <td className={styles.colCheck} />
                            <td className={styles.colOrderId}>
                              <div className={styles.orderIdCell}>
                                <span className={styles.orderIdCode}>{row.templateId}</span>
                                <span className={styles.orderDateSub}>{shortDate(row.dispatchDate)}</span>
                              </div>
                            </td>
                            <td>
                              <div className={styles.customerCell}>
                                <span className={styles.customerName}>{row.recipient || row.sender}</span>
                                <span className={styles.addressLine}>
                                  {region && <span className={styles.regionPill}>{region}</span>}
                                  <span className={styles.addressText}>{row.address || "—"}</span>
                                </span>
                              </div>
                            </td>
                            <td className={styles.colCargo}>
                              <div className={styles.cargoCell}>
                                <span className={styles.cargoQty}>{cargo.qtyText}</span>
                                <span className={styles.cargoWeight}>{cargo.weightText}</span>
                              </div>
                            </td>
                            <td className={styles.colWindow}>
                              <div className={styles.windowCell}>
                                <span>{row.time || "—"}</span>
                                {row.estimatedArrival && <small>預 {row.estimatedArrival}</small>}
                              </div>
                            </td>
                            <td className={styles.colStatus}>
                              <span className={cn(styles.statusBadge, statusBadgeClass(row.status))}>{row.status}</span>
                            </td>
                            <td className={styles.colDriver}>
                              <span className={styles.orderDateSub}>{row.driver ? driverLabel(row.driver) : "測試單"}</span>
                            </td>
                            <td className={styles.colAction}>
                              <Button size="sm" variant="ghost" onClick={() => setDetailId(row.id)}>
                                查看
                              </Button>
                            </td>
                          </tr>
                        );
                      })}

                      {filteredTemplates.map((row) => {
                        const dayMatches = dateDispatchesByTemplate.get(row.id) ?? [];
                        const latestDispatch = dayMatches[0];
                        const region = extractRegion(row.address);
                        const cargo = summarizeCargo(latestDispatch?.items ?? row.items);
                        const locked = Boolean(latestDispatch && isRowLocked(latestDispatch));
                        const statusLabel = latestDispatch ? `${latestDispatch.status}${dayMatches.length > 1 ? ` ×${dayMatches.length}` : ""}` : "待派單";
                        const currentDriver = latestDispatch?.driver ?? "";
                        const isSelected = selectedTemplateIds.includes(row.id);

                        return (
                          <tr key={row.id} className={isSelected ? styles.rowSelected : undefined}>
                            <td className={styles.colCheck}>
                              <input
                                type="checkbox"
                                aria-label={`選取配送單 ${row.deliveryId || row.id}`}
                                checked={isSelected}
                                onChange={(event) =>
                                  setSelectedTemplateIds((selected) =>
                                    event.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id),
                                  )
                                }
                              />
                            </td>
                            <td className={styles.colOrderId}>
                              <div className={styles.orderIdCell}>
                                <span className={styles.orderIdCode}>{row.deliveryId || row.id}</span>
                                <span className={styles.orderDateSub}>{shortDate(latestDispatch?.dispatchDate ?? selectedDate)}</span>
                              </div>
                            </td>
                            <td>
                              <div className={styles.customerCell}>
                                <span className={styles.customerName}>{row.recipient || row.sender || "—"}</span>
                                <span className={styles.addressLine}>
                                  {region && <span className={styles.regionPill}>{region}</span>}
                                  <span className={styles.addressText}>{row.address || "—"}</span>
                                </span>
                              </div>
                            </td>
                            <td className={styles.colCargo}>
                              <div className={styles.cargoCell}>
                                <span className={styles.cargoQty}>{cargo.qtyText}</span>
                                <span className={styles.cargoWeight}>{cargo.weightText}</span>
                              </div>
                            </td>
                            <td className={styles.colWindow}>
                              <div className={styles.windowCell}>
                                <span>{latestDispatch?.time || row.defaultTime || "—"}</span>
                                {latestDispatch?.estimatedArrival && <small>預 {latestDispatch.estimatedArrival}</small>}
                              </div>
                            </td>
                            <td className={styles.colStatus}>
                              <span
                                className={cn(
                                  styles.statusBadge,
                                  latestDispatch ? statusBadgeClass(latestDispatch.status) : styles.statusPendingPill,
                                )}
                              >
                                {statusLabel}
                              </span>
                            </td>
                            <td className={styles.colDriver}>
                              <select
                                className={cn(styles.inlineDriverSelect, !currentDriver && styles.inlineDriverUnassigned)}
                                aria-label={`指派司機給 ${row.deliveryId || row.id}`}
                                value={currentDriver}
                                disabled={locked || !drivers.length}
                                onChange={(event) => handleInlineDriverChange(row, latestDispatch, event.target.value)}
                              >
                                <option value="">-- 未指派 --</option>
                                {drivers.map((account) => {
                                  const vehicle = vehicles.find((v) => v.driver === account || v.driver === driverLabel(account));
                                  return (
                                    <option key={account} value={account}>
                                      {driverLabel(account)}
                                      {vehicle?.plate ? ` (${vehicle.plate.slice(0, 2)})` : ""}
                                    </option>
                                  );
                                })}
                              </select>
                            </td>
                            <td className={styles.colAction}>
                              <RowActions
                                label={`配送單 ${row.deliveryId} 操作`}
                                open={openMenuId === row.id}
                                onToggle={(open) => setOpenMenuId(open ? row.id : null)}
                                actions={[
                                  { label: "指派", run: () => openAssignForTemplates([row.id]) },
                                  { label: "列印送貨單", run: () => printDeliveryNote(row) },
                                  { label: "更改", run: () => setEditingTemplate(row) },
                                  { label: "刪除", danger: true, run: () => void deleteTemplate(row) },
                                ]}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  {!testTemplates.length && filteredTemplates.length === 0 && (
                    <div className={styles.emptyInline}>
                      <strong>{ready ? "沒有符合條件的配送單" : "載入中…"}</strong>
                      <p>{query || regionFilter !== "全部" || filter !== "全部" ? "請調整搜尋或篩選條件。" : "永久單列表固定顯示主檔；選日期不會改變此列表。"}</p>
                      <button type="button" className={styles.primaryBtn} onClick={() => setChoosingOrderMode(true)}>
                        ＋ 新增訂單
                      </button>
                    </div>
                  )}
                </div>

                <footer className={styles.panelFooter}>
                  <span>
                    顯示 {filteredTemplates.length + testTemplates.length} / {templates.length + (sandbox?.length ?? 0)} 筆配送單
                  </span>
                  <div className={styles.footerRight}>
                    {loadingDrivers && <span role="status">正在載入司機…</span>}
                    {!resourcesReady && <span role="status">載入倉庫與庫存…</span>}
                    <span className={styles.footerStatusDot}>
                      <i aria-hidden="true" />
                      日期視圖：{selectedDate}
                    </span>
                  </div>
                </footer>
              </>
            ) : (
              <>
                <div className={styles.tableScrollArea}>
                  <table className={styles.ordersTable}>
                    <thead>
                      <tr>
                        <th className={styles.colOrderId}>派單編號 / 日期</th>
                        <th>客戶 / 收貨地點</th>
                        <th className={styles.colCargo}>貨量 / 重量</th>
                        <th className={styles.colWindow}>時窗</th>
                        <th className={styles.colStatus}>狀態</th>
                        <th className={styles.colDriver}>司機 / 車輛</th>
                        <th className={styles.colAction}>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCompletedDispatches.map((row) => {
                        const vehiclePlate = vehicles.find((vehicle) => vehicle.id === row.vehicleId)?.plate || row.plate || "未選車輛";
                        const region = extractRegion(row.address);
                        const cargo = summarizeCargo(row.items);
                        return (
                          <tr key={row.id} data-testid={`completed-row-${row.id}`}>
                            <td className={styles.colOrderId}>
                              <div className={styles.orderIdCell}>
                                <span className={styles.orderIdCode}>{row.id}</span>
                                <span className={styles.orderDateSub}>{row.dispatchDate}</span>
                              </div>
                            </td>
                            <td>
                              <div className={styles.customerCell}>
                                <span className={styles.customerName}>{row.recipient || row.sender}</span>
                                <span className={styles.addressLine}>
                                  {region && <span className={styles.regionPill}>{region}</span>}
                                  <span className={styles.addressText}>{row.address || "—"}</span>
                                </span>
                              </div>
                            </td>
                            <td className={styles.colCargo}>
                              <div className={styles.cargoCell}>
                                <span className={styles.cargoQty}>{cargo.qtyText}</span>
                                <span className={styles.cargoWeight}>{cargo.weightText}</span>
                              </div>
                            </td>
                            <td className={styles.colWindow}>
                              <div className={styles.windowCell}>
                                <span>{row.time || "—"}</span>
                              </div>
                            </td>
                            <td className={styles.colStatus}>
                              <span className={cn(styles.statusBadge, statusBadgeClass(row.status))}>{row.status}</span>
                            </td>
                            <td className={styles.colDriver}>
                              <div className={styles.orderIdCell}>
                                <span style={{ fontWeight: 600, color: "#0F172A", fontSize: 12 }}>{driverLabel(row.driver)}</span>
                                <span className={styles.orderDateSub}>{vehiclePlate}</span>
                              </div>
                            </td>
                            <td className={styles.colAction}>
                              <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={(event) => {
                                    detailTrigger.current = event.currentTarget;
                                    setDetailId(row.id);
                                  }}
                                >
                                  詳情
                                </Button>
                                <Button asChild size="sm" variant="ghost">
                                  <Link
                                    href={`/onefleet-system-delivery-admin/dispatch/${encodeURIComponent(row.id)}/delivery-note`}
                                    aria-label={`列印 ${row.id} 送貨單`}
                                  >
                                    <Printer size={14} />
                                  </Link>
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  {filteredCompletedDispatches.length === 0 && (
                    <div className={styles.emptyInline}>
                      <strong>{completedQuery ? "找不到符合的已完成配送單" : "目前沒有已完成的配送單"}</strong>
                      <p>{completedQuery ? "請嘗試其他關鍵字，或清除搜尋條件。" : "當每日派單狀態更新為已完成或已簽收後，將會顯示在此處。"}</p>
                    </div>
                  )}
                </div>

                <footer className={styles.panelFooter}>
                  <span>顯示 {filteredCompletedDispatches.length} / {completedDispatches.length} 筆已完成配送單</span>
                  <span>跨日期顯示所有已完成紀錄</span>
                </footer>
              </>
            )}
          </section>

          {/* Right Column: Calendar Card + Compact Driver Summary List */}
          <aside className={styles.rightColumn} aria-label="排程日曆與司機派單總覽">
            {/* Upper Card: Calendar */}
            <section className={styles.calendarPanel} aria-label="排程日曆">
              <div className={styles.calendarTopBar}>
                <div className={styles.calendarMonthNav}>
                  <CalendarIcon size={14} style={{ color: "#64748B", flexShrink: 0 }} aria-hidden="true" />
                  <span className={styles.calendarMonthTitle}>
                    {year} 年 {monthNumber} 月
                  </span>
                  <button type="button" className={styles.monthIconBtn} onClick={() => changeMonth(-1)} aria-label="上一月">
                    ‹
                  </button>
                  <button type="button" className={styles.monthIconBtn} onClick={() => changeMonth(1)} aria-label="下一月">
                    ›
                  </button>
                </div>
                <div className={styles.calendarActions}>
                  <div className={styles.calendarLegendInline} aria-hidden="true">
                    <span>
                      <i className={styles.statDot} style={{ backgroundColor: "#2563EB" }} />
                      有排單
                    </span>
                    <span>
                      <i className={styles.statDot} style={{ backgroundColor: "#F59E0B" }} />
                      待派單
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.todayBtn}
                    onClick={() => selectDate(today)}
                    title={`已選 ${selectedDate}，按此返回今天`}
                  >
                    回到今日
                  </button>
                </div>
              </div>

              <DispatchCalendar
                today={today}
                selectedDate={selectedDate}
                selectDate={selectDate}
                getDay={getCalendarDay}
                dotsClassName={styles.dayDots}
                weekStartsOnMonday
                hideMonthLabel
              />
            </section>

            {/* Lower Card: Daily Dispatch Overview (Compact Summary Mode) */}
            <section className={styles.driversPanel} aria-label="每日派單總覽">
              <header className={styles.driversHeader}>
                <div className={styles.driversTitleGroup}>
                  <h3 className={styles.driversTitle}>{selectedDate} 派單總覽</h3>
                  <span className={styles.driversCountHint}>{assignedStopsCount} 站點已指派</span>
                </div>
                <div className={styles.driverFilterToggle} role="group" aria-label="司機顯示篩選">
                  <button
                    type="button"
                    className={cn(styles.driverToggleBtn, driverFilterMode === "all" && styles.driverToggleBtnActive)}
                    onClick={() => setDriverFilterMode("all")}
                  >
                    全部司機
                  </button>
                  <button
                    type="button"
                    className={cn(styles.driverToggleBtn, driverFilterMode === "assigned" && styles.driverToggleBtnActive)}
                    onClick={() => setDriverFilterMode("assigned")}
                  >
                    僅顯示已指派
                  </button>
                </div>
              </header>

              <div className={styles.driverListScroll}>
                {visibleDriverSummaries.map((driver) => {
                  const tone = avatarToneFor(driver.driver);
                  const isSelected = activeDriverKey === driver.driver;
                  const barPct = driver.loadPct !== null ? Math.min(100, Math.max(0, driver.loadPct)) : driver.hasWeight ? 40 : 0;
                  const barColor = loadBarColor(driver.loadPct, driver.hasWeight || driver.totalOrders > 0);
                  return (
                    <button
                      key={driver.driver}
                      type="button"
                      className={cn(styles.driverSummaryCard, isSelected && styles.driverSummaryCardSelected)}
                      onClick={() => setActiveDriverKey(driver.driver)}
                      aria-expanded={isSelected}
                      data-testid={`driver-group-${driver.driver}`}
                    >
                      <div className={styles.driverCardTop}>
                        <div className={styles.driverCardIdentity}>
                          <span
                            className={styles.driverAvatar}
                            style={{ backgroundColor: tone.bg, color: tone.fg, borderColor: tone.border }}
                            aria-hidden="true"
                          >
                            {driver.label.slice(0, 1)}
                          </span>
                          <div className={styles.driverInfo}>
                            <div className={styles.driverNameLine}>
                              <span className={styles.driverName}>{driver.label}</span>
                              {!driver.isUnassigned && <span className={styles.plateChip}>{driver.plate}</span>}
                            </div>
                            <span className={styles.driverZone}>
                              責任區：{driver.zoneLabel}
                              {driver.company ? ` · ${driver.company}` : ""}
                            </span>
                          </div>
                        </div>
                        <div className={styles.driverCardRight}>
                          <span className={cn(styles.orderCountBadge, driver.totalOrders === 0 && styles.orderCountBadgeEmpty)}>
                            {driver.totalOrders} 單
                          </span>
                          <ChevronRight size={15} aria-hidden="true" />
                        </div>
                      </div>

                      <div className={styles.driverLoadRow}>
                        <div className={styles.progressTrack} aria-hidden="true">
                          <div className={styles.progressFill} style={{ width: `${barPct}%`, backgroundColor: barColor }} />
                        </div>
                        <span className={styles.driverLoadText}>
                          {driver.capacityKg !== null
                            ? `${formatKg(driver.totalWeightKg)} / ${formatKg(driver.capacityKg)} (${driver.loadPct ?? 0}%)`
                            : driver.hasWeight
                              ? formatKg(driver.totalWeightKg)
                              : driver.totalOrders > 0
                                ? `${driver.totalQty.toLocaleString("en-US")} 件`
                                : "待命"}
                        </span>
                      </div>
                    </button>
                  );
                })}

                {visibleDriverSummaries.length === 0 && (
                  <div className={styles.emptyInline}>
                    <strong>{driverFilterMode === "assigned" ? "當日尚無已指派司機" : "目前沒有司機資料"}</strong>
                    <p>{driverFilterMode === "assigned" ? "可切換至「全部司機」或於左側表格指派配送單。" : "請先到使用者管理新增並啟用司機帳號。"}</p>
                  </div>
                )}
              </div>
            </section>
          </aside>
        </div>

        {/* Right Slide-over Driver Dispatch Drawer (fixed overlay, never shifts layout) */}
        <DriverDispatchDrawer
          summary={activeDriverSummary}
          selectedDate={selectedDate}
          today={today}
          escapeBlocked={anyModalOpen}
          onClose={() => setActiveDriverKey(null)}
          onOpenDetail={(row, trigger) => {
            detailTrigger.current = trigger ?? null;
            setDetailId(row.id);
          }}
          onAdjustRow={openAssignForRow}
          onRemoveAssignment={cancelDispatch}
          onPlannerSaved={handlePlannerSaved}
        />

        {/* Existing Modals & Dialogs (100% preserved) */}
        <Dialog open={!!detail} onOpenChange={(open) => { if (!open) setDetailId(null); }}>
          {detail && (
            <DialogContent
              className="tw:max-w-2xl tw:gap-6 tw:text-sm tw:wrap-anywhere"
              onCloseAutoFocus={(event) => {
                if (detailTrigger.current?.isConnected) {
                  event.preventDefault();
                  detailTrigger.current.focus();
                }
              }}
            >
              <DialogHeader>
                <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
                  <DialogTitle>每日派單詳情</DialogTitle>
                  <Badge tone={isCompletedStatus(detail.status) ? "success" : detail.status === "已取消" ? "neutral" : "info"}>
                    {detail.status}
                  </Badge>
                </div>
                <DialogDescription>
                  {detail.id} · {detail.dispatchDate} · {detail.time}
                </DialogDescription>
              </DialogHeader>
              <dl className="tw:m-0 tw:grid tw:grid-cols-1 tw:gap-4 tw:sm:grid-cols-2">
                {[
                  ["寄件人", detail.sender],
                  ["收件人", detail.recipient],
                  ["取貨地址", detail.pickupAddress || detailWarehouse?.address],
                  ["送貨地址", detail.address],
                  ["司機", detail.driver ? driverLabel(detail.driver) : "未指派"],
                  ["車輛", vehicles.find((vehicle) => vehicle.id === detail.vehicleId)?.plate || detail.plate || "未選車輛"],
                  ["倉庫", detailWarehouse?.name],
                  ["來源範本", detail.templateId],
                ].map(([label, value]) => (
                  <div key={label} className="tw:min-w-0">
                    <dt className="tw:text-xs tw:text-muted-foreground">{label}</dt>
                    <dd className="tw:m-0 tw:mt-1 tw:whitespace-pre-wrap">{value || "—"}</dd>
                  </div>
                ))}
              </dl>
              {pickupDiscrepancies(detail, detailWarehouse).map((note) => (
                <small key={note} className="tw:text-xs tw:text-warning">
                  {note}
                </small>
              ))}
              <section className="tw:grid tw:gap-3 tw:border-0 tw:border-t tw:border-solid tw:border-border tw:pt-4">
                <h3 className="tw:m-0 tw:text-base tw:font-semibold">貨品明細</h3>
                {detail.items.map((item, index) => (
                  <div key={`${item.inventoryId || item.name}-${index}`} className="tw:flex tw:items-center tw:justify-between tw:gap-4">
                    <div className="tw:grid tw:gap-1">
                      <span className="tw:font-medium">{item.name}</span>
                      {item.sku && <small className="tw:text-xs tw:text-muted-foreground">{item.sku}</small>}
                    </div>
                    <span className="tw:font-medium tw:tabular-nums">
                      × {item.quantity} {item.unit}
                    </span>
                  </div>
                ))}
                {!detail.items.length && <span className="tw:text-muted-foreground">未填貨品</span>}
              </section>
              {detail.notes && <p className="tw:m-0 tw:whitespace-pre-wrap">備註：{detail.notes}</p>}
              <footer className="tw:flex tw:flex-wrap tw:items-center tw:justify-end tw:gap-2">
                {detail.localOnly && <Badge tone="warning">本機</Badge>}
                <Button asChild variant="outline" size="sm">
                  <Link href={`/onefleet-system-delivery-admin/dispatch/${encodeURIComponent(detail.id)}/delivery-note`}>
                    <Printer size={14} className="tw:mr-1.5" />
                    列印送貨單
                  </Link>
                </Button>
                {isLocalDispatch(detail.id) ? null : isRowLocked(detail) ? (
                  <span className="tw:mr-auto tw:text-xs tw:text-muted-foreground">已取貨 · 不可修改</span>
                ) : (
                  <Button
                    size="sm"
                    data-testid={`adjust-${detail.id}`}
                    onClick={() => {
                      setDetailId(null);
                      openAssignForRow(detail);
                    }}
                  >
                    調整
                  </Button>
                )}
                {isLocalDispatch(detail.id) ? null : detail.localOnly ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setDetailId(null);
                      void importLocalRow(detail);
                    }}
                  >
                    匯入
                  </Button>
                ) : (
                  !isCompletedStatus(detail.status) &&
                  detail.status !== "已取消" &&
                  !isRowLocked(detail) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setDetailId(null);
                        void cancelDispatch(detail);
                      }}
                    >
                      取消派單
                    </Button>
                  )
                )}
              </footer>
            </DialogContent>
          )}
        </Dialog>

        <Dialog open={choosingOrderMode} onOpenChange={setChoosingOrderMode}>
          <DialogContent className="tw:max-w-md tw:gap-4">
            <DialogHeader>
              <DialogTitle>新增訂單</DialogTitle>
              <DialogDescription>請選擇建立訂單的方式</DialogDescription>
            </DialogHeader>
            <div className="tw:grid tw:grid-cols-1 tw:gap-3 tw:sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setChoosingOrderMode(false);
                  setImportingExcel(true);
                }}
                className="tw:flex tw:flex-col tw:items-center tw:justify-center tw:gap-2 tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-background tw:p-5 tw:text-center tw:cursor-pointer tw:hover:border-primary tw:hover:bg-muted/40 tw:transition-colors"
                data-testid="choose-excel-import"
              >
                <FileSpreadsheet size={24} className="tw:text-primary" />
                <strong className="tw:text-sm">從 Excel 匯入</strong>
                <span className="tw:text-xs tw:text-muted-foreground">自動對接欄位，預覽後批次匯入</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setChoosingOrderMode(false);
                  setCreatingTemplate(true);
                }}
                className="tw:flex tw:flex-col tw:items-center tw:justify-center tw:gap-2 tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-background tw:p-5 tw:text-center tw:cursor-pointer tw:hover:border-primary tw:hover:bg-muted/40 tw:transition-colors"
                data-testid="choose-manual-entry"
              >
                <PenLine size={24} className="tw:text-primary" />
                <strong className="tw:text-sm">手動輸入</strong>
                <span className="tw:text-xs tw:text-muted-foreground">逐筆填寫單張配送單資料</span>
              </button>
            </div>
          </DialogContent>
        </Dialog>

        <ExcelImportDialog
          open={importingExcel}
          warehouses={warehouses}
          customers={customers}
          onClose={() => setImportingExcel(false)}
          onImport={importTemplateRows}
        />

        {(creatingTemplate || editingTemplate) && (
          <TemplateEditorDialog
            template={editingTemplate ?? undefined}
            users={orderUsers}
            warehouses={warehouses}
            inventory={inventory}
            customers={customers}
            onClose={() => {
              setCreatingTemplate(false);
              setEditingTemplate(null);
            }}
            onSave={saveTemplateRow}
          />
        )}

        <Dialog open={Boolean(confirmState)} onOpenChange={(open) => { if (!open) setConfirmState(null); }}>
          {confirmState && (
            <DialogContent className="tw:max-w-md">
              <DialogHeader>
                <DialogTitle>{confirmState.title}</DialogTitle>
                <DialogDescription>{confirmState.description}</DialogDescription>
              </DialogHeader>
              <footer className="tw:flex tw:justify-end tw:gap-2 tw:pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setConfirmState(null)}>
                  取消
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={confirmState.destructive ? "destructive" : "default"}
                  onClick={() => {
                    const action = confirmState.onConfirm;
                    setConfirmState(null);
                    void action();
                  }}
                >
                  {confirmState.confirmLabel ?? "確認"}
                </Button>
              </footer>
            </DialogContent>
          )}
        </Dialog>

        {assignJobs && (
          <AssignDispatchDialog
            jobs={assignJobs}
            drivers={drivers}
            vehicles={vehicles}
            inventory={inventory}
            warehouses={warehouses}
            defaultDate={selectedDate}
            onClose={() => setAssignJobs(null)}
            onSubmit={submitAssignments}
          />
        )}
      </section>
    </AdminConsoleShell>
  );
}

function FloatingPanel({ anchor, close, children }: { anchor: HTMLButtonElement; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current!;
    function position() {
      const rect = anchor.getBoundingClientRect();
      const gap = 8;
      const below = rect.bottom + gap;
      const top = below + panel.offsetHeight <= window.innerHeight - gap ? below : rect.top - panel.offsetHeight - gap;
      panel.style.top = `${Math.max(gap, top)}px`;
      panel.style.left = `${Math.max(gap, Math.min(rect.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - gap))}px`;
    }
    function outside(event: Event) {
      const target = event.target as Node;
      if (!panel.contains(target) && !anchor.contains(target)) close();
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        anchor.focus();
        close();
      }
    }
    position();
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [anchor, close]);
  return createPortal(
    <div
      ref={ref}
      role="group"
      className="dispatch-popup dispatch-actions tw:fixed tw:z-50 tw:grid tw:min-w-24 tw:rounded-md tw:border tw:border-solid tw:border-border tw:bg-popover tw:p-1 tw:shadow-lg"
    >
      {children}
    </div>,
    document.body,
  );
}

function RowActions({
  label,
  open,
  onToggle,
  actions,
}: {
  label: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  actions: { label: string; run: () => void; disabled?: boolean; danger?: boolean }[];
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <Button
        ref={setAnchor}
        variant="ghost"
        size="sm"
        className="tw:w-8 tw:px-0"
        aria-label={label}
        aria-expanded={open}
        onClick={() => onToggle(!open)}
      >
        <Ellipsis size={16} />
      </Button>
      {open && anchor && (
        <FloatingPanel anchor={anchor} close={() => onToggle(false)}>
          {actions.map(({ label: actionLabel, run, disabled, danger }) => (
            <Button
              key={actionLabel}
              variant="ghost"
              size="sm"
              disabled={disabled}
              className={cn("tw:justify-start", danger && "tw:text-destructive tw:hover:bg-destructive-soft")}
              onClick={() => {
                onToggle(false);
                run();
              }}
            >
              {actionLabel}
            </Button>
          ))}
        </FloatingPanel>
      )}
    </>
  );
}
