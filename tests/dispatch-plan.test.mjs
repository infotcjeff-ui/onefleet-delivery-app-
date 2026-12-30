import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'onefleet-dispatch-plan-'));
process.env.ONEFLEET_DATA_DIR = root;
process.env.AUTH_SESSION_SECRET = 'dispatch-plan-test-secret';
process.env.OSRM_URL = 'https://osrm.invalid';
delete process.env.VROOM_URL;
delete process.env.ALS_URL;

// Close the process-scoped users database before deleting the fixture on Windows.
const { DatabaseSync } = await import('node:sqlite');
const prepare = DatabaseSync.prototype.prepare;
let users;
DatabaseSync.prototype.prepare = function (...args) {
  users ??= this;
  return prepare.apply(this, args);
};
process.once('exit', () => {
  users?.close();
  rmSync(root, { recursive: true, force: true });
});

const { NextRequest, NextResponse } = await import('next/server.js');
const { initializeUsers, authenticate } = await import('../src/lib/users-server.ts');
const signSession = (payload) => {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', String(process.env.AUTH_SESSION_SECRET)).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
};
const { optimizeOrder, decodePolyline, buildPlan, isHKPoint, osrmThrottle } = await import('../src/lib/dispatch-plan.ts');
const locate = (await import('../src/app/api/dispatch/locate/route.ts')).POST;
const plan = (await import('../src/app/api/dispatch/plan/route.ts')).POST;

process.env.DRIVER_DEMO_ACCOUNT = 'driver1';
process.env.DRIVER_DEMO_PASSWORD = 'driver12345';
await initializeUsers('admin', 'admin12345');
DatabaseSync.prototype.prepare = prepare;
const adminVersion = await authenticate('admin', 'admin12345', 'Admin');
const driverVersion = await authenticate('driver1', 'driver12345', 'Driver');
assert.ok(adminVersion && driverVersion);

const adminCookie = signSession({ account: 'admin', role: 'Admin', version: adminVersion, exp: Date.now() + 3600_000 });
const driverCookie = signSession({ account: 'driver1', role: 'Driver', version: driverVersion, exp: Date.now() + 3600_000 });

