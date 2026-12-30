import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Driver snapshot survives a later vehicle movement and a subsequent tracking lookup', async t => {
  const root = mkdtempSync(join(tmpdir(), 'onefleet-tracking-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  process.env.ONEFLEET_DATA_DIR = root;
  process.env.GPS_808_BASE_URL = 'https://example.invalid';
  process.env.GPS_808_ACCOUNT = 'test';
  process.env.GPS_808_PASSWORD = 'test';
  const { trackingAddresses } = await import('../src/lib/tracking-addresses.ts');
  const submitted = Date.parse('2025-12-29T10:20:00+08:00');
  const job = { id: 'snapshot-test', status: '已送達', plate: 'TEST', deliveredAt: new Date(submitted).toISOString() };
  const fetchMock = t.mock.method(globalThis, 'fetch', async url => {
    if (String(url).includes('_login.action')) return Response.json({ result: 0, jsession: 'test' });
    const fix = { vi: 'TEST', jd: 114000000, wd: 22000000 };
    return Response.json({ result: 0, infos: [
      { ...fix, tm: submitted + 1000, pos: 'later' },
      { ...fix, tm: submitted - 15000, pos: 'delivery' },
      { ...fix, vi: 'OTHER', tm: submitted, pos: 'other vehicle' },
    ] });
  });
  assert.deepEqual(await trackingAddresses(job, true), { deliveredAt: 'delivery' });
  fetchMock.mock.mockImplementation(() => { throw new Error('offline'); });
  assert.deepEqual(await trackingAddresses(job), { deliveredAt: 'delivery' });
  assert.equal(fetchMock.mock.callCount(), 2);
});
