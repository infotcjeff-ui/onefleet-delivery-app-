import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NextRequest } from 'next/server.js';
import { openDispatchStore, getJob } from '../src/lib/dispatch-store.ts';
import { initializeUsers, saveUser, sessionSecret } from '../src/lib/users-server.ts';
import { GET, POST } from '../src/app/api/driver-dispatch/route.ts';

const SECRET = 'planner-route-test-secret';
// Dedicated localhost port so sandboxPath() resolves to a test-owned SQLite
// file, leaving the development server's localhost:3000 sandbox untouched.
const HOST = 'localhost:34001';
const URL = `http://${HOST}/api/driver-dispatch`;

function session(account, role) {
  const payload = Buffer.from(JSON.stringify({ account, role, version: 1, exp: Date.now() + 60000 })).toString('base64url');
  const sig = createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  return `onefleet_session=${payload}.${sig}`;
}

function request(path, cookie, body) {
  const headers = { Cookie: cookie, Host: HOST, Origin: `http://${HOST}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return new NextRequest(URL + path, {
    method: body === undefined ? 'GET' : 'POST', headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'onefleet-planner-route-'));
  // users-server keeps a module-level SQLite connection for the session secret.
  // Initialize it against a stable temp root so Windows does not hold a lock
  // on the per-test root that we delete in t.after.
  const usersRoot = mkdtempSync(join(tmpdir(), 'onefleet-planner-users-'));
  process.env.ONEFLEET_DATA_DIR = usersRoot;
  process.env.ONEFLEET_ENV = 'development';
  process.env.NODE_ENV = 'development';
  process.env.AUTH_SESSION_SECRET = SECRET;
  await initializeUsers('admin', 'password123', 'Admin');
  await saveUser({ name: 'Driver A', account: 'driver_a', role: 'Driver', active: '1', password: 'password123' }, true, 'admin');
  await saveUser({ name: 'Driver B', account: 'driver_b', role: 'Driver', active: '1', password: 'password123' }, true, 'admin');
  const getRoute = GET;
  const postRoute = POST;
  // sandboxPath() resolves <cwd>/.data/local-dispatch/<host>.sqlite, so use a
  // dedicated test host and snapshot/restore that SQLite file around the test.
  process.env.ONEFLEET_DATA_DIR = root;
  const main = openDispatchStore(join(root, 'dispatch.sqlite'));
  t.mock.method(process, 'cwd', () => root);
  const sandbox = openDispatchStore(join(root, '.data', 'local-dispatch', `${HOST.replace(':', '-')}.sqlite`));
  t.after(() => {
    main.close();
    sandbox.close();
    rmSync(root, { recursive: true, force: true });
  });
  const seed = (db, job) => db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?)').run(job.id, JSON.stringify(job));
  const base = (overrides) => ({
    templateId: 'TPL-1', dispatchDate: '2026-12-29', driver: 'driver_a',
    address: '九龍尖沙咀廣東道 18 號', recipient: '陳小姐', sender: '中央倉庫',
    time: '09:30', items: [], status: '已分配', stage: 'pickup',
    createdAt: '2026-12-28T00:00:00Z', updatedAt: '2026-12-28T00:00:00Z', ...overrides,
  });
  return { root, main, sandbox, seed, base, GET: getRoute, POST: postRoute };
}

test('GET planner=1 and POST confirmRoute enforce auth, roles, full group and submitted order', async (t) => {
  const { main, seed, base, GET, POST } = await setup(t);
  seed(main, base({ id: 'DSP-2', recipient: '李小姐' }));
  seed(main, base({ id: 'DSP-1', recipient: '陳小姐' }));
  seed(main, base({ id: 'DSP-3', driver: 'driver_b' }));
  seed(main, base({ id: 'DSP-4', status: '已取消' }));
  seed(main, base({ id: 'DSP-5', driver: '' }));

  const admin = session('admin', 'Admin');
  const driver = session('driver_a', 'Driver');
  const other = session('driver_b', 'Driver');

  assert.equal((await GET(request('?planner=1', ''))).status, 401);
  const adminView = await (await GET(request('?planner=1', admin))).json();
  assert.deepEqual(adminView.jobs.map(j => j.id), ['DSP-2', 'DSP-1', 'DSP-3']);
  const driverView = await (await GET(request('?planner=1', driver))).json();
  assert.deepEqual(driverView.jobs.map(j => j.id), ['DSP-2', 'DSP-1']);
  assert.equal(driverView.jobs.every(j => j.driver === 'driver_a'), true);
  assert.equal(driverView.jobs.every(j => j.locked === false), true);
  assert.equal((await GET(request('', admin))).status, 200);

  // Driver cannot confirm another driver's group.
  const cross = await POST(request('?planner=1', driver, {
    action: 'confirmRoute', driver: 'driver_b', date: '2026-12-29',
    rows: [{ id: 'DSP-3', version: adminView.jobs.find(j => j.id === 'DSP-3').version }],
  }));
  assert.equal(cross.status, 403);
  assert.deepEqual(await cross.json(), { error: '不可調整其他司機的路線' });

  // Missing id, forged fields, and partial group all fail without writes.
  const rows = driverView.jobs.map(j => ({ id: j.id, version: j.version }));
  const missing = await POST(request('', driver, {
    action: 'confirmRoute', driver: 'driver_a', date: '2026-12-29',
    rows: [{ version: rows[0].version }, rows[1]],
  }));
  assert.equal(missing.status, 400);
  const partial = await POST(request('', driver, {
    action: 'confirmRoute', driver: 'driver_a', date: '2026-12-29',
    rows: [rows[1]],
  }));
  assert.equal(partial.status, 409);
  const forged = await POST(request('', driver, {
    action: 'confirmRoute', driver: 'driver_a', date: '2026-12-29',
    rows: rows.map(r => ({ ...r, driver: 'driver_b', stopSequence: 99, eta: '99:99' })),
  }));
  assert.equal(forged.status, 400);
  assert.equal(getJob(main, 'DSP-1').stopSequence, undefined);

  // Confirm in submitted order (DSP-1 then DSP-2).
  const ok = await POST(request('?planner=1', driver, {
    action: 'confirmRoute', driver: 'driver_a', date: '2026-12-29',
    rows: [
      { id: 'DSP-1', version: driverView.jobs.find(j => j.id === 'DSP-1').version, eta: '09:40', point: [114.17, 22.31] },
      { id: 'DSP-2', version: driverView.jobs.find(j => j.id === 'DSP-2').version },
    ],
  }));
  assert.equal(ok.status, 200);
  const confirmed = await ok.json();
  assert.deepEqual(confirmed.jobs.map(j => [j.id, j.sequence]), [['DSP-1', 1], ['DSP-2', 2]]);
  assert.equal(getJob(main, 'DSP-1').stopSequence, 1);
  assert.equal(getJob(main, 'DSP-1').estimatedArrival, '09:40');
  assert.deepEqual(getJob(main, 'DSP-1').routePoint, [114.17, 22.31]);
  assert.equal(getJob(main, 'DSP-2').stopSequence, 2);

  // Stale version rejected; refreshed GET shows sequence, eta, point.
  const stale = await POST(request('?planner=1', driver, {
    action: 'confirmRoute', driver: 'driver_a', date: '2026-12-29', rows,
  }));
  assert.equal(stale.status, 409);
  const refreshed = await (await GET(request('?planner=1', driver))).json();
  assert.deepEqual(refreshed.jobs.map(j => [j.id, j.sequence]), [['DSP-1', 1], ['DSP-2', 2]]);
  assert.equal(refreshed.jobs[0].eta, '09:40');
  assert.deepEqual(refreshed.jobs[0].point, [114.17, 22.31]);
  // Normal GET preserves the saved sequence for the confirmed group; other groups remain unsequenced.
  const normal = await (await GET(request('', driver))).json();
  assert.equal(normal.jobs.find(j => j.id === 'DSP-1').stopSequence, 1);
  assert.equal(normal.jobs.find(j => j.id === 'DSP-2').stopSequence, 2);
});

test('reassignment and cancellation invalidate versions and clear route fields via admin POST', async (t) => {
  const { main, seed, base, GET, POST } = await setup(t);
  seed(main, base({ id: 'DSP-1', stopSequence: 1, estimatedArrival: '09:40', routePoint: [114.17, 22.31] }));
  const admin = session('admin', 'Admin');
  const before = (await (await GET(request('?planner=1', admin))).json()).jobs[0];
  assert.equal(before.sequence, 1);

  const reassigned = { ...base({ id: 'DSP-1' }), driver: 'driver_b' };
  const res = await POST(request('', admin, [reassigned]));
  assert.equal(res.status, 200);
  const job = getJob(main, 'DSP-1');
  assert.equal(job.driver, 'driver_b');
  assert.equal(job.stopSequence, undefined);
  assert.equal(job.estimatedArrival, undefined);
  assert.equal(job.routePoint, undefined);
  const after = (await (await GET(request('?planner=1', admin))).json()).jobs[0];
  assert.notEqual(after.version, before.version);
  assert.equal(after.sequence, undefined);

  const cancelled = { ...reassigned, status: '已取消' };
  assert.equal((await POST(request('', admin, [cancelled]))).status, 200);
  assert.equal((await (await GET(request('?planner=1', admin))).json()).jobs.length, 0);
});

test('sandbox planner groups work for admin and driver; mixed groups are rejected', async (t) => {
  const { main, sandbox, seed, base, GET, POST } = await setup(t);
  const localId = 'TEST-OF-5DE442F652E1-01';
  const localId2 = 'TEST-OF-5DE442F652E1-02';
  seed(main, base({ id: 'DSP-1' }));
  seed(sandbox, base({ id: localId, recipient: '測試甲' }));
  seed(sandbox, base({ id: localId2, recipient: '測試乙' }));
  const admin = session('admin', 'Admin');
  const driver = session('driver_a', 'Driver');

  const driverView = await (await GET(request('?planner=1', driver))).json();
  assert.deepEqual(new Set(driverView.jobs.map(j => j.id)), new Set([localId, localId2, 'DSP-1']));
  const adminView = await (await GET(request('?planner=1', admin))).json();
  assert.deepEqual(new Set(adminView.jobs.map(j => j.id)), new Set([localId, localId2, 'DSP-1']));

  const localRows = [localId2, localId].map(id => ({ id, version: driverView.jobs.find(j => j.id === id).version }));
  const ok = await POST(request('?planner=1', driver, {
    action: 'confirmRoute', driver: 'driver_a', date: '2026-12-29', rows: localRows,
  }));
  assert.equal(ok.status, 200);
  assert.deepEqual((await ok.json()).jobs.map(j => [j.id, j.sequence]), [[localId2, 1], [localId, 2]]);
  assert.equal(getJob(sandbox, localId2).stopSequence, 1);
  assert.equal(getJob(sandbox, localId).stopSequence, 2);
  assert.equal(getJob(main, 'DSP-1').stopSequence, undefined);
  // Admin can confirm sandbox too, using the refreshed version after the
  // driver's confirmation. Normal GET still shows both groups.
  const adminViewAfter = await (await GET(request('?planner=1', admin))).json();
  const adminLocal = await POST(request('?planner=1', admin, {
    action: 'confirmRoute', driver: 'driver_a', date: '2026-12-29',
    rows: [localId, localId2].map(id => ({ id, version: adminViewAfter.jobs.find(j => j.id === id).version })),
  }));
  assert.equal(adminLocal.status, 200);
  assert.equal(getJob(sandbox, localId).stopSequence, 1);

  const mixed = await POST(request('', driver, {
    action: 'confirmRoute', driver: 'driver_a', date: '2026-12-29',
    rows: [...localRows, { id: 'DSP-1', version: driverView.jobs.find(j => j.id === 'DSP-1').version }],
  }));
  assert.equal(mixed.status, 400);
  assert.deepEqual(await mixed.json(), { error: '測試單不可與正式派單混合送出' });
  const normal = await (await GET(request('', driver))).json();
  assert.ok(normal.jobs.some(j => j.id === localId));
  assert.ok(normal.jobs.some(j => j.id === 'DSP-1'));
});
