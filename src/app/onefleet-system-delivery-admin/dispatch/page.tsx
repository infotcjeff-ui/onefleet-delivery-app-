"use client";

import { ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, Clock3, Ellipsis, FileSpreadsheet, FileText, PenLine, Printer, Search, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlannerButton } from '@/components/shared/planner-button';
import { invalidateCache } from '@/lib/console/client-cache';
import { DispatchCalendar } from "@/components/shared/dispatch-calendar";
import { cn } from "@/lib/utils";
import { AdminConsoleShell, useShellNotifications } from "@/components/layout/admin-console-shell";
import { ConsoleToast } from "@/components/layout/console-toast";
import { DELIVERY_TEMPLATES_KEY, type DeliveryTemplate } from "@/lib/console/deliveries";
import { loadFleet, type FleetVehicle } from "@/lib/console/vehicles";
import { DISPATCH_STATUSES, dispatchStatusClass, fetchDispatchRows, isCompletedStatus, mergeDispatchRows, pushDispatchRows, readLocalRows, forgetLocalRows, type DispatchRecord } from "@/lib/console/dispatch-sync";
import { AssignDispatchDialog, jobFromRow, jobFromTemplate } from "./AssignDispatchDialog";
import { ExcelImportDialog } from "./ExcelImportDialog";
import { TemplateEditorDialog, type NewRecipientInput } from "./TemplateEditorDialog";
import { useCatalogSync, useDispatchResources, useTemplateCatalog } from "./lib/use-dispatch-catalogs";
import { isRowLocked, type AssignJobInput, type ExtendedDispatchRecord } from "./lib/dispatch-types";
import { pickupDiscrepancies } from "./lib/dispatch-validation";
import styles from "./dispatch.module.css";
import { isLocalDispatch, localDispatchHost } from '@/lib/local-dispatch';
import { hkDate } from '@/lib/driver-flow';

