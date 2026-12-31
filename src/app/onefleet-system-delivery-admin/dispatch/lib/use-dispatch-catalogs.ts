import { useCallback, useEffect, useMemo } from "react";
import { useCatalog } from "@/lib/console/catalog";
import type { DeliveryTemplate } from "@/lib/console/deliveries";
import { DELIVERY_TEMPLATES_KEY } from "@/lib/console/deliveries";
import { RESOURCE_KEYS, type InventoryItem, type ResourceOption } from "./dispatch-types";

/**
 * Templates are a catalog too. The key is the existing localStorage key so
 * older screens (and the driver app) keep reading the same rows.
 */
export function useTemplateCatalog() {
  const { rows, ready, error, save, refresh } = useCatalog<DeliveryTemplate>(DELIVERY_TEMPLATES_KEY);
  return { templates: rows, ready, error, saveTemplates: save, refreshTemplates: refresh };
}

export function useDispatchResources() {
  const warehouse = useCatalog<ResourceOption>(RESOURCE_KEYS.warehouse);
  const inventory = useCatalog<InventoryItem>(RESOURCE_KEYS.inventory);
  const customers = useCatalog<ResourceOption>(RESOURCE_KEYS.customers);
  const { refresh: refreshWarehouse } = warehouse;
  const { refresh: refreshInventory } = inventory;
  const { refresh: refreshCustomers } = customers;

  const refresh = useCallback(async () => {
    await Promise.all([refreshWarehouse(), refreshInventory(), refreshCustomers()]);
  }, [refreshWarehouse, refreshInventory, refreshCustomers]);

  const resources = useMemo(() => ({
    warehouses: warehouse.rows,
    inventory: inventory.rows,
    customers: customers.rows,
  }), [warehouse.rows, inventory.rows, customers.rows]);

  const errors = [warehouse.error, inventory.error, customers.error].filter(Boolean);
  return {
    ...resources,
    saveInventory: inventory.save,
    saveCustomers: customers.save,
    ready: warehouse.ready && inventory.ready && customers.ready,
    error: errors.join(" "),
    refresh,
  };
}

/** Re-read the catalogs whenever a catalog write (ours, another tab or the driver app) lands. */
export function useCatalogSync(refresh: (key?: string) => Promise<void> | void) {
  useEffect(() => {
    const keys = [DELIVERY_TEMPLATES_KEY, ...Object.values(RESOURCE_KEYS)];
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ key?: string } | undefined>).detail;
      const key = detail?.key ?? (event as StorageEvent).key ?? undefined;
      if (!key || keys.includes(key)) void refresh(key);
    };
    window.addEventListener("onefleet:deliveries-updated", handler);
    window.addEventListener("storage", handler);
    return () => {
      window.removeEventListener("onefleet:deliveries-updated", handler);
      window.removeEventListener("storage", handler);
    };
  }, [refresh]);
}
