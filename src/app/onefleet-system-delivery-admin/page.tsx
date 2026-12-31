"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Activity, AlertTriangle, Check, Clock3, MapPin, MoreVertical, Navigation, Package, Search, Truck } from "lucide-react";
import { AdminConsoleShell } from "@/components/layout/admin-console-shell";
import { loadFleet, type FleetVehicle } from "@/lib/console/vehicles";
import { dispatchStatusClass, isCompletedStatus, isPendingStatus, isTransitStatus, useDispatchFeed, type DispatchRecord } from "@/lib/console/dispatch-sync";

const OverviewMap = dynamic(() => import("./overview-map"), { ssr: false, loading: () => <div className="overview-map-loading">載入 OpenStreetMap…</div> });
const filters = ["全部", "待處理", "運送中", "已送達", "已簽收", "異常"] as const;
type GpsLocation = { plate: string; latitude: number; longitude: number; timestamp: number | null; address: string };
type TrackPoint = { latitude: number; longitude: number; timestamp: string; speed: number | null };
type TrackResponse = { points: TrackPoint[]; error?: string };
type Row = DispatchRecord & { rowKey: string; date: string };

const matchesTab = (row: Row, tab: (typeof filters)[number]) => tab === "全部"
  || (tab === "待處理" && isPendingStatus(row.status))
  || (tab === "運送中" && isTransitStatus(row.status))
  || (tab === "已送達" && row.status === "已送達")
  || (tab === "已簽收" && isCompletedStatus(row.status))
  || (tab === "異常" && !row.driver);

