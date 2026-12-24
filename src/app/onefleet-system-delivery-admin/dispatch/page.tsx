"use client";

import { ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Ellipsis, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AdminConsoleShell } from "@/components/layout/admin-console-shell";
import { type DeliveryTemplate } from "@/lib/console/deliveries";
import { loadFleet, type FleetVehicle } from "@/lib/console/vehicles";
import { DISPATCH_STATUSES, dispatchStatusClass, fetchDispatchRows, isCompletedStatus, mergeDispatchRows, pushDispatchRows, readLocalRows, forgetLocalRows, type DispatchRecord } from "@/lib/console/dispatch-sync";
import { AssignDispatchDialog, jobFromRow, jobFromTemplate } from "./AssignDispatchDialog";
import { TemplateEditorDialog } from "./TemplateEditorDialog";
import { useCatalogSync, useDispatchResources, useTemplateCatalog } from "./lib/use-dispatch-catalogs";
import { isRowLocked, type AssignJobInput, type ExtendedDispatchRecord } from "./lib/dispatch-types";
import { pickupDiscrepancies } from "./lib/dispatch-validation";
import styles from "./dispatch.module.css";

const statuses = DISPATCH_STATUSES;
const todayValue = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`; };
type Message = { text: string; tone: "success" | "error" };

export default function DispatchPage() {
  const [drivers, setDrivers] = useState<string[]>([]);
  const [orderUsers, setOrderUsers] = useState<{ account: string; name: string; company: string; active: number; role: string }[]>([]);
  const [currentAccount, setCurrentAccount] = useState("");
  const today = useMemo(() => todayValue(), []);
  const { templates, ready, error: templateError, saveTemplates, refreshTemplates } = useTemplateCatalog();
  const { warehouses, inventory, customers, ready: resourcesReady, error: resourceError, refresh: refreshResources } = useDispatchResources();
  const [dailyDispatches, setDailyDispatches] = useState<DispatchRecord[]>([]);
  const [vehicles, setVehicles] = useState<FleetVehicle[]>([]);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([]);
  const [editingTemplate, setEditingTemplate] = useState<DeliveryTemplate | null>(null);
  const [creatingTemplate, setCreatingTemplate] = useState(false);
  const [assignJobs, setAssignJobs] = useState<AssignJobInput[] | null>(null);
  const [filter, setFilter] = useState<(typeof statuses)[number]>("全部");
  const [dailyPage, setDailyPage] = useState(1);
  const [query, setQuery] = useState("");
  const [selectedDate, setSelectedDate] = useState(today);
  const [month, setMonth] = useState(() => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), 1); });
  const [message, setMessage] = useState<Message | null>(null);
  const [loadingDrivers, setLoadingDrivers] = useState(true);
  const [driversError, setDriversError] = useState("");

  useEffect(() => {
    let active = true;
    fetch('/api/users', { cache: 'no-store' }).then(response => response.json()).then(({ users, current }) => {
      if (!active) return;
      setDrivers(users ? users.filter((user: { active: number; role: string }) => user.active && user.role === 'Driver').map((user: { account: string }) => user.account) : []);
      setOrderUsers(users ?? []);
      setCurrentAccount(current ?? '');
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

  useCatalogSync(async () => { await Promise.all([refreshTemplates(), refreshResources()]); });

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

  const filteredTemplates = useMemo(() => templates.filter((row) => `${row.deliveryId ?? ""} ${row.id} ${row.sender} ${row.recipient} ${row.address} ${row.items.map((item) => item.name).join(" ")}`.toLowerCase().includes(query.toLowerCase())), [templates, query]);
  const matchingDailyRows = dailyDispatches.filter((row) => row.dispatchDate === selectedDate && (filter === "全部" || row.status === filter));
  const dailyPageCount = Math.max(1, Math.ceil(matchingDailyRows.length / 3));
  const safeDailyPage = Math.min(dailyPage, dailyPageCount);
  const selectedRows = matchingDailyRows.slice((safeDailyPage - 1) * 3, safeDailyPage * 3);
  const monthPrefix = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`;
  const monthDispatches = dailyDispatches.filter((row) => row.dispatchDate.startsWith(monthPrefix));
  const completed = monthDispatches.filter((row) => isCompletedStatus(row.status)).length;
  const unassigned = monthDispatches.filter((row) => !row.driver && row.status !== "已取消").length;
  const inProgress = monthDispatches.filter((row) => ["已分配", "已取貨", "運送中", "已送達"].includes(row.status)).length;
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const firstOffset = (new Date(month.getFullYear(), month.getMonth(), 1).getDay() + 6) % 7;
  const monthLabel = new Intl.DateTimeFormat("zh-HK", { year: "numeric", month: "long" }).format(month);
  const dateRows = Array.from({ length: daysInMonth }, (_, index) => { const day = index + 1; const date = `${monthPrefix}-${String(day).padStart(2, "0")}`; return { day, date, count: dailyDispatches.filter((row) => row.dispatchDate === date && row.status !== "已取消").length }; });

  async function saveTemplateRow(row: DeliveryTemplate) {
    const exists = templates.some((item) => item.id === row.id);
    const next = exists ? templates.map((item) => item.id === row.id ? row : item) : [row, ...templates];
    try {
      await saveTemplates(next);
      setMessage({ text: exists ? `已更新配送單：${row.deliveryId || row.id}` : `訂單已建立：${row.id}`, tone: 'success' });
      setCreatingTemplate(false);
      setEditingTemplate(null);
      setSelectedTemplateIds([]);
      return true;
    } catch (error) {
      setMessage({ text: `儲存失敗：${error instanceof Error ? error.message : '請檢查網絡。'}`, tone: 'error' });
      return false;
    }
  }

  function duplicateFor(templateIds: string[]) {
    return dailyDispatches.filter((row) => templateIds.includes(row.templateId) && row.dispatchDate === selectedDate && row.status !== "已取消");
  }

  function openAssignForTemplates(ids: string[]) {
    const rows = templates.filter((row) => ids.includes(row.id) && row.active);
    if (!rows.length) return;
    if (duplicateFor(rows.map((row) => row.id)).length && !window.confirm(`所選配送單在 ${selectedDate} 已有派單，仍要加派嗎？`)) return;
    setAssignJobs(rows.map(jobFromTemplate));
  }

  function openAssignForRow(row: DispatchRecord) {
    if (isRowLocked(row)) { setMessage({ text: `${row.id} 已取貨，不可再修改派單。`, tone: 'error' }); return; }
    setAssignJobs([jobFromRow(row as ExtendedDispatchRecord)]);
  }

  async function submitAssignments(rows: ExtendedDispatchRecord[]) {
    const ok = await commitRows(rows, rows.length > 1 ? `已指派 ${rows.length} 張配送單至 ${selectedDate}` : `已更新 ${rows[0].id}`);
    if (ok) { setAssignJobs(null); setSelectedTemplateIds([]); }
    return ok;
  }

  async function deleteTemplate(row: DeliveryTemplate) {
    if (!window.confirm(`確定刪除配送單「${row.deliveryId || row.id}」？`)) return;
    if (!window.confirm("再次確認：永久刪除後無法復原。若已有每日派單，其歷史快照會保留。仍要刪除嗎？")) return;
    try {
      await saveTemplates(templates.filter((item) => item.id !== row.id));
      setSelectedTemplateIds((ids) => ids.filter((id) => id !== row.id));
      setOpenMenuId(null);
      setMessage({ text: `已刪除配送單：${row.deliveryId || row.id}`, tone: 'success' });
    } catch (error) {
      setMessage({ text: `刪除失敗：${error instanceof Error ? error.message : '請檢查網絡。'}`, tone: 'error' });
    }
  }

  async function batchDelete() {
    if (!selectedTemplateIds.length) return;
    if (!window.confirm(`確定刪除已選的 ${selectedTemplateIds.length} 張配送單？`)) return;
    if (!window.confirm("再次確認：永久刪除後無法復原。已建立的每日派單快照仍會保留。")) return;
    try {
      await saveTemplates(templates.filter((row) => !selectedTemplateIds.includes(row.id)));
      setSelectedTemplateIds([]);
      setOpenMenuId(null);
      setMessage({ text: "已批次刪除配送單", tone: 'success' });
    } catch (error) {
      setMessage({ text: `批次刪除失敗：${error instanceof Error ? error.message : '請檢查網絡。'}`, tone: 'error' });
    }
  }

  async function cancelDispatch(row: DispatchRecord) {
    if (isCompletedStatus(row.status) || row.status === "已取消" || isRowLocked(row)) return;
    if (!window.confirm(`取消 ${row.id} 這筆當日派單？永久單不會受影響。`)) return;
    const timestamp = new Date().toISOString();
    await commitRows([{ ...row, status: "已取消", cancelledAt: timestamp, updatedAt: timestamp } as DispatchRecord], `已取消 ${row.id}`);
  }

  async function importLocalRow(row: DispatchRecord) {
    if (!window.confirm(`將本機派單 ${row.id} 匯入伺服器？伺服器上已有的同號派單不會被覆寫。`)) return;
    try {
      await pushDispatchRows([row], true);
      forgetLocalRows([row.id]);
      await reloadDailyRows();
      setMessage({ text: `已匯入 ${row.id} 並清理本機資料`, tone: 'success' });
    } catch (error) { setMessage({ text: error instanceof Error ? `匯入失敗：${error.message}` : "匯入失敗，請檢查網絡。", tone: 'error' }); }
  }

  function changeMonth(delta: number) { setMonth((value) => new Date(value.getFullYear(), value.getMonth() + delta, 1)); }
  const catalogError = templateError || resourceError;

  return <AdminConsoleShell title="派單"><section className="console-page dispatch-page" data-testid="dispatch-page">
    <div className="console-page-heading"><div><div className="dispatch-title-row"><h2>派單</h2><span className="dispatch-tag">配送單</span></div><p>訂單主檔管理與每日派發</p></div><button className="console-button console-button-primary" onClick={() => setCreatingTemplate(true)} data-testid="new-template">＋ 新增訂單</button></div>
    <div className="stats-grid"><Stat label="永久單" value={templates.length} icon="▤"/><Stat label="本月待指派" value={unassigned} icon="◷" tone="amber"/><Stat label="本月進行中" value={inProgress} icon="⇢" tone="blue"/></div>
    {catalogError && <div className={`console-message ${styles.messageError}`} role="alert" data-testid="catalog-error">資料載入失敗：{catalogError}<button onClick={() => void Promise.all([refreshTemplates(), refreshResources()])} aria-label="重試">重試</button></div>}
    {message && <div className={`console-message ${message.tone === "error" ? styles.messageError : ""}`} role={message.tone === "error" ? "alert" : "status"} data-testid="dispatch-message">{message.tone === "success" ? "✓ " : "⚠ "}{message.text}<button onClick={() => setMessage(null)} aria-label="關閉提示">×</button></div>}
    <div className="dispatch-workspace"><section className="dispatch-list-card"><header className="dispatch-card-header"><div><span className="dispatch-card-icon">▤</span><div><h3>配送單列表</h3><p>{filteredTemplates.length} 筆 · 啟用 {templates.filter((item) => item.active).length} · 停用 {templates.filter((item) => !item.active).length}</p></div></div></header>
      <div className="dispatch-toolbar"><div className="search-box"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => { setQuery(event.target.value); setSelectedTemplateIds([]); }} placeholder="搜尋配送單 ID、寄件人、收件人或地址" aria-label="搜尋配送單"/>{query && <button onClick={() => { setQuery(""); setSelectedTemplateIds([]); }} aria-label="清除搜尋">×</button>}</div>{selectedTemplateIds.length > 0 && <div className="template-batch-actions"><span>已選 {selectedTemplateIds.length} 筆</span><button type="button" className="console-button" onClick={() => openAssignForTemplates(selectedTemplateIds)} data-testid="batch-assign">批次指派</button><button type="button" className="console-button template-delete-button" onClick={batchDelete}>批次刪除</button></div>}<button className="console-button console-button-primary toolbar-add" onClick={() => setCreatingTemplate(true)}>＋ 新增</button></div>
      <div className="delivery-table-wrap"><table className="delivery-table template-list-table"><thead><tr><th className="template-select-column"><input type="checkbox" aria-label="全選篩選結果" disabled={!filteredTemplates.length} ref={(input) => { if (input) input.indeterminate = selectedTemplateIds.length > 0 && selectedTemplateIds.length < filteredTemplates.length; }} checked={filteredTemplates.length > 0 && filteredTemplates.length === selectedTemplateIds.length} onChange={(event) => setSelectedTemplateIds(event.target.checked ? filteredTemplates.map((row) => row.id) : [])}/></th><th>配送單 ID</th><th>路線</th><th>寄件公司</th><th>倉庫</th><th>庫存</th><th>客戶</th><th>操作</th></tr></thead><tbody>{filteredTemplates.map((row) => <tr key={row.id} className={selectedTemplateIds.includes(row.id) ? "template-row-selected" : ""}><td className="template-select-column"><input type="checkbox" aria-label={`選取配送單 ${row.deliveryId || row.id}`} checked={selectedTemplateIds.includes(row.id)} onChange={(event) => setSelectedTemplateIds((selected) => event.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id))}/></td><td className="template-order-number">{row.deliveryId || row.id}</td><td><div className="route-cell"><strong>{row.sender} → {row.recipient}</strong><span>{row.address}</span>{row.items.length > 0 && <small>{row.items.map((item) => `${item.name} × ${item.quantity}${item.unit ?? ""}`).join("、")}</small>}</div></td>
        <td>{row.sender}</td>
        <td>{warehouses.find((item) => item.id === row.warehouseId)?.name || "—"}</td><td>{(row.inventoryIds ?? []).map((id) => { const item = inventory.find((entry) => entry.id === id); return item ? `${item.name} × ${item.quantity ?? 0}${item.unit ?? ""}` : ""; }).filter(Boolean).join("、") || "—"}</td><td>{customers.find((item) => item.id === row.customerId)?.name || "—"}</td>
        <td><RowActions label={`配送單 ${row.deliveryId} 操作`} open={openMenuId === row.id}
          onToggle={(open) => setOpenMenuId(open ? row.id : null)} actions={[
            { label: '指派', disabled: !row.active, run: () => openAssignForTemplates([row.id]) },
            { label: '更改', run: () => setEditingTemplate(row) },
            { label: '刪除', danger: true, run: () => void deleteTemplate(row) },
          ]} /></td></tr>)}</tbody></table>{filteredTemplates.length === 0 && <div className="dispatch-empty"><span>▤</span><strong>{ready ? "沒有永久單" : "載入中…"}</strong><p>永久單列表固定顯示主檔；選日期不會改變此列表。</p><button className="console-button console-button-primary" onClick={() => setCreatingTemplate(true)}>新增訂單</button></div>}</div>
      <footer className="dispatch-list-footer"><span>顯示 {filteredTemplates.length} / {templates.length} 筆永久單</span><span>派發目標日期：{selectedDate}</span></footer>
    </section>
    <aside className="calendar-card"><header className="calendar-header"><div><h3>派單日曆</h3><p>{monthDispatches.length} 張本月每日派單</p></div><div className="calendar-controls"><button onClick={() => changeMonth(-1)} aria-label="上一月">‹</button><button onClick={() => { setMonth(new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, 1)); setSelectedDate(today); setDailyPage(1); }}>今天</button><button onClick={() => changeMonth(1)} aria-label="下一月">›</button></div></header><div className="calendar-month-label">{monthLabel}</div><div className="calendar-grid" role="grid" aria-label={monthLabel}><div className="calendar-weekdays">{["一","二","三","四","五","六","日"].map((day) => <span key={day}>{day}</span>)}</div><div className="calendar-days">{Array.from({ length: firstOffset }, (_, index) => <span className="calendar-blank" key={`blank-${index}`}/>)}{dateRows.map(({ day, date, count }) => <button key={date} className={`calendar-day ${selectedDate === date ? "day-selected" : ""} ${date === today ? "day-today" : ""}`} onClick={() => { setSelectedDate(date); setDailyPage(1); }} aria-label={`${date}，${count} 張每日派單`} aria-pressed={selectedDate === date}><span>{day}</span>{count > 0 && <i className="calendar-dots">{Array.from({ length: Math.min(count, 4) }, (_, index) => <b key={index}/>)}</i>}</button>)}</div></div>
      <div className="calendar-legend"><span><i className="legend-dot legend-blue"/>已派車</span><span><i className="legend-dot legend-amber"/>待指派</span><span><i className="legend-dot legend-green"/>已簽收</span></div><div className="calendar-summary"><div><strong>{monthDispatches.filter((item) => item.driver).length}</strong><span>已派車</span></div><div><strong>{unassigned}</strong><span>待指派</span></div><div><strong>{completed}</strong><span>已簽收</span></div></div>
      <div className="calendar-deliveries"><header className="daily-dispatch-heading"><h4>{selectedDate} 每日派單</h4><div className="daily-dispatch-tools"><span>{matchingDailyRows.length} 筆</span><label className="daily-filter-control"><span className="sr-only">篩選每日派單狀態</span><select value={filter} onChange={(event) => { setFilter(event.target.value as (typeof statuses)[number]); setDailyPage(1); }} aria-label="篩選每日派單狀態">{statuses.map((status) => <option key={status} value={status}>{status}</option>)}</select></label></div></header><div className="calendar-delivery-list">{selectedRows.map((row) => {
        const warehouse = warehouses.find((item) => item.id === (row as ExtendedDispatchRecord).warehouseId);
        const discrepancies = pickupDiscrepancies(row, warehouse);
        const locked = isRowLocked(row);
        return <article key={row.id} className="calendar-delivery-row" data-testid={`daily-row-${row.id}`}><span><strong>{row.time} · {row.id}</strong><small>{row.sender} → {row.recipient} · 來源 {row.templateId}</small><small>{row.driver || "未指派"} · {vehicles.find((vehicle) => vehicle.id === row.vehicleId)?.plate || "未選車輛"} · {row.items.map((item) => `${item.name} × ${item.quantity}`).join("、") || "未填貨品"}</small>{warehouse && <small>倉庫：{warehouse.name}</small>}{discrepancies.length > 0 && <small className={styles.pickupDiscrepancy} role="note">⚠ {discrepancies.join("；")}</small>}</span><span className="daily-row-actions"><i className={`status-pill ${dispatchStatusClass(row.status)}`}>{row.status}</i>{row.localOnly && <i className="status-pill status-pending">本機</i>}{locked ? <span className={styles.lockedNote}>已取貨 · 不可修改</span> : <button onClick={() => openAssignForRow(row)} data-testid={`adjust-${row.id}`}>調整</button>}{row.localOnly ? <button onClick={() => void importLocalRow(row)}>匯入</button> : !isCompletedStatus(row.status) && row.status !== "已取消" && !locked && <button onClick={() => void cancelDispatch(row)}>取消</button>}</span></article>;
      })}{selectedRows.length === 0 && <p className="calendar-delivery-empty">{matchingDailyRows.length ? "此狀態沒有每日派單" : "當日暫無派單"}</p>}{matchingDailyRows.length > 3 && <nav className="daily-pagination" aria-label="每日派單分頁"><button type="button" disabled={safeDailyPage <= 1} onClick={() => setDailyPage((page) => Math.max(1, page - 1))}>上一頁</button><span>第 {safeDailyPage} / {dailyPageCount} 頁</span><button type="button" disabled={safeDailyPage >= dailyPageCount} onClick={() => setDailyPage((page) => Math.min(dailyPageCount, page + 1))}>下一頁</button></nav>}</div></div>
    </aside></div>
    {(creatingTemplate || editingTemplate) && <TemplateEditorDialog template={editingTemplate ?? undefined} users={orderUsers} currentAccount={currentAccount} warehouses={warehouses} inventory={inventory} customers={customers} onClose={() => { setCreatingTemplate(false); setEditingTemplate(null); }} onSave={saveTemplateRow}/>}
    {assignJobs && <AssignDispatchDialog jobs={assignJobs} drivers={drivers} vehicles={vehicles} inventory={inventory} warehouses={warehouses} defaultDate={selectedDate} onClose={() => setAssignJobs(null)} onSubmit={submitAssignments}/>}
    {loadingDrivers && <p className={styles.assignHint} role="status">正在載入司機…</p>}
    {driversError && <p className={styles.fieldError} role="alert">{driversError} 指派前請重新整理。</p>}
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

function Stat({ label, value, icon, tone = "" }: { label: string; value: number; icon: string; tone?: string }) { return <article className="dispatch-stat"><span className={`dispatch-stat-icon ${tone}`}>{icon}</span><span><small>{label}</small><strong>{value.toLocaleString("en-US")}</strong></span></article>; }
