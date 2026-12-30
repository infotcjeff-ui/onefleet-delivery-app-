import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDispatchStore, getJob, parseJob } from '../src/lib/dispatch-store.ts';
import {
  clearPlannerFields,
  confirmRoute,
  isPending,
  isSandboxRows,
  plannerVersion,
  readPlannerJobs,
} from '../src/lib/route-planner-store.ts';

const baseJob = (overrides = {}) => ({
  id: 'DSP-1', templateId: 'TPL-1', dispatchDate: '2026-12-29',
  driver: 'driver_a', address: '九龍尖沙咀廣東道 18 號', recipient: '陳小姐',
  sender: '中央倉庫', time: '09:30', items: [],
  status: '已分配', stage: 'pickup', createdAt: '2026-12-28T00:00:00Z', updatedAt: '2026-12-28T00:00:00Z',
  ...overrides,
});

function setup(t, jobs) {
  const root = mkdtempSync(join(tmpdir(), 'onefleet-planner-'));
  process.env.ONEFLEET_DATA_DIR = root;
  const db = openDispatchStore(join(root, 'dispatch.sqlite'));
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  const save = (job) => db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?)').run(job.id, JSON.stringify(job));
  for (const job of jobs) save(baseJob(job));
  return { db, save };
}

function plannerRows(db, driver = 'driver_a', date = '2026-12-29') {
  const jobs = db.prepare('SELECT data FROM jobs').all().map(parseJob)
    .filter((job) => job.driver === driver && job.dispatchDate === date);
  return readPlannerJobs(jobs);
}

function asRows(rows, changes = {}) {
  return rows.map((row) => ({ id: row.id, version: row.version, ...changes[row.id] }));
}

test('planner view excludes unassigned/cancelled jobs but keeps locked completed rows', (t) => {
  const { db } = setup(t, [
    { id: 'DSP-1' },
    { id: 'DSP-2', stage: 'awaiting_transit', status: '已取貨' },
    { id: 'DSP-3', status: '已取消' },
    { id: 'DSP-4', stage: 'completed', status: '已完成' },
    { id: 'DSP-5', driver: '' },
    { id: 'DSP-6', driver: 'driver_b' },
  ]);
  const view = readPlannerJobs(db.prepare('SELECT data FROM jobs').all().map(parseJob));
  assert.deepEqual(view.map((row) => [row.id, row.locked]), [
    ['DSP-1', false], ['DSP-2', true], ['DSP-4', true], ['DSP-6', false],
  ]);
  assert.equal(view[0].date, '2026-12-29');
  assert.equal(view[0].label, '陳小姐');
  assert.equal(view[0].address, '九龍尖沙咀廣東道 18 號');
  assert.match(view[0].version, /^[\w.-]{1,128}$/);
  assert.equal(isPending(getJob(db, 'DSP-2')), false);
});

test('confirmRoute persists 1-based sequence in submitted order, eta and routePoint', (t) => {
  const { db, save } = setup(t, [
    { id: 'DSP-2', time: '10:00', recipient: '李小姐' },
    { id: 'DSP-1', time: '09:30', recipient: '陳小姐', stopSequence: 2, estimatedArrival: '09:45', routePoint: [114.1, 22.3] },
    { id: 'DSP-3', driver: 'driver_b' },
    { id: 'DSP-4', status: '已取消' },
  ]);
  const before = plannerRows(db);
  assert.deepEqual(before.map((row) => row.id), ['DSP-1', 'DSP-2']);
  assert.deepEqual(before[0].point, [114.1, 22.3]);
  // Submit DSP-2 before DSP-1 even though DSP-1 is stored first.
  const result = confirmRoute(db, {
    action: 'confirmRoute', driver: 'driver_a', date: '2026-12-29',
    rows: [
      { id: 'DSP-2', version: before[1].version, eta: '10:05', point: [114.1694, 22.3193] },
      { id: 'DSP-1', version: before[0].version },
    ],
  }, { admin: false, account: 'driver_a', save });
  assert.equal(result.ok, true);
  assert.deepEqual(result.jobs.map((row) => [row.id, row.sequence, row.eta]), [['DSP-2', 1, '10:05'], ['DSP-1', 2, undefined]]);
  const first = getJob(db, 'DSP-2');
  assert.equal(first.stopSequence, 1);
  assert.equal(first.estimatedArrival, '10:05');
  assert.deepEqual(first.routePoint, [114.1694, 22.3193]);
  const second = getJob(db, 'DSP-1');
  assert.equal(second.stopSequence, 2);
  assert.equal(second.estimatedArrival, undefined);
  assert.equal(second.routePoint, undefined);
  assert.equal(getJob(db, 'DSP-3').stopSequence, undefined);
  const after = plannerRows(db);
  assert.deepEqual(after.map((row) => [row.id, row.sequence, row.eta]), [['DSP-2', 1, '10:05'], ['DSP-1', 2, undefined]]);
  assert.notEqual(after[0].version, before[1].version);
});

