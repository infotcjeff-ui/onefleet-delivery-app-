import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
import { gpsSession } from '@/lib/gps-server';

export async function GET(request: NextRequest) {
  try {
    const deviceId = request.nextUrl.searchParams.get("deviceId")?.trim();
    if (!deviceId || deviceId.length > 100) return NextResponse.json({ error: "請提供有效的 GPS Device ID。" }, { status: 400 });
    const end = new Date();
    const start = new Date(end.getTime() - 2 * 60 * 60 * 1000);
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
    const data = await response.json() as { result?: number; tracks?: Array<{ lng?: number | string; lat?: number | string; gt?: string; sp?: number }> };
    if (data.result !== 0) throw new Error("808GPS 回傳軌跡查詢錯誤。");
    const points = (data.tracks ?? []).flatMap((point) => {
      const longitude = Number(point.lng) / 1000000;
      const latitude = Number(point.lat) / 1000000;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return [];
      return [{ latitude, longitude, timestamp: point.gt ?? "", speed: point.sp ?? null }];
    });
    return NextResponse.json({ points, rangeStart: start.toISOString(), rangeEnd: end.toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "GPS 軌跡服務暫時無法使用。" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
