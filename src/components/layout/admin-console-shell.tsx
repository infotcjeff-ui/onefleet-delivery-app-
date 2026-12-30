"use client";

import { ConsoleToastProvider } from "./console-toast";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ChevronDown, LayoutDashboard, Package, ClipboardList, Warehouse, Boxes, ContactRound, Truck, ShieldCheck, FileText, Users, Settings, ChartNoAxesCombined, Menu, X, LogOut, type LucideIcon } from "lucide-react";
import { ADMIN_MENU, type AdminMenuGroup, type AdminMenuItem, type AdminMenuLink } from "@/lib/console/admin-menu";
import { ANIMATION_EASE, MODAL_FADE, SIDEBAR_DRAWER_DURATION } from "@/lib/console/design-tokens";
import { useBrandLogo } from "@/lib/console/use-brand-logo";
import { clearClientSession, fetchClientSession, peekClientSession, type ClientSession } from "@/lib/auth-session-client";

type Auth = { account: string; role: string };
type Group = string | null;
const iconMap: Record<string, LucideIcon> = { LayoutDashboard, Package, ClipboardList, Warehouse, Boxes, ContactRound, Truck, ShieldCheck, FileText, Users, Settings, ChartNoAxesCombined };

type ShellHeaderMeta = { eyebrow: string; title: string; subtitle: string };
type ShellTitleContext = { setHeader: (meta: Partial<ShellHeaderMeta>) => void } | null;
const ShellTitle = createContext<ShellTitleContext>(null);

const BASE = "/onefleet-system-delivery-admin";
const TITLE_BY_PATH: Record<string, string> = {
  [BASE]: "車隊調度監控中心",
  [`${BASE}/dispatch`]: "派單",
  [`${BASE}/warehouse`]: "倉庫",
  [`${BASE}/warehouse/inventory`]: "庫存",
  [`${BASE}/customers`]: "客戶",
  [`${BASE}/vehicle`]: "車輛管理",
  [`${BASE}/vehicle/add`]: "新增車輛",
  [`${BASE}/vehicle/insurance`]: "車輛保險",
  [`${BASE}/vehicle/insurance/add`]: "車輛保險",
  [`${BASE}/vehicle/licence`]: "車輛牌簿",
  [`${BASE}/vehicle/licence/add`]: "車輛牌簿",
  [`${BASE}/reports`]: "報表",
  [`${BASE}/users`]: "使用者管理",
  [`${BASE}/system-settings`]: "系統設定",
};

export function adminTitleForPath(pathname: string): string {
  if (TITLE_BY_PATH[pathname]) return TITLE_BY_PATH[pathname];
  if (/^\/onefleet-system-delivery-admin\/vehicle\/[^/]+\/edit$/.test(pathname)) return "編輯車輛";
  if (/^\/onefleet-system-delivery-admin\/vehicle\/insurance\/[^/]+\/edit$/.test(pathname)) return "車輛保險";
  if (/^\/onefleet-system-delivery-admin\/vehicle\/licence\/[^/]+\/edit$/.test(pathname)) return "車輛牌簿";
  return "";
}

