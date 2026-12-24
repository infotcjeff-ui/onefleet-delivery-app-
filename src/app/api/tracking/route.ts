import { NextRequest, NextResponse } from 'next/server';
import { readTrackingJob } from '@/lib/dispatch-store';
import { gpsVehicleLocations } from '@/lib/gps-server';

export const dynamic = 'force-dynamic';

const MAX_LOCATION_AGE = 15 * 60 * 1000;
const MAX_ID_LENGTH = 200;

/** Shape read from the dispatch store. Everything is treated as untrusted input. */
type TrackingJob = {
  id?: unknown;
  status?: unknown;
  sender?: unknown;
  recipient?: unknown;
  address?: unknown;
  dispatchDate?: unknown;
  time?: unknown;
  plate?: unknown;
  gpsPlateNumber?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  completedAt?: unknown;
  cancelledAt?: unknown;
  pickedUpAt?: unknown;
  transitStartedAt?: unknown;
  deliveredAt?: unknown;
  signedAt?: unknown;
};

const text = (value: unknown, max = 200): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

/**
 * Minimal public projection of a dispatch job. Proof images, signatures,
 * phone numbers, driver accounts and internal links are never included.
 */
function publicJob(job: TrackingJob, requestedId: string) {
  return {
    id: text(job.id) ?? requestedId,
    status: text(job.status, 20) ?? '待處理',
    sender: text(job.sender) ?? '',
    recipient: text(job.recipient) ?? '',
    address: text(job.address, 500) ?? '',
    dispatchDate: text(job.dispatchDate, 40) ?? '',
    time: text(job.time, 20) ?? '',
    plate: text(job.plate, 40),
    gpsPlateNumber: text(job.gpsPlateNumber, 40),
    createdAt: text(job.createdAt, 40),
    updatedAt: text(job.updatedAt, 40),
    completedAt: text(job.completedAt, 40),
    cancelledAt: text(job.cancelledAt, 40),
    pickedUpAt: text(job.pickedUpAt, 40),
    transitStartedAt: text(job.transitStartedAt, 40),
    deliveredAt: text(job.deliveredAt, 40),
    signedAt: text(job.signedAt, 40),
  };
}

const plateKey = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/\s/g, '').toUpperCase() : '';

/** Only the assigned vehicle, only while in transit, only the last 15 minutes. */
async function assignedVehicleLocation(job: TrackingJob) {
  if (text(job.status, 20) !== '運送中') return undefined;
  const plates = new Set([plateKey(job.plate), plateKey(job.gpsPlateNumber)].filter(Boolean));
  if (!plates.size) return undefined;
  try {
    const now = Date.now();
    const latest = (await gpsVehicleLocations())
      .filter((row) => plates.has(plateKey(row.plate)) && row.timestamp !== null && row.timestamp <= now && now - row.timestamp <= MAX_LOCATION_AGE)
      .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))[0];
    if (!latest || latest.timestamp === null) return undefined;
    return {
      latitude: latest.latitude,
      longitude: latest.longitude,
      address: latest.address.slice(0, 300),
      timestamp: latest.timestamp,
    };
  } catch {
    // GPS is optional: an unavailable service must not break tracking lookup.
    return undefined;
  }
}

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id')?.trim() ?? '';
  if (!id || id.length > MAX_ID_LENGTH || /[\u0000-\u001f\u007f]/.test(id)) {
    return NextResponse.json({ error: '請提供有效的單號。' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }
  try {
    const job = readTrackingJob(id) as TrackingJob | undefined;
    if (!job) {
      return NextResponse.json({ error: '找不到此配送單。' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    const publicData = publicJob(job, id);
    const location = await assignedVehicleLocation(job);
    return NextResponse.json({ job: publicData, ...(location ? { location } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: '查詢服務暫時無法使用。' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
