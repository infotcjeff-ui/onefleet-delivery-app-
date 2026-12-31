import type { DeliveryItem } from "@/lib/console/deliveries";

const HK_DISTRICTS = [
  "元朗", "屯門", "荃灣", "葵涌", "葵興", "葵芳", "青衣",
  "沙田", "火炭", "馬鞍山", "大埔", "粉嶺", "上水", "天水圍",
  "將軍澳", "西貢", "東涌",
  "觀塘", "九龍灣", "牛頭角", "藍田", "油塘", "新蒲崗", "黃大仙",
  "九龍城", "土瓜灣", "紅磡", "何文田",
  "旺角", "太子", "油麻地", "佐敦", "尖沙咀", "大角咀",
  "深水埗", "長沙灣", "荔枝角", "美孚",
  "中環", "金鐘", "上環", "西環", "灣仔", "銅鑼灣", "天后",
  "北角", "鰂魚涌", "太古", "西灣河", "筲箕灣", "柴灣",
  "香港仔", "黃竹坑", "鴨脷洲",
] as const;

export function extractRegion(address?: string | null): string {
  if (!address) return "";
  for (const district of HK_DISTRICTS) {
    if (address.includes(district)) return district;
  }
  return "";
}

export function parseWeightKg(value?: number | string | null): number {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : 0;
  if (typeof value !== "string") return 0;
  const match = value.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (/\bg\b/i.test(value) && !/kg/i.test(value)) return num / 1000;
  return num;
}

export function summarizeCargo(items: DeliveryItem[] = []) {
  let totalQty = 0;
  let totalWeightKg = 0;
  let hasWeight = false;
  const units = new Set<string>();

  for (const item of items) {
    const qty = Number(item.quantity);
    if (Number.isFinite(qty) && qty > 0) totalQty += qty;
    if (item.unit?.trim()) units.add(item.unit.trim());
    const kg = parseWeightKg(item.weight);
    if (kg > 0) {
      hasWeight = true;
      totalWeightKg += kg;
    }
  }

  const unitLabel = units.size === 1 ? [...units][0] : "件";
  return {
    totalQty,
    unitLabel,
    totalWeightKg,
    hasWeight,
    qtyText: totalQty > 0 ? `${totalQty.toLocaleString("en-US")} ${unitLabel}` : "—",
    weightText: hasWeight
      ? `${totalWeightKg.toLocaleString("en-US", { maximumFractionDigits: 1 })} kg`
      : "—",
  };
}

export function formatKg(kg: number): string {
  return `${kg.toLocaleString("en-US", { maximumFractionDigits: 1 })} kg`;
}

export function csvCell(value: unknown): string {
  const text = String(value ?? "").replace(/\r?\n/g, " ");
  return `"${text.replace(/"/g, '""')}"`;
}

const AVATAR_TONES = [
  { bg: "#EFF6FF", fg: "#1D4ED8", border: "#DBEAFE" },
  { bg: "#FEF3C7", fg: "#B45309", border: "#FDE68A" },
  { bg: "#ECFDF5", fg: "#047857", border: "#A7F3D0" },
  { bg: "#F5F3FF", fg: "#6D28D9", border: "#DDD6FE" },
  { bg: "#F1F5F9", fg: "#334155", border: "#E2E8F0" },
] as const;

export function avatarToneFor(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export function loadBarColor(pct: number | null, hasLoad: boolean): string {
  if (!hasLoad) return "#CBD5E1";
  if (pct !== null && pct >= 100) return "#DC2626";
  if (pct !== null && pct >= 80) return "#F59E0B";
  if (pct !== null && pct >= 55) return "#2563EB";
  return "#10B981";
}
