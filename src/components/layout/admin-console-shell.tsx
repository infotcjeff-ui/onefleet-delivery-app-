"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, LayoutDashboard, Package, ClipboardList, Warehouse, Boxes, ContactRound, Truck, ShieldCheck, FileText, Users, Settings, ChartNoAxesCombined, Menu, X, LogOut, type LucideIcon } from "lucide-react";
import { ADMIN_MENU, type AdminMenuGroup, type AdminMenuItem, type AdminMenuLink } from "@/lib/console/admin-menu";
import { ANIMATION_EASE, MODAL_FADE, PAGE_FADE_DURATION, SIDEBAR_DRAWER_DURATION } from "@/lib/console/design-tokens";
import { useBrandLogo } from "@/lib/console/use-brand-logo";

type Auth = { account: string; role: string };
type Group = string | null;
const iconMap: Record<string, LucideIcon> = { LayoutDashboard, Package, ClipboardList, Warehouse, Boxes, ContactRound, Truck, ShieldCheck, FileText, Users, Settings, ChartNoAxesCombined };


export function AdminConsoleShell({ title, children }: { title: string; children: ReactNode }) {
  const [auth, setAuth] = useState<Auth | null>(null);
  const [ready, setReady] = useState(false);
  const [collapsed, setCollapsed] = useState(
    () =>
      typeof window !== "undefined" &&
      window.localStorage.getItem("onefleet:admin-console:sidebar-collapsed") === "true",
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<Group>(null);
  const [clock, setClock] = useState("");
  const pathname = usePathname();
  const router = useRouter();
  const brandLogo = useBrandLogo();

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then(async (response) => response.ok ? await response.json() as Auth : null)
      .then((session) => { if (active) { if (session?.role === "Admin" && session.account) setAuth(session); setReady(true); } })
      .catch(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);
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
  function toggleGroup(group: Exclude<Group, null>) {
    setExpandedGroup((current) => current === group ? null : group);
  }
  function toggleCollapsed() {
    setCollapsed((value) => {
      const nextCollapsed = !value;
      window.localStorage.setItem("onefleet:admin-console:sidebar-collapsed", String(nextCollapsed));
      if (nextCollapsed) setExpandedGroup(null);
      return nextCollapsed;
    });
  }
  async function logout() {
    if (!window.dispatchEvent(new Event('fleet:logout', { cancelable: true }))) return;
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }
  if (!ready) return <div className="portal-loading" aria-label="載入中" />;
  if (!auth) return <main className="page-shell"><section className="login-card"><div className="card-inner brand"><h1>尚未登入</h1><p>請先登入 OneFleet 系統管理員帳戶。</p><Link className="submit login-link" href="/onefleet-system-admin/login">前往登入</Link></div></section></main>;

  const iconFor = (name: string) => iconMap[name] ?? LayoutDashboard;
  const linkItem = (item: AdminMenuLink | Omit<AdminMenuLink, "kind">, child = false) => {
    const { label, href, icon } = item;
    const selected = pathname === href || (href !== "/onefleet-system-delivery-admin" && pathname.startsWith(`${href}/`));
    const Icon = iconFor(icon);
    return <Link key={href} href={href} onClick={() => { setDrawerOpen(false); if (routeGroup) setExpandedGroup(routeGroup); }} title={collapsed ? label : undefined} aria-label={collapsed ? label : undefined} aria-current={selected ? "page" : undefined} className={`console-link ${child ? "console-sublink" : ""} ${selected ? "console-link-active" : ""}`}><span className="console-icon" aria-hidden="true"><Icon size={16}/></span><span className="console-link-label">{label}</span></Link>;
  };
  const group = (item: AdminMenuGroup) => { const Icon = iconFor(item.icon); const open = activeGroup === item.id; return <div className="console-nav-group" key={item.id}><button className={`console-group-button ${open ? "group-open" : ""}`} type="button" onClick={() => toggleGroup(item.id)} aria-expanded={open} aria-controls={`console-group-${item.id}`} title={collapsed ? item.label : undefined} aria-label={collapsed ? item.label : undefined}><span className="console-icon" aria-hidden="true"><Icon size={16}/></span><span className="console-link-label">{item.label}</span><ChevronDown className="console-chevron" size={14} aria-hidden="true"/></button><AnimatePresence initial={false}>{open && !collapsed && <motion.div id={`console-group-${item.id}`} className="console-subnav" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: MODAL_FADE, ease: ANIMATION_EASE }}>{item.children.map((child) => linkItem(child, true))}</motion.div>}</AnimatePresence></div>; };
  const nav = <nav className="console-nav" aria-label="後台導覽">{ADMIN_MENU.map((item: AdminMenuItem) => item.kind === "link" ? linkItem(item) : group(item))}</nav>;

  return <motion.div className={`console-shell ${collapsed ? "console-collapsed" : ""}`} initial={false} animate={{ opacity: 1 }}>
    <header className="console-header"><button className="console-menu-toggle" type="button" onClick={() => setDrawerOpen(true)} aria-label="開啟導覽選單"><Menu size={18}/></button><Link href="/" className="console-home-link" aria-label="返回主頁"><ArrowLeft size={18}/></Link><span className="console-header-divider" /><Link href="/" className="console-logo"><Image src={brandLogo.src} alt={brandLogo.alt} width={102} height={38} priority /></Link><h1 className="console-title">{title}</h1><div className="console-header-right"><time className="console-clock">{clock} HKT</time><span className="console-avatar" aria-hidden="true">{auth.account.slice(0,1).toUpperCase()}</span><span className="console-account">{auth.account}</span><button className="console-logout" onClick={logout}><LogOut size={14}/><span>登出</span></button></div></header>
    <div className="console-body"><aside className="console-sidebar"><button className="console-collapse-toggle" type="button" onClick={toggleCollapsed} aria-label={collapsed ? "展開側欄" : "收合側欄"}>{collapsed ? <ChevronRight size={16}/> : <ChevronLeft size={16}/>}</button>{nav}<footer className="console-sidebar-footer">OneFleet Driver Portal</footer></aside>
      <AnimatePresence>{drawerOpen && <><motion.button className="console-drawer-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: MODAL_FADE }} onClick={() => setDrawerOpen(false)} aria-label="關閉導覽選單"/><motion.aside className="console-mobile-drawer" initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ duration: SIDEBAR_DRAWER_DURATION, ease: ANIMATION_EASE }}><div className="console-drawer-heading"><strong>選單</strong><button onClick={() => setDrawerOpen(false)} aria-label="關閉選單"><X size={18}/></button></div>{nav}<footer className="console-sidebar-footer">OneFleet Driver Portal</footer></motion.aside></>}</AnimatePresence>
      <main className="console-main"><AnimatePresence mode="wait"><motion.div key={pathname} className="console-scroll" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: PAGE_FADE_DURATION, ease: ANIMATION_EASE }}>{children}</motion.div></AnimatePresence></main>
    </div>
  </motion.div>;
}
