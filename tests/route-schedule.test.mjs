import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeSchedule } from '../src/lib/route-schedule.ts';

test('每站抵達後才加入停留時間，回程不會新增客戶站點', () => {
  const legs = [300, 600, 1200];
  assert.deepEqual(routeSchedule('09:00', '10', 2, { legs, seconds: 2100 }), {
    arrivals: ['09:05', '09:25'], finish: '09:55', crossesDay: false,
  });
});

test('單程可零停留，跨午夜須提示', () => {
  assert.deepEqual(routeSchedule('23:55', '0', 1, { legs: [300], seconds: 300 }), {
    arrivals: ['00:00'], finish: '00:00', crossesDay: true,
  });
});

test('不接受缺少路段、無效時間及負停留時間', () => {
  const route = { legs: [120], seconds: 120 };
  assert.equal(routeSchedule('09:00', '5', 2, route), undefined);
  assert.equal(routeSchedule('24:00', '5', 1, route), undefined);
  assert.equal(routeSchedule('09:00', '-1', 1, route), undefined);
});
