import { verifySession } from './session';
import type { NextRequest } from 'next/server';

export const HK = { minLng: 113.75, maxLng: 114.55, minLat: 22.1, maxLat: 22.6 } as const;
export type LngLat = [number, number];

export function isHKPoint(value: unknown): value is LngLat {
  return Array.isArray(value) && value.length === 2
    && typeof value[0] === 'number' && typeof value[1] === 'number'
    && Number.isFinite(value[0]) && Number.isFinite(value[1])
    && value[0] >= HK.minLng && value[0] <= HK.maxLng
    && value[1] >= HK.minLat && value[1] <= HK.maxLat;
}

export async function requireDispatchUser(req: NextRequest): Promise<{ account: string; role: string; exp: number } | null> {
  const user = await verifySession(req.cookies.get('onefleet_session')?.value ?? '');
  return user && (user.role === 'Admin' || user.role === 'Driver') ? user : null;
}

let nextReverseLookup = 0;
export async function reverseAddress([lng, lat]: LngLat, signal: AbortSignal): Promise<string> {
  const now = Date.now();
  if (now < nextReverseLookup) throw Error('地址查詢頻繁，請稍後再試。');
  nextReverseLookup = now + 1000;
  const url = new URL('https://nominatim.openstreetmap.org/reverse');
  url.search = new URLSearchParams({ format: 'jsonv2', lat: lat.toFixed(5), lon: lng.toFixed(5), 'accept-language': 'zh-HK,zh-Hant,zh' }).toString();
  const response = await fetch(url, { signal, cache: 'no-store', headers: { 'User-Agent': 'OneFleet-Dispatch/1.0' } });
  const data = response.ok ? await response.json() : null;
  if (data && !Object.values(data.address ?? {}).includes('CN-HK') && data.address?.country_code !== 'hk') {
    throw Error('未能確認目前位置在香港，請輸入香港地址。');
  }
  const { suburb, neighbourhood, road, house_number } = data?.address ?? {};
  // Approximate local distances in metres at Hong Kong latitudes.
  const distance = Math.hypot((Number(data?.lat) - lat) * 111_320, (Number(data?.lon) - lng) * 103_000);
  if (data && (!Number.isFinite(distance) || distance > 50)) {
    throw Error('附近地址與裝置位置不符，未更新出發地點。請手動輸入地址。');
  }
  const street = road && `${road}${house_number ? `${house_number}號` : ''}`;
  const parts = [suburb || neighbourhood, street, data?.name].filter(Boolean);
  if (!street && !data?.name) throw Error('未能查到目前位置的地址，請手動輸入出發地址。');
  return [...new Set(parts)].join(' ');
}

/** Public OSRM endpoints are throttled to at most one request per second. */
export function osrmThrottle() {
  let next = 0;
  return async function throttled<T>(url: URL, signal: AbortSignal, retry = true): Promise<T> {
    signal.throwIfAborted();
    const now = Date.now();
    const wait = Math.max(0, next - now);
    next = now + wait + 1000;
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    signal.throwIfAborted();
    const stage = url.pathname.includes('/table/') ? '查詢站間車程' : '取得行車路線';
    const attempt = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
    let data: { code?: string };
    try {
      const response = await fetch(url, { cache: 'no-store', signal: attempt, headers: { Accept: 'application/json' } });
      if (!response.ok) {
        if (retry && [502, 503, 504].includes(response.status) && !response.headers.has('retry-after')) {
          await response.body?.cancel();
          return throttled<T>(url, signal, false);
        }
        throw new Error(`${stage}失敗（OSRM ${response.status}），請稍後再試。`);
      }
      data = await response.json();
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof TypeError) && !attempt.aborted) throw error;
      const code = (error as { cause?: { code?: string } })?.cause?.code;
      console.warn('OSRM', stage, code ?? (attempt.aborted ? 'timeout' : 'network error'));
      if (retry) return throttled<T>(url, signal, false);
      throw new Error(`${stage}失敗，暫時無法連接道路服務，請稍後再試。`);
    }
    if (data.code && data.code !== 'Ok') throw new Error(`OSRM ${data.code}`);
    return data as T;
  };
}

