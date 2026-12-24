import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance, getDetail, getJob, openDispatchStore } from '../src/lib/dispatch-store.ts';

test('five stages, repeat submission, POD and historical event timestamps', t => {
  const db = openDispatchStore(':memory:');
  t.after(() => db.close());
  const job = {id:'test',stage:'pickup',status:'已分配'};
  assert.equal(advance(job,'delivery','invalid'), false);
  const actions = ['pickup','awaiting_transit','delivery','signature'];
  const states = ['已取貨','運送中','已送達','已完成'];
  actions.forEach((action, i) => {
    const at = `2026-12-23T0${i}:00:00Z`;
    assert.ok(advance(job,action,at));
    assert.equal(job.status,states[i]);
    assert.equal(advance(job,action,'duplicate'), false);
    const proof = {at, image:i===1 ? undefined : action, point:i===1 ? {lat:22,lng:114} : undefined};
    db.prepare('INSERT INTO events VALUES(?,?,?)').run(job.id,action,JSON.stringify(proof));
    db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?)').run(job.id,JSON.stringify(job));
    assert.deepEqual(getJob(db,job.id),job);
  });
  const detail = getDetail(db,job);
  assert.equal(detail.events.awaiting_transit.at,job.transitStartedAt);
  assert.equal(detail.events.in_transit.image,'delivery');
  assert.equal(detail.events.signature.image,'signature');
  assert.equal(detail.last.at,job.transitStartedAt);
  assert.notEqual(job.deliveredAt,job.signedAt);
  assert.equal(job.completedAt,job.signedAt);
  db.prepare('UPDATE jobs SET data=?').run(JSON.stringify({id:'test',stage:'completed',status:'已完成'}));
  assert.equal(getJob(db,'test').deliveredAt,job.deliveredAt);
  assert.equal(getJob(db,'unknown'),undefined);
});

test('legacy delivered and cancelled orders do not regress or invent timestamps', t => {
  const db = openDispatchStore(':memory:');
  t.after(() => db.close());
  for (const status of ['運送中','已取消']) {
    db.prepare('INSERT INTO jobs VALUES(?,?)').run(status,JSON.stringify({id:status,stage:'signature',status}));
    const job = getJob(db,status);
    assert.equal(job.status,status==='已取消' ? status : '已送達');
    assert.equal(job.deliveredAt,undefined);
    if (status==='已取消') assert.equal(advance(job,'signature','invalid'),false);
  }
});
