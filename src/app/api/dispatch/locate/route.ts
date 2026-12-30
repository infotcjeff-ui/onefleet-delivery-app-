import { NextRequest, NextResponse } from 'next/server';
import { isHKPoint, lookupAddresses, requireDispatchUser, reverseAddress } from '@/lib/dispatch-plan';
import { testLookupAddress } from '@/lib/local-addresses';

export const runtime = 'nodejs';
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  if (!requireDispatchUser(req)) return fail('請登入', 401);
  if (!req.headers.get('content-type')?.startsWith('application/json')) return fail('資料格式不正確');
  const body = await req.json().catch(() => null);
  try {
    if (body?.point !== undefined) {
      if (!isHKPoint(body.point)) return fail('目前位置不在香港範圍內，請輸入出發地址。');
      const address = await reverseAddress(body.point, AbortSignal.timeout(8000));
      return NextResponse.json({ address });
    }
    const address = typeof body?.address === 'string' ? body.address.trim() : '';
    if (!address || address.length > 255) return fail('地址無效');
    const points = await lookupAddresses(testLookupAddress(address), AbortSignal.timeout(12000));
    return NextResponse.json({ points });
  } catch (error) {
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      return fail('地址查冊逾時', 504);
    }
    return fail(error instanceof Error ? error.message : '地址查冊失敗', 502);
  }
}