function decodeValues(encoded: string): number[] {
  const values: number[] = [];
  let index = 0;
  let result = 0;
  let shift = 0;
  while (index < encoded.length) {
    let byte: number;
    do {
      if (index >= encoded.length) throw new Error('無效的路線幾何');
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    values.push((result & 1) ? ~(result >> 1) : (result >> 1));
    result = 0;
    shift = 0;
  }
  return values;
}

/** Decode Google/OSRM encoded polyline into [lng, lat] coordinates. */
export function decodePolyline(encoded: string, precision = 6): LngLat[] {
  const values = decodeValues(encoded);
  if (values.length % 2) throw new Error('無效的路線幾何');
  const factor = 10 ** precision;
  const points: LngLat[] = [];
  let lat = 0;
  let lng = 0;
  for (let i = 0; i < values.length; i += 2) {
    lat += values[i];
    lng += values[i + 1];
    points.push([lng / factor, lat / factor]);
  }
  return points;
}

function routeCoordinates(geometry: unknown): LngLat[] {
  if (typeof geometry === 'string') return decodePolyline(geometry, 6);
  if (geometry && typeof geometry === 'object' && Array.isArray((geometry as { coordinates?: unknown }).coordinates)) {
    const coordinates = (geometry as { coordinates: unknown[] }).coordinates;
    if (coordinates.length >= 2 && coordinates.every(coord => isHKPoint(coord))) return coordinates as LngLat[];
  }
  throw new Error('OSRM 回傳的道路幾何無效');
}

export type Plan = {
  order: number[];
  geometry: LngLat[];
  seconds: number;
  meters: number;
  legs: number[];
  source: 'local' | 'vroom';
};

/** Direction-aware nearest neighbour followed by directed 2-opt, keeping the original order if better. */
export function optimizeOrder(durations: (number | null)[][], count: number, roundTrip = false): number[] {
  const cost = (from: number, to: number) => {
    const value = durations[from]?.[to];
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : Infinity;
  };
  const total = (order: number[]) => {
    let sum = 0;
    for (let i = 0; i < order.length; i++) {
      const leg = cost(i === 0 ? 0 : order[i - 1] + 1, order[i] + 1);
      if (!Number.isFinite(leg)) return Infinity;
      sum += leg;
    }
    if (roundTrip && order.length) {
      const back = cost(order[order.length - 1] + 1, 0);
      if (!Number.isFinite(back)) return Infinity;
      sum += back;
    }
    return sum;
  };
  if (count === 0) return [];
  const original = Array.from({ length: count }, (_, i) => i);
  const unused = new Set(original);
  const order: number[] = [];
  let current = 0;
  while (unused.size) {
    let best = -1;
    let bestCost = Infinity;
    for (const candidate of unused) {
      const value = cost(current, candidate + 1);
      if (value < bestCost) { bestCost = value; best = candidate; }
    }
    if (best < 0 || !Number.isFinite(bestCost)) return Number.isFinite(total(original)) ? original : [];
    order.push(best);
    unused.delete(best);
    current = best + 1;
  }
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const candidate = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
        if (total(candidate) + 1e-9 < total(order)) {
          order.splice(0, count, ...candidate);
          improved = true;
        }
      }
    }
  }
  const best = total(order) <= total(original) ? order : original;
  return Number.isFinite(total(best)) ? best : [];
}

export function osrmUrl(): string {
  return (process.env.OSRM_URL || 'https://router.project-osrm.org').trim().replace(/\/+$/, '');
}

export function vroomUrl(): string {
  return (process.env.VROOM_URL || '').trim().replace(/\/+$/, '');
}

function osrmCoordinates(points: LngLat[]): string {
  return points.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(';');
}

type OsrmTable = { durations: (number | null)[][]; distances?: (number | null)[][] };
type OsrmRoute = {
  routes?: Array<{ duration?: number; distance?: number; geometry?: unknown; legs?: Array<{ duration?: number }> }>;
};

export type OsrmClient = {
  table: (url: URL, signal: AbortSignal) => Promise<OsrmTable>;
  route: (url: URL, signal: AbortSignal) => Promise<OsrmRoute>;
};

