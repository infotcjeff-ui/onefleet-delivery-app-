import { after, NextRequest, NextResponse } from 'next/server';
import { existsSync } from 'node:fs';
import { isLocalDispatch } from '@/lib/local-dispatch';
import { sandboxJobs, sandboxPath } from '@/lib/local-dispatch-server';
import { trackingAddresses } from '@/lib/tracking-addresses';
import { identity } from '@/lib/users-server';
import { verifySession } from '@/lib/session';
import { isPastDelivery, type Job, type Proof, type Stage } from '@/lib/driver-flow';
import { advance, getDetail, getJob, openDispatchStore, parseJob, transitions, type Action } from '@/lib/dispatch-store';
import { saveMedia } from '@/lib/proof-media';
import { randomUUID } from 'node:crypto';
import { readCatalog, CATALOG_KEYS, addReservationDeltas, adjustReservations, CatalogError, consumeReservations, type ReservationItem } from '@/lib/catalog-store';
import { clearPlannerFields, confirmRoute, isSandboxRows, readPlannerJobs } from '@/lib/route-planner-store';
import { createAdminClient } from '@/lib/supabase/server';
import { sbHandleWriteAndDetail } from '@/lib/supabase/dispatch-ops';

export const runtime = 'nodejs';
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
function hasSupabaseAdmin() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY),
  );
}
const legacyStage: Record<Job['status'], Stage> = {
  '待處理': 'pickup', '已分配': 'pickup', '已取貨': 'awaiting_transit', '運送中': 'in_transit',
  '已送達': 'signature', '已完成': 'completed', '已取消': 'pickup',
};
function validImage(image: unknown) {
  return typeof image === 'string' && image.length <= 3500000 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(image);
}

