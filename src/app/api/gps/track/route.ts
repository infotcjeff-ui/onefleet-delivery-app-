import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
import { gpsSession } from '@/lib/gps-server';
import { readTrackingJob } from '@/lib/dispatch-store';
import { getRecord } from '@/lib/fleet-server/store';
import { readTrackingDemoPoints } from '@/lib/console/deliveries';

export async function GET(request: NextRequest) {
  try {
    const deviceId = request.nextUrl.searchParams.get("deviceId")?.trim();
    const jobId = request.nextUrl.searchParams.get("jobId")?.trim();
    const fromValue = request.nextUrl.searchParams.get("from");
    const toValue = request.nextUrl.searchParams.get("to");
    let from = fromValue ? Date.parse(fromValue) : Date.now() - 2 * 60 * 60 * 1000;
    let to = toValue ? Date.parse(toValue) : Date.now();
    if (!deviceId || deviceId.length > 100 || !jobId || jobId.length > 200 || !Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 31 * 24 * 60 * 60 * 1000) {
      return NextResponse.json({ error: "請提供有效的 GPS 設備、配送單號和時間範圍（最多 31 天）。" }, { status: 400 });
    }
    const demoPoints = readTrackingDemoPoints(jobId);
    if (demoPoints && deviceId === 'TEST-808GPS') {
      const points = demoPoints.filter(point => {
        const timestamp = Date.parse(point.timestamp);
        return timestamp >= from && timestamp <= to;
      });
      return NextResponse.json({ points, rangeStart: new Date(from).toISOString(), rangeEnd: new Date(to).toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const job = readTrackingJob(jobId) as { vehicleId?: unknown; plate?: unknown; gpsPlateNumber?: unknown; pickedUpAt?: unknown; signedAt?: unknown; status?: unknown } | undefined;
    if (!job) return NextResponse.json({ error: '找不到配送單。' }, { status: 404 });
    const matchesDevice = job.vehicleId === deviceId;
    const assignedVehicle = typeof job.vehicleId === 'string' ? getRecord('vehicles', job.vehicleId) : null;
    const matchesPlate = assignedVehicle?.gpsDeviceId === deviceId || [job.plate, job.gpsPlateNumber, assignedVehicle?.gpsPlateNumber].some(value =>
      typeof value === 'string' && value.replaceAll(' ', '').toUpperCase() === deviceId.replaceAll(' ', '').toUpperCase());
    if (!matchesDevice && !matchesPlate) return NextResponse.json({ error: '配送單與 GPS 車輛不相符。' }, { status: 403 });
    if (typeof job.pickedUpAt === 'string') {
      const pickedUp = Date.parse(job.pickedUpAt);
      if (Number.isFinite(pickedUp)) from = Math.max(from, pickedUp);
    }
    if (to <= from) return NextResponse.json({ points: [] }, { headers: { 'Cache-Control': 'no-store' } });
    if (job.status === '已取消') return NextResponse.json({ points: [] }, { headers: { 'Cache-Control': 'no-store' } });
    if (job.status === '已完成') {
      if (typeof job.signedAt !== 'string') return NextResponse.json({ points: [] }, { headers: { 'Cache-Control': 'no-store' } });
      const signedAt = Date.parse(job.signedAt);
      if (!Number.isFinite(signedAt)) return NextResponse.json({ points: [] }, { headers: { 'Cache-Control': 'no-store' } });
      to = Math.min(to, signedAt);
      if (to <= from) return NextResponse.json({ points: [] }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const end = new Date(to);
    const start = new Date(from);
    const fmt = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")} ${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}:${String(value.getSeconds()).padStart(2, "0")}`;
    const { baseUrl, jsession } = await gpsSession();
    const url = new URL("/StandardApiAction_queryTrackDetail.action", baseUrl);
    url.searchParams.set("jsession", jsession);
    url.searchParams.set("devIdno", deviceId);
    url.searchParams.set("begintime", fmt(start));
    url.searchParams.set("endtime", fmt(end));
    url.searchParams.set("toMap", "1");
    url.searchParams.set("currentPage", "1");
    url.searchParams.set("pageRecords", "500");
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("808GPS 軌跡查詢失敗。");
    const data = await response.json() as { result?: number; tracks?: Array<{ lng?: number | string; lat?: number | string; gt?: string; sp?: number; pos?: string; addr?: string }> };
    if (data.result !== 0) throw new Error("808GPS 回傳軌跡查詢錯誤。");
    const points = (data.tracks ?? []).flatMap((point) => {
      const longitude = Number(point.lng) / 1000000;
      const latitude = Number(point.lat) / 1000000;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return [];
      return [{ latitude, longitude, timestamp: point.gt ?? "", speed: point.sp ?? null, address: String(point.pos ?? point.addr ?? "").slice(0, 300) }];
    });
    return NextResponse.json({ points, rangeStart: start.toISOString(), rangeEnd: end.toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "GPS 軌跡服務暫時無法使用。" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
