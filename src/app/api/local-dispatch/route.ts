import { NextRequest, NextResponse } from 'next/server';
import { openDispatchStore } from '@/lib/dispatch-store';
import { sandboxPath, sandboxJobs, changeSandbox } from '@/lib/local-dispatch-server';
import { TestAddressLimitError } from '@/lib/local-test-orders';
import { verifySession } from '@/lib/session';
import { identity } from '@/lib/users-server';

import { CATALOG_KEYS, readCatalog } from '@/lib/catalog-store';

const testDriver = 'driver01';

export const runtime = 'nodejs';

function pickupWarehouses() {
  const catalog = openDispatchStore();
  try {
    return readCatalog(catalog, CATALOG_KEYS.warehouses).rows.flatMap(({ id, name, address, active }) =>
      active !== false && active !== 0 && typeof name === 'string' && name.trim() && typeof address === 'string' && address.trim()
        ? [{ id, address: address.trim() }] : []);
  } finally { catalog.close(); }
}

async function handle(req: NextRequest) {
  const path = sandboxPath(req);
  if (!path) return new NextResponse(null, { status: 404 });
  const user = await verifySession(req.cookies.get('onefleet_session')?.value ?? '');
  if (user?.role !== 'Admin') return NextResponse.json({ error: '沒有操作權限' }, { status: 403 });
  if (req.method === 'POST' && (await identity(testDriver))?.role !== 'Driver') {
    return NextResponse.json({ error: `司機帳號 ${testDriver} 不存在或未啟用。` }, { status: 409 });
  }
  const db = openDispatchStore(path);
  try {
    if (req.method === 'GET') return NextResponse.json({ jobs: sandboxJobs(db) });
    const warehouses = req.method === 'POST' ? pickupWarehouses() : [];
    if (req.method === 'POST' && !warehouses.length) return NextResponse.json({ error: '沒有已填寫名稱及地址的可用倉庫。' }, { status: 409 });
    const result = req.method === 'DELETE'
      ? changeSandbox(db, [], req.headers.get('if-match'))
      : changeSandbox(db, [testDriver], undefined, new Date(), warehouses);
    if (!result) return NextResponse.json({ error: '測試單已變更，請重新確認刪除數量。' }, { status: 409 });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof TestAddressLimitError) return NextResponse.json({ error: error.message }, { status: 409 });
    throw error;
  } finally { db.close(); }
}

export { handle as GET, handle as POST, handle as DELETE };
