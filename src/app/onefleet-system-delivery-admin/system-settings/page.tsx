"use client";

import { useEffect, useState } from "react";
import { AdminConsoleShell } from "@/components/layout/admin-console-shell";

const tabs = ["一般設定", "API Key", "垃圾桶"] as const;
type SettingsTab = (typeof tabs)[number];
type SettingRow = { title: string; description: string; fields: { key: string; label: string; placeholder: string; type?: string }[] };
const rows: Record<SettingsTab, SettingRow[]> = {
  "一般設定": [
    { title: "公司資料", description: "公司名稱及聯絡資料", fields: [{ key: "company", label: "公司名稱", placeholder: "請輸入公司名稱" }, { key: "contact", label: "聯絡電話或電郵", placeholder: "請輸入聯絡資料" }] },
    { title: "時區", description: "系統日期與時間顯示", fields: [{ key: "timezone", label: "時區", placeholder: "例如：Asia/Hong_Kong" }] },
    { title: "語言", description: "管理介面預設語言", fields: [{ key: "language", label: "語言", placeholder: "繁體中文" }] },
    { title: "通知設定", description: "配送狀態及到期提醒", fields: [{ key: "notifications", label: "通知電郵", placeholder: "輸入接收通知的電郵地址", type: "email" }] },
  ],
  "API Key": [{ title: "808GPS", description: "808GPS 服務 API 串接設定", fields: [] }],
  "垃圾桶": [{ title: "垃圾桶管理", description: "已刪除項目及清理設定", fields: [{ key: "retention", label: "保留天數", placeholder: "例如：30" }] }],
};
const storageKey = "onefleet-system-settings";

