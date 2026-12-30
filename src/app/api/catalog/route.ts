import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/session';
import { openDispatchStore } from '@/lib/dispatch-store';
import { CatalogError, readCatalog, validCatalogKey, writeCatalog } from '@/lib/catalog-store';

export const runtime = 'nodejs';

/**
 * Admin catalog API, backed by the dispatch SQLite database.
 *
 *   GET  /api/catalog              -> { catalogs: { key: { rows, version, exists } } }
 *   GET  /api/catalog?key=<key>     -> { key, rows, version, exists }
 *   PUT  /api/catalog?key=<key>     body { rows, version?, migrate? } -> same as GET
 *   POST /api/catalog              body { rows: { key: rows[] } } -> imports missing
 *                                  keys from local development only, never live
 *
 * `version` is the content hash from the last read. A stale version (or a row
 * changed by a dispatch reservation in between) answers 409.
 */

const noStore = { 'Cache-Control': 'no-store' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

function fail(error: unknown) {
  if (error instanceof CatalogError) return json({ error: error.message }, error.status);
  console.error('[catalog-api]', error);
  return json({ error: '伺服器錯誤。' }, 500);
}

async function authorize(request: NextRequest) {
  const session = await verifySession(request.cookies.get('onefleet_session')?.value ?? '');
  if (!session) return { response: json({ error: '請登入。' }, 401) };
  if (session.role !== 'Admin') return { response: json({ error: '需要管理員權限。' }, 403) };
  return { session };
}

function snapshot(key: string) {
  const db = openDispatchStore();
  try {
    return readCatalog(db, key);
  } finally {
    db.close();
  }
}

async function readBody(request: NextRequest): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new CatalogError('資料格式不正確。');
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new CatalogError('資料格式不正確。');
  return body as Record<string, unknown>;
}

async function handle(request: NextRequest, migrate: boolean) {
  const auth = await authorize(request);
  if (auth.response) return auth.response;
  const key = request.nextUrl.searchParams.get('key');

  if (request.method === 'GET') {
    if (!key) {
      const db = openDispatchStore();
      try {
        const rows = db.prepare('SELECT key FROM catalog ORDER BY key').all();
        return json({ catalogs: Object.fromEntries(rows.map((row) => {
          const entry = readCatalog(db, String(row.key));
          return [entry.key, { rows: entry.rows, version: entry.version, exists: entry.exists }];
        })) });
      } finally {
        db.close();
      }
    }
    return json(snapshot(validCatalogKey(key)));
  }

  if (request.method !== 'PUT' && request.method !== 'POST') return json({ error: '方法不支援。' }, 405);
  const body = await readBody(request);
  const db = openDispatchStore();
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (migrate) {
        const rows = body.rows;
        if (!rows || typeof rows !== 'object' || Array.isArray(rows)) throw new CatalogError('匯入資料格式不正確。');
        const migrated: string[] = [];
        for (const [entryKey, entryRows] of Object.entries(rows as Record<string, unknown>)) {
          const before = readCatalog(db, validCatalogKey(entryKey));
          const after = writeCatalog(db, { key: entryKey, rows: entryRows, migrate: true });
          if (!before.exists && after.exists) migrated.push(entryKey);
        }
        db.exec('COMMIT');
        return json({ ok: true, migrated });
      }
      if (!key) throw new CatalogError('缺少目錄鍵值。');
      const version = body.version;
      if (version !== undefined && version !== null && typeof version !== 'string') throw new CatalogError('版本格式不正確。');
      const result = writeCatalog(db, { key, rows: body.rows, version: version as string | null | undefined });
      db.exec('COMMIT');
      return json(result);
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    db.close();
  }
}

export const GET = (request: NextRequest) => handle(request, false).catch(fail);
export const PUT = (request: NextRequest) => handle(request, false).catch(fail);
export const POST = (request: NextRequest) => handle(request, true).catch(fail);
