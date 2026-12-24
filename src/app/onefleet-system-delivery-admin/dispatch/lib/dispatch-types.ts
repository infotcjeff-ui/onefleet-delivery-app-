import type { DeliveryItem, DeliveryTemplate } from "@/lib/console/deliveries";
import type { DispatchRecord } from "@/lib/console/dispatch-sync";

/** JSON rows shared by the warehouse / inventory / customer catalogs. */
export type ResourceOption = {
  id: string;
  name: string;
  warehouse?: string;
  quantity?: number;
  reserved?: number;
  unit?: string;
  sku?: string;
  address?: string;
  type?: string;
  status?: string;
  safety?: number;
  phone?: string;
  manager?: string;
  email?: string;
  code?: string;
  note?: string;
  updated?: string;
};

/** Inventory rows already carry quantity + warehouse; reserved is optional. */
export type InventoryItem = ResourceOption;

/**
 * Fields the dispatch backend is adding to DeliveryItem / DailyDispatch.
 * They are declared locally because the shared models are owned elsewhere.
 */
export type ExtendedDeliveryItem = DeliveryItem & {
  inventoryId?: string;
  sku?: string;
  source?: "inventory" | "manual";
  actualQuantity?: number;
};

export type ExtendedDispatchRecord = DispatchRecord & {
  warehouseId?: string;
  notes?: string;
  pickupAddress?: string;
  inventoryIds?: string[];
};

export type DraftItem = {
  key: string;
  inventoryId?: string;
  name: string;
  sku?: string;
  unit?: string;
  quantity: string;
  source: "inventory" | "manual";
};

export type AssignmentDraft = { warehouseId: string; items: DraftItem[] };

export type AssignJobInput = {
  key: string;
  templateId: string;
  deliveryId?: string;
  sender: string;
  recipient: string;
  address: string;
  warehouseId?: string;
  items: ExtendedDeliveryItem[];
  inventoryIds?: string[];
  time?: string;
  notes?: string;
  driver?: string;
  vehicleId?: string;
  existingRow?: ExtendedDispatchRecord;
};

export type TemplateSubmit = (row: DeliveryTemplate) => Promise<boolean>;
export type AssignSubmit = (rows: ExtendedDispatchRecord[]) => Promise<boolean>;

export const RESOURCE_KEYS = {
  warehouse: "onefleet_custom_warehouses",
  inventory: "onefleet_custom_inventory",
  customers: "onefleet_custom_customers",
} as const;

export const LOCKED_STATUSES = ["已取貨", "運送中", "已送達", "已完成", "已簽收"] as const;

/** Once a parcel is picked up the dispatch snapshot must not be edited. */
export function isRowLocked(row: { status?: string; pickedUpAt?: string }) {
  return Boolean(row.pickedUpAt) || (LOCKED_STATUSES as readonly string[]).includes(row.status ?? "");
}