export default function DeliveryAdminOverview() {
  const { rows: dispatches, message, ready } = useDispatchFeed();
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [vehicles, setVehicles] = useState<FleetVehicle[]>([]);
  const [locations, setLocations] = useState<GpsLocation[]>([]);
  const [track, setTrack] = useState<TrackPoint[]>([]);
  const [gpsError, setGpsError] = useState("");
  const [trackLoading, setTrackLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [areaFilter, setAreaFilter] = useState("全部地區");
  const [tableQuery, setTableQuery] = useState("");
  const [filter, setFilter] = useState<(typeof filters)[number]>("全部");
  const [selectedId, setSelectedId] = useState("");
  const [detailRow, setDetailRow] = useState<Row | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState(() => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`; });

  useEffect(() => {
    // Local rows may share an id with the server row; the suffix keeps React keys unique.
    void loadFleet().then(setVehicles).catch(() => setGpsError('無法載入車輛資料'));
    const onVehiclesUpdate = () => void loadFleet().then(setVehicles).catch(() => setGpsError('無法載入車輛資料'));
    window.addEventListener("onefleet:vehicles-updated", onVehiclesUpdate);
    return () => window.removeEventListener("onefleet:vehicles-updated", onVehiclesUpdate);
  }, []);
  useEffect(() => {
    const refreshLocations = async () => {
      try {
        const response = await fetch("/api/gps/locations", { cache: "no-store" });
        const data = await response.json() as { locations?: GpsLocation[]; error?: string };
        if (!response.ok) throw new Error(data.error || "GPS 位置查詢失敗。");
        setLocations(data.locations ?? []); setGpsError(""); setLastUpdated(new Date());
      } catch (error) { setGpsError(error instanceof Error ? error.message : "GPS 服務暫時無法使用。"); }
    };
    void refreshLocations();
    window.addEventListener("focus", refreshLocations);
    const timer = window.setInterval(() => { void refreshLocations(); }, 15000);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refreshLocations); };
  }, []);

  const deliveries = useMemo<Row[]>(() => {
    const occurrences = new Map<string, number>();
    return dispatches.map((row) => {
      const identity = row.id || JSON.stringify([row.dispatchDate, row.time, row.sender, row.recipient, row.address]);
      const occurrence = occurrences.get(identity) ?? 0;
      occurrences.set(identity, occurrence + 1);
      return { ...row, date: row.dispatchDate, rowKey: `${identity}:${occurrence}` };
    }).sort((a, b) => (b.dispatchDate || "").localeCompare(a.dispatchDate || ""));
  }, [dispatches]);

  const todayRows = useMemo(() => deliveries.filter((row) => row.date === selectedDate), [deliveries, selectedDate]);
  const completedRows = todayRows.filter((row) => isCompletedStatus(row.status));
  const onTimeCount = completedRows.filter((row) => !(row.deliveredAt || row.completedAt) || new Date(row.deliveredAt || row.completedAt || "").getTime() <= new Date(`${row.date}T${row.time || "23:59"}`).getTime()).length;
  const delayedCount = completedRows.length - onTimeCount;
  const selectedDispatch = deliveries.find((row) => row.id === selectedId) ?? deliveries.find((row) => row.status === "運送中") ?? deliveries[0];
  const points = useMemo(() => locations.flatMap((location) => {
    const vehicle = vehicles.find((item) => (item.gpsPlateNumber || item.plate).replaceAll(" ", "").toLowerCase() === location.plate.replaceAll(" ", "").toLowerCase());
    return vehicle ? [{ id: vehicle.id, label: location.address || "位置已回報", lat: location.latitude, lng: location.longitude, driver: vehicle.driver, status: "GPS 在線", plate: vehicle.plate }] : [];
  }), [locations, vehicles]);
  const selectedVehicle = vehicles.find((vehicle) => vehicle.id === selectedId);
  useEffect(() => {
    if (!selectedVehicle?.gpsDeviceId) { setTrack([]); return; }
    const controller = new AbortController();
    setTrackLoading(true);
    fetch(`/api/gps/track?deviceId=${encodeURIComponent(selectedVehicle.gpsDeviceId)}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => { const data = await response.json() as TrackResponse; if (!response.ok) throw new Error(data.error || "軌跡查詢失敗。"); setTrack(data.points); })
      .catch((error: unknown) => { if (!(error instanceof DOMException && error.name === "AbortError")) setTrack([]); })
      .finally(() => { if (!controller.signal.aborted) setTrackLoading(false); });
    return () => controller.abort();
  }, [selectedVehicle?.gpsDeviceId]);
  const selected = selectedDispatch;

  const tableRows = useMemo(() => deliveries.filter((row) => {
    const text = `${row.id} ${row.sender} ${row.recipient} ${row.address} ${row.driver}`.toLowerCase();
    const rowArea = row.address?.split(/[\s,，]/)[0] ?? "";
    const matchesArea = areaFilter === "全部地區" || rowArea === areaFilter;
    return matchesTab(row, filter) && matchesArea && (!tableQuery || text.includes(tableQuery.toLowerCase())) && (!query || text.includes(query.toLowerCase()));
  }), [deliveries, filter, areaFilter, tableQuery, query]);
  const statusCount = (tab: (typeof filters)[number]) => deliveries.filter((row) => matchesTab(row, tab)).length;
  const pct = completedRows.length ? Math.round(onTimeCount / completedRows.length * 100) : 0;

  return <AdminConsoleShell title="車隊調度監控中心" eyebrow="調度管理系統"><section className="console-page overview-page">
    <section className="overview-kpis" aria-label="數據概覽">
      <Kpi icon={<Package size={17}/>} label="今日總派單" value={todayRows.length} badge={`${completedRows.length} 已簽收`} detail={`運送中 ${todayRows.filter((row) => isTransitStatus(row.status)).length} · 待處理 ${todayRows.filter((row) => isPendingStatus(row.status)).length}`} tone="blue"/>
      <Kpi icon={<Truck size={17}/>} label="GPS 在線車輛" value={points.length} badge="808GPS" detail={`已設定裝置 ${vehicles.filter((vehicle) => vehicle.gpsDeviceId).length} 輛`} tone="info"/>
      <Kpi icon={<Check size={17}/>} label="準時簽收率" value={`${pct}%`} badge={completedRows.length ? (pct >= 95 ? "達標" : "未達標") : "尚無簽收資料"} detail={`準時 ${onTimeCount} 單 · 延誤 ${delayedCount} 單`} tone="success"/>
      <Kpi icon={<AlertTriangle size={17}/>} label="GPS 未設定車輛" value={vehicles.filter((vehicle) => !vehicle.gpsDeviceId).length} badge="需留意" detail={`${vehicles.filter((vehicle) => vehicle.gpsDeviceId).length} 輛已連結裝置`} tone="warning"/>
    </section>

    <section className="overview-monitor"><article className="overview-panel overview-map-panel"><header className="overview-panel-heading"><div><h3><MapPin size={15}/> OpenStreetMap 即時車隊與路線</h3><p>{gpsError || (points.length ? `${points.length} 輛車有有效 GPS 定位` : vehicles.some((vehicle) => vehicle.gpsDeviceId) ? "等待 808GPS 車輛位置" : "請先在車輛資料設定 GPS Device ID")}{lastUpdated ? ` · 更新 ${lastUpdated.toLocaleTimeString("zh-HK", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : ""}</p></div></header><div className="overview-map-frame"><OverviewMap points={points} selectedId={selectedId} onSelect={setSelectedId} simpleTiles={false} track={track}/>{points.length === 0 && <div className="map-no-gps"><MapPin size={19}/><strong>{gpsError ? "808GPS 暫時無法提供位置" : "目前沒有可繪製的 GPS 座標"}</strong><span>{gpsError || (vehicles.some((vehicle) => vehicle.gpsDeviceId) ? "請確認裝置已在線且車牌與 808GPS 登記一致。" : "請先到車輛管理設定 GPS Device ID。")}</span></div>}</div><footer className="overview-map-footer"><span><i className="map-legend-dot"/> {points.length} 輛 GPS 車輛</span><span>© OpenStreetMap contributors</span></footer></article>
      <aside className="overview-panel overview-route-panel"><header className="overview-panel-heading"><div><h3><Navigation size={15}/> 車輛即時位置與軌跡</h3><p>{selectedVehicle ? `${selectedVehicle.plate} · ${selectedVehicle.driver}` : `目前共有 ${points.length} 輛 GPS 在線車輛`}</p></div><span className={`status-pill ${selectedVehicle ? "status-transit" : "status-pending"}`}>{selectedVehicle ? "已選車輛" : "等待選取"}</span></header>{selectedVehicle ? <><div className="overview-driver-card"><strong>{selectedVehicle.plate} · {selectedVehicle.model}</strong><span>{selectedVehicle.driver} · {selectedVehicle.gpsDeviceId || "未設定 GPS Device ID"}</span><small>{points.find((point) => point.id === selectedVehicle.id)?.label || "目前沒有可用位置"}</small></div><div className="overview-stops"><article className="overview-stop"><span className="overview-stop-index">GPS</span><div><strong>最新回報位置</strong><span>{points.find((point) => point.id === selectedVehicle.id) ? "車輛位置已顯示於地圖" : "無有效定位，請檢查裝置狀態及登記車牌"}</span><small>{lastUpdated ? `最後查詢 ${lastUpdated.toLocaleTimeString("zh-HK")}` : "尚未成功連線"}</small></div></article><article className="overview-stop"><span className="overview-stop-index">↗</span><div><strong>最近兩小時軌跡</strong><span>{trackLoading ? "正在查詢 808GPS…" : `${track.length} 個軌跡點`}</span><small>軌跡顯示於地圖藍線</small></div></article></div><footer className="overview-gps-summary"><span><Activity size={14}/> GPS 回傳摘要</span><strong>{gpsError || (trackLoading ? "正在載入軌跡…" : `${track.length} 個軌跡點`)}</strong><small>位置每 15 秒更新；點擊 marker 查詢最近兩小時軌跡。</small></footer></> : points.length > 0 ? <div className="overview-online-list">{points.map((point) => <button key={point.id} type="button" className="overview-online-item" onClick={() => setSelectedId(point.id)}><span className="map-legend-dot"/><strong>{point.plate}</strong>{point.driver && <span>{point.driver}</span>}</button>)}</div> : <div className="overview-empty">地圖會顯示所有有有效 GPS 位置的車輛。</div>}</aside></section>

    <section className="overview-table-panel"><header className="overview-table-heading"><div><h3><Truck size={16}/> 即時派單列表</h3>{(!ready || message) && <p>{ready ? message : "讀取派單資料中"}</p>}</div><div className="overview-table-tools"><label className="overview-search table-search"><Search size={14}/><input value={tableQuery} onChange={(event) => setTableQuery(event.target.value)} placeholder="搜尋派單" aria-label="搜尋派單列表"/></label><div className="overview-filters"><label className="overview-search"><Search size={14}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜尋單號、車牌、司機或客戶" aria-label="全域搜尋"/></label><select aria-label="地區或車隊篩選" value={areaFilter} onChange={(event) => setAreaFilter(event.target.value)}><option>全部地區</option>{[...new Set(deliveries.map((row) => row.address?.split(/[\s,，]/)[0]).filter(Boolean))].map((area) => <option key={area}>{area}</option>)}</select><input type="date" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} aria-label="派單日期"/></div></div></header><div className="status-tabs overview-status-tabs" role="tablist" aria-label="派單狀態篩選">{filters.map((tab) => <button key={tab} type="button" role="tab" aria-selected={filter === tab} className={filter === tab ? "tab-active" : ""} onClick={() => setFilter(tab)}>{tab}<span className="overview-tab-count">{statusCount(tab)}</span></button>)}</div><div className="delivery-table-wrap"><table className="delivery-table overview-delivery-table"><thead><tr><th>單號</th><th>客戶名稱</th><th>起點／終點</th><th>車牌／司機</th><th>當前狀態／POD</th><th>派單時間／更新時間</th><th>操作</th></tr></thead><tbody>{tableRows.map((row) => <tr key={row.rowKey} onClick={() => { setSelectedId(row.id); setDetailRow(row); }} className={selected?.rowKey === row.rowKey ? "overview-row-selected" : ""}><td className="delivery-id" title={row.id}>{row.id}{row.localOnly && <small>本機單</small>}</td><td>{row.recipient}</td><td><div className="route-cell"><strong>{row.sender} → {row.recipient}</strong><span>{row.address}</span></div></td><td><span className="driver-cell"><Truck size={13}/>{row.driver || "未指派"}</span><small className="overview-vehicle-missing">{vehicles.find((vehicle) => vehicle.id === row.vehicleId)?.plate || row.plate || "未選車輛"}</small></td><td><span className={`status-pill ${dispatchStatusClass(row.status)}`}>{row.status}</span><small className="overview-pod">簽名 {row.signature ? "已附" : "—"} · 相片 {row.completionPhoto ? "已附" : "—"}</small></td><td><span className="schedule-cell">{row.date}<small>{row.time}{row.deliveredAt || row.completedAt ? ` · ${new Date(row.deliveredAt || row.completedAt || "").toLocaleTimeString("zh-HK", { hour: "2-digit", minute: "2-digit" })}` : " · 更新時間未提供"}</small></span></td><td onClick={(event) => event.stopPropagation()}><OverviewRowActions id={row.id} open={openMenuId === row.rowKey} onToggle={(open) => setOpenMenuId(open ? row.rowKey : null)} onDetail={() => setDetailRow(row)} onTrack={() => { setSelectedId(row.id); document.querySelector(".overview-monitor")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}/></td></tr>)}</tbody></table>{tableRows.length === 0 && <div className="dispatch-empty"><Clock3 size={22}/><strong>沒有符合條件的派單</strong><p>請調整篩選條件或搜尋文字。</p></div>}</div></section>
    {detailRow && <DispatchDetailModal row={detailRow} vehiclePlate={vehicles.find((vehicle) => vehicle.id === detailRow.vehicleId)?.plate || detailRow.plate || "未選車輛"} onClose={() => setDetailRow(null)} />}
  </section></AdminConsoleShell>;
}

function OverviewRowActions({ id, open, onToggle, onDetail, onTrack }: { id: string; open: boolean; onToggle: (open: boolean) => void; onDetail: () => void; onTrack: () => void }) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !menuRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menu = menuRef.current;
    const top = Math.min(rect.bottom + 4, window.innerHeight - menu.offsetHeight - 8);
    const left = Math.max(8, rect.right - menu.offsetWidth);
    menu.style.top = `${Math.max(8, top)}px`;
    menu.style.left = `${left}px`;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!triggerRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) onToggle(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onToggle(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, onToggle]);
  return <>
    <button ref={triggerRef} type="button" className="console-button dispatch-more tw:w-8 tw:px-0" aria-label={`派單 ${id} 操作`} aria-expanded={open} onClick={() => onToggle(!open)}>
      <MoreVertical size={16}/>
    </button>
    {open && createPortal(
      <div ref={menuRef} role="menu" className="dispatch-popup tw:fixed tw:z-50 tw:grid tw:min-w-28 tw:rounded-md tw:border tw:border-solid tw:border-border tw:bg-popover tw:p-1 tw:shadow-lg">
        <button role="menuitem" type="button" className="overview-menu-item" onClick={() => { onToggle(false); onDetail(); }}>詳情</button>
        <button role="menuitem" type="button" className="overview-menu-item" onClick={() => { onToggle(false); onTrack(); }}>軌跡</button>
      </div>,
      document.body
    )}
  </>;
}

function DispatchDetailModal({ row, vehiclePlate, onClose }: { row: Row; vehiclePlate: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="overview-modal-backdrop" role="dialog" aria-modal="true" aria-label={`派單 ${row.id} 詳情`} onClick={onClose}>
      <div className="overview-modal" onClick={(event) => event.stopPropagation()}>
        <header className="overview-modal-header">
          <div>
            <h3>派單詳情</h3>
            <p>{row.id}</p>
          </div>
          <button type="button" className="overview-modal-close" aria-label="關閉" onClick={onClose}>×</button>
        </header>
        <div className="overview-modal-body">
          <div className="overview-modal-row"><span>當前狀態</span><strong><span className={`status-pill ${dispatchStatusClass(row.status)}`}>{row.status}</span></strong></div>
          <div className="overview-modal-row"><span>寄件人</span><strong>{row.sender || "—"}</strong></div>
          <div className="overview-modal-row"><span>收件人 / 客戶</span><strong>{row.recipient || "—"}</strong></div>
          <div className="overview-modal-row"><span>派送地址</span><strong>{row.address || "—"}</strong></div>
          <div className="overview-modal-row"><span>司機</span><strong>{row.driver || "未指派"}</strong></div>
          <div className="overview-modal-row"><span>車牌</span><strong>{vehiclePlate}</strong></div>
          <div className="overview-modal-row"><span>派單時間</span><strong>{row.date} {row.time || ""}</strong></div>
          <div className="overview-modal-row"><span>更新時間</span><strong>{row.deliveredAt || row.completedAt ? new Date(row.deliveredAt || row.completedAt || "").toLocaleString("zh-HK") : "未提供"}</strong></div>
          <div className="overview-modal-row"><span>POD</span><strong>簽名 {row.signature ? "已附" : "—"} · 相片 {row.completionPhoto ? "已附" : "—"}</strong></div>
        </div>
        <footer className="overview-modal-footer">
          <Link href="/onefleet-system-delivery-admin/dispatch" className="console-button" onClick={onClose}>前往派單管理</Link>
          <button type="button" className="console-button" onClick={onClose}>關閉</button>
        </footer>
      </div>
    </div>,
    document.body
  );
}

function Kpi({ icon, label, value, badge, detail, tone }: { icon: React.ReactNode; label: string; value: number | string; badge: string; detail: string; tone: string }) { return <article className="overview-kpi"><div className="overview-kpi-top"><span className={`overview-kpi-icon ${tone}`}>{icon}</span><span className={`console-pill tone-${tone === "warning" ? "warning" : tone === "success" ? "success" : "info"}`}>{badge}</span></div><small>{label}</small><strong>{value}</strong><p>{detail}</p></article>; }