/** Persistent admin chrome rendered once from the admin layout. */
export function AdminConsoleFrame({ children }: { children: ReactNode }) {
  const initial = peekClientSession();
  const [auth, setAuth] = useState<Auth | null>(
    initial && initial.role === "Admin" ? { account: initial.account, role: initial.role } : null,
  );
  const [ready, setReady] = useState(!!(initial && initial.role === "Admin"));
  const [peek, setPeek] = useState(false);
  const hoverOpenTimer = useRef<number | null>(null);
  const hoverCloseTimer = useRef<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<Group>(null);
  const [hoveredGroup, setHoveredGroup] = useState<Group>(null);
  const pathname = usePathname();
  const [clock, setClock] = useState("");
  const [headerMeta, setHeaderMeta] = useState<ShellHeaderMeta>(() => ({
    eyebrow: "",
    title: adminTitleForPath(pathname),
    subtitle: "",
  }));
  const router = useRouter();
  const brandLogo = useBrandLogo();
  const setHeader = useCallback((meta: Partial<ShellHeaderMeta>) => {
    setHeaderMeta((current) => {
      const next = { ...current, ...meta };
      return next.eyebrow === current.eyebrow && next.title === current.title && next.subtitle === current.subtitle ? current : next;
    });
  }, []);
  const shellTitleValue = useMemo(() => ({ setHeader }), [setHeader]);

  useEffect(() => {
    if (ready) return;
    let active = true;
    fetchClientSession()
      .then((session: ClientSession) => {
        if (!active) return;
        if (session?.role === "Admin" && session.account) setAuth({ account: session.account, role: session.role });
        setReady(true);
      })
      .catch(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [ready]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setDrawerOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  useEffect(() => {
    const updateClock = () => setClock(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Hong_Kong", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date()));
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const routeGroup = pathname.includes("/vehicle") ? "vehicles" : pathname.includes("/dispatch") || pathname.includes("/warehouse") || pathname.includes("/customers") ? "dispatch" : null;
  const activeGroup = expandedGroup ?? routeGroup;
  const expanded = peek || drawerOpen;
  const collapsed = !expanded;
  function clearHoverTimers() {
    if (hoverOpenTimer.current !== null) { window.clearTimeout(hoverOpenTimer.current); hoverOpenTimer.current = null; }
    if (hoverCloseTimer.current !== null) { window.clearTimeout(hoverCloseTimer.current); hoverCloseTimer.current = null; }
  }
  function openSidebarOnHover() {
    if (hoverCloseTimer.current !== null) { window.clearTimeout(hoverCloseTimer.current); hoverCloseTimer.current = null; }
    if (hoverOpenTimer.current !== null || peek) return;
    hoverOpenTimer.current = window.setTimeout(() => {
      hoverOpenTimer.current = null;
      setPeek(true);
    }, 50);
  }
  function closeSidebarOnLeave() {
    if (hoverOpenTimer.current !== null) { window.clearTimeout(hoverOpenTimer.current); hoverOpenTimer.current = null; }
    if (!peek) return;
    if (hoverCloseTimer.current !== null) window.clearTimeout(hoverCloseTimer.current);
    hoverCloseTimer.current = window.setTimeout(() => {
      hoverCloseTimer.current = null;
      setPeek(false);
      setExpandedGroup(null);
    }, 180);
  }
  function toggleGroup(group: Exclude<Group, null>) {
    setExpandedGroup((current) => current === group ? null : group);
  }
  function afterNavigate() {
    setDrawerOpen(false);
    if (routeGroup) setExpandedGroup(routeGroup);
    clearHoverTimers();
    setPeek(false);
  }
  useEffect(() => () => clearHoverTimers(), []);
  async function logout() {
    if (!window.dispatchEvent(new Event('fleet:logout', { cancelable: true }))) return;
    clearClientSession();
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }
  if (!ready) return <div className="portal-loading" aria-label="載入中" />;
  if (!auth) return <main className="page-shell"><section className="login-card"><div className="card-inner brand"><h1>尚未登入</h1><p>請先登入 OneFleet 系統管理員帳戶。</p><Link className="submit login-link" href="/onefleet-system-admin/login">前往登入</Link></div></section></main>;

  const iconFor = (name: string) => iconMap[name] ?? LayoutDashboard;
  const linkItem = (item: AdminMenuLink | Omit<AdminMenuLink, "kind">, child = false) => {
    const { label, href, icon } = item;
    const isVehicleSubRoute = href === `${BASE}/vehicle` && (pathname.startsWith(`${BASE}/vehicle/insurance`) || pathname.startsWith(`${BASE}/vehicle/licence`));
    const isWarehouseSubRoute = href === `${BASE}/warehouse` && pathname.startsWith(`${BASE}/warehouse/inventory`);
    const selected = pathname === href || (href !== BASE && !isVehicleSubRoute && !isWarehouseSubRoute && pathname.startsWith(`${href}/`));
    const Icon = iconFor(icon);
    return <Link key={href} href={href} onClick={afterNavigate} title={collapsed ? label : undefined} aria-label={collapsed ? label : undefined} aria-current={selected ? "page" : undefined} className={`console-link ${child ? "console-sublink" : ""} ${selected ? "console-link-active" : ""}`}><span className="console-icon" aria-hidden="true"><Icon size={16}/></span><span className="console-link-label">{label}</span></Link>;
  };
  const group = (item: AdminMenuGroup) => {
    const Icon = iconFor(item.icon);
    const open = expanded && (hoveredGroup === item.id || expandedGroup === item.id || routeGroup === item.id);
    return (
      <div
        className="console-nav-group"
        key={item.id}
        onMouseEnter={() => { if (expanded) setHoveredGroup(item.id); }}
        onMouseLeave={() => { if (expanded) setHoveredGroup((current) => current === item.id ? null : current); }}
      >
        <button
          className={`console-group-button ${activeGroup === item.id ? "group-open" : ""}`}
          type="button"
          onClick={() => toggleGroup(item.id)}
          aria-expanded={open}
          aria-controls={`console-group-${item.id}`}
          title={collapsed ? item.label : undefined}
          aria-label={collapsed ? item.label : undefined}
        >
          <span className="console-icon" aria-hidden="true"><Icon size={16}/></span>
          <span className="console-link-label">{item.label}</span>
          <ChevronDown className="console-chevron" size={14} aria-hidden="true"/>
        </button>
        <div id={`console-group-${item.id}`} className="console-subnav-panel" inert={!open}>
          <div className="console-subnav-clip">
            <div className="console-subnav">
              {item.children.map((child) => linkItem(child, true))}
            </div>
          </div>
        </div>
      </div>
    );
  };
  const nav = <nav className="console-nav" aria-label="後台導覽">{ADMIN_MENU.map((item: AdminMenuItem) => item.kind === "link" ? linkItem(item) : group(item))}</nav>;

  return <div className={`console-shell ${collapsed ? "console-collapsed" : ""} ${peek ? "console-peek" : ""}`}>
    <div className="console-body">
      <div
        className="console-sidebar-hover-zone"
        onMouseEnter={openSidebarOnHover}
        onMouseLeave={closeSidebarOnLeave}
      >
        <aside className="console-sidebar" aria-label="後台導覽側欄">
          <div className="console-sidebar-brand"><Link href="/" className="console-logo" aria-label="OneFleet 首頁"><Image className="console-logo-full" src={brandLogo.src} alt={brandLogo.alt} width={102} height={38} priority /><Image className="console-logo-mark" src="/onefleet-mark.svg" alt={brandLogo.alt} width={32} height={32} priority unoptimized /></Link></div>
          {nav}
          {expanded && (
            <div className="console-sidebar-bottom">
              <Link href="/" className="console-home-link" aria-label="返回主頁">
                <ArrowLeft size={16} /><span>返回主頁</span>
              </Link>
            </div>
          )}
          <footer className="console-sidebar-footer">OneFleet Driver Portal</footer>
        </aside>
      </div>
      <div className="console-workspace">
        <header className="console-header">
          <button className="console-menu-toggle" type="button" onClick={() => setDrawerOpen(true)} aria-label="開啟導覽選單"><Menu size={18}/></button>
          <div className="console-header-heading">
            {headerMeta.eyebrow ? <span className="console-eyebrow">{headerMeta.eyebrow}</span> : null}
            <h1 className="console-title">{headerMeta.title}</h1>
            {headerMeta.subtitle ? <p className="console-subtitle">{headerMeta.subtitle}</p> : null}
          </div>
          <div className="console-header-right"><time className="console-clock">{clock} HKT</time><span className="console-avatar" aria-hidden="true">{auth.account.slice(0,1).toUpperCase()}</span><span className="console-account">{auth.account}</span><button className="console-logout" onClick={logout}><LogOut size={14}/><span>登出</span></button></div>
        </header>
        <AnimatePresence>{drawerOpen && <><motion.button className="console-drawer-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: MODAL_FADE }} onClick={() => setDrawerOpen(false)} aria-label="關閉導覽選單"/><motion.aside className="console-mobile-drawer" initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ duration: SIDEBAR_DRAWER_DURATION, ease: ANIMATION_EASE }}><div className="console-drawer-heading"><strong>選單</strong><button onClick={() => setDrawerOpen(false)} aria-label="關閉選單"><X size={18}/></button></div>{nav}<footer className="console-sidebar-footer">OneFleet Driver Portal</footer></motion.aside></>}</AnimatePresence>
        <ConsoleToastProvider>
          <ShellTitle.Provider value={shellTitleValue}>
            <main className="console-main">
              <div key={pathname} className="console-scroll console-page-enter">{children}</div>
            </main>
          </ShellTitle.Provider>
        </ConsoleToastProvider>
      </div>
    </div>
  </div>;
}

/**
 * Page-level wrapper kept for every admin page. Inside the shared admin layout
 * it only reports the page title, so the shell is never remounted on navigation.
 */
export function AdminConsoleShell({
  title,
  eyebrow = "",
  subtitle = "",
  children,
}: {
  title: string;
  eyebrow?: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const ctx = useContext(ShellTitle);
  useLayoutEffect(() => {
    ctx?.setHeader({ eyebrow, title, subtitle });
  }, [ctx, eyebrow, title, subtitle]);
  if (ctx) return <>{children}</>;
  return <AdminConsoleFrame>{children}</AdminConsoleFrame>;
}
