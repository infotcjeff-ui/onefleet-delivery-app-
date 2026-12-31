import { readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { createConnection } from 'node:net';
import { gpsEnvPath, prepareStorageFile } from './storage';

const file = gpsEnvPath();
const fallback = 'https://console.onefleet.hk';
function source() {
  try { return readFileSync(file, 'utf8'); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return ''; throw e; }
}
export function gpsConfig(text = source()) {
  const env = parseEnv(text);
  const get = (key: string) => env[key]?.replaceAll('\\$', '$') ?? process.env[key] ?? '';
  return { baseUrl: get('GPS_808_BASE_URL') || fallback, account: get('GPS_808_ACCOUNT'), password: get('GPS_808_PASSWORD'), videoPort: get('GPS_808_VIDEO_PORT') || '6604' };
}
export class InputError extends Error {}
function origin(value: string) {
  try {
    const u = new URL(value);
    if (u.protocol === 'https:' && !u.username && !u.password) return u.origin;
  } catch {}
  throw new InputError('請輸入有效的 HTTPS 網址。');
}
function parsePort(value: unknown) {
  if (typeof value !== 'string' || !/^\d{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
    throw new InputError('視訊伺服器 Port 必須是 1 至 65535 的整數。');
  }
  return Number(value);
}
export function videoConnected(baseUrl: string, videoPort: string) {
  const host = new URL(origin(baseUrl)).hostname.replace(/^\[|\]$/g, '');
  const port = parsePort(videoPort);
  return new Promise<boolean>((resolve) => {
    const socket = createConnection({ host, port });
    const timer = setTimeout(() => finish(false), 4000);
    function finish(connected: boolean) {
      clearTimeout(timer);
      socket.destroy();
      resolve(connected);
    }
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}
function quote(value: string) {
  const delimiter = ["'", '`', '"'].find(d => !value.includes(d));
  if (!delimiter || /[\r\n\0]|\\$/.test(value) || (delimiter === '"' && /\\[nr]/.test(value))) throw new InputError('輸入含有環境檔無法安全儲存的字元。');
  return delimiter + value.replaceAll('$', '\\$') + delimiter;
}
export function saveGps(input: Record<string, unknown>) {
  if (typeof input?.baseUrl !== 'string' || typeof input.account !== 'string' || typeof input.password !== 'string') throw new InputError('設定格式錯誤。');
  const text = source();
  const old = gpsConfig(text);
  const baseUrl = origin(input.baseUrl.trim());
  const account = input.account.trim();
  if (!account) throw new InputError('請輸入登入帳戶。');
  if (!input.password && (!old.password || account !== old.account || baseUrl !== origin(old.baseUrl))) throw new InputError('首次設定或更改主機、帳戶時，請重新輸入密碼。');
  const password = input.password || old.password;
  const videoPort = String(parsePort(input.videoPort === undefined ? old.videoPort : input.videoPort));
  const entries = { GPS_808_BASE_URL: baseUrl, GPS_808_ACCOUNT: account, GPS_808_PASSWORD: password, GPS_808_VIDEO_PORT: videoPort };
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  let next = text;
  for (const [key, value] of Object.entries(entries)) {
    const pattern = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${key}[ \\t]*=.*$`, 'gm');
    const line = `${key}=${quote(value)}`;
    next = pattern.test(next) ? next.replace(pattern, () => line) : next + (next && !next.endsWith('\n') ? newline : '') + line + newline;
  }
  const parsed = gpsConfig(next);
  if (parsed.account !== account || parsed.password !== password || parsed.baseUrl !== baseUrl || parsed.videoPort !== videoPort) throw new InputError('無法確認設定格式，未寫入檔案。');
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    prepareStorageFile(file);
    writeFileSync(temp, next, { mode: 0o600, flag: 'wx' });
    renameSync(temp, file);
  } finally { rmSync(temp, { force: true }); }
}

export async function gpsSession() {
  const { baseUrl, account, password } = gpsConfig();
  if (!account || !password) throw new Error('請先設定 808GPS 帳戶及密碼。');
  const host = origin(baseUrl);
  if (sessionCache && sessionCache.baseUrl === host && sessionCache.account === account && sessionCache.password === password && Date.now() < sessionCache.expiresAt) {
    return { baseUrl: sessionCache.baseUrl, jsession: sessionCache.jsession };
  }
  const passwordMd5 = createHash('md5').update(password).digest('hex');
  const response = await fetch(`${host}/StandardApiAction_login.action`, {
    method: 'POST', body: new URLSearchParams({ account, password: passwordMd5 }), redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('808GPS 登入請求失敗。');
  const data = await response.json();
  if (data.result !== 0 || !data.jsession) throw new Error(`808GPS 登入失敗（代碼 ${String(data.result ?? '未知')}），請檢查帳戶設定。`);
  const jsession = String(data.jsession);
  sessionCache = { baseUrl: host, account, password, jsession, expiresAt: Date.now() + 5 * 60_000 };
  return { baseUrl: host, jsession };
}

export type GpsVehicleLocation = { plate: string; latitude: number; longitude: number; timestamp: number | null; address: string };

let sessionCache: { baseUrl: string; account: string; password: string; jsession: string; expiresAt: number } | undefined;
let locationsCache: { value: GpsVehicleLocation[]; at: number } | undefined;
let locationsInflight: Promise<GpsVehicleLocation[]> | undefined;
const LOCATIONS_TTL = 10_000;
const addressCache = new Map<string, { value: string; at: number }>();
const ADDRESS_TTL = 30 * 60_000;
const COORDS_ONLY_RE = /^\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*$/;

async function resolveGpsAddress(latitude: number, longitude: number, rawPos: string): Promise<string> {
  const trimmed = rawPos.trim();
  if (trimmed && !COORDS_ONLY_RE.test(trimmed)) return trimmed;
  const key = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
  const cached = addressCache.get(key);
  if (cached && Date.now() - cached.at < ADDRESS_TTL) return cached.value;
  try {
    const url = new URL('https://photon.komoot.io/reverse');
    url.search = new URLSearchParams({ lat: latitude.toFixed(5), lon: longitude.toFixed(5), lang: 'default' }).toString();
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'OneFleet-Dispatch/1.0' } });
    if (response.ok) {
      const data = await response.json() as { features?: Array<{ properties?: Record<string, string | undefined> }> };
      const p = data.features?.[0]?.properties;
      if (p) {
        const streetLine = [p.housenumber, p.street].filter(Boolean).join(' ');
        const parts = [p.district, p.locality, streetLine, p.name].filter((v, i, arr): v is string => Boolean(v) && arr.indexOf(v) === i);
        const resolved = parts.join(' ');
        if (resolved) {
          addressCache.set(key, { value: resolved, at: Date.now() });
          return resolved;
        }
      }
    }
  } catch { /* fall through to fallback */ }
  try {
    const url = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client');
    url.search = new URLSearchParams({ latitude: latitude.toFixed(5), longitude: longitude.toFixed(5), localityLanguage: 'zh-HK' }).toString();
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (response.ok) {
      const data = await response.json() as { city?: string; locality?: string; localityInfo?: { administrative?: Array<{ name?: string }> } };
      const admin = (data.localityInfo?.administrative ?? []).map((item) => item.name).filter(Boolean).slice(-2);
      const parts = [...admin, data.locality, data.city].filter((v, i, arr): v is string => Boolean(v) && arr.indexOf(v) === i);
      return parts.join(' ');
    }
  } catch { /* ignore */ }
  return '';
}

/** Latest reported position of every vehicle known to 808GPS. Callers must narrow it before exposing anything. */
export async function gpsVehicleLocations(): Promise<GpsVehicleLocation[]> {
  if (locationsCache && Date.now() - locationsCache.at < LOCATIONS_TTL) return locationsCache.value;
  if (locationsInflight) return locationsInflight;
  const request = (async () => {
    const { baseUrl, jsession } = await gpsSession();
    const url = new URL('/StandardApiAction_vehicleStatus.action', baseUrl);
    url.searchParams.set('jsession', jsession);
    url.searchParams.set('toMap', '1');
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('808GPS 位置查詢失敗。');
    const data = await response.json() as { result?: number; infos?: Array<{ vi?: string | number; tm?: number; jd?: number; wd?: number; pos?: string }> };
    if (data.result !== 0) {
      // An expired jsession should not be reused; force a fresh login next time.
      sessionCache = undefined;
      throw new Error('808GPS 回傳位置查詢錯誤。');
    }
    const rows = (data.infos ?? []).flatMap((row) => {
      const longitude = Number(row.jd) / 1000000;
      const latitude = Number(row.wd) / 1000000;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return [];
      return [{ plate: String(row.vi ?? ''), latitude, longitude, timestamp: typeof row.tm === 'number' ? row.tm : null, rawPos: String(row.pos ?? '') }];
    });
    const value = await Promise.all(rows.map(async (row) => ({
      plate: row.plate,
      latitude: row.latitude,
      longitude: row.longitude,
      timestamp: row.timestamp,
      address: await resolveGpsAddress(row.latitude, row.longitude, row.rawPos),
    })));
    locationsCache = { value, at: Date.now() };
    return value;
  })().finally(() => { locationsInflight = undefined; });
  locationsInflight = request;
  return request;
}
