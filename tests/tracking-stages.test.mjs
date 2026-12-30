import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closestAddress, gpsTimestamp, trackingStages } from '../src/lib/tracking-stages.ts';

const time = clock => `2026-12-29T${clock}+08:00`;
const delivered = {
  status: '已送達', pickedUpAt: time('09:30:00'), transitStartedAt: time('09:45:00'),
  deliveredAt: time('10:20:00'), updatedAt: time('11:00:00'),
};

test('Only confirmed stages appear; admin edits and sync times do not change the footer', () => {
  assert.deepEqual(trackingStages({ status: '已分配', updatedAt: time('11:00:00') }), []);
  const rows = trackingStages(delivered);
  assert.deepEqual(rows.map(row => row.label), ['已送達', '運送中', '已取件']);
  assert.equal(rows[0].at, delivered.deliveredAt);
  const inTransit = trackingStages({ ...delivered, status: '運送中', deliveredAt: undefined });
  assert.deepEqual(inTransit.map(row => row.label), ['運送中', '已取件']);
});

test('Only the nearest nonempty GPS address at or before confirmation within 15 minutes qualifies', () => {
  const at = Date.parse(delivered.deliveredAt);
  assert.equal(gpsTimestamp('2026-12-29 10:20:00'), at);
  assert.equal(gpsTimestamp('2026-12-29T02:20:00Z'), at);
  const points = [
    { timestamp: at + 1, address: 'future' }, { timestamp: at - 900001, address: 'expired' },
    { timestamp: at, address: ' ' }, { timestamp: NaN, address: 'invalid' },
  ];
  assert.equal(closestAddress(points, at), undefined);
  points.push({ timestamp: at - 900000, address: 'boundary' });
  assert.equal(closestAddress(points, at), 'boundary');
  points.unshift({ timestamp: at - 15000, address: 'nearest' });
  assert.equal(closestAddress(points, at), 'nearest');
  points.push({ timestamp: at, address: 'exact' });
  assert.equal(closestAddress(points, at), 'exact');
});

test('Signing keeps three separate operations even if the vehicle stayed at delivery address', () => {
  const signedAt = time('10:25:00');
  const rows = trackingStages({ ...delivered, status: '已完成', signedAt });
  assert.deepEqual(rows.map(row => row.label), ['已簽收', '已送達', '運送中']);
  assert.equal(rows[0].at, signedAt);
  const points = [{ timestamp: Date.parse(time('10:19:45')), address: '觀塘' }];
  assert.deepEqual(rows.map(row => closestAddress(points, Date.parse(row.at))), ['觀塘', '觀塘', undefined]);
});
