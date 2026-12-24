import { PortalShell } from "@/components/layout/portal-shell";

export default function SettingsPage() {
  return <PortalShell title="設定頁" active="settings"><section className="content-panel"><div className="settings-page-heading"><div><span className="eyebrow">ADMINISTRATION</span><h2>設定頁</h2><p>管理您的系統管理員帳戶偏好設定。</p></div></div><div className="settings-section"><h3>帳戶資訊</h3><p>目前使用瀏覽器本機儲存的展示帳戶。</p><div className="settings-row"><span>角色</span><strong>系統管理員</strong></div></div></section></PortalShell>;
}