function request(path, body, cookie) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = `onefleet_session=${cookie}`;
  return new NextRequest(`http://localhost:3000${path}`, {
    method: 'POST',
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const origin = [114.1694, 22.3193];
const points = [[114.17, 22.32], [114.18, 22.33], [114.16, 22.30]];

function matrix(size, durations) {
  return { code: 'Ok', durations, distances: durations.map(row => row.map(v => v * 10)) };
}

test('HK coordinate validation covers bounds, finite numbers and array shape', () => {
  assert.equal(isHKPoint(origin), true);
  assert.equal(isHKPoint([113.75, 22.1]), true);
  assert.equal(isHKPoint([114.55, 22.6]), true);
  for (const invalid of [[114.16, 22.0], [114.0, 22.7], [113.7, 22.3], [114.6, 22.3], [NaN, 22.3], [114.1], [114.1, '22.3']]) {
    assert.equal(isHKPoint(invalid), false, String(invalid));
  }
});

test('directed nearest neighbour plus 2-opt improves order and keeps original if better', () => {
  const durations = [
    [0, 100, 2, 3, 4],
    [1, 0, 1, 1, 1],
    [9, 1, 0, 1, 1],
    [9, 1, 1, 0, 1],
    [9, 1, 1, 1, 0],
  ];
  // Directed legs: starting with stop 1 is cheap, but returning from it is expensive.
  // Directed legs: starting with stop 1 is cheap, but returning from it is expensive.
  assert.deepEqual(optimizeOrder(durations, 4, true), [1, 3, 2, 0]);
  assert.deepEqual(optimizeOrder(durations, 4, false), [1, 0, 2, 3]);

  const trap = [
    [0, 10, 20],
    [100, 0, 1],
    [100, 1, 0],
  ];
  assert.deepEqual(optimizeOrder(trap, 2), [0, 1]);
  assert.deepEqual(optimizeOrder([[0, null], [null, 0]], 1), []);
});

test('polyline decoder emits [lng, lat] at 1e6 precision', () => {
  assert.deepEqual(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5), [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
});

test('public OSRM calls are spaced at least one second apart', async t => {
  const stamps = [];
  const first = Date.now();
  const mock = t.mock.method(globalThis, 'fetch', async () => {
    stamps.push(Date.now());
    return Response.json({ code: 'Ok', durations: [[0]], distances: [[0]] });
  });
  const throttled = osrmThrottle();
  await throttled(new URL('https://osrm.invalid/table/v1/driving/1,1;2,2'), AbortSignal.timeout(2000));
  await throttled(new URL('https://osrm.invalid/table/v1/driving/1,1;2,2'), AbortSignal.timeout(2000));
  assert.equal(mock.mock.callCount(), 2);
  assert.ok(stamps[1] - stamps[0] >= 999);
  assert.ok(Date.now() - first >= 999);
});

test('OSRM retries once on network failure and identifies the failed stage', async t => {
  let attempts = 0;
  const mock = t.mock.method(globalThis, 'fetch', async () => {
    if (++attempts === 2) return Response.json({ code: 'Ok' });
    throw new TypeError('fetch failed');
  });
  const request = osrmThrottle();
  const signal = AbortSignal.timeout(8000);
  assert.deepEqual(await request(new URL('https://osrm.invalid/table/v1/'), signal), { code: 'Ok' });
  await assert.rejects(request(new URL('https://osrm.invalid/route/v1/'), signal), /取得行車路線失敗/);
  assert.equal(mock.mock.callCount(), 4);
});

test('buildPlan uses local optimizer, full geometry and directed route legs for round trip', async () => {
  const urls = [];
  const client = {
    async table(url) {
      urls.push(`table:${url.searchParams.get('annotations')}`);
      return matrix(4, [
        [0, 1, 20, 30],
        [10, 0, 2, 3],
        [10, 2, 0, 2],
        [10, 3, 2, 0],
      ]);
    },
    async route(url) {
      urls.push(`route:${url.searchParams.get('overview')}:${url.searchParams.get('geometries')}:${url.pathname.split('/').pop()}`);
      return { code: 'Ok', routes: [{
        duration: 16, distance: 160,
        geometry: { type: 'LineString', coordinates: [origin, points[0], points[1], points[2], origin] },
        legs: [{ duration: 1 }, { duration: 2 }, { duration: 3 }, { duration: 10 }],
      }] };
    },
  };
  const result = await buildPlan(origin, points, true, true, AbortSignal.timeout(2000), client);
  assert.deepEqual(result.order, [0, 1, 2]);
  assert.deepEqual(result.legs, [1, 2, 3, 10]);
  assert.equal(result.seconds, 16);
  assert.equal(result.meters, 160);
  assert.equal(result.source, 'local');
  assert.deepEqual(urls, [
    'table:duration,distance',
    'route:full:geojson:114.169400,22.319300;114.170000,22.320000;114.180000,22.330000;114.160000,22.300000;114.169400,22.319300',
  ]);
});

test('buildPlan with optimize=false and roundTrip=false preserves order with no extra destination', async () => {
  const urls = [];
  const client = {
    async table() { return matrix(3, [[0, 7, 9], [7, 0, 1], [9, 1, 0]]); },
    async route(url) {
      urls.push(url.pathname.split('/').pop());
      return { code: 'Ok', routes: [{
        duration: 8, distance: 80,
        geometry: { type: 'LineString', coordinates: [origin, points[1], points[0]] },
        legs: [{ duration: 7 }, { duration: 1 }],
      }] };
    },
  };
  const result = await buildPlan(origin, [points[1], points[0]], false, false, AbortSignal.timeout(2000), client);
  assert.deepEqual(result.order, [0, 1]);
  assert.deepEqual(result.legs, [7, 1]);
  assert.equal(result.seconds, 8);
  assert.equal(result.meters, 80);
  assert.deepEqual(urls, ['114.169400,22.319300;114.180000,22.330000;114.170000,22.320000']);
});

test('locate endpoint authenticates both roles, returns ALS points and rejects invalid input', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.match(String(url), /als\.gov\.hk\/lookup/);
    return Response.json({ SuggestedAddress: [
      { Address: { PremisesAddress: {
        EngPremisesAddress: { BuildingName: 'CENTRAL GOVERNMENT OFFICES', EngStreet: { BuildingNoFrom: '1', StreetName: 'TIM MEI AVENUE' }, EngDistrict: { DcDistrict: 'Central & Western District' } },
        ChiPremisesAddress: { ChiStreet: { StreetName: '添美道', BuildingNoFrom: '1' } },
        GeospatialInformation: { Latitude: '22.2803', Longitude: '114.1584' },
      } }, ValidationInformation: { Score: 90 } },
      { Address: { PremisesAddress: { GeospatialInformation: { Latitude: '22.2803', Longitude: '114.1584' } } } },
      { Address: { PremisesAddress: { GeospatialInformation: { Latitude: '51.5', Longitude: '-0.1' } } } },
    ] });
  });
  for (const cookie of [adminCookie, driverCookie]) {
    const response = await locate(request('/api/dispatch/locate', { address: '添美道1號' }, cookie));
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.deepEqual(data, { points: [{ label: '添美道1號', point: [114.1584, 22.2803] }] });
  }
  assert.equal((await locate(request('/api/dispatch/locate', { address: 'Central' }))).status, 401);
  assert.equal((await locate(request('/api/dispatch/locate', { address: 'Central' }, 'bad.session'))).status, 401);
  assert.equal((await locate(request('/api/dispatch/locate', { address: '' }, adminCookie))).status, 400);
  assert.equal((await locate(request('/api/dispatch/locate', {}))).status, 401);
  assert.equal(mock.mock.callCount(), 2);
});

