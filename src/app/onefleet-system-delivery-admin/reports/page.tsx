"use client";

import { useEffect, useMemo, useState } from "react";
import { AdminConsoleShell } from "@/components/layout/admin-console-shell";
import { DISPATCH_STATUSES, dispatchStatusClass, fetchDispatchDetail, isCompletedStatus, podEvidence, proofExceptions, proofMeta, safeEvidenceSrc, useDispatchFeed, type DispatchDetail, type DispatchStatusFilter, type PodEvidence } from "@/lib/console/dispatch-sync";

const filters = DISPATCH_STATUSES;

export default function ReportsPage() {
  const { rows, message } = useDispatchFeed();
  const [status, setStatus] = useState<DispatchStatusFilter>("全部");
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

  const filtered = useMemo(() => rows.filter((row) => (status === "全部" || row.status === status) && (!query || `${row.id} ${row.templateId} ${row.sender} ${row.recipient} ${row.address} ${row.driver}`.toLowerCase().includes(query.toLowerCase()))), [rows, status, query]);
  const completed = rows.filter((row) => isCompletedStatus(row.status)).length;
  const evidenceCount = rows.filter((row) => isCompletedStatus(row.status) && (row.hasEvidence || row.completionPhoto || row.signature)).length;

  return <AdminConsoleShell title="報表"><section className="console-page"><div className="console-page-heading"><div><span className="console-eyebrow">配送管理</span><h2>報表</h2><p>每日派單及派送結果，包含司機完成時間、送達照片與電子簽名</p></div><a className="console-button" href="/onefleet-system-delivery-admin/dispatch">前往派單</a></div>
    <div className="stats-grid resource-stats"><Stat label="每日派單總數" value={rows.length} icon="▤"/><Stat label="已完成簽收" value={completed} icon="✓" tone="blue"/><Stat label="已有完成憑證" value={evidenceCount} icon="▧" tone="amber"/></div>
    {message && <div className="console-message" role="status">⚠ {message}</div>}
    <section className="dispatch-list-card"><header className="dispatch-card-header"><div><span className="dispatch-card-icon">▤</span><div><h3>配送紀錄</h3><p>{`${filtered.length} 筆紀錄 · 報表以每日派單為單位`}</p></div></div></header>
      <div className="dispatch-toolbar"><div className="search-box"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜尋派單、來源永久單、收件人、地址或司機" aria-label="搜尋配送紀錄"/>{query && <button onClick={() => setQuery("")} aria-label="清除搜尋">×</button>}</div></div>
      <div className="status-tabs" role="tablist" aria-label="每日派單狀態篩選">{filters.map((item) => <button key={item} role="tab" aria-selected={status === item} className={status === item ? "tab-active" : ""} onClick={() => setStatus(item)}>{item}</button>)}</div>
      <div className="delivery-table-wrap"><table className="delivery-table"><thead><tr><th>每日派單／來源</th><th>路線／地址</th><th>狀態</th><th>司機</th><th>排定時間</th><th>完成資料</th></tr></thead><tbody>{filtered.map((row) => <tr key={row.id}><td className="delivery-id">{row.id}<small>{row.templateId || "本機單"}</small></td><td><div className="route-cell"><strong>{row.sender} → {row.recipient}</strong><span>{row.address}</span></div></td><td><span className={`status-pill ${dispatchStatusClass(row.status)}`}>{row.status}</span>{row.localOnly && <span className="status-pill status-pending">本機</span>}</td><td>{row.driver || <span className="unassigned-text">未指派</span>}</td><td><span className="schedule-cell">{row.dispatchDate}<small>{row.time}</small></span></td><td>{isCompletedStatus(row.status) ? <div className="report-evidence">{row.signedAt || row.completedAt ? <small className="report-completed-at">完成時間：{new Date(row.signedAt || row.completedAt || "").toLocaleString("zh-HK")}</small> : null}<button type="button" className="console-button" onClick={() => setPod({ id: row.id })}>查看簽收單</button></div> : <span className="unassigned-text">尚未完成</span>}</td></tr>)}</tbody></table>{filtered.length === 0 && <div className="dispatch-empty"><span>▤</span><strong>沒有符合條件的配送紀錄</strong><p>調整搜尋或狀態條件。</p><button className="console-button console-button-primary" onClick={() => { setStatus("全部"); setQuery(""); }}>清除條件</button></div>}</div>
      <footer className="dispatch-list-footer"><span>顯示 {filtered.length} / {rows.length} 筆每日派單</span><span>完成憑證只屬於各自每日派單</span></footer>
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
          {[["取貨照片", pod.evidence?.pickup], ["送達照片", pod.evidence?.completion], ["收件人簽名", pod.evidence?.signature]].map(([label, src]) => <section key={label}><h3>{label}</h3>{src ? <img alt={label!} src={src} style={{ maxWidth: "100%" }}/> : <span>目前沒有可讀取的紀錄</span>}</section>)}
          {pod.detail.comments?.map((comment, index) => <article key={index}><small>{stamp(comment.at)}</small><p>{comment.text}</p>{safeEvidenceSrc(comment.image) && <img alt="留言圖片" src={safeEvidenceSrc(comment.image)} style={{ maxWidth: "100%" }}/>}</article>)}
        </>}
      </div>
      <footer><button className="console-button" onClick={() => setPod(null)}>關閉</button></footer></section></div>}
  </section></AdminConsoleShell>;
}

const stamp = (at?: string) => at ? new Date(at).toLocaleString("zh-HK") : "—";
function Stat({ label, value, icon, tone = "" }: { label: string; value: number; icon: string; tone?: string }) { return <article className="dispatch-stat"><span className={`dispatch-stat-icon ${tone}`}>{icon}</span><span><small>{label}</small><strong>{value.toLocaleString("zh-HK")}</strong></span></article>; }