test('confirmRoute rejects forged fields, stale version, missing/partial group, wrong owner and started jobs', (t) => {
  const { db, save } = setup(t, [
    { id: 'DSP-1' }, { id: 'DSP-2', recipient: '李小姐' },
  ]);
  const opts = { admin: false, account: 'driver_a', save };
  const input = (extra = {}) => ({
    action: 'confirmRoute', driver: 'driver_a', date: '2026-12-29', rows: asRows(plannerRows(db)), ...extra,
  });

  const initial = asRows(plannerRows(db));
  assert.equal(confirmRoute(db, input({ rows: initial }), opts).ok, true);
  assert.equal(confirmRoute(db, input({ rows: initial }), opts).status, 409);

  const stale = plannerRows(db);
  assert.equal(confirmRoute(db, input({ rows: asRows(stale).slice(1) }), opts).status, 409);
  assert.equal(confirmRoute(db, input({ rows: [...asRows(stale), { id: 'DSP-9', version: stale[0].version }] }), opts).status, 409);
  assert.equal(confirmRoute(db, input({ rows: [...asRows(stale), asRows(stale)[0]] }), opts).status, 400);
  assert.equal(confirmRoute(db, input({ rows: [{ version: stale[0].version }] }), opts).status, 400);
  assert.equal(confirmRoute(db, input({ rows: 'not-an-array' }), opts).status, 400);
  const badEta = confirmRoute(db, input({ rows: asRows(stale).map((row, i) => i ? row : { ...row, eta: '25:00' }) }), opts);
  assert.equal(badEta.status, 400);
  const badPoint = confirmRoute(db, input({ rows: asRows(stale).map((row, i) => i ? row : { ...row, point: [200, 0] }) }), opts);
  assert.equal(badPoint.status, 400);
  const forged = confirmRoute(db, input({
    driver: 'driver_b', stopSequence: 99, estimatedArrival: '23:59', routePoint: [1, 2],
    rows: asRows(stale).map((row, i) => ({ ...row, driver: 'driver_b', status: '已完成', stopSequence: 99, locked: false,
      eta: i === 0 ? '25:00' : undefined, point: i === 0 ? [200, 0] : undefined })),
  }), opts);
  assert.equal(forged.ok, false);
  assert.equal(getJob(db, 'DSP-1').driver, 'driver_a');
  assert.equal(getJob(db, 'DSP-1').status, '已分配');
  assert.equal(getJob(db, 'DSP-1').stopSequence, 2);
  assert.equal(confirmRoute(db, input({ action: 'pickup' }), opts).status, 403);
  assert.equal(confirmRoute(db, input({ driver: 'driver_b' }), opts).status, 403);
  assert.equal(confirmRoute(db, input(), { admin: true, account: 'admin', save }).ok, true);

  const picked = getJob(db, 'DSP-2');
  picked.stage = 'awaiting_transit'; picked.status = '已取貨';
  save(picked);
  assert.equal(plannerRows(db).find((row) => row.id === 'DSP-2').locked, true);
  assert.equal(confirmRoute(db, {
    action: 'confirmRoute', driver: 'driver_a', date: '2026-12-29', rows: asRows(plannerRows(db)),
  }, { admin: true, account: 'admin', save }).status, 409);
});

test('confirmRoute enforces the 20-stop limit atomically', (t) => {
  const many = Array.from({ length: 21 }, (_, i) => ({ id: `DSP-${i + 1}` }));
  const { db, save } = setup(t, many);
  const all = plannerRows(db);
  assert.equal(all.length, 21);
  const result = confirmRoute(db, { action: 'confirmRoute', driver: 'driver_a', date: '2026-12-29', rows: asRows(all) },
    { admin: false, account: 'driver_a', save });
  assert.equal(result.ok, false);
  assert.equal(result.status, 400);
  assert.equal(getJob(db, 'DSP-1').stopSequence, undefined);
});

test('reassignment, cancellation and pickup invalidate planner version and clear route fields', (t) => {
  const { db, save } = setup(t, [{ id: 'DSP-1', stopSequence: 1, estimatedArrival: '09:30', routePoint: [114.1, 22.3] }]);
  const original = plannerRows(db)[0];
  assert.equal(original.sequence, 1);
  assert.equal(original.eta, '09:30');
  assert.deepEqual(original.point, [114.1, 22.3]);
  const reassigned = getJob(db, 'DSP-1');
  reassigned.driver = 'driver_b'; reassigned.updatedAt = '2026-12-29T01:00:00Z';
  clearPlannerFields(reassigned);
  save(reassigned);
  const updated = plannerRows(db, 'driver_b')[0];
  assert.notEqual(updated.version, original.version);
  assert.equal(updated.sequence, undefined);
  assert.equal(updated.eta, undefined);
  assert.equal(updated.point, undefined);
  const cancelled = getJob(db, 'DSP-1');
  cancelled.status = '已取消'; clearPlannerFields(cancelled); save(cancelled);
  assert.equal(plannerRows(db, 'driver_b').length, 0);
});

test('isSandboxRows detects uniform sandbox groups and rejects mixed ones', (t) => {
  const local = (n) => ({ id: `TEST-OF-5DE442F652E1-${String(n).padStart(2, '0')}`, version: 'v' });
  assert.equal(isSandboxRows([local(1), local(2)]), true);
  assert.equal(isSandboxRows([local(1), { id: 'DSP-1', version: 'v' }]), false);
  assert.equal(isSandboxRows([{ id: 'DSP-1', version: 'v' }]), false);
  assert.equal(isSandboxRows([]), false);
});

test('plannerVersion changes whenever assignment or confirmation state changes', (t) => {
  const job = baseJob();
  const v1 = plannerVersion(job);
  assert.equal(plannerVersion({ ...job }), v1);
  assert.notEqual(plannerVersion({ ...job, driver: 'driver_b' }), v1);
  assert.notEqual(plannerVersion({ ...job, stopSequence: 1 }), v1);
  assert.notEqual(plannerVersion({ ...job, estimatedArrival: '09:30' }), v1);
  assert.notEqual(plannerVersion({ ...job, routePoint: [114.1, 22.3] }), v1);
});
