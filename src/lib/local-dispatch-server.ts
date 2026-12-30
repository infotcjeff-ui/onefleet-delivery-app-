import { join } from 'node:path';
import type { NextRequest } from 'next/server';
import { type openDispatchStore, parseJob } from './dispatch-store';
import { developmentRoot, dispatchDatabasePath, isLiveEnvironment } from './storage';
import { localDispatchHost } from './local-dispatch';

export function sandboxPath(req: NextRequest) {
  if (process.env.NODE_ENV !== 'development' || isLiveEnvironment()) return;
  const host = req.headers.get('host')?.toLowerCase() ?? '';
  if (!localDispatchHost(host)) return;
  const origin = req.headers.get('origin');
  if ((origin && origin !== `http://${host}` && origin !== `https://${host}`) ||
      (req.method !== 'GET' && !origin)) return;
  const path = join(developmentRoot(), 'local-dispatch', `${host.replace(':', '-')}.sqlite`);
  if (path.toLowerCase() !== dispatchDatabasePath().toLowerCase()) return path;
}

import { isLocalDispatch } from './local-dispatch';
import { generateLocalOrders } from './local-test-orders';
import { hkDate, type Job } from './driver-flow';
import { randomBytes, randomInt } from 'node:crypto';

type Store = ReturnType<typeof openDispatchStore>;
export function sandboxJobs(db: Store) {
  return db.prepare('SELECT data FROM jobs ORDER BY rowid DESC').all().map(parseJob).filter(job => isLocalDispatch(job.id));
}

function shuffle<T>(values: T[]) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

type Warehouse = { id: string; address: string };

export function changeSandbox(db: Store, drivers: string[], expected?: string | null, now = new Date(), warehouses: Warehouse[] = []) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = sandboxJobs(db);
    let count = 0;
    if (expected !== undefined) {
      if (expected !== String(existing.length)) { db.exec('ROLLBACK'); return null; }
      const events = db.prepare('DELETE FROM events WHERE id=?');
      const addresses = db.prepare('DELETE FROM tracking_addresses WHERE job_id=?');
      const jobs = db.prepare('DELETE FROM jobs WHERE id=?');
      for (const { id } of existing) {
        events.run(id); addresses.run(id); jobs.run(id); count++;
      }
    } else {
      if (!drivers.length) throw new Error('沒有可用司機');
      const batch = randomBytes(6).toString('hex').toUpperCase();
      const dates = shuffle([0,1,2,3,4,5,6,randomInt(7),randomInt(7),randomInt(7)]);
      const accounts = shuffle([...drivers]);
      const used = new Set(existing.map(job => job.phone));
      const insert = db.prepare('INSERT INTO jobs VALUES (?,?)');
      const usedAddresses = new Set(existing.flatMap(job => [job.pickupAddress ?? '', job.address]));
      if (!warehouses.length) throw new Error('沒有可用倉庫');
      const pickups = shuffle([...warehouses]);
      for (const warehouse of pickups) usedAddresses.add(warehouse.address);
      const warehouseAt = (index: number) => pickups[index % pickups.length];
      for (const order of generateLocalOrders(usedAddresses, index => warehouseAt(index).address)) {
        const key = `TEST-OF-${batch}-`;
        const number = String(count + 1).padStart(2, '0');
        let phone: string;
        if (used.size >= 100000) throw new Error('測試號碼已用完');
        do { phone = `000${randomInt(100000).toString().padStart(5,'0')}`; } while (used.has(phone));
        used.add(phone);
        const job: Job = {
          id: key + number, templateId: key + (51 + count), phone,
          sender: order.sender, recipient: order.recipient,
          warehouseId: warehouseAt(count).id, pickupAddress: order.pickup,
          address: order.address,
          items: [{ name: order.item, quantity: order.quantity, unit: '件', source: 'manual' }],
          notes: order.notes, time: order.time, driver: accounts[count % accounts.length],
          dispatchDate: hkDate(new Date(now.getTime() + dates[count] * 86400000)),
          status: '已分配', stage: 'pickup', createdAt: now.toISOString(), updatedAt: now.toISOString(),
        };
        insert.run(job.id, JSON.stringify(job));
        count++;
      }
    }
    const jobs = sandboxJobs(db);
    db.exec('COMMIT');
    return { jobs, count };
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