const statuses = DISPATCH_STATUSES;
const todayValue = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`; };
type Message = { text: string; tone: "success" | "error" };

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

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
    if (process.env.NODE_ENV !== 'development' || !localDispatchHost(window.location.host)) return;
    const refresh = async () => {
      if (document.hidden || revision.current % 2) return;
      const version = revision.current;
      try {
        const response = await fetch('/api/local-dispatch', { cache: 'no-store' });
        const data = response.ok ? await response.json() : null;
        if (version === revision.current && (data || response.status === 403 || response.status === 404)) setSandbox(data?.jobs ?? null);
      } catch { /* Keep the last snapshot until the next refresh. */ }
    };
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    window.addEventListener('onefleet:route-saved', refresh);
    return () => {
      revision.current += 2;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('onefleet:route-saved', refresh);
    };
  }, []);

  async function executeChangeTests(remove: boolean) {
    if (!sandbox || revision.current % 2) return;
    revision.current++;
    setBusy(true);
    try {
      const response = await fetch('/api/local-dispatch', {
        method: remove ? 'DELETE' : 'POST', headers: remove ? { 'If-Match': String(sandbox.length) } : {},
      });
      const data = await response.json();
      if (!response.ok) return setMessage({ text: data.error || '操作失敗。', tone: 'error' });
      setSandbox(data.jobs);
      if (!remove) { selectDate(hkDate(new Date())); setFilter('全部'); setQuery(''); setSelectedTemplateIds([]); }
      setMessage({ text: `已${remove ? '刪除' : '新增'} ${data.count} 張測試配送單。`, tone: 'success' });
    } catch { setMessage({ text: '無法確認操作結果，請重新整理。', tone: 'error' }); }
    finally { revision.current++; setBusy(false); }
  }

  function changeTests(remove: boolean) {
    if (!sandbox || revision.current % 2) return;
    if (remove && !sandbox.length) return setMessage({ text: '目前沒有測試配送單。', tone: 'error' });
    askConfirm({
      title: remove ? '刪除測試配送單' : '新增測試配送單',
      description: remove ? `確定刪除全部 ${sandbox.length} 張測試配送單及相關指派紀錄？此操作無法復原。` : '確定新增 10 張測試配送單並自動指派司機？',
      confirmLabel: remove ? '確認刪除' : '確認新增',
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
  const [listTab, setListTab] = useState<"templates" | "completed">("templates");
  const [completedQuery, setCompletedQuery] = useState("");
  const [collapsedDrivers, setCollapsedDrivers] = useState<Record<string, boolean>>({});
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = detailId ? allDispatches.find((row) => row.id === detailId) : undefined;
  const detailWarehouse = detail && warehouses.find((item) => item.id === detail.warehouseId);
  const [query, setQuery] = useState("");
  const [selectedDate, setSelectedDate] = useState(today);
  const [year, monthNumber, selectedDay] = selectedDate.split("-").map(Number);
  const selectedDateLabel = selectedDate === today ? "今天" : `${monthNumber}月${selectedDay}日`;
  const dateControlTitle = `已選 ${selectedDate}，按此返回今天`;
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
    fetch('/api/users', { cache: 'no-store' }).then(response => response.json()).then(({ users, current }) => {
      if (!active) return;
      setDrivers(users ? users.filter((user: { active: number; role: string }) => user.active && user.role === 'Driver').map((user: { account: string }) => user.account) : []);
      setOrderUsers(users ?? []);
      setDriversError("");
    }).catch(() => { if (active) setDriversError('無法載入司機帳號。'); }).finally(() => { if (active) setLoadingDrivers(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    void loadFleet().then(setVehicles).catch(() => setMessage({ text: '車輛載入失敗，請重新整理。', tone: 'error' }));
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = () => fetchDispatchRows()
      .then(({ jobs }) => { if (active) setDailyDispatches(mergeDispatchRows(jobs as DispatchRecord[], readLocalRows())); })
      .catch(() => { if (active) setDailyDispatches(mergeDispatchRows([], readLocalRows())); });
    void refresh();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 15000);
    window.addEventListener("focus", refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", refresh); };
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
      setMessage({ text: note, tone: 'success' });
      await Promise.all([reloadDailyRows(), refreshResources()]);
      return true;
    } catch (error) {
      setMessage({ text: saved ? `${note}，但重新載入失敗，請勿重複派單。` : `同步失敗：${error instanceof Error ? error.message : '請檢查網絡。'}`, tone: 'error' });
      return false;
    } finally { saving.current = false; }
  }

  const driverNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const user of orderUsers) {
      if (user.account && user.name) map.set(user.account, user.name);
    }
    return map;
  }, [orderUsers]);
  const driverLabel = (account?: string) => (account ? (driverNameMap.get(account) || account) : "未指派");

  const filteredTemplates = useMemo(() => templates.filter((row) => `${row.deliveryId ?? ""} ${row.id} ${row.sender} ${row.recipient} ${row.address} ${row.items.map((item) => item.name).join(" ")}`.toLowerCase().includes(query.toLowerCase())), [templates, query]);
  const completedDispatches = useMemo(() =>
    allDispatches
      .filter((row) => isCompletedStatus(row.status))
      .sort((a, b) => (b.dispatchDate || "").localeCompare(a.dispatchDate || "") || (b.updatedAt || b.time || "").localeCompare(a.updatedAt || a.time || "")),
    [allDispatches]
  );
  const filteredCompletedDispatches = useMemo(() => {
    const q = completedQuery.trim().toLowerCase();
    if (!q) return completedDispatches;
    return completedDispatches.filter((row) =>
      `${row.id} ${row.templateId} ${row.sender} ${row.recipient} ${row.address} ${row.driver} ${driverNameMap.get(row.driver) ?? ""} ${row.dispatchDate} ${row.items.map((item) => item.name).join(" ")}`.toLowerCase().includes(q)
    );
  }, [completedDispatches, completedQuery, driverNameMap]);
  const testTemplates = (sandbox ?? []).filter(row => `${row.templateId} ${row.id} ${row.sender} ${row.recipient} ${row.address} ${row.items.map(i => i.name).join(' ')}`.toLowerCase().includes(query.toLowerCase()));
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
  const matchingDailyRows = allDispatches.filter((row) => row.dispatchDate === selectedDate && (filter === "全部" || row.status === filter));
  if (matchingDailyRows.some(row => row.stopSequence)) {
    matchingDailyRows.sort((a, b) => a.driver.localeCompare(b.driver, 'zh-HK') || (a.stopSequence ?? Infinity) - (b.stopSequence ?? Infinity));
  }
  const groupedDailyRows = useMemo(() => {
    const groups = new Map<string, DispatchRecord[]>();
    for (const row of matchingDailyRows) {
      const driverKey = row.driver || "未指派";
      const list = groups.get(driverKey) ?? [];
      list.push(row);
      groups.set(driverKey, list);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => {
      if (a === "未指派") return 1;
      if (b === "未指派") return -1;
      return a.localeCompare(b, "zh-HK");
    }).map(([driver, rows]) => ({
      driver,
      rows: [...rows].sort((a, b) => (a.stopSequence ?? Infinity) - (b.stopSequence ?? Infinity) || (a.time || "").localeCompare(b.time || "")),
    }));
  }, [matchingDailyRows]);
  const allGroupsExpanded = groupedDailyRows.length > 0 && groupedDailyRows.every((g) => !collapsedDrivers[g.driver]);
  const toggleAllGroups = () => {
    if (allGroupsExpanded) {
      const next: Record<string, boolean> = {};
      for (const g of groupedDailyRows) next[g.driver] = true;
      setCollapsedDrivers(next);
    } else {
      setCollapsedDrivers({});
    }
  };
  const monthPrefix = selectedDate.slice(0, 7);
  const monthDispatches = allDispatches.filter((row) => row.dispatchDate.startsWith(monthPrefix) && row.status !== "已取消");
  const totals = { assigned: 0, pending: 0, completed: 0 };
  const byDate = new Map<string, typeof totals>();
  for (const row of monthDispatches) {
    const group = isCompletedStatus(row.status) ? "completed" : row.driver ? "assigned" : "pending";
    const counts = byDate.get(row.dispatchDate) ?? { assigned: 0, pending: 0, completed: 0 };
    counts[group]++;
    totals[group]++;
    byDate.set(row.dispatchDate, counts);
  }
  const unassigned = totals.pending;
  const categories = [
    { key: "assigned", label: "已派車", color: "var(--tw-color-delivery-current)" },
    { key: "pending", label: "待指派", color: "var(--tw-color-delivery-unassigned)" },
    { key: "completed", label: "已簽收", color: "var(--tw-color-delivery-done)" },
  ] as const;
  const inProgress = monthDispatches.filter((row) => ["已分配", "已取貨", "運送中", "已送達"].includes(row.status)).length;
  function getCalendarDay(date: string) {
    const counts = byDate.get(date);
    const groups = categories.filter(({ key }) => counts?.[key]);
    const description = groups.map(({ key, label }) => `${label} ${counts?.[key]} 張`).join("，");
    const dots = groups.flatMap(({ key, color }) =>
      Array.from({ length: counts?.[key] ?? 0 }, (_, index) => ({ id: `${key}-${index}`, color }))
    );
    return { dots, description: description || "暫無派單" };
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
              : item
          );
          try {
            await saveCustomers(nextCustomers);
            updatedCustomer = true;
          } catch (error) {
            setMessage({ text: `儲存客戶資料失敗：${error instanceof Error ? error.message : '請檢查網絡。'}`, tone: 'error' });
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
          setMessage({ text: `儲存客戶資料失敗：${error instanceof Error ? error.message : '請檢查網絡。'}`, tone: 'error' });
          return false;
        }
      }
    }
    const exists = templates.some((item) => item.id === rowToSave.id);
    const next = exists ? templates.map((item) => item.id === rowToSave.id ? rowToSave : item) : [rowToSave, ...templates];
    const customerNote = savedCustomer ? "（已儲存至客戶頁面）" : updatedCustomer ? "（已更新客戶資料）" : "";
    let inventoryNote = "";
    try {
      await saveTemplates(next);
      if (!exists && rowToSave.items.length > 0) {
        const deductById = new Map<string, number>();
        for (const item of rowToSave.items) {
          const stockId = item.inventoryId;
          const qty = Number(item.quantity) || 0;
          if (stockId && qty > 0) {
            deductById.set(stockId, (deductById.get(stockId) ?? 0) + qty);
          }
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
      setMessage({ text: exists ? `已更新配送單：${rowToSave.deliveryId || rowToSave.id}${customerNote}` : `訂單已建立：${rowToSave.id}${customerNote}${inventoryNote}`, tone: 'success' });
      setCreatingTemplate(false);
      setEditingTemplate(null);
      setSelectedTemplateIds([]);
      return true;
    } catch (error) {
      setMessage({ text: `儲存失敗：${error instanceof Error ? error.message : '請檢查網絡。'}`, tone: 'error' });
      return false;
    }
  }

  async function importTemplateRows(rows: DeliveryTemplate[]) {
    if (!rows.length) return false;
    try {
      await saveTemplates([...rows, ...templates]);
      setMessage({ text: `已成功從 Excel 匯入 ${rows.length} 筆訂單`, tone: 'success' });
      setSelectedTemplateIds([]);
      return true;
    } catch (error) {
      setMessage({ text: `匯入失敗：${error instanceof Error ? error.message : '請檢查網絡。'}`, tone: 'error' });
      return false;
    }
  }

  function duplicateFor(templateIds: string[]) {
    return dailyDispatches.filter((row) => templateIds.includes(row.templateId) && row.dispatchDate === selectedDate && row.status !== "已取消");
  }

  function openAssignForTemplates(ids: string[]) {
    const rows = templates.filter((row) => ids.includes(row.id));
    if (!rows.length) return;
    if (duplicateFor(rows.map((row) => row.id)).length) {
      askConfirm({
        title: '確認加派',
        description: `所選配送單在 ${selectedDate} 已有派單，仍要加派嗎？`,
        confirmLabel: '仍要加派',
        onConfirm: () => setAssignJobs(rows.map(jobFromTemplate)),
      });
      return;
    }
    setAssignJobs(rows.map(jobFromTemplate));
  }

  function openAssignForRow(row: DispatchRecord) {
    if (isRowLocked(row)) { setMessage({ text: `${row.id} 已取貨，不可再修改派單。`, tone: 'error' }); return; }
    setAssignJobs([jobFromRow(row as ExtendedDispatchRecord)]);
  }

  function printDeliveryNote(row: DeliveryTemplate) {
    const matched = allDispatches.find((item) => item.templateId === row.id && item.status !== "已取消")
      ?? allDispatches.find((item) => item.templateId === row.id);
    if (!matched) {
      setMessage({ text: `配送單 ${row.deliveryId || row.id} 尚未產生派單紀錄，請先指派後再列印送貨單。`, tone: 'error' });
      return;
    }
    router.push(`/onefleet-system-delivery-admin/dispatch/${encodeURIComponent(matched.id)}/delivery-note`);
  }

  async function submitAssignments(rows: ExtendedDispatchRecord[]) {
    const ok = await commitRows(rows, rows.length > 1 ? `已指派 ${rows.length} 張配送單至 ${selectedDate}` : `已更新 ${rows[0].id}`);
    if (ok) { setAssignJobs(null); setSelectedTemplateIds([]); }
    return ok;
  }

  function deleteTemplate(row: DeliveryTemplate) {
    askConfirm({
      title: `永久刪除配送單「${row.deliveryId || row.id}」？`,
      description: '永久刪除後無法復原。若已有每日派單，其歷史快照會保留。仍要刪除嗎？',
      confirmLabel: '永久刪除',
      destructive: true,
      onConfirm: async () => {
        try {
          await saveTemplates(templates.filter((item) => item.id !== row.id));
          setSelectedTemplateIds((ids) => ids.filter((id) => id !== row.id));
          setOpenMenuId(null);
          setMessage({ text: `已刪除配送單：${row.deliveryId || row.id}`, tone: 'success' });
        } catch (error) {
          setMessage({ text: `刪除失敗：${error instanceof Error ? error.message : '請檢查網絡。'}`, tone: 'error' });
        }
      },
    });
  }

  function batchDelete() {
    if (!selectedTemplateIds.length) return;
    askConfirm({
      title: `永久刪除已選的 ${selectedTemplateIds.length} 張配送單？`,
      description: '永久刪除後無法復原。已建立的每日派單快照仍會保留。',
      confirmLabel: '永久刪除',
      destructive: true,
      onConfirm: async () => {
        try {
          await saveTemplates(templates.filter((row) => !selectedTemplateIds.includes(row.id)));
          setSelectedTemplateIds([]);
          setOpenMenuId(null);
          setMessage({ text: "已批次刪除配送單", tone: 'success' });
        } catch (error) {
          setMessage({ text: `批次刪除失敗：${error instanceof Error ? error.message : '請檢查網絡。'}`, tone: 'error' });
        }
      },
    });
  }

  function cancelDispatch(row: DispatchRecord) {
    if (isCompletedStatus(row.status) || row.status === "已取消" || isRowLocked(row)) return;
    askConfirm({
      title: `取消 ${row.id}`,
      description: `取消 ${row.id} 這筆當日派單？永久單不會受影響。`,
      confirmLabel: '確認取消',
      destructive: true,
      onConfirm: async () => {
        const timestamp = new Date().toISOString();
        await commitRows([{ ...row, status: "已取消", cancelledAt: timestamp, updatedAt: timestamp } as DispatchRecord], `已取消 ${row.id}`);
      },
    });
  }

  function importLocalRow(row: DispatchRecord) {
    askConfirm({
      title: `匯入本機派單 ${row.id}`,
      description: `將本機派單 ${row.id} 匯入伺服器？伺服器上已有的同號派單不會被覆寫。`,
      confirmLabel: '確認匯入',
      onConfirm: async () => {
        try {
          await pushDispatchRows([row], true);
          forgetLocalRows([row.id]);
          await reloadDailyRows();
          setMessage({ text: `已匯入 ${row.id} 並清理本機資料`, tone: 'success' });
        } catch (error) { setMessage({ text: error instanceof Error ? `匯入失敗：${error.message}` : "匯入失敗，請檢查網絡。", tone: 'error' }); }
      },
    });
  }

  function selectDate(date: string) {
    setSelectedDate(date);
    setCollapsedDrivers({});
  }

  function changeMonth(delta: number) {
    const lastDay = new Date(year, monthNumber + delta, 0);
    const day = Math.min(selectedDay, lastDay.getDate());
    selectDate(`${lastDay.getFullYear()}-${String(lastDay.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }
  const catalogError = templateError || resourceError;

  return <AdminConsoleShell title="派單" eyebrow="配送管理" subtitle="訂單主檔管理與每日派發"><section className="console-page dispatch-page" data-testid="dispatch-page">
    <div className="stats-grid"><Stat label="永久單" value={templates.length} icon={<FileText size={19}/>}/><Stat label="本月待指派" value={unassigned} icon={<Clock3 size={19}/>} tone="amber"/><Stat label="本月進行中" value={inProgress} icon={<Truck size={19}/>} tone="blue"/></div>
    {catalogError && <ConsoleToast tone="error" text={`資料載入失敗：${catalogError}`} testId="catalog-error" onRetry={() => void Promise.all([refreshTemplates(), refreshResources()])} />}
    {message && <ConsoleToast tone={message.tone} text={message.text} onDismiss={() => setMessage(null)} testId="dispatch-message" />}
    <div className="dispatch-workspace"><section className="dispatch-list-card"><header className="dispatch-card-header tw:flex-wrap tw:gap-2 tw:py-0"><div className="tw:flex tw:items-center tw:gap-6 tw:self-stretch" role="tablist" aria-label="配送單檢視切換">
        <button
          type="button"
          role="tab"
          aria-selected={listTab === "templates"}
          onClick={() => setListTab("templates")}
          className={cn(
            "tw:relative tw:cursor-pointer tw:border-0 tw:border-b-2 tw:border-solid tw:bg-transparent tw:px-0.5 tw:py-4 tw:text-sm tw:transition-colors",
            listTab === "templates"
              ? "tw:border-b-primary tw:font-semibold tw:text-foreground"
              : "tw:border-b-transparent tw:font-medium tw:text-muted-foreground tw:hover:text-foreground"
          )}
          data-testid="tab-templates"
        >
          配送單列表
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={listTab === "completed"}
          onClick={() => { setListTab("completed"); setSelectedTemplateIds([]); }}
          className={cn(
            "tw:relative tw:cursor-pointer tw:border-0 tw:border-b-2 tw:border-solid tw:bg-transparent tw:px-0.5 tw:py-4 tw:text-sm tw:transition-colors",
            listTab === "completed"
              ? "tw:border-b-primary tw:font-semibold tw:text-foreground"
              : "tw:border-b-transparent tw:font-medium tw:text-muted-foreground tw:hover:text-foreground"
          )}
          data-testid="tab-completed"
        >
          已完成配送單
        </button>
      </div>
      <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:py-2.5">
        {sandbox && <>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void changeTests(false)}>新增測試配送單</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void changeTests(true)}>刪除測試配送單</Button>
        </>}
        <button className="console-button console-button-primary" onClick={() => setChoosingOrderMode(true)} data-testid="new-template">＋ 新增訂單</button>
      </div></header>
      {listTab === "templates" ? <>
      <div className={`dispatch-toolbar ${styles.toolbar}`}><div className="search-box"><Search size={16} aria-hidden="true"/><input value={query} onChange={(event) => { setQuery(event.target.value); setSelectedTemplateIds([]); }} placeholder="搜尋配送單 ID、寄件人、收件人或地址" aria-label="搜尋配送單"/>{query && <button onClick={() => { setQuery(""); setSelectedTemplateIds([]); }} aria-label="清除搜尋">×</button>}</div></div>
      {selectedTemplateIds.length > 0 && <div className={styles.batchBar} role="region" aria-label="批次操作">
        <div className={styles.batchMeta}>
          <span className={styles.batchCount}>已選 <strong>{selectedTemplateIds.length}</strong> 筆</span>
          <button type="button" className={styles.batchClear} onClick={() => setSelectedTemplateIds([])}>取消選取</button>
        </div>
        <div className={styles.batchButtons}>
          <button type="button" className={styles.batchDeleteBtn} onClick={batchDelete}>刪除</button>
          <button type="button" className={styles.batchAssignBtn} onClick={() => openAssignForTemplates(selectedTemplateIds)} data-testid="batch-assign">指派司機</button>
        </div>
      </div>}
      <div className="delivery-table-wrap"><table className="delivery-table template-list-table"><thead><tr><th className="template-select-column"><input type="checkbox" aria-label="全選篩選結果" disabled={!filteredTemplates.length} ref={(input) => { if (input) input.indeterminate = selectedTemplateIds.length > 0 && selectedTemplateIds.length < filteredTemplates.length; }} checked={filteredTemplates.length > 0 && filteredTemplates.length === selectedTemplateIds.length} onChange={(event) => setSelectedTemplateIds(event.target.checked ? filteredTemplates.map((row) => row.id) : [])}/></th><th>配送單 ID</th><th>路線</th><th>寄件公司</th><th>倉庫</th><th>庫存</th><th>客戶</th><th>{selectedDate === today ? "今日派單狀態" : "當日派單狀態"}</th><th>操作</th></tr></thead><tbody>{testTemplates.map(row => <tr key={row.id}>
        <td/><td className="template-order-number">{row.templateId}</td>
        <td><div className="route-cell"><strong>{row.sender} → {row.recipient}</strong><span>{row.address}</span><small>{row.items.map(item => `${item.name} × ${item.quantity}${item.unit ?? ''}`).join('、')}</small></div></td>
        <td>{row.sender}</td><td>{warehouses.find(item => item.id === row.warehouseId)?.name || row.pickupAddress || '—'}</td><td>—</td><td>{row.recipient}</td>
        <td><div className={styles.todayStatusCell}><span className={`status-pill ${dispatchStatusClass(row.status)}`}>{row.status}</span>{row.driver && <small>{driverLabel(row.driver)}</small>}</div></td>
        <td><Button size="sm" variant="ghost" onClick={() => setDetailId(row.id)}>查看</Button></td>
      </tr>)}{filteredTemplates.map((row) => {
        const dayMatches = dateDispatchesByTemplate.get(row.id) ?? [];
        const latestDispatch = dayMatches[0];
        return <tr key={row.id} className={selectedTemplateIds.includes(row.id) ? "template-row-selected" : ""}><td className="template-select-column"><input type="checkbox" aria-label={`選取配送單 ${row.deliveryId || row.id}`} checked={selectedTemplateIds.includes(row.id)} onChange={(event) => setSelectedTemplateIds((selected) => event.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id))}/></td><td className="template-order-number">{row.deliveryId || row.id}</td><td><div className="route-cell"><strong>{row.sender} → {row.recipient}</strong><span>{row.address}</span>{row.items.length > 0 && <small>{row.items.map((item) => `${item.name} × ${item.quantity}${item.unit ?? ""}`).join("、")}</small>}</div></td>
        <td>{row.sender}</td>
        <td>{warehouses.find((item) => item.id === row.warehouseId)?.name || "—"}</td><td>{(row.inventoryIds ?? []).map((id) => { const item = inventory.find((entry) => entry.id === id); return item ? `${item.name} × ${item.quantity ?? 0}${item.unit ?? ""}` : ""; }).filter(Boolean).join("、") || "—"}</td><td>{customers.find((item) => item.id === row.customerId)?.name || "—"}</td>
        <td>{latestDispatch ? <div className={styles.todayStatusCell}><span className={`status-pill ${dispatchStatusClass(latestDispatch.status)}`}>{latestDispatch.status}{dayMatches.length > 1 ? ` ×${dayMatches.length}` : ""}</span>{latestDispatch.driver && <small>{driverLabel(latestDispatch.driver)}</small>}</div> : <span className={styles.undispatchedBadge}>未派單</span>}</td>
        <td><RowActions label={`配送單 ${row.deliveryId} 操作`} open={openMenuId === row.id}
          onToggle={(open) => setOpenMenuId(open ? row.id : null)} actions={[
            { label: '指派', run: () => openAssignForTemplates([row.id]) },
            { label: '列印送貨單', run: () => printDeliveryNote(row) },
            { label: '更改', run: () => setEditingTemplate(row) },
            { label: '刪除', danger: true, run: () => void deleteTemplate(row) },
          ]} /></td></tr>;
      })}</tbody></table>{!testTemplates.length && filteredTemplates.length === 0 && <div className="dispatch-empty"><span>▤</span><strong>{ready ? "沒有配送單" : "載入中…"}</strong><p>永久單列表固定顯示主檔；選日期不會改變此列表。</p><button className="console-button console-button-primary" onClick={() => setChoosingOrderMode(true)}>新增訂單</button></div>}</div>
      <footer className="dispatch-list-footer"><span>顯示 {filteredTemplates.length} / {templates.length} 筆永久單</span><span>派發目標日期：{selectedDate}</span></footer>
      </> : <>
      <div className={`dispatch-toolbar ${styles.toolbar}`}><div className="search-box"><Search size={16} aria-hidden="true"/><input value={completedQuery} onChange={(event) => setCompletedQuery(event.target.value)} placeholder="搜尋派單編號、日期、寄件人、收件人、地址或司機" aria-label="搜尋已完成配送單"/>{completedQuery && <button onClick={() => setCompletedQuery("")} aria-label="清除搜尋">×</button>}</div></div>
      <div className="delivery-table-wrap"><table className="delivery-table template-list-table"><thead><tr><th>派單編號</th><th>日期</th><th>路線</th><th>司機 / 車輛</th><th>狀態</th><th>操作</th></tr></thead><tbody>{filteredCompletedDispatches.map((row) => {
        const vehiclePlate = vehicles.find((vehicle) => vehicle.id === row.vehicleId)?.plate || row.plate || "未選車輛";
        return <tr key={row.id} data-testid={`completed-row-${row.id}`}>
          <td className="template-order-number"><div className="tw:grid tw:gap-0.5"><strong>{row.id}</strong>{row.templateId && <small className="tw:text-xs tw:text-muted-foreground">範本：{row.templateId}</small>}</div></td>
          <td><div className="tw:grid tw:gap-0.5"><span>{row.dispatchDate}</span>{row.time && <small className="tw:text-xs tw:text-muted-foreground">{row.time}</small>}</div></td>
          <td><div className="route-cell"><strong>{row.sender} → {row.recipient}</strong><span>{row.address}</span>{row.items.length > 0 && <small>{row.items.map((item) => `${item.name} × ${item.quantity}${item.unit ?? ""}`).join("、")}</small>}</div></td>
          <td><div className="tw:grid tw:gap-0.5"><span>{driverLabel(row.driver)}</span><small className="tw:text-xs tw:text-muted-foreground">{vehiclePlate}</small></div></td>
          <td><span className={`status-pill ${dispatchStatusClass(row.status)}`}>{row.status}</span></td>
          <td><div className="tw:flex tw:items-center tw:gap-1.5">
            <Button type="button" size="sm" variant="outline" onClick={(event) => { detailTrigger.current = event.currentTarget; setDetailId(row.id); }}>查看詳情</Button>
            <Button asChild size="sm" variant="ghost">
              <Link href={`/onefleet-system-delivery-admin/dispatch/${encodeURIComponent(row.id)}/delivery-note`} aria-label={`列印 ${row.id} 送貨單`}>
                <Printer size={14} />
              </Link>
            </Button>
          </div></td>
        </tr>;
      })}</tbody></table>{filteredCompletedDispatches.length === 0 && <div className="dispatch-empty"><span>✓</span><strong>{completedQuery ? "找不到符合的已完成配送單" : "目前沒有已完成的配送單"}</strong><p>{completedQuery ? "請嘗試其他關鍵字，或清除搜尋條件。" : "當每日派單狀態更新為已完成或已簽收後，將會顯示在此處。"}</p></div>}</div>
      <footer className="dispatch-list-footer"><span>顯示 {filteredCompletedDispatches.length} / {completedDispatches.length} 筆已完成配送單</span><span>跨日期顯示所有已完成紀錄</span></footer>
      </>}
    </section>
    <aside className={`calendar-card ${styles.calendar}`}>
      <header className="calendar-header">
        <div><h3>派單日曆</h3></div>
        <div className="calendar-controls">
          <button onClick={() => changeMonth(-1)} aria-label="上一月">‹</button>
          <button onClick={() => selectDate(today)} title={dateControlTitle} aria-label={dateControlTitle}>
            {selectedDateLabel}
          </button>
          <button onClick={() => changeMonth(1)} aria-label="下一月">›</button>
        </div>
      </header>
      <DispatchCalendar today={today} selectedDate={selectedDate} selectDate={selectDate}
        getDay={getCalendarDay} dotsClassName={styles.dayDots} />
      <div className="calendar-legend">
        {categories.map(({ key, label, color }) => <span key={key}><svg width="6" height="6" viewBox="0 0 6 6" aria-hidden="true"><circle cx="3" cy="3" r="3" fill={color} /></svg>{label}</span>)}
      </div>
      <div className="calendar-summary">
        {categories.map(({ key, label }) => <div key={key}><strong>{totals[key]}</strong><span>{label}</span></div>)}
      </div>
      <div className={styles.dailySection}><header className={styles.dailySectionHeader}><div className={styles.dailySectionTitle}><h4>{selectedDate} 每日派單</h4><span>{matchingDailyRows.length} 單</span></div><div className={styles.dailySectionTools}>{groupedDailyRows.length > 1 && <button type="button" className={styles.expandAllButton} onClick={toggleAllGroups}>{allGroupsExpanded ? "全部收合" : "全部展開"}</button>}<Select value={filter} onValueChange={(value) => { if (value) setFilter(value as (typeof statuses)[number]); }}><SelectTrigger aria-label="篩選每日派單狀態" className="tw:h-8 tw:w-auto tw:min-w-[88px] tw:whitespace-nowrap tw:text-xs"><SelectValue /></SelectTrigger><SelectContent className="tw:w-36 tw:min-w-[136px] tw:max-h-none">{statuses.map((status) => <SelectItem key={status} value={status} className="tw:whitespace-nowrap tw:text-xs">{status}</SelectItem>)}</SelectContent></Select><PlannerButton portal="admin" date={today} defaultDate={selectedDate} onSaved={date => {
        selectDate(date);
        setFilter('全部');
        setMessage({ tone: 'success', text: `${date} 配送順序已儲存` });
        invalidateCache('dispatch:');
        void reloadDailyRows().catch(() => setMessage({ tone: 'error', text: '已儲存排序，請重新整理派單列表。' }));
        if (sandbox) window.dispatchEvent(new Event('onefleet:route-saved'));
      }} /></div></header><div className={styles.driverGroupList}>{groupedDailyRows.map(({ driver, rows }) => {
        const expanded = !collapsedDrivers[driver];
        return <section key={driver} className={styles.driverGroup} data-testid={`driver-group-${driver}`}>
          <button type="button" className={styles.driverGroupHeader} aria-expanded={expanded} onClick={() => setCollapsedDrivers((prev) => ({ ...prev, [driver]: expanded }))}>
            <span className={styles.driverGroupTitle}>
              {expanded ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
              <strong>{driverLabel(driver)}</strong>
            </span>
            <span className={styles.driverGroupCount}>{rows.length} 單</span>
          </button>
          {expanded && <div className={styles.driverGroupBody}>{rows.map((row) => {
            const warehouse = warehouses.find((item) => item.id === (row as ExtendedDispatchRecord).warehouseId);
            return <article key={row.id} className={`calendar-delivery-row calendar-delivery-card ${styles.dailyCard}`} data-testid={`daily-row-${row.id}`}>
              <button type="button" className={styles.detailTrigger} aria-haspopup="dialog" aria-label={`查看每日派單 ${row.id} 詳情`} onClick={(event) => { detailTrigger.current = event.currentTarget; setDetailId(row.id); }} />
              <span className={styles.dailyInfo}>
                <strong>{row.stopSequence && `第 ${row.stopSequence} 站 · `}{row.time} · {row.id}</strong>
                {row.estimatedArrival && <small>預計 {row.estimatedArrival} 抵達</small>}
                <small>取貨地址：{row.pickupAddress || warehouse?.address || '—'}</small>
                <small>送貨地址：{row.address || '—'}</small>
                {row.items.length > 0 ? row.items.map((item, index) => (
                  <small key={`${item.inventoryId || item.name}-${index}`}>
                    貨品：{item.name || '—'} · 重量：{item.weight !== undefined && item.weight !== '' ? (typeof item.weight === 'number' ? `${item.weight} kg` : item.weight) : '—'} · 數量：{item.quantity}{item.unit ? ` ${item.unit}` : ''}
                  </small>
                )) : <small>貨品：— · 重量：— · 數量：—</small>}
              </span>
              <span className={`status-pill tw:self-center ${dispatchStatusClass(row.status)}`}>{row.status}</span>
            </article>;
          })}</div>}
        </section>;
      })}{groupedDailyRows.length === 0 && <p className="calendar-delivery-empty">{matchingDailyRows.length ? "此狀態沒有每日派單" : "當日暫無派單"}</p>}</div></div>
    </aside></div>
    <Dialog open={!!detail} onOpenChange={(open) => { if (!open) setDetailId(null); }}>
      {detail && <DialogContent className="tw:max-w-2xl tw:gap-6 tw:text-sm tw:wrap-anywhere"
        onCloseAutoFocus={(event) => {
          if (detailTrigger.current?.isConnected) {
            event.preventDefault();
            detailTrigger.current.focus();
          }
        }}>
        <DialogHeader>
          <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
            <DialogTitle>每日派單詳情</DialogTitle>
            <Badge tone={isCompletedStatus(detail.status) ? 'success' : detail.status === '已取消' ? 'neutral' : 'info'}>{detail.status}</Badge>
          </div>
          <DialogDescription>{detail.id} · {detail.dispatchDate} · {detail.time}</DialogDescription>
        </DialogHeader>
        <dl className="tw:m-0 tw:grid tw:grid-cols-1 tw:gap-4 tw:sm:grid-cols-2">
          {[
            ['寄件人', detail.sender], ['收件人', detail.recipient],
            ['取貨地址', detail.pickupAddress || detailWarehouse?.address], ['送貨地址', detail.address],
            ['司機', detail.driver ? driverLabel(detail.driver) : '未指派'], ['車輛', vehicles.find((vehicle) => vehicle.id === detail.vehicleId)?.plate || detail.plate || '未選車輛'],
            ['倉庫', detailWarehouse?.name], ['來源範本', detail.templateId],
          ].map(([label, value]) => <div key={label} className="tw:min-w-0">
            <dt className="tw:text-xs tw:text-muted-foreground">{label}</dt>
            <dd className="tw:m-0 tw:mt-1 tw:whitespace-pre-wrap">{value || '—'}</dd>
          </div>)}
        </dl>
        {pickupDiscrepancies(detail, detailWarehouse).map((note) => <small key={note} className="tw:text-xs tw:text-warning">{note}</small>)}
        <section className="tw:grid tw:gap-3 tw:border-0 tw:border-t tw:border-solid tw:border-border tw:pt-4">
          <h3 className="tw:m-0 tw:text-base tw:font-semibold">貨品明細</h3>
          {detail.items.map((item, index) => <div key={`${item.inventoryId || item.name}-${index}`} className="tw:flex tw:items-center tw:justify-between tw:gap-4">
            <div className="tw:grid tw:gap-1">
              <span className="tw:font-medium">{item.name}</span>
              {item.sku && <small className="tw:text-xs tw:text-muted-foreground">{item.sku}</small>}
            </div>
            <span className="tw:font-medium tw:tabular-nums">× {item.quantity} {item.unit}</span>
          </div>)}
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
          {isLocalDispatch(detail.id) ? null : isRowLocked(detail) ? <span className="tw:mr-auto tw:text-xs tw:text-muted-foreground">已取貨 · 不可修改</span> : (
            <Button size="sm" data-testid={`adjust-${detail.id}`} onClick={() => { setDetailId(null); openAssignForRow(detail); }}>調整</Button>
          )}
          {isLocalDispatch(detail.id) ? null : detail.localOnly ? (
            <Button size="sm" variant="outline" onClick={() => { setDetailId(null); void importLocalRow(detail); }}>匯入</Button>
          ) : !isCompletedStatus(detail.status) && detail.status !== '已取消' && !isRowLocked(detail) && (
            <Button size="sm" variant="outline" onClick={() => { setDetailId(null); void cancelDispatch(detail); }}>取消派單</Button>
          )}
        </footer>
      </DialogContent>}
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
            onClick={() => { setChoosingOrderMode(false); setImportingExcel(true); }}
            className="tw:flex tw:flex-col tw:items-center tw:justify-center tw:gap-2 tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-background tw:p-5 tw:text-center tw:cursor-pointer tw:hover:border-primary tw:hover:bg-muted/40 tw:transition-colors"
            data-testid="choose-excel-import"
          >
            <FileSpreadsheet size={24} className="tw:text-primary" />
            <strong className="tw:text-sm">從 Excel 匯入</strong>
            <span className="tw:text-xs tw:text-muted-foreground">自動對接欄位，預覽後批次匯入</span>
          </button>
          <button
            type="button"
            onClick={() => { setChoosingOrderMode(false); setCreatingTemplate(true); }}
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
    {(creatingTemplate || editingTemplate) && <TemplateEditorDialog template={editingTemplate ?? undefined} users={orderUsers} warehouses={warehouses} inventory={inventory} customers={customers} onClose={() => { setCreatingTemplate(false); setEditingTemplate(null); }} onSave={saveTemplateRow}/>}
    <Dialog open={Boolean(confirmState)} onOpenChange={(open) => { if (!open) setConfirmState(null); }}>
      {confirmState && <DialogContent className="tw:max-w-md">
        <DialogHeader>
          <DialogTitle>{confirmState.title}</DialogTitle>
          <DialogDescription>{confirmState.description}</DialogDescription>
        </DialogHeader>
        <footer className="tw:flex tw:justify-end tw:gap-2 tw:pt-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setConfirmState(null)}>取消</Button>
          <Button type="button" size="sm" variant={confirmState.destructive ? "destructive" : "default"} onClick={() => {
            const action = confirmState.onConfirm;
            setConfirmState(null);
            void action();
          }}>{confirmState.confirmLabel ?? "確認"}</Button>
        </footer>
      </DialogContent>}
    </Dialog>
    {assignJobs && <AssignDispatchDialog jobs={assignJobs} drivers={drivers} vehicles={vehicles} inventory={inventory} warehouses={warehouses} defaultDate={selectedDate} onClose={() => setAssignJobs(null)} onSubmit={submitAssignments}/>}
    {loadingDrivers && <p className={styles.assignHint} role="status">正在載入司機…</p>}
    {!resourcesReady && <p className={styles.assignHint} role="status">正在載入倉庫及庫存資料…</p>}
  </section></AdminConsoleShell>;
}

