import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/session';
import { listUsers, saveUser } from '@/lib/users-server';

async function handle(request: NextRequest) {
  const session = await verifySession(request.cookies.get('onefleet_session')?.value ?? '');
  if (session?.role !== 'Admin') return NextResponse.json({ error: '請重新以管理員身分登入。' }, { status: 403 });
  if (request.method !== 'GET') {
    const input = request.headers.get('content-type')?.startsWith('application/json') && await request.json().catch(() => null);
    if (!input || typeof input !== 'object') return NextResponse.json({ error: '資料格式錯誤。' }, { status: 400 });
    const error = await saveUser(input, request.method === 'POST', session.account);
    if (error) return NextResponse.json({ error }, { status: 400 });
  }
  return NextResponse.json({ users: await listUsers(), current: session.account }, { headers: { 'Cache-Control': 'no-store' } });
}

export { handle as GET, handle as POST, handle as PATCH };
