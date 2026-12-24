export const FLEET_KINDS = ['vehicles', 'insurance', 'licence'] as const;
export type FleetKind = (typeof FLEET_KINDS)[number];

export function isFleetKind(value: string | undefined): value is FleetKind {
  return value === 'vehicles' || value === 'insurance' || value === 'licence';
}

/** A flat record as returned by the API. */
export type FleetRow = Record<string, unknown> & {
  id: string;
  tenantId: string;
  tenantName: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type ExpiryStatus = 'expired' | 'expiring' | 'ok' | 'missing';

export type ChildStats = { total: number; expired: number; expiring: number; ok: number };

export type VehicleStats = {
  total: number;
  bound: number;
  online: number;
  offline: number;
  alerts: number;
  cached: boolean;
};

export type FleetStats = ChildStats | VehicleStats;

export type FleetList = { items: FleetRow[]; total: number; stats: FleetStats };

/** Live GPS state keyed by `gpsDeviceId`. `null` means the service was unavailable. */
export type GpsSnapshot = { online: Map<string, boolean> | null; cached: boolean };

export type FleetListQuery = {
  search?: string;
  tenantId?: string;
  status?: string;
  gps?: string;
  type?: string;
  vehicleId?: string;
  trash?: boolean;
  all?: boolean;
  page?: number;
  pageSize?: number;
};

export type OptionKind = 'tenant' | 'insurer';
export type Option = { id: string; name: string };

export type UploadInput = {
  vehicleId: string;
  kind: FleetKind;
  mimeType: string;
  fileName?: string;
  data: Uint8Array;
};

export type UploadResult = { id: string; storagePath: string; mimeType: string };
