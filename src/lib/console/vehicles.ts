import { fleetApi } from "@/lib/fleet-client";
import { cachedJson, invalidateCache } from "@/lib/console/client-cache";

export type FleetVehicle = {
  id: string;
  plate: string;
  gpsPlateNumber?: string;
  model: string;
  type: string;
  driver: string;
  status: string;
  gpsDeviceId?: string;
  capacityKg?: number;
  imageUrl?: string;
};

// The local delivery tracker has no admin login. Keep only the display fields it needs.
const trackingKey = "onefleet:dispatch-vehicle-labels";
export function readVehicles(): FleetVehicle[] {
  try {
    const rows = JSON.parse(
      localStorage.getItem(trackingKey) ??
        localStorage.getItem("onefleet:vehicles") ??
        "[]",
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

const FLEET_KEY = "fleet:vehicles";

export async function loadFleet(force = false): Promise<FleetVehicle[]> {
  return cachedJson<FleetVehicle[]>(FLEET_KEY, async () => {
    type VehicleRow = Pick<FleetVehicle, 'id' | 'status' | 'driver' | 'capacityKg' | 'gpsPlateNumber' | 'gpsDeviceId'> & { licensePlate: string; make?: string; model?: string; vehicleClass?: string; mainImageId?: string };
    const { items } = await fleetApi<{items: VehicleRow[]}>("/api/fleet/vehicles?all=1");
    const rows: FleetVehicle[] = items.map((v) => ({
      id: v.id,
      plate: v.licensePlate,
      model: [v.make, v.model].filter(Boolean).join(" "),
      type: v.vehicleClass ?? "",
      driver: v.driver ?? "",
      status: v.status,
      gpsDeviceId: v.gpsDeviceId,
      gpsPlateNumber: v.gpsPlateNumber,
      capacityKg: v.capacityKg,
      imageUrl: v.mainImageId ? `/api/fleet/media/${v.mainImageId}` : undefined,
    }));
    try {
      const labels = JSON.stringify(
        rows.map(({ id, plate, model, gpsPlateNumber }) => ({
          id,
          plate,
          model,
          gpsPlateNumber,
        })),
      );
      // Write quietly: the cache is already updated, so do not trigger a duplicate reload.
      if (localStorage.getItem(trackingKey) !== labels) localStorage.setItem(trackingKey, labels);
    } catch {
      /* Tracking labels are optional; the database remains authoritative. */
    }
    return rows;
  }, 15_000, force);
}

export function invalidateFleetCache() {
  invalidateCache(FLEET_KEY);
}
