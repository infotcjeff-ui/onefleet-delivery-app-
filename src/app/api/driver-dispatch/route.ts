import { NextRequest, NextResponse } from 'next/server';
import { identity } from '@/lib/users-server';
import { verifySession } from '@/lib/session';
import type { Job, Proof, Stage } from '@/lib/driver-flow';
import { advance, getDetail, getJob, openDispatchStore, parseJob, transitions, type Action } from '@/lib/dispatch-store';
import { saveMedia } from '@/lib/proof-media';
import { randomUUID } from 'node:crypto';
import { readCatalog, CATALOG_KEYS, addReservationDeltas, adjustReservations, CatalogError, consumeReservations, type ReservationItem } from '@/lib/catalog-store';

export const runtime = 'nodejs';
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const legacyStage: Record<Job['status'], Stage> = {
  '待處理': 'pickup', '已分配': 'pickup', '已取貨': 'awaiting_transit', '運送中': 'in_transit',
  '已送達': 'signature', '已完成': 'completed', '已取消': 'pickup',
};
function validImage(image: unknown) {
  return typeof image === 'string' && image.length <= 3500000 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(image);
}

async function handle(req: NextRequest) {
  const user = verifySession(req.cookies.get('onefleet_session')?.value ?? '');
  if (!user) return fail('請登入', 401);
  const admin = user.role === 'Admin';
  const account = user.account;
  const id = req.nextUrl.searchParams.get('id');
  const write = req.method === 'POST';
  const body = write ? await req.json().catch(() => null) : null;
  if (write && (!body || !req.headers.get('content-type')?.startsWith('application/json'))) return fail('資料格式不正確');
  const db = openDispatchStore();
  try {
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    const save = (job: Job) => db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?)').run(job.id, JSON.stringify(job));
    const visible = (job: Job) => admin || (user.role === 'Driver' && job.driver === account && job.status !== '已取消');
    const now = new Date().toISOString();
    if (!id && !write) {
      const jobs = db.prepare('SELECT data FROM jobs ORDER BY rowid DESC').all().map(parseJob).filter(visible);
      const hasProof = db.prepare("SELECT 1 FROM events WHERE id=? AND action IN ('delivery','signature') LIMIT 1");
      for (const job of jobs) {
        job.hasEvidence = Boolean(job.completionPhoto || job.signature || hasProof.get(job.id));
        delete job.pickupPhoto; delete job.completionPhoto; delete job.signature;
      }
      return NextResponse.json({ jobs, driverName: admin ? undefined : identity(account)?.name || account });
    }
    if (admin && write && !id) {
      if (!Array.isArray(body.rows) || !body.rows.length) return fail('沒有派單');
      const legacy = body.legacy === true;
      // Reservations for every row in this batch, applied once after validation.
      const deltas = new Map<string, number>();
      for (const row of body.rows as Job[]) {
        if (!row?.id || typeof row.id !== 'string' || !Array.isArray(row.items) || typeof row.driver !== 'string' || !Object.hasOwn(legacyStage, row.status)) return fail('派單資料不完整');
        const old = getJob(db, row.id);
        if (old && (legacy || old.createdAt !== row.createdAt || old.status === '已取消' || old.stage === 'completed')) return fail('派單已結束或編號重複', 409);
        const cancel = row.status === '已取消';
        if (!old && !legacy && !['已分配','待處理'].includes(row.status)) return fail('請先匯入舊單');
        if (!cancel && !row.driver.trim()) return fail('必須選擇司機。');
        if (!legacy && !cancel) {
          if (row.status !== '已分配' || (old && old.stage !== 'pickup')) return fail('只可調整未取貨的指派', 409);
          const warehouse = row.warehouseId && readCatalog(db, CATALOG_KEYS.warehouses).rows.find(w => w.id === row.warehouseId);
          if (row.warehouseId && !warehouse) return fail('倉庫不存在');
          const inventory = readCatalog(db, CATALOG_KEYS.inventory).rows;
          const seen = new Set<string>();
          for (const item of row.items) {
            if (!item || !Number.isSafeInteger(item.quantity) || item.quantity < 1) return fail('配送數量必須為正整數');
            delete item.actualQuantity;
            if (!item.inventoryId) {
              if (item.source === 'inventory' || typeof item.name !== 'string' || !item.name.trim()) return fail('請選擇貨品');
              continue;
            }
            const stock = inventory.find(s => s.id === item.inventoryId);
            if (!warehouse || !stock || ![warehouse.id, warehouse.name].includes(stock.warehouse) || seen.has(stock.id)) return fail('庫存品項重複或與倉庫不符');
            seen.add(stock.id);
            Object.assign(item, { name: stock.name, unit: stock.unit, sku: stock.sku, source: 'inventory' });
          }
          if (warehouse && !seen.size) return fail('請至少選一項該倉庫的庫存貨品');
          if (warehouse) row.pickupAddress = String(warehouse.address || warehouse.name);
          if (old) Object.assign(old, {items: row.items, notes: row.notes, warehouseId: row.warehouseId, pickupAddress: row.pickupAddress, dispatchDate: row.dispatchDate});
        }
        if (!cancel && row.status !== '已完成' && row.driver && identity(row.driver)?.role !== 'Driver') return fail('請選擇已設定的司機登入帳號');
        if (!cancel && old && old.stage !== 'pickup' && old.driver !== row.driver) return fail('取貨後不可改派');
        if (old && !cancel && old.status !== row.status && old.stage !== 'pickup') return fail('階段已變更，請重新整理', 409);
        const job: Job = old ? { ...old } : { ...row, stage: legacyStage[row.status] };
        if (legacy && row.stage === 'signature' && row.status === '運送中') { job.stage = 'signature'; job.status = '已送達'; }
        if (cancel) {
          job.status = '已取消'; job.cancelledAt = legacy ? row.cancelledAt : now; job.cancelReason = row.cancelReason;
        } else {
          Object.assign(job, { driver: row.driver, vehicleId: row.vehicleId, time: row.time, plate: row.plate, gpsPlateNumber: row.gpsPlateNumber });
          if (job.stage === 'pickup') job.status = job.driver ? '已分配' : '待處理';
        }
        if (!legacy) job.updatedAt = now;
        // Reservations follow the same transaction as the dispatch row. A row
        // still at pickup can be released/re-reserved; a picked-up row already
        // consumed its stock, so it is left alone.
        if (old && old.stage === 'pickup') addReservationDeltas(deltas, getJob(db, old.id)?.items, -1);
        if (!cancel && job.stage === 'pickup') addReservationDeltas(deltas, job.items as ReservationItem[] | undefined, 1);
        save(job);
      }
      try {
        adjustReservations(db, deltas);
      } catch (error) {
        db.exec('ROLLBACK');
        if (error instanceof CatalogError) return fail(error.message, error.status);
        throw error;
      }
      db.exec('COMMIT');
      return NextResponse.json({ ok: true });
    }
    if (!id || (admin && write)) return fail('操作不適用', 403);
    const job = getJob(db, id);
    if (!job || !visible(job)) return fail('派單已取消或不屬於此帳號', 404);
    if (!write) {
      const detail = getDetail(db, job);
      if (!admin) detail.driverName = String(identity(account)?.name || account);
      if (admin) {
        detail.pickupPhoto ??= detail.events.pickup?.image;
        detail.completionPhoto ??= detail.events.in_transit?.image;
        detail.signature ??= detail.events.signature?.image;
      }
      return NextResponse.json(detail);
    }
    const { action, point, image, locationError } = body;
    if (action === 'refusal') {
      const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0,1000) : '';
      const eventId = body.eventId ?? randomUUID();
      if (!reason) return fail('請填寫拒簽原因');
      if (job.stage !== 'signature') return fail('只可在已送達階段記錄拒絕簽名', 409);
      const prior = db.prepare("SELECT action,proof FROM events WHERE id=? AND json_extract(proof,'$.eventId')=?").get(id,eventId);
      if (prior) return prior.action === 'refusal' ? NextResponse.json({job:getDetail(db,job),proof:JSON.parse(String(prior.proof))}) : fail('事件編號重複',409);
      const proof: Proof = { at: now, submittedAt: now, receivedAt: now, syncedAt: now, eventId, reason, receipt: 'refused' };
      db.prepare('INSERT INTO events VALUES(?,?,?)').run(id, 'refusal', JSON.stringify(proof));
      db.exec('COMMIT');
      return NextResponse.json({ job: getDetail(db, job), proof });
    }
    if (action === 'comment') {
      if (job.stage !== 'completed') return fail('配送尚未完成', 409);
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (text.length > 2000 || (!text && !image) || (image && !validImage(image))) return fail('留言或圖片無效');
      const comment = { at: now, text, image: image || undefined };
      db.prepare('INSERT INTO events VALUES(?,?,?)').run(id, action, JSON.stringify(comment));
      db.exec('COMMIT');
      return NextResponse.json({ comment });
    }
    const heartbeat = action === 'location';
    if (typeof action !== 'string' || (!heartbeat && !Object.hasOwn(transitions, action))) return fail('操作不適用');
    if (point && (!Number.isFinite(point.lat) || !Number.isFinite(point.lng) || Math.abs(point.lat)>90 || Math.abs(point.lng)>180)) return fail('定位無效');
    const eventId = body.eventId ?? randomUUID();
    if (typeof eventId !== 'string' || !/^[\w-]{1,100}$/.test(eventId)) return fail('事件編號無效');
    if (!heartbeat) {
      const prior = db.prepare("SELECT action,proof FROM events WHERE id=? AND json_extract(proof,'$.eventId')=?").get(id,eventId);
      if (prior) return prior.action === action ? NextResponse.json({job:getDetail(db,job),proof:JSON.parse(String(prior.proof))}) : fail('事件編號重複',409);
    }
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0,1000) : '';
    const receipt = action === 'signature' ? body.receipt : undefined;
    if (receipt && (!['refused','unattended','agent'].includes(receipt) || !reason)) return fail('請填寫簽收原因');
    const needsImage = !heartbeat && action !== 'awaiting_transit' && !receipt;
    if (needsImage && !validImage(image)) return fail('請提供有效照片或簽名');
    const submittedAt = typeof body.submittedAt === 'string' && Number.isFinite(Date.parse(body.submittedAt)) ? new Date(body.submittedAt).toISOString() : now;
    if (heartbeat ? !point || job.stage !== 'in_transit' : !advance(job, action as Action, submittedAt)) return fail('階段已變更，請重新整理', 409);
    if (action === 'pickup' && body.actualQuantities) {
      const counts = body.actualQuantities;
      if (!reason || !Array.isArray(counts) || counts.length !== job.items.length || counts.some((n,i)=>!Number.isSafeInteger(n)||n<0||n>job.items[i].quantity)) return fail('請核對實取數量及原因');
      job.items.forEach((item,i)=>{ item.actualQuantity=counts[i]; });
    }
    const proof: Proof = { at: submittedAt, submittedAt, receivedAt: now, point, eventId, receipt, reason: reason || undefined };
    if (needsImage) {
      proof.image = saveMedia(id,eventId,action,image);
      if (action !== 'signature') {
        if (validImage(body.original)) proof.original = saveMedia(id,eventId,'original',body.original);
        if (['camera','album'].includes(body.source)) proof.source = body.source;
        if (body.source === 'camera' && Number.isFinite(Date.parse(body.capturedAt))) proof.capturedAt = new Date(body.capturedAt).toISOString();
      }
    }
    proof.syncedAt = new Date().toISOString();
    if (!point && ['denied','unavailable','timeout','error'].includes(locationError)) proof.locationError = locationError;
    db.prepare('INSERT INTO events VALUES(?,?,?)').run(id, action, JSON.stringify(proof));
    if (!heartbeat) save(job);
    // Pickup takes the stock out: quantity and its reservation both drop.
    if (action === 'pickup') {
      const release = new Map<string, number>();
      addReservationDeltas(release, job.items.map(i=>({...i,quantity:i.quantity-(i.actualQuantity ?? i.quantity)})), -1);
      adjustReservations(db,release);
      consumeReservations(db,job.items.map(i=>({...i,quantity:i.actualQuantity ?? i.quantity})));
    }
    const detail = heartbeat ? job : getDetail(db, job);
    db.exec('COMMIT');
    return NextResponse.json({ job: detail, proof });
  } finally { db.close(); }
}
export { handle as GET, handle as POST };
