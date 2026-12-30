import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/session';
import { getGps } from '@/lib/fleet-gps';
import {
  FleetError, createOption, createRecord, deleteRecord, getRecord, gpsOnlineFor, gpsProvider, listFleet, listOptions,
  loadGps, readMedia, restoreRecord, updateRecord, uploadDocument, isFleetKind,
} from '@/lib/fleet-server';

export const runtime = 'nodejs';

const json = (body: unknown, status = 200) => NextResponse.json(body, { status });
const fail = (error: string, status = 400, field?: string) => NextResponse.json(field ? { error, field } : { error }, { status });

async function authorize(request: NextRequest) {
  const session = await verifySession(request.cookies.get('onefleet_session')?.value ?? '');
  if (!session) return { response: fail('請登入。', 401) };
  if (session.role !== 'Admin') return { response: fail('需要管理員權限。', 403) };
  return { session };
}

async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new FleetError('資料格式不正確。');
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new FleetError('資料格式不正確。');
  return body as Record<string, unknown>;
}

function idFrom(parts: string[]): string {
  if (!parts[1]) throw new FleetError('缺少紀錄 ID。', 404);
  return decodeURIComponent(parts[1]);
}

async function handle(request: NextRequest, parts: string[]): Promise<NextResponse> {
  const auth = await authorize(request);
  if (auth.response) return auth.response;
  const method = request.method;
  const [head, id, action] = parts;

  if (head === 'options') {
    if (method === 'GET' && !id) return json(listOptions());
    if (method === 'POST' && !id) {
      const body = await readJson(request);
      const kind = body.kind;
      if (kind !== 'tenant' && kind !== 'insurer') throw new FleetError('選項類型不正確。', 400, 'kind');
      return json(createOption(kind, body.name), 201);
    }
    return fail('方法不支援。', 405);
  }

  if (head === 'upload') {
    if (method !== 'POST' || id) return fail('方法不支援。', 405);
    const form = await request.formData();
    const file = form.get('file');
    const vehicleId = form.get('vehicleId');
    const kind = form.get('kind');
    if (!(file instanceof Blob)) throw new FleetError('請選擇檔案。', 400, 'file');
    if (typeof vehicleId !== 'string' || !vehicleId) throw new FleetError('請選擇車輛。', 400, 'vehicleId');
    if (typeof kind !== 'string' || !isFleetKind(kind)) throw new FleetError('文件類型不正確。', 400, 'kind');
    const result = uploadDocument({
      vehicleId,
      kind,
      mimeType: file.type,
      fileName: file instanceof File ? file.name : undefined,
      data: new Uint8Array(await file.arrayBuffer()),
    });
    return json(result, 201);
  }

  if (head === 'media') {
    if (method !== 'GET') return fail('方法不支援。', 405);
    const media = readMedia(idFrom(parts));
    return new NextResponse(media.data as unknown as BodyInit, {
      headers: {
        'Content-Type': media.mimeType,
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(media.fileName || 'document')}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  }

  if (!isFleetKind(head)) return fail('找不到資源。', 404);

  if (!id) {
    if (method === 'GET') return json(await listFleet(head, request.nextUrl.searchParams, { getGps: gpsProvider() ?? getGps }));
    if (method === 'POST') {
      const result = createRecord(head, await readJson(request), auth.session.account);
      return json(result.row, result.created ? 201 : 200);
    }
    return fail('方法不支援。', 405);
  }

  if (action === 'restore') {
    if (method !== 'POST') return fail('方法不支援。', 405);
    return json(restoreRecord(head, id));
  }
  if (action) return fail('找不到資源。', 404);

  if (method === 'GET') {
    const row = getRecord(head, id);
    if (!row) return fail('紀錄不存在。', 404);
    if (head === 'vehicles') row.gpsOnline = gpsOnlineFor(row.gpsDeviceId, await loadGps(gpsProvider() ?? getGps));
    return json(row);
  }
  if (method === 'PATCH') return json(updateRecord(head, id, await readJson(request)));
  if (method === 'DELETE') return json(deleteRecord(head, id));
  return fail('方法不支援。', 405);
}

function route(request: NextRequest, context: { params: Promise<{ parts: string[] }> }): Promise<NextResponse> {
  return context.params.then(({ parts }) => handle(request, parts)).catch((error: unknown) => {
    if (error instanceof FleetError) return fail(error.message, error.status, error.field);
    console.error('[fleet-api]', error);
    return fail('伺服器錯誤。', 500);
  });
}

export { route as GET, route as POST, route as PATCH, route as DELETE };
