export type DeliveryStatus = "待處理" | "已分配" | "已取貨" | "運送中" | "已送達" | "已完成" | "已取消";

export type DeliveryItem = { inventoryId?: string; source?: 'manual' | 'inventory'; sku?: string; actualQuantity?: number; name: string; weight?: number | string; quantity: number; unit?: string; image?: string; imageUrl?: string };

export type DeliveryTemplate = {
  id: string;
  deliveryId?: string;
  warehouseId?: string;
  inventoryIds?: string[];
  customerId?: string;
  senderCustomerId?: string;
  sender: string;
  senderAccount?: string;
  recipient: string;
  address: string;
  items: DeliveryItem[];
  defaultDriver?: string;
  defaultVehicleId?: string;
  defaultTime?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type DailyDispatch = {
  stopSequence?: number;
  estimatedArrival?: string;
  routePoint?: [number, number];
  warehouseId?: string;
  notes?: string;
  pickupAddress?: string;
  id: string;
  templateId: string;
  dispatchDate: string;
  sender: string;
  recipient: string;
  address: string;
  items: DeliveryItem[];
  driver: string;
  vehicleId?: string;
  plate?: string;
  gpsPlateNumber?: string;
  pickedUpAt?: string;
  transitStartedAt?: string;
  deliveredAt?: string;
  signedAt?: string;
  pickupPhoto?: string;
  hasEvidence?: boolean;
  time: string;
  status: DeliveryStatus;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  completionPhoto?: string;
  signature?: string;
  cancelledAt?: string;
  cancelReason?: string;
};

export type LegacyDelivery = {
  id: string;
  sender: string;
  recipient: string;
  address: string;
  status: DeliveryStatus;
  driver: string;
  date: string;
  time: string;
  completedAt?: string;
  completionPhoto?: string;
  signature?: string;
  items?: DeliveryItem[];
};

export const DELIVERY_STORAGE_KEY = "onefleet:deliveries";
export const DELIVERY_TEMPLATES_KEY = "onefleet:delivery-templates";
export const DAILY_DISPATCHES_KEY = "onefleet:daily-dispatches";

export const initialDeliveries: LegacyDelivery[] = [
  { id: "OF-2026-1048", sender: "中央倉庫", recipient: "陳小姐", address: "九龍尖沙咀廣東道 18 號", status: "運送中", driver: "林志明", date: "2026-12-18", time: "09:30" },
  { id: "OF-2026-1047", sender: "新界物流中心", recipient: "黃先生", address: "香港中環德輔道中 88 號", status: "已分配", driver: "李家豪", date: "2026-12-18", time: "11:00" },
  { id: "OF-2026-1046", sender: "中央倉庫", recipient: "周小姐", address: "九龍觀塘開源道 62 號", status: "待處理", driver: "", date: "2026-12-18", time: "14:00" },
  { id: "OF-2026-1045", sender: "港島倉庫", recipient: "張先生", address: "香港灣仔軒尼詩道 200 號", status: "已取貨", driver: "陳偉傑", date: "2026-12-19", time: "10:30" },
  { id: "OF-2026-1044", sender: "新界物流中心", recipient: "李小姐", address: "新界沙田新城市廣場", status: "已完成", driver: "林志明", date: "2026-12-17", time: "15:00" },
  { id: "OF-2026-1043", sender: "中央倉庫", recipient: "何先生", address: "九龍旺角彌敦道 610 號", status: "待處理", driver: "", date: "2026-12-19", time: "16:30" },
];

const nowIso = () => new Date().toISOString();
export const newTemplateId = () => `TPL-${crypto.randomUUID()}`;

export function repairTemplateIds(data: ReturnType<typeof readDispatchData>) {
  const used = new Set<string>();
  const numbers = new Set<string>();
  const templates = data.templates.map((row) => {
    const id = row.id?.trim() && !used.has(row.id) ? row.id : newTemplateId();
    used.add(id);
    let deliveryId = row.deliveryId || newDeliveryId();
    while (numbers.has(deliveryId)) deliveryId = newDeliveryId();
    numbers.add(deliveryId);
    return { ...row, id, deliveryId };
  });
  const reservedIds = new Set(data.dailyDispatches.map(row => row.id));
  const seenIds = new Set<string>();
  const dailyDispatches = data.dailyDispatches.map((row) => {
    let daily = row;
    if (typeof row.id !== "string" || !row.id.trim() || seenIds.has(row.id)) {
      let id = newDailyDispatchId();
      while (reservedIds.has(id)) id = newDailyDispatchId();
      reservedIds.add(id);
      daily = { ...row, id };
    }
    seenIds.add(daily.id);

    // Only relink a legacy snapshot when its source can be identified unambiguously.
    if (daily.templateId && used.has(daily.templateId) && data.templates.filter(t => t.id === daily.templateId).length === 1) return daily;
    const matches = templates.filter((row, index) => {
      const old = data.templates[index];
      return (!old.id || old.id === daily.templateId) && row.sender === daily.sender &&
        row.recipient === daily.recipient && row.address === daily.address;
    });
    return matches.length === 1 ? { ...daily, templateId: matches[0].id } : daily;
  });
  return { templates, dailyDispatches };
}
export const newDailyDispatchId = () => `DSP-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
export const newDeliveryId = () => `${new Date().getFullYear()}${Array.from({ length: 4 }, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[Math.floor(Math.random() * 26)]).join("")}${String(Math.floor(Math.random() * 100)).padStart(2, "0")}`;

function isTemplate(value: unknown): value is DeliveryTemplate {
  return !!value && typeof value === "object" && "defaultDriver" in value && "defaultTime" in value && "active" in value;
}
function isDailyDispatch(value: unknown): value is DailyDispatch {
  return !!value && typeof value === "object" && "templateId" in value && "dispatchDate" in value;
}
function toTemplate(row: LegacyDelivery): DeliveryTemplate {
  return { id: `TPL-${row.id}`, sender: row.sender, recipient: row.recipient, address: row.address, items: row.items ?? [], defaultDriver: row.driver, defaultTime: row.time, active: true, createdAt: nowIso(), updatedAt: nowIso() };
}
function toDaily(row: LegacyDelivery, templateId: string): DailyDispatch {
  return { id: `DSP-${row.id}`, templateId, dispatchDate: row.date, sender: row.sender, recipient: row.recipient, address: row.address, items: row.items ?? [], driver: row.driver, vehicleId: undefined, time: row.time, status: row.status, createdAt: nowIso(), updatedAt: nowIso(), completedAt: row.completedAt, completionPhoto: row.completionPhoto, signature: row.signature };
}

export function readDispatchData(): { templates: DeliveryTemplate[]; dailyDispatches: DailyDispatch[] } {
  try {
    const templatesRaw = localStorage.getItem(DELIVERY_TEMPLATES_KEY);
    const dailyRaw = localStorage.getItem(DAILY_DISPATCHES_KEY);
    const legacyRaw = localStorage.getItem(DELIVERY_STORAGE_KEY);
    if (templatesRaw !== null || dailyRaw !== null) {
      return {
        templates: templatesRaw ? (JSON.parse(templatesRaw) as DeliveryTemplate[]) : [],
        dailyDispatches: dailyRaw ? (JSON.parse(dailyRaw) as DailyDispatch[]) : [],
      };
    }
    const legacy = legacyRaw ? JSON.parse(legacyRaw) as LegacyDelivery[] : initialDeliveries;
    const rows = Array.isArray(legacy) ? legacy : initialDeliveries;
    const templates = rows.map(toTemplate);
    const dailyDispatches = rows.map((row, index) => toDaily(row, templates[index].id));
    saveDispatchData(templates, dailyDispatches, false);
    return { templates, dailyDispatches };
  } catch {
    return { templates: initialDeliveries.map(toTemplate), dailyDispatches: initialDeliveries.map((row, index) => toDaily(row, `TPL-${row.id}`)) };
  }
}

export function saveDispatchData(templates: DeliveryTemplate[], dailyDispatches: DailyDispatch[], notify = true) {
  localStorage.setItem(DELIVERY_TEMPLATES_KEY, JSON.stringify(templates));
  localStorage.setItem(DAILY_DISPATCHES_KEY, JSON.stringify(dailyDispatches));
  if (notify) {
    window.dispatchEvent(new CustomEvent("onefleet:deliveries-updated", { detail: { key: DAILY_DISPATCHES_KEY } }));
    window.dispatchEvent(new CustomEvent("onefleet:deliveries-updated", { detail: { key: DELIVERY_TEMPLATES_KEY } }));
  }
}

export const TRACKING_DEMO_ID = "DSP-2026-122201-TST";
const TRACKING_DEMO_POINTS = [
  { time: '09:29:30', address: "葵涌貨櫃碼頭路測試區", latitude: 22.3654, longitude: 114.1268 },
  { time: '09:44:45', address: "荔枝角長沙灣道測試路段", latitude: 22.3378, longitude: 114.1486 },
  { time: '09:52:30', address: "旺角彌敦道測試路段", latitude: 22.3193, longitude: 114.1694 },
  { time: '10:03:00', address: "九龍城太子道東測試路段", latitude: 22.3288, longitude: 114.1902 },
  { time: '10:18:30', address: "觀塘偉業街測試路段", latitude: 22.3117, longitude: 114.2215 },
  { time: '10:19:45', address: "觀塘開源道測試收貨點附近", latitude: 22.3094, longitude: 114.2241 },
] as const;

export function readTrackingDemoPoints(id: string) {
  if (process.env.NODE_ENV !== "development" || id !== TRACKING_DEMO_ID) return null;
  return TRACKING_DEMO_POINTS.map(({ time, address, latitude, longitude }) => ({
    latitude,
    longitude,
    address,
    timestamp: new Date(`2026-12-29T${time}+08:00`).toISOString(),
  }));
}

export function readDeliveries(): LegacyDelivery[] {
  const { dailyDispatches } = readDispatchData();
  return dailyDispatches.map((row) => ({ id: row.id, sender: row.sender, recipient: row.recipient, address: row.address, status: row.status, driver: row.driver, date: row.dispatchDate, time: row.time, completedAt: row.completedAt, completionPhoto: row.completionPhoto, signature: row.signature, items: row.items }));
}
