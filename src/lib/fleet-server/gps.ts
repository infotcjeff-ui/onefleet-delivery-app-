export type FleetGps = { online: Map<string, boolean>; cached: boolean };
export type FleetGpsProvider = () => Promise<FleetGps>;

let provider: FleetGpsProvider | undefined;

/** Inject the live GPS provider (e.g. from `@/lib/fleet-gps`). */
export function setGpsProvider(next: FleetGpsProvider | undefined): void {
  provider = next;
}

export function gpsProvider(): FleetGpsProvider | undefined {
  return provider;
}

export type FleetOptions = { getGps?: FleetGpsProvider };

/**
 * Resolve live GPS state. Failures must never be reported as "everything is
 * offline": an unavailable service yields an empty map flagged as cached.
 */
export async function loadGps(getGps?: FleetGpsProvider): Promise<FleetGps> {
  if (!getGps) return { online: new Map(), cached: false };
  try {
    const result = await getGps();
    const online = result?.online instanceof Map ? result.online : new Map<string, boolean>();
    return { online, cached: Boolean(result?.cached) };
  } catch {
    return { online: new Map(), cached: true };
  }
}

export function gpsOnlineFor(deviceId: unknown, gps: FleetGps): boolean | null {
  if (typeof deviceId !== 'string' || !deviceId) return null;
  const value = gps.online.get(deviceId);
  return typeof value === 'boolean' ? value : null;
}
