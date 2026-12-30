import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickupDiscrepancies } from '../src/app/onefleet-system-delivery-admin/dispatch/lib/dispatch-validation.ts';

const row = { pickupAddress: '九龍灣宏照道 33 號', address: '中環皇后大道中 1 號', items: [] };

test('different pickup and delivery addresses are normal with or without a warehouse', () => {
  assert.deepEqual(pickupDiscrepancies(row), []);
  assert.deepEqual(pickupDiscrepancies(row, { address: row.pickupAddress }), []);
});

test('pickup checks still report warehouse and quantity mismatches independently', () => {
  assert.deepEqual(pickupDiscrepancies(row, { address: '另一倉庫' }), ['與倉庫登記地址不同：倉庫 另一倉庫']);
  const items = [{ name: '保溫袋', quantity: 1, actualQuantity: 0, unit: '件' }];
  assert.deepEqual(pickupDiscrepancies({ ...row, items }), ['「保溫袋」實際取貨 0，原定 1件']);
});
