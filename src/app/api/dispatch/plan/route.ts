import { NextRequest, NextResponse } from 'next/server';
import { buildPlan, isHKPoint, requireDispatchUser } from '@/lib/dispatch-plan';

export const runtime = 'nodejs';
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  if (!requireDispatchUser(req)) return fail('請登入', 401);
  if (!req.headers.get('content-type')?.startsWith('application/json')) return fail('資料格式不正確');
  const body = await req.json().catch(() => null);
  if (!body || !isHKPoint(body.origin) || !Array.isArray(body.points)
    || body.points.length < 1 || body.points.length > 20 || !body.points.every(isHKPoint)
    || (body.optimize !== undefined && typeof body.optimize !== 'boolean')
    || (body.roundTrip !== undefined && typeof body.roundTrip !== 'boolean')) {
    return fail('起點、停點或參數無效（停點須為 1 至 20 個香港座標）');
  }
  try {
    const plan = await buildPlan(body.origin, body.points, body.optimize === true, body.roundTrip === true, AbortSignal.timeout(15000));
    const { source: _source, ...result } = plan;
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      return fail('路線規劃逾時', 504);
    }
    return fail(error instanceof Error && error.message ? error.message : '路線規劃失敗', 502);
  }
}