function FloatingPanel({ anchor, close, children, tooltipId }: {
  anchor: HTMLButtonElement; close: () => void; children: ReactNode; tooltipId?: string;
}) {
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
      if (event.key === 'Escape') { anchor.focus(); close(); }
    }
    position();
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [anchor, close]);
  return createPortal(<div ref={ref} id={tooltipId} role={tooltipId ? 'tooltip' : 'group'}
    className={cn('dispatch-popup tw:fixed tw:z-50 tw:rounded-md tw:border tw:border-solid tw:border-border tw:bg-popover tw:shadow-lg',
      tooltipId ? 'vehicle-preview' : 'dispatch-actions tw:grid tw:min-w-24 tw:p-1')}>{children}</div>, document.body);
}

function RowActions({ label, open, onToggle, actions }: {
  label: string; open: boolean; onToggle: (open: boolean) => void;
  actions: { label: string; run: () => void; disabled?: boolean; danger?: boolean }[];
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  return <>
    <Button ref={setAnchor} variant="outline" size="sm" className="dispatch-more tw:w-8 tw:px-0"
      aria-label={label} aria-expanded={open} onClick={() => onToggle(!open)}>
      <Ellipsis size={18}/>
    </Button>
    {open && anchor && <FloatingPanel anchor={anchor} close={() => onToggle(false)}>
      {actions.map(({ label, run, disabled, danger }) =>
        <Button key={label} variant="ghost" size="sm" disabled={disabled}
          className={cn('tw:justify-start', danger && 'tw:text-destructive tw:hover:bg-destructive-soft')}
          onClick={() => { onToggle(false); run(); }}>{label}</Button>)}
    </FloatingPanel>}
  </>;
}

function VehiclePlate({ vehicle }: { vehicle?: FleetVehicle }) {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [failed, setFailed] = useState<string>();
  if (!vehicle) return <span className="unassigned-text">未設定</span>;
  return <>
    <button type="button" className="dispatch-plate" aria-describedby={anchor ? id : undefined}
      onMouseEnter={e => setAnchor(e.currentTarget)} onFocus={e => setAnchor(e.currentTarget)}
      onClick={e => setAnchor(e.currentTarget)} onMouseLeave={() => setAnchor(null)} onBlur={() => setAnchor(null)}>{vehicle.plate}</button>
    {anchor && <FloatingPanel anchor={anchor} tooltipId={id} close={() => setAnchor(null)}>
      {vehicle.imageUrl && failed !== vehicle.imageUrl ? <img src={vehicle.imageUrl} alt={`${vehicle.plate} 車輛照片`} referrerPolicy="no-referrer" onError={() => setFailed(vehicle.imageUrl)}/> :
        <span className="vehicle-no-photo"><Truck size={32}/>暫無車輛照片</span>}
      <strong>{vehicle.plate} · {vehicle.model}</strong>
      <span>{vehicle.type} · {vehicle.status}</span>
      <span>負責司機：{vehicle.driver || '未指派'}</span>
      {vehicle.capacityKg != null && <span>載重：{vehicle.capacityKg} kg</span>}
    </FloatingPanel>}
  </>;
}

function Stat({ label, value, icon, tone = "" }: { label: string; value: number; icon: ReactNode; tone?: string }) { return <article className="dispatch-stat"><span className={`dispatch-stat-icon ${tone}`}>{icon}</span><span><small>{label}</small><strong>{value.toLocaleString("en-US")}</strong></span></article>; }