export default function SystemSettingsPage() {
  const [activeTab, setActiveTab] = useState<SettingsTab>("一般設定");
  const [openRow, setOpenRow] = useState("公司資料");
  const [savedValues, setSavedValues] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [gps, setGps] = useState<{baseUrl: string; account: string; videoPort: string; configured: boolean} | null>(null);
  const [videoStatus, setVideoStatus] = useState<'檢查中' | '已連線' | '未連線' | '無法檢查'>('檢查中');
  useEffect(() => {
    if (activeTab !== 'API Key' || !gps) return;
    const controller = new AbortController();
    async function checkVideo() {
      try {
        const response = await fetch('/api/gps/settings?check=video', {
          headers: { 'X-OneFleet-Settings': '1' }, cache: 'no-store', signal: controller.signal,
        });
        const data = await response.json();
        if (!controller.signal.aborted) setVideoStatus(!response.ok ? '無法檢查' : data.connected ? '已連線' : '未連線');
      } catch { if (!controller.signal.aborted) setVideoStatus('無法檢查'); }
    }
    void checkVideo();
    const timer = window.setInterval(checkVideo, 30000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [activeTab, gps]);
  const [gpsError, setGpsError] = useState('');
  const [saving, setSaving] = useState(false);
  const gpsConfigured = gps?.configured ?? null;
  const [toast, setToast] = useState<{ text: string; kind: "success" | "error" } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/gps/settings', { headers: { 'X-OneFleet-Settings': '1' }, cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (response.ok) setGps(data); else setGpsError(data.error);
      }).catch(() => { if (!controller.signal.aborted) setGpsError('無法讀取 GPS 設定。'); });
    return () => controller.abort();
  }, []);
  async function saveGps(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setSaving(true);
    try {
      const response = await fetch('/api/gps/settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OneFleet-Settings': '1' },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      const data = await response.json();
      if (!response.ok) { setToast({ text: data.error, kind: 'error' }); return; }
      setVideoStatus('檢查中');
      setGps(data);
      form.reset();
      setToast({ text: '808GPS 已儲存至 .env.local，下次查詢生效。', kind: 'success' });
    } catch { setToast({ text: '未能確認儲存結果，請重新整理。', kind: 'error' }); }
    finally { setSaving(false); }
  }
  useEffect(() => {
    Promise.resolve().then(() => {
      try { const raw = window.localStorage.getItem(storageKey); if (raw) setSavedValues(JSON.parse(raw) as Record<string, string>); }
      catch { setToast({ text: "讀取設定失敗，請檢查瀏覽器儲存空間。", kind: "error" }); }
    });
  }, []);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(null), 3200); return () => window.clearTimeout(timer); }, [toast]);
  const selectTab = (tab: SettingsTab) => { if (tab !== activeTab) setVideoStatus('檢查中'); setActiveTab(tab); setOpenRow(rows[tab][0]?.title ?? ""); setDraft({}); setToast(null); };
  const cancelEdit = (row: SettingRow) => { const clean: Record<string, string> = {}; row.fields.forEach((field) => { clean[field.key] = savedValues[field.key] ?? ""; }); setDraft((current) => ({ ...current, ...clean })); setToast({ text: "已取消變更。", kind: "success" }); };
  const saveRow = (event: React.FormEvent<HTMLFormElement>, row: SettingRow) => { event.preventDefault(); try { const next = { ...savedValues }; row.fields.forEach((field) => { next[field.key] = draft[field.key] ?? ""; }); window.localStorage.setItem(storageKey, JSON.stringify(next)); setSavedValues(next); setToast({ text: `${row.title}已成功儲存。`, kind: "success" }); } catch { setToast({ text: "儲存失敗，請檢查瀏覽器儲存空間後重試。", kind: "error" }); } };

  return <AdminConsoleShell title="系統設定"><section className="console-page settings-page"><header className="settings-page-header"><span className="settings-breadcrumb">系統管理</span><h2>系統設定</h2><p>管理配送後台的基本資料、API 金鑰及已刪除項目</p></header>
    <div className="settings-tabs" role="tablist" aria-label="系統設定分類">{tabs.map((tab) => <button className={`settings-tab${activeTab === tab ? " is-active" : ""}`} type="button" role="tab" aria-selected={activeTab === tab} key={tab} onClick={() => selectTab(tab)}>{tab}</button>)}</div>
    <div role="tabpanel" className="settings-content">{activeTab === "垃圾桶" && <div className="settings-trash-card"><div className="settings-table-head"><span>項目</span><span>刪除日期</span><span>操作</span></div><div className="settings-empty"><span className="settings-empty-icon">♲</span><strong>垃圾桶是空的</strong><p>已刪除的項目會顯示在這裡。</p></div></div>}
      {activeTab !== "垃圾桶" && <div className={`settings-groups${activeTab === "API Key" ? " api-groups" : ""}`}>{rows[activeTab].map((row) => { const expanded = openRow === row.title; const configured = activeTab === "API Key" && gpsConfigured === true; return <section className={`settings-accordion-item${expanded ? " is-open" : ""}`} key={row.title}><button className="settings-accordion-trigger" type="button" aria-expanded={expanded} onClick={() => setOpenRow(expanded ? "" : row.title)}><span className="settings-trigger-icon">{activeTab === "API Key" ? "⌘" : "⚙"}</span><span className="settings-trigger-copy"><strong>{row.title}</strong><small>{row.description}</small></span>{activeTab === "API Key" && <span className={`settings-connection ${configured ? "configured" : ""}`}>{gpsError ? "無法讀取" : gpsConfigured === null ? "檢查中" : configured ? "已設定" : "未設定"}</span>}<span className={`settings-accordion-chevron${expanded ? " expanded" : ""}`} aria-hidden="true" /></button>
        {expanded && activeTab === 'API Key' && (gps ? (
          <form className="settings-form" onSubmit={saveGps} key={JSON.stringify(gps)}>
            <div className="settings-fields">
              <label className="settings-field">GPS URL<span className="settings-input-wrap"><input name="baseUrl" type="url" required defaultValue={gps.baseUrl} placeholder="https://console.onefleet.hk" /></span></label>
              <label className="settings-field">登入帳戶<span className="settings-input-wrap"><input name="account" required autoComplete="off" defaultValue={gps.account} /></span></label>
              <label className="settings-field">登入密碼<span className="settings-input-wrap"><input name="password" type="password" autoComplete="new-password" required={!gps.configured} placeholder={gps.configured ? '••••••••••••' : '請輸入密碼'} title={gps.configured ? '留空保留原密碼' : '請輸入密碼'} /></span></label>
              <label className="settings-field">
                <span>視訊伺服器 Port <span role="status" className={`settings-connection ${videoStatus === '已連線' ? 'configured' : ''}`} style={videoStatus === '未連線' ? { color: '#b91c1c', background: '#fef2f2' } : undefined} title={`檢查已儲存的主機 ${gps.baseUrl}，TCP Port ${gps.videoPort}。不代表視訊可播放。`}>視訊{videoStatus}</span></span>
                <span className="settings-input-wrap"><input name="videoPort" type="number" min={1} max={65535} step={1} required defaultValue={gps.videoPort} /></span>
              </label>
            </div>
            <p>儲存至本機 .env.local。更改主機或帳戶時須重新輸入密碼。「已設定」不代表登入成功。</p>
            <div className="settings-form-actions"><button type="reset" disabled={saving} className="console-button">取消</button><button type="submit" disabled={saving} className="console-button console-button-primary">{saving ? '儲存中…' : '儲存設定'}</button></div>
          </form>
        ) : <p className="settings-form">{gpsError || '讀取設定中…'}</p>)}
        {expanded && activeTab !== "API Key" && <form className="settings-form" onSubmit={(event) => saveRow(event, row)}><div className="settings-fields">{row.fields.map((field) => <label className="settings-field" key={field.key}>{field.label}<span className="settings-input-wrap"><input type={field.type ?? "text"} value={draft[field.key] ?? savedValues[field.key] ?? ""} placeholder={field.placeholder} onChange={(event) => setDraft((current) => ({ ...current, [field.key]: event.target.value }))} /></span></label>)}</div><div className="settings-form-actions"><button type="button" className="console-button" onClick={() => cancelEdit(row)}>取消</button><button type="submit" className="console-button console-button-primary">儲存</button></div></form>}
      </section>; })}</div>}
    </div>{toast && <div className={`settings-toast ${toast.kind}`} role="status" aria-live="polite"><span>{toast.kind === "success" ? "✓" : "!"}</span>{toast.text}<button type="button" aria-label="關閉提示" onClick={() => setToast(null)}>×</button></div>}</section></AdminConsoleShell>;
}