test('Hong Kong lookup rejects house 8 at street number 328 and uses the exact GeoInfo address', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.hostname === 'www.als.gov.hk') return Response.json({ SuggestedAddress: [{ Address: { PremisesAddress: {
      ChiPremisesAddress: { Region: '新界', ChiStreet: { StreetName: '粉錦公路', BuildingNoFrom: '328' }, ChiBlock: { BlockNo: '8' } },
      GeospatialInformation: { Latitude: 22.47752, Longitude: 114.11275 },
    } } }] });
    if (url.hostname === 'www.map.gov.hk') return Response.json([
      { addressZH: '八鄉粉錦公路9號', districtZH: '元朗區', x: 1, y: 2 },
      { addressZH: '八鄉粉錦公路8號', districtZH: '元朗區', x: 827368, y: 833543 },
    ]);
    assert.equal(url.hostname, 'www.geodetic.gov.hk');
    assert.equal(url.searchParams.get('e'), '827368');
    return Response.json({ wgsLong: 114.090423, wgsLat: 22.441284 });
  });
  const lookup = async address => (await locate(request('/api/dispatch/locate', { address }, adminCookie))).json();
  assert.deepEqual(await lookup('粉錦公路 8 號'), { points: [{ label: '元朗區八鄉粉錦公路8號', point: [114.090423, 22.441284] }] });
  assert.deepEqual(await lookup('深圳粉錦公路8號'), { points: [] });
});

test('plan endpoint supports both local and VROOM modes through mocked fetch', async t => {
  let useVroom = false;
  const calls = [];
  const mock = t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = String(url);
    calls.push(target.split('?')[0]);
    if (target === 'https://vroom.invalid') {
      assert.equal(useVroom, true);
      const body = JSON.parse(String(init.body));
      assert.equal(body.vehicles[0].start[0], origin[0]);
      assert.deepEqual(body.vehicles[0].end, origin);
      assert.equal(body.jobs.length, 3);
      assert.equal(body.options.g, false);
      assert.notEqual(body.options.c, true);
      return Response.json({ code: 0, routes: [{
        steps: [{ type: 'start' }, { type: 'job', id: 2 }, { type: 'job', id: 0 }, { type: 'job', id: 1 }, { type: 'end' }],
        geometry: 'irrelevant-vroom-geometry',
      }] });
    }
    if (target.includes('/table/')) {
      assert.equal(useVroom, false);
      return Response.json(matrix(4, [
        [0, 1, 20, 30], [10, 0, 2, 3], [10, 2, 0, 2], [10, 3, 2, 0],
      ]));
    }
    if (target.includes('/route/')) {
      const coords = target.split('/driving/')[1].split('?')[0].split(';');
      assert.equal(coords.length, 5);
      assert.deepEqual(coords[0], '114.169400,22.319300');
      assert.deepEqual(coords[4], '114.169400,22.319300');
      return Response.json({ code: 'Ok', routes: [{
        duration: 99, distance: 990,
        geometry: { type: 'LineString', coordinates: [origin, ...points, origin] },
        legs: [{ duration: 11 }, { duration: 22 }, { duration: 33 }, { duration: 33 }],
      }] });
    }
    throw new Error(`unexpected URL ${target}`);
  });

  for (const cookie of [adminCookie, driverCookie]) {
    const response = await plan(request('/api/dispatch/plan', { origin, points, optimize: true, roundTrip: true }, cookie));
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.deepEqual(Object.keys(data).sort(), ['geometry', 'legs', 'meters', 'order', 'seconds']);
    assert.deepEqual(data.order, [0, 1, 2]);
    assert.deepEqual(data.legs, [11, 22, 33, 33]);
    assert.equal(data.seconds, 99);
    assert.equal(data.meters, 990);
    assert.deepEqual(data.geometry, [origin, ...points, origin]);
  }

  useVroom = true;
  process.env.VROOM_URL = 'https://vroom.invalid';
  const vroomResponse = await plan(request('/api/dispatch/plan', { origin, points, optimize: true, roundTrip: true }, adminCookie));
  assert.equal(vroomResponse.status, 200);
  const vroomData = await vroomResponse.json();
  assert.deepEqual(vroomData.order, [2, 0, 1]);
  assert.deepEqual(vroomData.legs, [11, 22, 33, 33]);
  assert.equal(vroomData.seconds, 99);
  assert.equal(vroomData.meters, 990);
  assert.deepEqual(vroomData.geometry, [origin, ...points, origin]);
  delete process.env.VROOM_URL;

  assert.equal((await plan(request('/api/dispatch/plan', { origin, points }))).status, 401);
  assert.equal((await plan(request('/api/dispatch/plan', { origin: [114, 22], points: [] }, adminCookie))).status, 400);
  assert.equal((await plan(request('/api/dispatch/plan', { origin: [114, 22], points: Array(21).fill([114.17, 22.32]) }, adminCookie))).status, 400);
  assert.equal((await plan(request('/api/dispatch/plan', { origin: [2.35, 48.85], points: [[114.17, 22.32]] }, adminCookie))).status, 400);
  assert.equal((await plan(request('/api/dispatch/plan', { origin, points: [[2.35, 48.85]] }, driverCookie))).status, 400);
  // Two Table + Route pairs and one VROOM + Route pair.
  assert.equal(mock.mock.callCount(), 6);
});
