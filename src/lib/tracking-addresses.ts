import { openDispatchStore } from './dispatch-store';
import type { Job } from './driver-flow';
import { getRecord } from './fleet-server/store';
import { gpsSession, gpsVehicleLocations } from './gps-server';
import { closestAddress, GPS_WINDOW, gpsTimestamp, trackingStages, type AddressPoint, type StageAddresses } from './tracking-stages';

const hkTime = (ms: number) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
const plateKey = (value: unknown) => typeof value === 'string' ? value.replace(/\s/g, '').toUpperCase() : '';

async function historicalAddress(device: string, at: number) {
  const { baseUrl, jsession } = await gpsSession();
  const url = new URL('/StandardApiAction_queryTrackDetail.action', baseUrl);
  url.search = new URLSearchParams({ jsession, devIdno: device, begintime: hkTime(at - GPS_WINDOW),
    endtime: hkTime(at), toMap: '1', pageRecords: '500' }).toString();
  const points: AddressPoint[] = [];
  const signal = AbortSignal.timeout(6000);
  for (let page = 1; page <= 4; page++) {
    url.searchParams.set('currentPage', String(page));
    const response = await fetch(url, { cache: 'no-store', signal });
    if (!response.ok) return;
    const data = await response.json() as { result: number; tracks?: { gt?: string; pos?: string; addr?: string }[] };
    if (data.result !== 0 || !Array.isArray(data.tracks)) return;
    for (const row of data.tracks) {
      const address = row.pos?.trim() || row.addr?.trim();
      if (address && typeof row.gt === 'string') points.push({ timestamp: gpsTimestamp(row.gt), address });
    }
    if (data.tracks.length < 500) break;
  }
  return closestAddress(points, at);
}

// Never hold a dispatch transaction during network I/O. First successful match wins,
// including when a public lookup races the driver's post-commit snapshot.
export async function trackingAddresses(job: Job, latestOnly = false) {
  const addresses: StageAddresses = {};
  if (job.status === '已取消') return addresses;
  const stages = trackingStages(job).slice(0, latestOnly ? 1 : 3);
  if (!stages.length) return addresses;
  const db = openDispatchStore();
  try {
    const read = db.prepare('SELECT address FROM tracking_addresses WHERE job_id=? AND stage=? AND submitted_at=?');
    const missing = stages.filter(({ field, at }) => {
      const saved = read.get(job.id, field, at);
      if (saved) addresses[field] = String(saved.address);
      return !saved;
    });
    if (!missing.length) return addresses;
    const vehicle = job.vehicleId ? getRecord('vehicles', job.vehicleId) : null;
    const device = typeof vehicle?.gpsDeviceId === 'string' ? vehicle.gpsDeviceId.trim() : '';
    const plate = plateKey(job.gpsPlateNumber || vehicle?.gpsPlateNumber || job.plate);
    const vehiclePlate = plateKey(vehicle?.gpsPlateNumber || vehicle?.licensePlate);
    if (vehiclePlate && plate && vehiclePlate !== plate) return addresses;
    const write = db.prepare('INSERT OR IGNORE INTO tracking_addresses(job_id,stage,submitted_at,address) VALUES(?,?,?,?)');
    await Promise.all(missing.map(async ({ field, at }) => {
      const submitted = Date.parse(at);
      if (submitted > Date.now()) return;
      let address: string | undefined;
      if (device) address = await historicalAddress(device, submitted).catch(() => undefined);
      // Some devices only supply address text through the status feed. Never use a later fix.
      if (!address && plate) {
        const rows = await gpsVehicleLocations().catch(() => []);
        address = closestAddress(rows.flatMap(row => row.timestamp !== null && plateKey(row.plate) === plate
          ? [{ timestamp: row.timestamp, address: row.address }] : []), submitted);
      }
      if (!address) return;
      write.run(job.id, field, at, address);
      addresses[field] = String(read.get(job.id, field, at)?.address ?? address);
    }));
    return addresses;
  } finally { db.close(); }
}
