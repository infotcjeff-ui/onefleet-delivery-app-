import { NextRequest, NextResponse } from 'next/server';
import { getJob, openDispatchStore } from '@/lib/dispatch-store';
import { ProofMediaError, saveMedia } from '@/lib/proof-media';
import { verifySession } from '@/lib/session';

export const runtime = 'nodejs';

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

/**
 * Store one proof image privately and return its authorized relative URL.
 * Same authorization as reading: Admin, or the driver assigned to the job.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ jobId: string; eventId: string }> }) {
  const user = await verifySession(request.cookies.get('onefleet_session')?.value ?? '');
  if (!user) return fail('請登入', 401);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fail('資料格式不正確');
  const { jobId, eventId } = await context.params;
  const db = openDispatchStore();
  try {
    const job = getJob(db, jobId);
    const visible = user.role === 'Admin' || (user.role === 'Driver' && job?.driver === user.account && job.status !== '已取消');
    if (!job || !visible) return fail('找不到此派單', 404);
  } finally {
    db.close();
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return fail('資料格式不正確');
  const { kind, dataURL } = body as { kind?: unknown; dataURL?: unknown };
  try {
    const url = saveMedia(jobId, eventId, String(kind ?? ''), String(dataURL ?? ''));
    return NextResponse.json({ url }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof ProofMediaError) return fail(error.message, 413);
    throw error;
  }
}
