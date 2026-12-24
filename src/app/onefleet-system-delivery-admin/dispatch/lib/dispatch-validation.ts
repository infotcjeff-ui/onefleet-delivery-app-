import type { DispatchRecord } from "@/lib/console/dispatch-sync";
import type {
  AssignJobInput,
  AssignmentDraft,
  DraftItem,
  ExtendedDeliveryItem,
  InventoryItem,
  ResourceOption,
} from "./dispatch-types";

export function draftKey() {
  return `draft-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;
}

/** Inventory rows expose quantity and an optional reserved count. */
export function availableQuantity(item?: InventoryItem) {
  if (!item) return 0;
  return Math.max(0, (item.quantity ?? 0) - (item.reserved ?? 0));
}

/**
 * Current inventory rows store the warehouse as a name string, warehouses as
 * rows with id + name. Accept either so both shapes stay linked.
 */
export function inventoryBelongsToWarehouse(item: InventoryItem, warehouse?: ResourceOption) {
  if (!warehouse) return false;
  return item.warehouse === warehouse.id || item.warehouse === warehouse.name;
}

export function warehouseForInventory(item: InventoryItem, warehouses: ResourceOption[]) {
  return warehouses.find((warehouse) => inventoryBelongsToWarehouse(item, warehouse));
}

export function parsePositiveInteger(value: string) {
  const text = value.trim();
  if (!/^\d+$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function manualDraft(): DraftItem {
  return { key: draftKey(), name: "", quantity: "1", source: "manual" };
}

export function inventoryDraft(inventoryId?: string): DraftItem {
  return { key: draftKey(), inventoryId, name: "", quantity: "1", source: "inventory" };
}

export function draftFromDeliveryItem(item: ExtendedDeliveryItem, index: number): DraftItem {
  const source = item.source ?? (item.inventoryId ? "inventory" : "manual");
  return {
    key: `seed-${index}-${item.inventoryId ?? item.name}`,
    inventoryId: item.inventoryId,
    name: item.name,
    sku: item.sku,
    unit: item.unit,
    quantity: String(item.quantity ?? 1),
    source,
  };
}

export type ValidatedJob = { job: AssignJobInput; warehouseId?: string; items: ExtendedDeliveryItem[] };

export type ValidationResult =
  | { ok: true; jobs: ValidatedJob[] }
  | { ok: false; fieldErrors: Record<string, string>; formError: string };

export const jobErrorKey = (jobKey: string, field: string) => `job:${jobKey}:${field}`;
export const itemErrorKey = (jobKey: string, draftId: string) => `item:${jobKey}:${draftId}`;

/**
 * One form validates every job at once so a batch cannot overbook a shared
 * inventory item across its jobs.
 */
export function validateAssignment(input: {
  jobs: AssignJobInput[];
  drafts: Record<string, AssignmentDraft>;
  driver: string;
  drivers: string[];
  inventory: InventoryItem[];
  warehouses: ResourceOption[];
}): ValidationResult {
  const { jobs, drafts, driver, drivers, inventory, warehouses } = input;
  const fieldErrors: Record<string, string> = {};
  const inventoryById = new Map(inventory.map((item) => [item.id, item]));
  const usage = new Map<string, number>();

  if (!driver.trim()) fieldErrors.driver = "必須選擇司機。";
  else if (!drivers.includes(driver)) fieldErrors.driver = "所選司機已停用，請重新選擇。";

  for (const job of jobs) {
    const draft = drafts[job.key] ?? { warehouseId: "", items: [] };
    const warehouse = warehouses.find((item) => item.id === draft.warehouseId);
    if (draft.items.length === 0) {
      fieldErrors[jobErrorKey(job.key, "items")] = "至少需要一個貨品。";
    }
    if (warehouse && !draft.items.some(item => item.source === 'inventory')) {
      fieldErrors[jobErrorKey(job.key, 'warehouse')] = '使用站內倉庫必須選擇至少一件庫存貨品。';
    }
    if (draft.items.some((item) => item.source === "inventory") && !warehouse) {
      fieldErrors[jobErrorKey(job.key, "warehouse")] = "庫存品項必須先選擇倉庫。";
    }
    const seen = new Set<string>();
    for (const item of draft.items) {
      const key = itemErrorKey(job.key, item.key);
      const quantity = parsePositiveInteger(item.quantity);
      if (item.source === "inventory") {
        if (!item.inventoryId) {
          fieldErrors[key] = "請選擇庫存品項。";
          continue;
        }
        const stock = inventoryById.get(item.inventoryId);
        if (!stock) {
          fieldErrors[key] = "找不到此庫存品項，請重新整理。";
          continue;
        }
        if (seen.has(item.inventoryId)) {
          fieldErrors[key] = "同一張派單不可重複加入相同庫存品項。";
          continue;
        }
        seen.add(item.inventoryId);
        if (warehouse && !inventoryBelongsToWarehouse(stock, warehouse)) {
          fieldErrors[key] = `「${stock.name}」不屬於倉庫「${warehouse.name}」。`;
          continue;
        }
        if (quantity == null) {
          fieldErrors[key] = "數量必須是正整數。";
          continue;
        }
        if (quantity > availableQuantity(stock)) {
          fieldErrors[key] = `「${stock.name}」可用數量只有 ${availableQuantity(stock)} ${stock.unit ?? ""}。`;
          continue;
        }
        usage.set(stock.id, (usage.get(stock.id) ?? 0) + quantity);
      } else {
        if (!item.name.trim()) fieldErrors[key] = "請輸入貨品名稱。";
        else if (quantity == null) fieldErrors[key] = "數量必須是正整數。";
      }
    }
  }

  // Aggregate check: several jobs in one batch may compete for the same stock.
  for (const job of jobs) {
    const draft = drafts[job.key];
    if (!draft) continue;
    for (const item of draft.items) {
      if (!item.inventoryId) continue;
      const stock = inventoryById.get(item.inventoryId);
      if (!stock) continue;
      const total = usage.get(stock.id) ?? 0;
      if (total > availableQuantity(stock)) {
        fieldErrors[itemErrorKey(job.key, item.key)] = `「${stock.name}」本批次共需 ${total}，可用只有 ${availableQuantity(stock)} ${stock.unit ?? ""}。`;
      }
    }
  }

  const errorCount = Object.keys(fieldErrors).length;
  if (errorCount > 0) {
    return { ok: false, fieldErrors, formError: `尚有 ${errorCount} 個欄位需要修正。` };
  }

  const validated: ValidatedJob[] = jobs.map((job) => {
    const draft = drafts[job.key];
    const items: ExtendedDeliveryItem[] = draft.items.map((item) => {
      const stock = item.inventoryId ? inventoryById.get(item.inventoryId) : undefined;
      return {
        name: stock?.name ?? item.name.trim(),
        quantity: parsePositiveInteger(item.quantity) ?? 1,
        unit: stock?.unit ?? (item.unit?.trim() || "件"),
        inventoryId: stock?.id,
        sku: stock?.sku,
        source: stock ? "inventory" : "manual",
      };
    });
    return { job, warehouseId: draft.warehouseId || undefined, items };
  });
  return { ok: true, jobs: validated };
}

/** Pickup-time mismatches: quantities actually taken vs planned, and where it was taken from. */
export function pickupDiscrepancies(
  row: Pick<DispatchRecord, "address" | "items" | "pickupAddress">,
  warehouse?: ResourceOption,
) {
  const messages: string[] = [];
  if (row.pickupAddress) {
    if (row.address && row.pickupAddress !== row.address) messages.push(`取貨地址與送貨地址不同：${row.pickupAddress}`);
    if (warehouse?.address && warehouse.address !== row.pickupAddress) messages.push(`與倉庫登記地址不同：倉庫 ${warehouse.address}`);
  }
  for (const item of row.items ?? []) {
    const actual = (item as ExtendedDeliveryItem).actualQuantity;
    if (actual != null && actual !== item.quantity) messages.push(`「${item.name}」實際取貨 ${actual}，原定 ${item.quantity}${item.unit ?? ""}`);
  }
  return messages;
}
