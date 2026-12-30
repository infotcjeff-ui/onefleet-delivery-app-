import { NextRequest, NextResponse } from 'next/server';
import { readTrackingJob } from '@/lib/dispatch-store';
import { trackingAddresses } from '@/lib/tracking-addresses';
import { closestAddress, trackingStages, type StageAddresses } from '@/lib/tracking-stages';
import { readTrackingDemoPoints, TRACKING_DEMO_ID } from '@/lib/console/deliveries';
import type { Job } from '@/lib/driver-flow';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };
const text = (value: unknown, max = 200) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

// Do not expose proof, driver accounts, device identifiers or raw vehicle tracks.
function publicJob(job: Job, addresses: StageAddresses) {
  return {
    id: text(job.id), status: text(job.status, 20) ?? '待處理',
    sender: text(job.sender) ?? '', recipient: text(job.recipient) ?? '', address: text(job.address, 500) ?? '',
    dispatchDate: text(job.dispatchDate, 40) ?? '', time: text(job.time, 20) ?? '', plate: text(job.plate, 40),
    cancelledAt: text(job.cancelledAt, 40), pickedUpAt: text(job.pickedUpAt, 40),
    transitStartedAt: text(job.transitStartedAt, 40), deliveredAt: text(job.deliveredAt, 40),
    signedAt: text(job.signedAt, 40), addresses,
  };
}

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id')?.trim() ?? '';
  if (!id || id.length > 200 || /[\u0000-\u001f\u007f]/.test(id)) {
    return NextResponse.json({ error: '請提供有效的單號。' }, { status: 400, headers });
  }
  try {
    if (process.env.NODE_ENV === 'development' && id.toUpperCase() === TRACKING_DEMO_ID) {
      const job = {
        id: TRACKING_DEMO_ID, status: '已送達', sender: '葵涌測試倉庫', recipient: '陳小姐（測試）',
        address: '九龍觀塘開源道 88 號（測試收貨點）', dispatchDate: '2026-12-29', time: '10:30', plate: 'TEST-808GPS',
        pickedUpAt: '2026-12-29T09:30:00+08:00', transitStartedAt: '2026-12-29T09:45:00+08:00',
        deliveredAt: '2026-12-29T10:20:00+08:00',
      };
      const points = (readTrackingDemoPoints(job.id) ?? []).map(p => ({ address: p.address, timestamp: Date.parse(p.timestamp) }));
      const addresses: StageAddresses = {};
      for (const { field, at } of trackingStages(job)) addresses[field] = closestAddress(points, Date.parse(at));
      return NextResponse.json({ job: { ...job, addresses } }, { headers });
    }
    const job = readTrackingJob(id);
    if (!job) return NextResponse.json({ error: '找不到此配送單。' }, { status: 404, headers });
    const addresses = request.nextUrl.searchParams.has('lookup') ? {} : await trackingAddresses(job).catch(() => ({}));
    return NextResponse.json({ job: publicJob(job, addresses) }, { headers });
  } catch {
    return NextResponse.json({ error: '查詢服務暫時無法使用。' }, { status: 500, headers });
  }
}
