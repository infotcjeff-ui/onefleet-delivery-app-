"use client";

import { ConsoleToast } from "@/components/layout/console-toast";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock, FileText, Image as ImageIcon, Percent, Search, Truck, User, XCircle } from "lucide-react";
import { AdminConsoleShell } from "@/components/layout/admin-console-shell";
import { DISPATCH_STATUSES, dispatchStatusClass, fetchDispatchDetail, isCompletedStatus, isPendingStatus, isTransitStatus, podEvidence, proofExceptions, proofMeta, safeEvidenceSrc, useDispatchFeed, type DispatchDetail, type DispatchStatusFilter, type PodEvidence } from "@/lib/console/dispatch-sync";

const filters = DISPATCH_STATUSES;
const UNASSIGNED_DRIVER = "__UNASSIGNED__";

export default function ReportsPage() {
  const { rows, message } = useDispatchFeed();
  const [status, setStatus] = useState<DispatchStatusFilter>("全部");
  const [driverFilter, setDriverFilter] = useState("");
  const [query, setQuery] = useState("");
  const [pod, setPod] = useState<{ id: string; detail?: DispatchDetail; evidence?: PodEvidence; error?: string } | null>(null);

  useEffect(() => {
    if (!pod || pod.detail || pod.evidence || pod.error) return;
    let active = true;
    fetchDispatchDetail(pod.id)
      .then((detail) => { if (active) setPod((current) => current?.id === detail.id ? { id: detail.id, detail, evidence: podEvidence(detail) } : current); })
      .catch((error) => { if (active) setPod((current) => current?.id === pod.id ? { ...current, error: error instanceof Error ? error.message : "無法讀取簽收資料" } : current); });
    return () => { active = false; };
  }, [pod]);

  const driverOptions = useMemo(() => {
    const names = new Set<string>();
    let hasUnassigned = false;
    for (const row of rows) {
      const name = row.driver?.trim();
      if (name) names.add(name);
      else hasUnassigned = true;
    }
    return { names: [...names].sort((a, b) => a.localeCompare(b, "zh-HK")), hasUnassigned };
  }, [rows]);

  const scopedRows = useMemo(() => {
    if (!driverFilter) return rows;
    if (driverFilter === UNASSIGNED_DRIVER) return rows.filter((row) => !row.driver?.trim());
    return rows.filter((row) => row.driver?.trim() === driverFilter);
  }, [rows, driverFilter]);

  const stats = useMemo(() => {
    const total = scopedRows.length;
    const completed = scopedRows.filter((row) => isCompletedStatus(row.status)).length;
    const cancelled = scopedRows.filter((row) => row.status === "已取消").length;
    const transit = scopedRows.filter((row) => isTransitStatus(row.status) || row.status === "已送達").length;
    const pending = scopedRows.filter((row) => isPendingStatus(row.status)).length;
    const evidenceCount = scopedRows.filter((row) => isCompletedStatus(row.status) && (row.hasEvidence || row.completionPhoto || row.signature)).length;
    const activeTotal = total - cancelled;
    const successRate = activeTotal > 0 ? ((completed / activeTotal) * 100).toFixed(1) : "0.0";
    const evidenceRate = completed > 0 ? ((evidenceCount / completed) * 100).toFixed(1) : "0.0";
    return { total, completed, cancelled, transit, pending, evidenceCount, successRate, evidenceRate };
  }, [scopedRows]);

  const filtered = useMemo(
    () => scopedRows.filter((row) => (status === "全部" || row.status === status) && (!query || `${row.id} ${row.templateId} ${row.sender} ${row.recipient} ${row.address} ${row.driver}`.toLowerCase().includes(query.toLowerCase()))),
    [scopedRows, status, query]
  );

  const selectedDriverLabel = driverFilter === UNASSIGNED_DRIVER ? "未指派" : driverFilter || "全部司機";

  return <AdminConsoleShell title="報表" eyebrow="配送管理" subtitle="每日派單及派送結果，包含司機完成時間、送達照片與電子簽名"><section className="console-page">
    <div className="stats-grid resource-stats">
      <Stat label={driverFilter ? `${selectedDriverLabel} 派單總數` : "每日派單總數"} value={stats.total} icon={<FileText size={19}/>}/>
      <Stat label="已完成簽收" value={stats.completed} icon={<CheckCircle2 size={19}/>} tone="blue"/>
      <Stat label="派送成功率" value={`${stats.successRate}%`} icon={<Percent size={19}/>} tone="blue"/>
      <Stat label="已有完成憑證" value={stats.evidenceCount} icon={<ImageIcon size={19}/>} tone="amber"/>
    </div>
    {driverFilter && (
      <section className="dispatch-list-card tw:p-4" aria-label="司機派送詳細統計">
        <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3 tw:mb-3">
          <div className="tw:flex tw:items-center tw:gap-2">
            <span className="dispatch-card-icon"><User size={17}/></span>
            <div>
              <h3 className="tw:text-sm tw:font-semibold">{selectedDriverLabel} 派送統計</h3>
              <p className="tw:text-xs tw:opacity-70">成功率計算方式：已完成 ÷（總派單 − 已取消）</p>
            </div>
          </div>
          <button type="button" className="console-button" onClick={() => setDriverFilter("")}>返回全部司機</button>
        </div>
        <div className="tw:grid tw:grid-cols-2 sm:tw:grid-cols-3 lg:tw:grid-cols-6 tw:gap-3">
          <MiniStat label="總派單數" value={stats.total} icon={<FileText size={15}/>}/>
          <MiniStat label="已完成" value={stats.completed} icon={<CheckCircle2 size={15}/>}/>
          <MiniStat label="運送中／已送達" value={stats.transit} icon={<Truck size={15}/>}/>
          <MiniStat label="待處理／已分配" value={stats.pending} icon={<Clock size={15}/>}/>
          <MiniStat label="已取消" value={stats.cancelled} icon={<XCircle size={15}/>}/>
          <MiniStat label="憑證覆蓋率" value={`${stats.evidenceRate}%`} icon={<ImageIcon size={15}/>}/>
        </div>
      </section>
    )}
    {message && <ConsoleToast text={message} tone="error" />}
    <section className="dispatch-list-card"><header className="dispatch-card-header"><div><span className="dispatch-card-icon"><FileText size={17}/></span><div><h3>配送紀錄</h3></div></div></header>
      <div className="dispatch-toolbar tw:flex tw:flex-wrap tw:gap-3 tw:items-center">
        <div className="search-box tw:flex-1 tw:min-w-[220px]"><Search size={16} aria-hidden="true"/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜尋派單、來源永久單、收件人、地址或司機" aria-label="搜尋配送紀錄"/>{query && <button onClick={() => setQuery("")} aria-label="清除搜尋">×</button>}</div>
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm">
          <User size={15} aria-hidden="true"/>
          <select
            value={driverFilter}
            onChange={(event) => setDriverFilter(event.target.value)}
            aria-label="篩選司機"
            className="tw:border tw:border-slate-200 tw:rounded-lg tw:px-3 tw:py-2 tw:bg-white tw:text-sm"
          >
            <option value="">全部司機</option>
            {driverOptions.names.map((name) => <option key={name} value={name}>{name}</option>)}
            {driverOptions.hasUnassigned && <option value={UNASSIGNED_DRIVER}>未指派</option>}
          </select>
        </label>
      </div>
      <div className="status-tabs" role="tablist" aria-label="每日派單狀態篩選">{filters.map((item) => <button key={item} role="tab" aria-selected={status === item} className={status === item ? "tab-active" : ""} onClick={() => setStatus(item)}>{item}</button>)}</div>
      <div className="delivery-table-wrap"><table className="delivery-table"><thead><tr><th>每日派單／來源</th><th>路線／地址</th><th>狀態</th><th>司機</th><th>排定時間</th><th>完成資料</th></tr></thead><tbody>{filtered.map((row) => <tr key={row.id}><td className="delivery-id">{row.id}<small>{row.templateId || "本機單"}</small></td><td><div className="route-cell"><strong>{row.sender} → {row.recipient}</strong><span>{row.address}</span></div></td><td><span className={`status-pill ${dispatchStatusClass(row.status)}`}>{row.status}</span>{row.localOnly && <span className="status-pill status-pending">本機</span>}</td><td>{row.driver || <span className="unassigned-text">未指派</span>}</td><td><span className="schedule-cell">{row.dispatchDate}<small>{row.time}</small>{row.stopSequence && <small>第 {row.stopSequence} 站{row.estimatedArrival && ` · 預計 ${row.estimatedArrival} 抵達`}</small>}</span></td><td>{isCompletedStatus(row.status) ? <div className="report-evidence">{row.signedAt || row.completedAt ? <small className="report-completed-at">完成時間：{new Date(row.signedAt || row.completedAt || "").toLocaleString("zh-HK")}</small> : null}<button type="button" className="console-button" onClick={() => setPod({ id: row.id })}>查看簽收單</button></div> : <span className="unassigned-text">尚未完成</span>}</td></tr>)}</tbody></table>{filtered.length === 0 && <div className="dispatch-empty"><FileText size={22}/><strong>沒有符合條件的配送紀錄</strong><p>調整搜尋、司機或狀態條件。</p><button className="console-button console-button-primary" onClick={() => { setStatus("全部"); setDriverFilter(""); setQuery(""); }}>清除條件</button></div>}</div>
      <footer className="dispatch-list-footer"><span>顯示 {filtered.length} / {scopedRows.length} 筆每日派單</span><span>完成憑證只屬於各自每日派單</span></footer>
    </section>
    {pod && <div className="console-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPod(null); }}><section className="console-modal" role="dialog" aria-modal="true" aria-labelledby="pod-title"><header><div><h3 id="pod-title">電子簽收單 POD</h3><p>{pod.id} · 取貨／送達照片與簽名由伺服器提供</p></div><button onClick={() => setPod(null)} aria-label="關閉">×</button></header>
      <div className="resource-detail-body">
        {pod.error && <p role="alert">{pod.error}</p>}
        {!pod.detail && !pod.error && <p>載入簽收資料…</p>}
        {pod.detail && <>
          <div className="resource-detail-row"><span>收件人</span><strong>{pod.detail.recipient}</strong></div>
          <div className="resource-detail-row"><span>地址</span><strong>{pod.detail.address}</strong></div>
          <div className="resource-detail-row"><span>司機</span><strong>{pod.detail.driver || "—"}</strong></div>
          <div className="resource-detail-row"><span>取貨時間</span><strong>{stamp(pod.detail.pickedUpAt || pod.detail.events?.pickup?.at)}</strong></div>
          <div className="resource-detail-row"><span>送達時間</span><strong>{stamp(pod.evidence?.deliveredAt)}</strong></div>
          <div className="resource-detail-row"><span>簽收時間</span><strong>{stamp(pod.evidence?.signedAt)}</strong></div>
          {(() => {
            const exceptions = proofExceptions(pod.detail);
            return exceptions.length ? <section><h3>憑證異常</h3><ul>{exceptions.map((item, index) => <li key={index} role="alert">{item.label}：{item.message}</li>)}</ul></section> : null;
          })()}
          {(() => {
            const meta = proofMeta(pod.detail);
            return meta.length ? <section><h3>憑證來源</h3>{meta.map(({ stage, proof }) => <div className="resource-detail-row" key={stage}><span>{stage}</span><strong>{[proof.receipt && `收據 ${proof.receipt}`, proof.source && `來源 ${proof.source}`, proof.eventId && `事件 ${proof.eventId}`, proof.capturedAt && `拍攝 ${stamp(proof.capturedAt)}`, proof.submittedAt && `提交 ${stamp(proof.submittedAt)}`, proof.receivedAt && `接收 ${stamp(proof.receivedAt)}`, proof.syncedAt && `同步 ${stamp(proof.syncedAt)}`, proof.reason && `原因 ${proof.reason}`].filter(Boolean).join(" · ") || "—"}</strong></div>)}</section> : null;
          })()}
          {[["取貨照片", pod.evidence?.pickup], ["送達照片", pod.evidence?.completion], ["收件人簽名", pod.evidence?.signature]].map(([label, src]) => <section key={label}><h3>{label}</h3>{src ? <img alt={label!} src={src} className="tw:max-w-full"/> : <span>目前沒有可讀取的紀錄</span>}</section>)}
          {pod.detail.comments?.map((comment, index) => <article key={index}><small>{stamp(comment.at)}</small><p>{comment.text}</p>{safeEvidenceSrc(comment.image) && <img alt="留言圖片" src={safeEvidenceSrc(comment.image)} className="tw:max-w-full"/>}</article>)}
        </>}
      </div>
      <footer><button className="console-button" onClick={() => setPod(null)}>關閉</button></footer></section></div>}
  </section></AdminConsoleShell>;
}

const stamp = (at?: string) => at ? new Date(at).toLocaleString("zh-HK") : "—";
function Stat({ label, value, icon, tone = "" }: { label: string; value: number | string; icon: React.ReactNode; tone?: string }) { return <article className="dispatch-stat"><span className={`dispatch-stat-icon ${tone}`}>{icon}</span><span><small>{label}</small><strong>{typeof value === "number" ? value.toLocaleString("zh-HK") : value}</strong></span></article>; }
function MiniStat({ label, value, icon }: { label: string; value: number | string; icon: React.ReactNode }) { return <div className="tw:flex tw:items-center tw:gap-2 tw:rounded-lg tw:border tw:border-slate-200 tw:bg-slate-50 tw:px-3 tw:py-2"><span className="tw:text-slate-500">{icon}</span><div className="tw:min-w-0"><div className="tw:text-xs tw:text-slate-500 tw:truncate">{label}</div><div className="tw:text-sm tw:font-semibold">{typeof value === "number" ? value.toLocaleString("zh-HK") : value}</div></div></div>; }
