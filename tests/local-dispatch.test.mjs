import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDispatchStore, getJob } from '../src/lib/dispatch-store.ts';
import { changeSandbox, sandboxJobs } from '../src/lib/local-dispatch-server.ts';

const warehouses = [{ id: 'A', address: '葵涌一號倉' }, { id: 'B', address: '荃灣二號倉' }];

test('warehouse IDs match pickup addresses; delivery addresses stay unique until cleared', t => {
  const db = openDispatchStore(':memory:');
  t.after(() => db.close());
  assert.throws(() => changeSandbox(db, ['driver']), /沒有可用倉庫/);
  const add = () => changeSandbox(db, ['driver01'], undefined, new Date(), warehouses);
  for (let batch = 1; batch <= 20; batch++) {
    const { jobs } = add();
    assert.ok(jobs.every(job => job.driver === 'driver01'));
    assert.equal(new Set(jobs.map(j => j.address)).size, batch * 10);
    for (const warehouse of warehouses) {
      const assigned = jobs.filter(j => j.warehouseId === warehouse.id);
      assert.equal(assigned.length, batch * 5);
      assert.ok(assigned.every(j => j.pickupAddress === warehouse.address));
    }
  }
  assert.throws(add, /地址不足/);
  assert.equal(changeSandbox(db, [], '200').count, 200);
  assert.equal(add().count, 10);
});

test('local batches span seven Hong Kong dates and clear only test records', t => {
  const db = openDispatchStore(':memory:');
  t.after(() => db.close());
  db.prepare('INSERT INTO jobs VALUES (?,?)').run('ordinary', JSON.stringify({id:'ordinary'}));
  const now = new Date('2026-12-28T16:01:00Z');
  const drivers = ['a', 'b', 'c'];
  const first = changeSandbox(db, drivers, undefined, now, warehouses.slice(0, 1));
  assert.equal(first.count, 10);
  assert.ok(first.jobs.every(job => job.warehouseId === 'A' && job.pickupAddress === warehouses[0].address));
  const places = first.jobs.map(job => job.address);
  assert.equal(new Set(places).size, 10);
  for (const place of places) assert.match(place, /^\p{Script=Han}+, 香港$/u);
  assert.deepEqual([...new Set(first.jobs.map(j => j.dispatchDate))].sort(), ['2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03','2027-01-04']);
  assert.deepEqual(drivers.map(d => first.jobs.filter(j => j.driver === d).length).sort(), [3,3,4]);
  const { jobs } = changeSandbox(db, drivers, undefined, now, warehouses.slice(0, 1));
  assert.equal(new Set(jobs.flatMap(j => [j.id,j.templateId])).size, 40);
  assert.equal(new Set(jobs.map(j => j.phone)).size, 20);
  assert.equal(getJob(db, jobs[0].id).stage, 'pickup');
  db.prepare('INSERT INTO events VALUES (?,?,?)').run(jobs[0].id,'pickup','{}');
  assert.equal(changeSandbox(db, [], '10'), null);
  assert.equal(sandboxJobs(db).length,20);
  assert.equal(changeSandbox(db, [], '20').count,20);
  assert.equal(db.prepare('SELECT * FROM events').all().length,0);
  assert.equal(getJob(db,'ordinary').id,'ordinary');
});
