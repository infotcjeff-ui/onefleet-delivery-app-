import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
import { gpsVehicleLocations } from '@/lib/gps-server';

export async function GET() {
  try {
    const locations = await gpsVehicleLocations();
    return NextResponse.json({ locations, updatedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "GPS 服務暫時無法使用。" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
