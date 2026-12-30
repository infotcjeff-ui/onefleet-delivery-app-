import { join } from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/session';
import { developmentRoot, isLiveEnvironment, prepareStorageFile } from '@/lib/storage';
import { localOrders } from '@/lib/local-test-orders';

export const dynamic = 'force-dynamic';

async function handle(request: NextRequest) {
  const host = request.headers.get('host') ?? '';
  const origin = `${request.nextUrl.protocol}//${host}`;
  if (process.env.NODE_ENV !== 'development' || isLiveEnvironment() ||
      !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
      (request.method !== 'GET' && request.headers.get('origin') !== origin)) {
    return new NextResponse(null, { status: 404 });
  }
  const session = await verifySession(request.cookies.get('onefleet_session')?.value ?? '');
  if (session?.role !== 'Admin') return new NextResponse(null, { status: 403 });

  const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  const db = new sqlite.DatabaseSync(prepareStorageFile(join(developmentRoot(), 'local-test-orders.sqlite')));
  try {
    const result = localOrders(db, JSON.stringify([origin, session.account]), request.method, request.headers.get('x-test-batch'));
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } finally {
    db.close();
  }
}

export { handle as GET, handle as POST, handle as DELETE };