const throttledFetch = osrmThrottle();
const defaultClient: OsrmClient = {
  table: throttledFetch,
  route: throttledFetch,
};

function finite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

async function osrmRoute(client: OsrmClient, origin: LngLat, points: LngLat[], order: number[], roundTrip: boolean, signal: AbortSignal) {
  const coordinates = [origin, ...order.map(i => points[i])];
  if (roundTrip) coordinates.push(origin);
  const url = new URL(`${osrmUrl()}/route/v1/driving/${osrmCoordinates(coordinates)}`);
  url.searchParams.set('overview', 'full');
  url.searchParams.set('geometries', 'geojson');
  const data = await client.route(url, signal);
  const route = data.routes?.[0];
  const expectedLegs = order.length + (roundTrip ? 1 : 0);
  if (!route || !Array.isArray(route.legs) || route.legs.length !== expectedLegs) throw new Error('OSRM 找不到可行路線');
  return {
    geometry: routeCoordinates(route.geometry),
    seconds: finite(route.duration),
    meters: finite(route.distance),
    legs: route.legs.map(leg => finite(leg.duration)),
  };
}

async function vroomPlan(origin: LngLat, points: LngLat[], roundTrip: boolean, signal: AbortSignal, client: OsrmClient): Promise<Plan | null> {
  const base = vroomUrl();
  if (!base) return null;
  // VROOM's c flag is plan validation, not round-trip optimisation.
  const options = { g: false };
  const response = await fetch(base, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    signal,
    body: JSON.stringify({
      vehicles: [{ id: 1, start: origin, ...(roundTrip ? { end: origin } : {}) }],
      jobs: points.map((location, id) => ({ id, location })),
      options,
    }),
  });
  if (!response.ok) throw new Error('VROOM 優化服務無法使用');
  const data = await response.json() as {
    code?: number;
    error?: string;
    routes?: Array<{ steps?: Array<{ type?: string; id?: number }> }>;
  };
  if (data.code !== 0 || !data.routes?.length) throw new Error(data.error || 'VROOM 找不到可行路線');
  const route = data.routes[0];
  const order = (route.steps || []).filter(step => step.type === 'job' && typeof step.id === 'number').map(step => step.id as number);
  if (order.length !== points.length || new Set(order).size !== points.length || order.some(i => !Number.isInteger(i) || i < 0 || i >= points.length)) throw new Error('VROOM 回傳的派單順序無效');
  const routed = await osrmRoute(client, origin, points, order, roundTrip, signal);
  return { order, ...routed, source: 'vroom' };
}

/** Build a complete driving plan from an OSRM duration/distance matrix and full route geometry. */
export async function buildPlan(
  origin: LngLat,
  points: LngLat[],
  optimize: boolean,
  roundTrip: boolean,
  signal: AbortSignal,
  client: OsrmClient = defaultClient,
): Promise<Plan> {
  const vroom = optimize ? await vroomPlan(origin, points, roundTrip, signal, client).catch(error => {
    if (vroomUrl() && error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) throw error;
    if (!vroomUrl()) return null;
    console.warn('VROOM unavailable, falling back to local optimizer:', error);
    return null;
  }) : null;
  if (vroom) return vroom;

  const order = optimize ? null : Array.from({ length: points.length }, (_, i) => i);
  const url = new URL(`${osrmUrl()}/table/v1/driving/${osrmCoordinates([origin, ...points])}`);
  url.searchParams.set('annotations', 'duration,distance');
  const data = await client.table(url, signal);
  const durations = data.durations;
  const distances = data.distances;
  if (!Array.isArray(durations) || durations.length !== points.length + 1
    || (distances && (!Array.isArray(distances) || distances.length !== points.length + 1))) {
    throw new Error('OSRM 回傳的車程矩陣無效');
  }
  const chosen = order ?? optimizeOrder(durations, points.length, roundTrip);
  if (chosen.length !== points.length) throw new Error('OSRM 找不到可行路線');
  const route = await osrmRoute(client, origin, points, chosen, roundTrip, signal);
  let meters = route.meters;
  if (!Number.isFinite(meters) || meters <= 0) {
    meters = 0;
    for (let i = 0; i < chosen.length; i++) {
      meters += finite(distances?.[i === 0 ? 0 : chosen[i - 1] + 1]?.[chosen[i] + 1]);
    }
    if (roundTrip && chosen.length) meters += finite(distances?.[chosen[chosen.length - 1] + 1]?.[0]);
  }
  return { order: chosen, geometry: route.geometry, seconds: route.seconds, meters, legs: route.legs, source: 'local' };
}