async function handle(req: NextRequest) {
  const user = await verifySession(req.cookies.get('onefleet_session')?.value ?? '');
  if (!user) return fail('請登入', 401);
  const admin = user.role === 'Admin';
  const account = user.account;
  const id = req.nextUrl.searchParams.get('id');
  const write = req.method === 'POST';
  const body = write ? await req.json().catch(() => null) : null;
  if (write && (!body || !req.headers.get('content-type')?.startsWith('application/json'))) return fail('資料格式不正確');
  const sandbox = isLocalDispatch(id);
  const path = sandboxPath(req);
  if (sandbox && (!path || !existsSync(path))) return fail('找不到測試單', 404);
  const confirm = write && !id && body?.action === 'confirmRoute';
  if ((confirm || req.nextUrl.searchParams.get('planner') === '1') && !admin && user.role !== 'Driver') return fail('沒有排單權限', 403);
  const sandboxConfirm = confirm && isSandboxRows(body.rows);
  if (sandboxConfirm && (!path || !existsSync(path))) return fail('找不到測試單', 404);
  if (confirm && !sandboxConfirm && Array.isArray(body.rows) &&
      body.rows.some((row: Job) => isLocalDispatch(row?.id) || isLocalDispatch(row?.templateId))) {
    return fail('測試單不可與正式派單混合送出');
  }
  if (Array.isArray(body?.rows) && !confirm &&
      body.rows.some((row: Job) => isLocalDispatch(row?.id) || isLocalDispatch(row?.templateId))) return fail('測試單不可同步至正式派單');
  const sandboxStore = sandbox || sandboxConfirm;
  if (hasSupabaseAdmin() && !sandboxStore && !write && !id) {
    try {
      const visible = (job: Job) => admin || (user.role === 'Driver' && job.driver === account && job.status !== '已取消');
      const supabase = createAdminClient();
      const { data: jobRows, error: jobError } = await supabase
        .from('oda_jobs')
        .select('data')
        .order('created_at', { ascending: false });
      if (jobError) throw jobError;
      const jobs = (jobRows ?? []).map((row) => parseJob({ data: JSON.stringify(row.data) })).filter(visible);
      if (req.nextUrl.searchParams.get('planner') === '1') {
        return NextResponse.json({ jobs: readPlannerJobs(jobs) });
      }
      const { data: proofRows, error: proofError } = await supabase
        .from('oda_events')
        .select('id')
        .in('action', ['delivery', 'signature']);
      if (proofError) throw proofError;
      const proofIds = new Set((proofRows ?? []).map((row) => String(row.id)));
      for (const job of jobs) {
        job.hasEvidence = Boolean(job.completionPhoto || job.signature || proofIds.has(job.id));
        delete job.pickupPhoto; delete job.completionPhoto; delete job.signature;
      }
      return NextResponse.json({ jobs, driverName: admin ? undefined : (await identity(account))?.name || account });
    } catch (err) {
      console.error('[driver-dispatch GET]', err);
      return fail('伺服器暫時無法載入派單，請稍後重試。', 500);
    }
  }
  if (hasSupabaseAdmin() && !sandboxStore) {
    try {
      const result = await sbHandleWriteAndDetail({
        admin,
        account,
        role: user.role,
        id,
        write,
        body: body as Record<string, unknown> | null,
      });
      return NextResponse.json(result.body, { status: result.status });
    } catch (err) {
      console.error('[driver-dispatch]', req.method, id, err);
      return fail('伺服器暫時無法處理同步請求，請稍後重試。', 500);
    }
  }
  const db = openDispatchStore(sandboxStore ? path : undefined);
  try {
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    const save = (job: Job) => db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?)').run(job.id, JSON.stringify(job));
    const visible = (job: Job) => admin || (user.role === 'Driver' && job.driver === account && job.status !== '已取消');
    const now = new Date().toISOString();
    if (!id && !write && req.nextUrl.searchParams.get('planner') === '1') {
      const jobs = db.prepare('SELECT data FROM jobs').all().map(parseJob).filter(visible);
      if (path && existsSync(path)) {
        const local = openDispatchStore(path);
        try { jobs.unshift(...sandboxJobs(local).filter(visible)); }
        finally { local.close(); }
      }
      return NextResponse.json({ jobs: readPlannerJobs(jobs) });
    }
    if (confirm) {
      const result = confirmRoute(db, body, { admin, account, save });
      if (!result.ok) { db.exec('ROLLBACK'); return fail(result.error, result.status); }
      db.exec('COMMIT');
      return NextResponse.json({ ok: true, jobs: result.jobs });
    }
    if (!id && !write) {
      const jobs = db.prepare('SELECT data FROM jobs ORDER BY rowid DESC').all().map(parseJob).filter(visible);
      // One query for every job with delivery/signature evidence instead of N+1 lookups.
      const proofIds = new Set(
        db.prepare("SELECT DISTINCT id FROM events WHERE action IN ('delivery','signature')").all()
          .map((row) => String(row.id)),
      );
      for (const job of jobs) {
        job.hasEvidence = Boolean(job.completionPhoto || job.signature || proofIds.has(job.id));
        delete job.pickupPhoto; delete job.completionPhoto; delete job.signature;
      }
      if (!admin && path && existsSync(path)) {
        const local = openDispatchStore(path);
        try { jobs.unshift(...sandboxJobs(local).filter(visible)); }
        finally { local.close(); }
      }
      return NextResponse.json({ jobs, driverName: admin ? undefined : (await identity(account))?.name || account });
    }
    if (admin && write && !id && body?.action !== 'confirmRoute') {
      const rows = Array.isArray(body) ? body : body.rows;
      if (!Array.isArray(rows) || !rows.length) return fail('沒有派單');
      const legacy = body.legacy === true;
      // Reservations for every row in this batch, applied once after validation.
      const deltas = new Map<string, number>();
      for (const row of rows as Job[]) {
        if (!row?.id || typeof row.id !== 'string' || !Array.isArray(row.items) || typeof row.driver !== 'string' || !Object.hasOwn(legacyStage, row.status)) return fail('派單資料不完整');
        const old = getJob(db, row.id);
        const changedRoute = !old || old.driver !== row.driver || old.dispatchDate !== row.dispatchDate;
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
        if (!cancel && row.status !== '已完成' && row.driver && (await identity(row.driver))?.role !== 'Driver') return fail('請選擇已設定的司機登入帳號');
        if (!cancel && old && old.stage !== 'pickup' && old.driver !== row.driver) return fail('取貨後不可改派');
        if (old && !cancel && old.status !== row.status && old.stage !== 'pickup') return fail('階段已變更，請重新整理', 409);
        const job: Job = old ? { ...old } : { ...row, stage: legacyStage[row.status] };
        if (legacy && row.stage === 'signature' && row.status === '運送中') { job.stage = 'signature'; job.status = '已送達'; }
        if (changedRoute) clearPlannerFields(job);
        if (cancel) {
          job.status = '已取消'; job.cancelledAt = legacy ? row.cancelledAt : now; job.cancelReason = row.cancelReason;
          clearPlannerFields(job);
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
      if (!admin) detail.driverName = String((await identity(account))?.name || account);
      if (admin) {
        detail.pickupPhoto ??= detail.events.pickup?.image;
        detail.completionPhoto ??= detail.events.in_transit?.image;
        detail.signature ??= detail.events.signature?.image;
      }
      return NextResponse.json(detail);
    }
    if (isPastDelivery(job)) return fail('過往配送單只可查看。', 403);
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
    if (action === 'issue') {
      const issueType = typeof body.issueType === 'string' ? body.issueType.trim().slice(0, 60) : '';
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 2000) : '';
      const station = typeof body.station === 'string' ? body.station.trim().slice(0, 300) : '';
      const eventId = typeof body.eventId === 'string' && /^[\w-]{1,100}$/.test(body.eventId) ? body.eventId : randomUUID();
      if (!note) return fail('請填寫問題說明');
      const rawImages = Array.isArray(body.images) ? body.images : [];
      if (rawImages.length > 5 || rawImages.some((img: unknown) => !validImage(img))) return fail('圖片格式或數量無效（最多 5 張）');
      const prior = db.prepare("SELECT action,proof FROM events WHERE id=? AND json_extract(proof,'$.eventId')=?").get(id, eventId);
      if (prior) return prior.action === 'issue' ? NextResponse.json({ ok: true, issue: JSON.parse(String(prior.proof)) }) : fail('事件編號重複', 409);
      const savedImages = rawImages.map((img: string, index: number) => (sandbox ? img : saveMedia(id, eventId, `issue-${index + 1}`, img)));
      const issue = { at: now, eventId, issueType: issueType || '其他', note, station: station || undefined, images: savedImages };
      db.prepare('INSERT INTO events VALUES(?,?,?)').run(id, 'issue', JSON.stringify(issue));
      db.exec('COMMIT');
      return NextResponse.json({ ok: true, issue });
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
    const needsImage = !heartbeat && action !== 'awaiting_transit' && action !== 'pickup' && !receipt;
    if (needsImage && !validImage(image)) return fail('請提供有效照片或簽名');
    const hasValidImage = validImage(image);
    const submittedAt = typeof body.submittedAt === 'string' && Number.isFinite(Date.parse(body.submittedAt)) ? new Date(body.submittedAt).toISOString() : now;
    if (heartbeat ? !point || job.stage !== 'in_transit' : !advance(job, action as Action, submittedAt)) return fail('階段已變更，請重新整理', 409);
    if (action === 'pickup' && body.actualQuantities) {
      const counts = body.actualQuantities;
      if (!reason || !Array.isArray(counts) || counts.length !== job.items.length || counts.some((n,i)=>!Number.isSafeInteger(n)||n<0||n>job.items[i].quantity)) return fail('請核對實取數量及原因');
      job.items.forEach((item,i)=>{ item.actualQuantity=counts[i]; });
    }
    const proof: Proof = { at: submittedAt, submittedAt, receivedAt: now, point, eventId, receipt, reason: reason || undefined };
    if (needsImage || hasValidImage) {
      proof.image = sandbox ? image : saveMedia(id,eventId,action,image);
      if (action !== 'signature') {
        if (validImage(body.original)) proof.original = sandbox ? body.original : saveMedia(id,eventId,'original',body.original);
        if (['camera','album'].includes(body.source)) proof.source = body.source;
        if (body.source === 'camera' && Number.isFinite(Date.parse(body.capturedAt))) proof.capturedAt = new Date(body.capturedAt).toISOString();
      }
    }
    proof.syncedAt = new Date().toISOString();
    if (!point && ['denied','unavailable','timeout','error'].includes(locationError)) proof.locationError = locationError;
    db.prepare('INSERT INTO events VALUES(?,?,?)').run(id, action, JSON.stringify(proof));
    if (!heartbeat) save(job);
    // Pickup takes the stock out: quantity and its reservation both drop.
    if (!sandbox && action === 'pickup') {
      const release = new Map<string, number>();
      addReservationDeltas(release, job.items.map(i=>({...i,quantity:i.quantity-(i.actualQuantity ?? i.quantity)})), -1);
      adjustReservations(db,release);
      consumeReservations(db,job.items.map(i=>({...i,quantity:i.actualQuantity ?? i.quantity})));
    }
    const detail = heartbeat ? job : getDetail(db, job);
    db.exec('COMMIT');
    if (!sandboxStore && !heartbeat && !sandbox) after(async () => {
      try { await trackingAddresses(job, true); }
      catch { console.warn('配送階段定位暫時無法保存，查件時將重新配對。'); }
    });
    return NextResponse.json({ job: detail, proof });
  } finally { db.close(); }
}
export { handle as GET, handle as POST };
