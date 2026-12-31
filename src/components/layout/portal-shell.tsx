"use client";

import Image from "next/image";
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ReactNode, useContext, useEffect, useState } from "react";
import { VerifiedDriverList } from './auth-gate';

type PortalAuth = { account: string; role: string };
export function PortalShell(props: { title: string; active: "home" | "deliveries" | "settings"; children: ReactNode }) {
  const { title, active, children } = props;
  const list = useContext(VerifiedDriverList);
  const [auth, setAuth] = useState<PortalAuth | null>(() => list ? { account: list.account, role: 'Driver' } : null);
  const [ready, setReady] = useState(!!list);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (list) return;
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then(async (response) => response.ok ? await response.json() as PortalAuth : null)
      .then((session) => { if (active) { if (session?.role === "Admin" || session?.role === "Driver") setAuth(session); setReady(true); } })
      .catch(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [list, props.active]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push(auth?.role === "Driver" ? "/login/driver" : "/login");
  }

  if (!ready) return <div className="portal-loading" aria-label="載入中" />;
  if (!auth) return <main className="page-shell"><section className="login-card"><div className="card-inner brand"><h1>尚未登入</h1><p>請先登入 OneFleet 物流管理系統。</p><Link className="submit login-link" href="/login">前往登入</Link></div></section></main>;

  const driver = auth.role === 'Driver';
  const home = driver ? '/driver' : '/';
  const settingsLink = <Link className={`side-link ${active === "settings" ? "is-active" : ""}`} href="/onefleet-system-admin" onClick={() => setDrawerOpen(false)} aria-current={active === "settings" ? "page" : undefined}><span aria-hidden="true">⚙</span><span>設定頁</span></Link>;

  const copyright = <span>© 2026 OneFleet. All rights reserved.</span>;
  return <div className={`portal ${driver ? 'tw:fixed tw:inset-0 tw:overflow-hidden tw:max-sm:pb-[calc(6rem+env(safe-area-inset-bottom))]!' : ''} ${!driver && active === "settings" ? "portal-settings" : ""} ${collapsed ? "portal-sidebar-collapsed" : ""}`}>
    <header className="portal-header">
      {!driver && active === "settings" && <button className="icon-button menu-button" type="button" aria-label="開啟選單" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)}>☰</button>}
      <Link className={`portal-brand ${driver && active === "home" ? "tw:absolute tw:left-1/2 tw:-translate-x-1/2" : ""}`} href={home} onClick={() => setDrawerOpen(false)} aria-label="OneFleet 主頁"><Image src="/onefleet.png" alt="OneFleet" width={112} height={42} priority /></Link>
      {driver && (active === "deliveries" || active === "settings") && <h1 className="tw:absolute tw:left-1/2 tw:-translate-x-1/2 tw:m-0 tw:text-lg tw:sm:text-xl tw:leading-tight tw:font-semibold tw:text-foreground/85">{title}</h1>}
      {!driver && active === "settings" && <h1 className="portal-title">{title}</h1>}
      {!driver && <div className="account-area"><span className="avatar" aria-hidden="true">{auth.account.slice(0, 1).toUpperCase()}</span><span className="account-name">{auth.account}<small>{auth.role}</small></span><Button variant="outline" onClick={logout}>登出</Button></div>}
    </header>

    {!driver && active === "settings" && <aside className={`settings-sidebar ${collapsed ? "sidebar-collapsed" : ""}`} aria-label="設定導覽"><div className="sidebar-heading"><span>設定導覽</span><button className="icon-button collapse-button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "展開側欄" : "收合側欄"}>{collapsed ? "›" : "‹"}</button></div>{settingsLink}</aside>}
    {!driver && active === "settings" && drawerOpen && <><button className="drawer-scrim" aria-label="關閉選單" onClick={() => setDrawerOpen(false)} /><aside className="settings-drawer" aria-label="選單"><div className="drawer-heading"><strong>選單</strong><button className="icon-button" onClick={() => setDrawerOpen(false)} aria-label="關閉選單">×</button></div>{settingsLink}</aside></>}

    <div key={list?.path} className={`portal-main ${driver ? 'tw:max-sm:overflow-y-auto tw:overscroll-y-contain tw:[scrollbar-width:none] tw:[&::-webkit-scrollbar]:hidden tw:scroll-pb-[calc(5rem+env(safe-area-inset-bottom))]' : ''}`}>
      <main className={`portal-content ${!driver && active === "settings" ? "settings-content" : "home-content"} ${driver ? 'tw:grid-cols-1' : ''}`}>{children}</main>
      {driver && <footer className="portal-footer tw:max-sm:hidden tw:mb-[calc(5rem+env(safe-area-inset-bottom))]">{copyright}</footer>}
    </div>
    <div className={driver ? 'tw:max-sm:hidden' : 'portal-footer'}>
    <nav className="bottom-nav" aria-label="主要導覽"><Link href={home} className={`bottom-nav-link ${active === "home" ? "nav-active" : ""}`} aria-current={active === "home" ? "page" : undefined}><span aria-hidden="true">⌂</span><span>主頁</span></Link>
      <Link href={driver ? '/driver/deliveries' : '/deliveries'} className={`bottom-nav-link ${active === "deliveries" ? "nav-active" : ""}`} aria-current={active === "deliveries" ? "page" : undefined}><span aria-hidden="true">▤</span><span>配送單</span></Link>
      <Link href={driver ? '/driver/settings' : '/onefleet-system-admin'} className={`bottom-nav-link ${active === "settings" ? "nav-active" : ""}`} aria-current={active === "settings" ? "page" : undefined}><span aria-hidden="true">⚙</span><span>設定</span></Link></nav>
      {!driver && copyright}
    </div>
  </div>;
}
