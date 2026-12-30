import { existsSync, readFileSync } from 'node:fs';
import { NextRequest, NextResponse } from 'next/server';
import { getJob, openDispatchStore } from '@/lib/dispatch-store';
import { ProofMediaError, proofMediaMime, proofMediaPath } from '@/lib/proof-media';
import { verifySession } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

/**
 * Private proof media. Only an Admin or the driver assigned to the job may read
 * it; the file path is validated segment by segment before touching disk.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ jobId: string; eventId: string; file: string }> }) {
  const user = await verifySession(request.cookies.get('onefleet_session')?.value ?? '');
  if (!user) return fail('請登入', 401);
  const { jobId, eventId, file } = await context.params;
  const db = openDispatchStore();
  try {
    const job = getJob(db, jobId);
    const visible = user.role === 'Admin' || (user.role === 'Driver' && job?.driver === user.account && job.status !== '已取消');
    if (!job || !visible) return fail('找不到此憑證', 404);
  } finally {
    db.close();
  }
  let path: string;
  try {
    path = proofMediaPath(jobId, eventId, file);
  } catch (error) {
    if (error instanceof ProofMediaError) return fail(error.message, 400);
    throw error;
  }
  if (!existsSync(path)) return fail('找不到此憑證', 404);
  const data = readFileSync(path);
  return new NextResponse(data as unknown as BodyInit, {
    headers: {
      'Content-Type': proofMediaMime(file),
      'Content-Disposition': `inline; filename="${file}"`,
      'Content-Length': String(data.byteLength),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