const compactAddress = (text: string) => text.normalize('NFKC').replace(/[\s,，]/g, '').toUpperCase();

// GeoInfo Map returns HK1980 grid coordinates, not longitude and latitude.
async function lookupGeoInfo(query: string, signal: AbortSignal): Promise<Array<{ label: string; point: LngLat }>> {
  const search = new URL('https://www.map.gov.hk/gs/api/v1.0.0/locationSearch');
  search.searchParams.set('q', query);
  const response = await fetch(search, { signal, cache: 'no-store' });
  if (!response.ok) throw Error('香港地理資訊地圖暫時無法使用');
  const rows = await response.json() as Array<{ addressZH?: string; districtZH?: string; x: number; y: number }>;
  const matches = new Map<string, typeof rows[number]>();
  for (const row of rows) {
    if (!row.addressZH || !row.districtZH || !Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
    const label = compactAddress(row.districtZH + row.addressZH);
    if (label.endsWith(query) && !matches.has(label)) matches.set(label, row);
  }
  return Promise.all([...matches].slice(0, 5).map(async ([label, row]) => {
    const url = new URL('https://www.geodetic.gov.hk/transform/v2/');
    url.search = new URLSearchParams({ inSys: 'hkgrid', outSys: 'wgsgeog', e: String(row.x), n: String(row.y) }).toString();
    const result = await fetch(url, { signal, cache: 'no-store' });
    if (!result.ok) throw Error('香港座標轉換服務暫時無法使用');
    const { wgsLong, wgsLat } = await result.json();
    const point = [wgsLong, wgsLat];
    if (!isHKPoint(point)) throw Error('香港座標轉換結果無效');
    return { label, point };
  }));
}

/** Resolve Hong Kong ALS address candidates to [lng, lat] points (WGS84). */
export async function lookupAddresses(address: string, signal: AbortSignal): Promise<Array<{ label: string; point: LngLat }>> {
  const url = new URL(process.env.ALS_URL || 'https://www.als.gov.hk/lookup');
  // ALS already searches Hong Kong; its building labels omit the OSM locality suffix.
  const localAddress = address.replace(/[,，]\s*香港\s*$/, '');
  const numbered = compactAddress(localAddress).match(/^(.+?\p{Script=Han})(\d+[A-Z]?)號/u);
  const query = numbered?.[0] ?? localAddress;
  url.searchParams.set('q', query);
  url.searchParams.set('n', '10');
  url.searchParams.set('t', '20');
  const response = await fetch(url, { cache: 'no-store', signal, headers: { Accept: 'application/json', 'Accept-Language': 'en,zh-Hant' } });
  if (!response.ok) throw new Error('香港地址查冊服務暫時無法使用');
  const data = await response.json() as {
    SuggestedAddress?: Array<{
      Address?: {
        PremisesAddress?: {
          GeospatialInformation?: { Latitude?: string | number; Longitude?: string | number } | Array<{ Latitude?: string | number; Longitude?: string | number }>;
          EngPremisesAddress?: Record<string, unknown>;
          ChiPremisesAddress?: Record<string, unknown>;
        };
      };
      ValidationInformation?: { Score?: number };
    }>;
  };
  const results: Array<{ label: string; point: LngLat }> = [];
  for (const item of data.SuggestedAddress || []) {
    const premises = item.Address?.PremisesAddress;
    const geo = Array.isArray(premises?.GeospatialInformation) ? premises.GeospatialInformation[0] : premises?.GeospatialInformation;
    const lat = Number(geo?.Latitude);
    const lng = Number(geo?.Longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const point: LngLat = [lng, lat];
    if (!isHKPoint(point)) continue;
    const chi = premises?.ChiPremisesAddress;
    if (!chi) continue;
    const street = (chi.ChiStreet ?? chi.ChiVillage) as Record<string, string> | undefined;
    const name = street?.StreetName || street?.VillageName || '';
    const from = street?.BuildingNoFrom || '';
    const to = street?.BuildingNoTo || from;
    const district = (chi.ChiDistrict as { DcDistrict?: string })?.DcDistrict || '';
    const location = street?.LocationName || '';
    const region = String(chi.Region || '');
    if (region && !['香港', '香港島', '九龍', '新界'].includes(region)) continue;
    if (numbered) {
      const [, prefix, number] = numbered;
      if (!name || !prefix.endsWith(compactAddress(name))) continue;
      const area = prefix.slice(0, -compactAddress(name).length).replace(/^香港/, '');
      // ALS often omits the locality but still provides the administrative district.
      const locality = location || (district === '油尖旺區' && area.endsWith('尖沙咀') ? '尖沙咀' : '');
      const areas = [region, district, district.replace(/區$/, ''), locality, region + district, district + locality, region + locality, region + district + locality];
      if (area && !areas.some(v => compactAddress(v).replace(/^香港/, '') === area)) continue;
      const withinRange = Number(from) < Number(number) && Number(number) < Number(to) &&
        (Number(to) % 2 !== Number(from) % 2 || Number(number) % 2 === Number(from) % 2);
      if (number !== from && number !== to && !withinRange) continue;
    }
    const block = chi.ChiBlock as { BlockNo?: string; BlockDescriptor?: string } | undefined;
    const estate = chi.ChiEstate as { EstateName?: string } | undefined;
    const streetNumber = from ? `${from}${to !== from ? `-${to}` : ''}號` : '';
    const label = [district, name + streetNumber, estate?.EstateName, chi.BuildingName,
      block?.BlockNo && `${block.BlockNo}${block.BlockDescriptor || '座'}`].filter(Boolean).join(' ');
    if (!label) continue;
    if (!numbered) {
      const search = compactAddress(localAddress.replace(/\s*\d+樓.*$/, ''));
      const candidates = [label, location + label, region + label, labelFor(premises?.EngPremisesAddress)];
      if (!search || !candidates.some(value => {
        const candidate = compactAddress(value);
        const index = candidate.indexOf(search);
        return index >= 0 && !(/^\d/.test(search) && index > 0 && /\d/.test(candidate[index - 1]));
      })) continue;
    }
    if (!results.some(row => row.point[0] === point[0] && row.point[1] === point[1])) {
      results.push({ label, point });
    }
  }
  return !results.length && numbered ? lookupGeoInfo(query, signal) : results;
}

function labelFor(address: Record<string, unknown> | undefined): string {
  if (!address) return '';
  const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : '';
  const street = (value: unknown) => {
    if (!value || typeof value !== 'object') return '';
    const row = value as Record<string, unknown>;
    const from = text(row.BuildingNoFrom);
    const to = text(row.BuildingNoTo);
    const number = from ? (to && to !== from ? `${from}-${to}` : from) : '';
    return [number, text(row.StreetName) || text(row.VillageName) || text(row.LocationName)].filter(Boolean).join(' ');
  };
  const block = (value: unknown) => {
    if (!value || typeof value !== 'object') return '';
    const row = value as Record<string, unknown>;
    const descriptor = text(row.BlockDescriptor);
    const number = text(row.BlockNo);
    if (!number) return '';
    return row.BlockDescriptorPrecedenceIndicator === 'N' ? [number, descriptor].filter(Boolean).join(' ') : [descriptor, number].filter(Boolean).join(' ');
  };
  const nested = (value: unknown, key: string) => value && typeof value === 'object'
    ? text((value as Record<string, unknown>)[key]) : '';
  return [
    text(address.BuildingName),
    block(address.EngBlock) || block(address.ChiBlock),
    nested(address.EngEstate, 'EstateName') || nested(address.ChiEstate, 'EstateName'),
    street(address.EngStreet) || street(address.EngVillage) || street(address.ChiStreet) || street(address.ChiVillage),
    nested(address.EngDistrict, 'DcDistrict') || nested(address.ChiDistrict, 'DcDistrict'),
  ].filter(Boolean).join(', ');
}
