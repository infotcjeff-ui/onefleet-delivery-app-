export type AdminMenuLink = { kind: "link"; label: string; href: string; icon: string };
export type AdminMenuGroup = { kind: "group"; id: string; label: string; icon: string; children: Omit<AdminMenuLink, "kind">[] };
export type AdminMenuItem = AdminMenuLink | AdminMenuGroup;

const base = "/onefleet-system-delivery-admin";
export const ADMIN_MENU: AdminMenuItem[] = [
  { kind: "link", label: "概覽", href: base, icon: "LayoutDashboard" },
  { kind: "group", id: "dispatch", label: "配送單", icon: "Package", children: [
    { label: "派單", href: `${base}/dispatch`, icon: "ClipboardList" },
    { label: "倉庫", href: `${base}/warehouse`, icon: "Warehouse" },
    { label: "庫存", href: `${base}/warehouse/inventory`, icon: "Boxes" },
    { label: "客戶", href: `${base}/customers`, icon: "ContactRound" },
  ] },
  { kind: "group", id: "vehicles", label: "車輛管理", icon: "Truck", children: [
    { label: "車輛", href: `${base}/vehicle`, icon: "Truck" },
    { label: "保險", href: `${base}/vehicle/insurance`, icon: "ShieldCheck" },
    { label: "牌簿", href: `${base}/vehicle/licence`, icon: "FileText" },
  ] },
  { kind: "link", label: "申報", href: `${base}/declarations`, icon: "Receipt" },
  { kind: "link", label: "報表", href: `${base}/reports`, icon: "ChartNoAxesCombined" },
  { kind: "link", label: "使用者管理", href: `${base}/users`, icon: "Users" },
  { kind: "link", label: "系統設定", href: `${base}/system-settings`, icon: "Settings" },
];
