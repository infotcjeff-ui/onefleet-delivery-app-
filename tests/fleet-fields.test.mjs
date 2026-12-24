import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vehiclePayload } from '../src/app/onefleet-system-delivery-admin/vehicle/vehicle-fields.ts';

import { expiryStatus, daysRemaining } from '../src/lib/fleet-server/expiry.ts';
import { loadGps, gpsOnlineFor } from '../src/lib/fleet-server/gps.ts';

test('expiry boundaries use full days, absent and invalid dates remain unknown', () => {
  const now = Date.UTC(2026, 0, 2);
  for (const [days, status] of [[-1,'expired'], [0,'expiring'], [29,'expiring'], [30,'ok']]) {
    const date = new Date(now + days*86400000).toISOString().slice(0,10);
    assert.equal(daysRemaining(date, now), days);
    assert.equal(expiryStatus(date, now), status);
  }
  for (const date of ['', undefined, null, '2026-02-30']) assert.equal(expiryStatus(date, now), 'missing');
});

test('GPS failure is not an offline device', async () => {
  const unavailable = await loadGps(async () => {throw new Error('unavailable')});
  assert.equal(unavailable.cached, true);
  assert.equal(gpsOnlineFor('0001', unavailable), null);
  const live = {online: new Map([['0001',true],['0002',false]]), cached:false};
  assert.equal(gpsOnlineFor('0001',live), true);
  assert.equal(gpsOnlineFor('0002',live), false);
  assert.equal(gpsOnlineFor('1',live), null);
});

const vehicle = { licensePlate: 'TEST', tenantId: 'test', make: 'make', model: 'model', status: 'AVAILABLE' };

test('partial PATCH ignores server-managed, relationship and unchanged fields', () => {
  const old = { ...vehicle, id:'existing', taxPaid:0, mainImageId:'old', insuranceEndDate:'2030-01-01', grossWeight:123 };
  const { body, errors } = vehiclePayload({ ...old, taxPaid:'0', grossWeight:'', colour:' blue ', insuranceEndDate:null }, old);
  assert.deepEqual(errors, {});
  assert.deepEqual(body, { grossWeight:null, colour:'blue' });
});

test('identifiers, dates, zero amounts and leading zeroes survive normalization', () => {
  const { body, errors } = vehiclePayload({ ...vehicle, licensePlate:' ab123 ', gpsDeviceId:'00042', taxPaid:'0', year:'1900', chassisNumber:' xy ', registrationDate:'2025-12-31' }, {});
  assert.deepEqual(errors, {});
  assert.equal(body.licensePlate, 'AB123');
  assert.equal(body.chassisNumber, 'XY');
  assert.equal(body.gpsDeviceId, '00042');
  assert.equal(body.taxPaid, 0);
  assert.equal(body.registrationDate, '2025-12-31');
});

test('required, year, integer and nonnegative rules report the actual fields', () => {
  const { errors } = vehiclePayload({ ...vehicle, tenantId:'', make:' ', year:String(new Date().getFullYear()+2), grossWeight:'-1', standingCapacity:'1.2', taxPaid:'-2' }, {});
  assert.deepEqual(Object.keys(errors).sort(), ['tenantId','make','year','grossWeight','standingCapacity','taxPaid'].sort());
});
