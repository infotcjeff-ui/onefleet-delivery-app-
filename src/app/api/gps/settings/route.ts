import { gpsConfig, InputError, saveGps, videoConnected } from '@/lib/gps-server';

export const dynamic = 'force-dynamic';
function json(data: object, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}
function local(request: Request) {
  const host = request.headers.get('host') || '';
  return process.env.NODE_ENV === 'development' && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
    && !request.headers.has('forwarded') && !request.headers.has('x-forwarded-host-override')
    && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.headers.get('x-forwarded-for') || '')
    && request.headers.get('x-onefleet-settings') === '1';
}
export async function GET(request: Request) {
  if (!local(request)) return json({ error: '僅限本機開發模式，請使用 localhost 開啟。' }, 403);
  try {
    const { baseUrl, account, password, videoPort } = gpsConfig();
    if (request.method === 'GET' && new URL(request.url).searchParams.get('check') === 'video') {
      return json({ connected: await videoConnected(baseUrl, videoPort) });
    }
    return json({ baseUrl, account, videoPort, configured: Boolean(account && password) });
  } catch { return json({ error: '無法讀取 GPS 設定。' }, 500); }
}
export async function POST(request: Request) {
  const host = request.headers.get('host');
  if (!local(request) || ![`http://${host}`, `https://${host}`].includes(request.headers.get('origin') || '') || request.headers.get('content-type') !== 'application/json') return json({ error: '只允許本機同源設定。' }, 403);
  try {
    const body = await request.text();
    if (body.length > 4096) return json({ error: '設定內容過長。' }, 400);
    saveGps(JSON.parse(body));
    return GET(request);
  } catch (e) {
    return e instanceof InputError ? json({ error: e.message }, 400) : json({ error: '儲存失敗，請檢查 .env.local 寫入權限。' }, 500);
  }
}
