import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NextRequest } from 'next/server.js';
import { signSession } from './dispatch-test-helper.mjs';

test('admin and driver share confirmed order, stale previews cannot overwrite it', async t => {
  const root = mkdtempSync(join(tmpdir(), 'onefleet-planner-api-'));
  process.env.ONEFLEET_DATA_DIR = root;
  process.env.AUTH_SESSION_SECRET = 'planner-isolated-test';
  process.env.DRIVER_DEMO_ACCOUNT = 'test_driver';
  process.env.DRIVER_DEMO_PASSWORD = 'test-only';
  // The users module keeps its SQLite connection open for the process lifetime.
  const { DatabaseSync } = await import('node:sqlite');
  const opened = new Set();
  const prepare = DatabaseSync.prototype.prepare;
  t.mock.method(DatabaseSync.prototype, 'prepare', function (...args) {
    opened.add(this);
    return prepare.apply(this, args);
  });
  t.after(() => {
    for (const connection of opened) {
      try { connection.close(); } catch (error) { if (error.code !== 'ERR_INVALID_STATE') throw error; }
    }
    rmSync(root, { recursive: true, force: true });
  });
  const { initializeUsers } = await import('../src/lib/users-server.ts');
  await initializeUsers('test_admin', 'test-only');
  const { openDispatchStore } = await import('../src/lib/dispatch-store.ts');
  const { GET, POST } = await import('../src/app/api/driver-dispatch/route.ts');
  const date = '2099-01-01';
  const db = openDispatchStore();
  try {
    for (const id of ['A', 'B', 'C']) {
      const row = { id, driver: id === 'C' ? 'other' : 'test_driver', dispatchDate: date, recipient: id,
        address: '香港', time: '10:00', items: [], stage: 'pickup', status: '已分配', updatedAt: 'initial' };
      db.prepare('INSERT INTO jobs VALUES(?, ?)').run(id, JSON.stringify(row));
    }
  } finally { db.close(); }
  const call = (role, body, query = '?planner=1') => {
    const account = role === 'Admin' ? 'test_admin' : 'test_driver';
    const session = signSession({ account, role, version: 1, exp: Date.now() + 60000 });
    const req = new NextRequest(`http://example.test/api/driver-dispatch${query}`, {
      method: body ? 'POST' : 'GET', headers: { cookie: `onefleet_session=${session}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return body ? POST(req) : GET(req);
  };
  const read = async (role, query) => (await (await call(role, undefined, query)).json()).jobs;
  const admin = await read('Admin');
  const own = await read('Driver');
  assert.equal(admin.length, 3);
  assert.deepEqual(own.map(row => row.id).sort(), ['A', 'B']);
  const payload = { action: 'confirmRoute', date, driver: 'test_driver', rows: own.reverse().map(({ id, version }) => ({ id, version })) };
  assert.equal((await call('Driver', { ...payload, driver: 'other', rows: admin.filter(row => row.id === 'C') })).status, 403);
  assert.equal((await call('Driver', payload)).status, 200);
  assert.equal((await call('Admin', payload)).status, 409);
  const normal = await read('Admin', '');
  for (const [i, row] of payload.rows.entries()) assert.equal(normal.find(j => j.id === row.id).stopSequence, i + 1);
  assert.equal(normal.find(j => j.id === 'C').stopSequence, undefined);
});
