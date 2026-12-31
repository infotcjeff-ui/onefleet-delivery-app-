import { randomUUID } from 'node:crypto';
import type { Detail, Job, Proof, Stage } from '@/lib/driver-flow';
import { isPastDelivery } from '@/lib/driver-flow';
import { advance, parseJob, transitions, type Action } from '@/lib/dispatch-store';
import { clearPlannerFields } from '@/lib/route-planner-store';
import { identity } from '@/lib/users-server';
import { createAdminClient } from './server';

const legacyStage: Record<Job['status'], Stage> = {
  '待處理': 'pickup', '已分配': 'pickup', '已取貨': 'awaiting_transit', '運送中': 'in_transit',
  '已送達': 'signature', '已完成': 'completed', '已取消': 'pickup',
};

function validImage(image: unknown) {
  return typeof image === 'string' && image.length <= 3500000 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(image);
}

export async function sbGetJob(id: string): Promise<Job | undefined> {
  const supabase = createAdminClient();
  const { data, error } = await supabase.from('oda_jobs').select('data').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) return undefined;
  return parseJob({ data: JSON.stringify(data.data) });
}

export async function sbSaveJob(job: Job) {
  const supabase = createAdminClient();
  const { error } = await supabase
    .from('oda_jobs')
    .upsert({ id: job.id, data: job, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw error;
}

export async function sbGetDetail(job: Job): Promise<Detail> {
  const supabase = createAdminClient();
  const { data: rows, error } = await supabase
    .from('oda_events')
    .select('action, proof')
    .eq('id', job.id)
    .order('rowid', { ascending: true });
  if (error) throw error;
  const events: Partial<Record<Stage, Proof>> = {};
  const comments: { at: string; text: string; image?: string }[] = [];
  const track: { lat: number; lng: number }[] = [];
  let last: Proof | undefined;
  for (const row of rows ?? []) {
    const action = String(row.action);
    const rawProof = row.proof as Proof & { text?: string; image?: string };
    // Never send unused raw originals over the wire (keeps responses under Vercel's 4.5 MB limit).
    const proof: Proof = rawProof.original ? { ...rawProof, original: undefined } : rawProof;
    if (action === 'comment') {
      comments.push({ at: proof.at, text: String(rawProof.text ?? ''), image: rawProof.image });
      continue;
    }
    if (action === 'location') {
      if (proof.point) track.push(proof.point);
      last = { ...proof, image: undefined };
      continue;
    }
    if (action === 'delivery') {
      events.in_transit = proof;
      last = { ...proof, image: undefined };
    } else if (action === 'pickup' || action === 'awaiting_transit' || action === 'signature') {
      events[action] = proof;
      last = { ...proof, image: undefined };
    }
  }
  return { ...job, events, last, track, comments };
}

export async function sbInsertEvent(id: string, action: string, proof: unknown) {
  const supabase = createAdminClient();
  const { error } = await supabase.from('oda_events').insert({ id, action, proof });
  if (error) throw error;
}

export async function sbFindEventById(id: string, eventId: string): Promise<{ action: string; proof: unknown } | undefined> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from('oda_events')
    .select('action, proof')
    .eq('id', id)
    .eq('proof->>eventId', eventId)
    .maybeSingle();
  if (error) throw error;
  return data ? { action: String(data.action), proof: data.proof } : undefined;
}

export type SbResult = { status: number; body: Record<string, unknown> };

export async function sbHandleWriteAndDetail(params: {
  admin: boolean;
  account: string;
  role: string;
  id: string | null;
  write: boolean;
  body: Record<string, unknown> | null;
}): Promise<SbResult> {
  const { admin, account, role, id, write, body } = params;
  const fail = (error: string, status = 400): SbResult => ({ status, body: { error } });
  const visible = (job: Job) => admin || (role === 'Driver' && job.driver === account && job.status !== '已取消');
  const now = new Date().toISOString();

  // Admin batch create / assign / cancel
  if (admin && write && !id && body?.action !== 'confirmRoute') {
    const rows = Array.isArray(body) ? body : body?.rows;
    if (!Array.isArray(rows) || !rows.length) return fail('沒有派單');
    const legacy = body?.legacy === true;
    for (const row of rows as Job[]) {
      if (!row?.id || typeof row.id !== 'string' || !Array.isArray(row.items) || typeof row.driver !== 'string' || !Object.hasOwn(legacyStage, row.status)) {
        return fail('派單資料不完整');
      }
      const old = await sbGetJob(row.id);
      const changedRoute = !old || old.driver !== row.driver || old.dispatchDate !== row.dispatchDate;
      if (old && (legacy || old.createdAt !== row.createdAt || old.status === '已取消' || old.stage === 'completed')) {
        return fail('派單已結束或編號重複', 409);
      }
      const cancel = row.status === '已取消';
      if (!old && !legacy && !['已分配', '待處理'].includes(row.status)) return fail('請先匯入舊單');
      if (!cancel && !row.driver.trim()) return fail('必須選擇司機。');
      if (!cancel && row.status !== '已完成' && row.driver && (await identity(row.driver))?.role !== 'Driver') {
        return fail('請選擇已設定的司機登入帳號');
      }
      if (!cancel && old && old.stage !== 'pickup' && old.driver !== row.driver) return fail('取貨後不可改派');
      if (old && !cancel && old.status !== row.status && old.stage !== 'pickup') return fail('階段已變更，請重新整理', 409);
      const job: Job = old ? { ...old } : { ...row, stage: legacyStage[row.status] };
      if (legacy && row.stage === 'signature' && row.status === '運送中') {
        job.stage = 'signature';
        job.status = '已送達';
      }
      if (changedRoute) clearPlannerFields(job);
      if (cancel) {
        job.status = '已取消';
        job.cancelledAt = legacy ? row.cancelledAt : now;
        job.cancelReason = row.cancelReason;
        clearPlannerFields(job);
      } else {
        Object.assign(job, {
          driver: row.driver,
          vehicleId: row.vehicleId,
          time: row.time,
          plate: row.plate,
          gpsPlateNumber: row.gpsPlateNumber,
        });
        if (job.stage === 'pickup') job.status = job.driver ? '已分配' : '待處理';
      }
      if (!legacy) job.updatedAt = now;
      await sbSaveJob(job);
    }
    return { status: 200, body: { ok: true } };
  }

  if (!id || (admin && write)) return fail('操作不適用', 403);
  const job = await sbGetJob(id);
  if (!job || !visible(job)) return fail('派單已取消或不屬於此帳號', 404);

  if (!write) {
    const detail = await sbGetDetail(job);
    if (!admin) detail.driverName = String((await identity(account))?.name || account);
    if (admin) {
      detail.pickupPhoto ??= detail.events.pickup?.image;
      detail.completionPhoto ??= detail.events.in_transit?.image;
      detail.signature ??= detail.events.signature?.image;
    }
    return { status: 200, body: detail as unknown as Record<string, unknown> };
  }

  if (isPastDelivery(job)) return fail('過往配送單只可查看。', 403);
  const action = body?.action;
  const point = body?.point as Proof['point'];
  const image = body?.image;
  const locationError = body?.locationError;

  if (action === 'refusal') {
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 1000) : '';
    const eventId = typeof body?.eventId === 'string' ? body.eventId : randomUUID();
    if (!reason) return fail('請填寫拒簽原因');
    if (job.stage !== 'signature') return fail('只可在已送達階段記錄拒絕簽名', 409);
    const prior = await sbFindEventById(id, eventId);
    if (prior) return prior.action === 'refusal' ? { status: 200, body: { job: await sbGetDetail(job), proof: prior.proof } } : fail('事件編號重複', 409);
    const proof: Proof = { at: now, submittedAt: now, receivedAt: now, syncedAt: now, eventId, reason, receipt: 'refused' };
    await sbInsertEvent(id, 'refusal', proof);
    return { status: 200, body: { job: await sbGetDetail(job), proof } };
  }

  if (action === 'issue') {
    const issueType = typeof body?.issueType === 'string' ? body.issueType.trim().slice(0, 60) : '';
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 2000) : '';
    const station = typeof body?.station === 'string' ? body.station.trim().slice(0, 300) : '';
    const eventId = typeof body?.eventId === 'string' && /^[\w-]{1,100}$/.test(body.eventId) ? body.eventId : randomUUID();
    if (!note) return fail('請填寫問題說明');
    const rawImages = Array.isArray(body?.images) ? body.images : [];
    if (rawImages.length > 5 || rawImages.some((img: unknown) => !validImage(img))) return fail('圖片格式或數量無效（最多 5 張）');
    const prior = await sbFindEventById(id, eventId);
    if (prior) return prior.action === 'issue' ? { status: 200, body: { ok: true, issue: prior.proof } } : fail('事件編號重複', 409);
    const issue = { at: now, eventId, issueType: issueType || '其他', note, station: station || undefined, images: rawImages };
    await sbInsertEvent(id, 'issue', issue);
    return { status: 200, body: { ok: true, issue } };
  }

  if (action === 'comment') {
    if (job.stage !== 'completed') return fail('配送尚未完成', 409);
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (text.length > 2000 || (!text && !image) || (image && !validImage(image))) return fail('留言或圖片無效');
    const comment = { at: now, text, image: typeof image === 'string' ? image : undefined };
    await sbInsertEvent(id, 'comment', comment);
    return { status: 200, body: { comment } };
  }

  const heartbeat = action === 'location';
  if (typeof action !== 'string' || (!heartbeat && !Object.hasOwn(transitions, action))) return fail('操作不適用');
  if (point && (!Number.isFinite(point.lat) || !Number.isFinite(point.lng) || Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180)) {
    return fail('定位無效');
  }
  const eventId = typeof body?.eventId === 'string' ? body.eventId : randomUUID();
  if (!/^[\w-]{1,100}$/.test(eventId)) return fail('事件編號無效');
  if (!heartbeat) {
    const prior = await sbFindEventById(id, eventId);
    if (prior) {
      const priorProof = prior.proof as Proof;
      return prior.action === action
        ? { status: 200, body: { job: await sbGetDetail(job), proof: { ...priorProof, image: undefined, original: undefined } } }
        : fail('事件編號重複', 409);
    }
  }
  const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 1000) : '';
  const receipt = action === 'signature' && typeof body?.receipt === 'string' ? body.receipt : undefined;
  if (receipt && (!['refused', 'unattended', 'agent'].includes(receipt) || !reason)) return fail('請填寫簽收原因');
  const needsImage = !heartbeat && action !== 'awaiting_transit' && action !== 'pickup' && !receipt;
  if (needsImage && !validImage(image)) return fail('請提供有效照片或簽名');
  const hasValidImage = validImage(image);
  const submittedAt =
    typeof body?.submittedAt === 'string' && Number.isFinite(Date.parse(body.submittedAt))
      ? new Date(body.submittedAt).toISOString()
      : now;
  if (heartbeat ? !point || job.stage !== 'in_transit' : !advance(job, action as Action, submittedAt)) {
    return fail('階段已變更，請重新整理', 409);
  }
  if (action === 'pickup' && Array.isArray(body?.actualQuantities)) {
    const counts = body.actualQuantities;
    if (!reason || counts.length !== job.items.length || counts.some((n, i) => !Number.isSafeInteger(n) || n < 0 || n > job.items[i].quantity)) {
      return fail('請核對實取數量及原因');
    }
    job.items.forEach((item, i) => {
      item.actualQuantity = counts[i];
    });
  }
  const proof: Proof = { at: submittedAt, submittedAt, receivedAt: now, point, eventId, receipt, reason: reason || undefined };
  if ((needsImage || hasValidImage) && typeof image === 'string') {
    proof.image = image;
    if (action !== 'signature') {
      if (validImage(body?.original)) proof.original = body?.original as string;
      if (body?.source === 'camera' || body?.source === 'album') proof.source = body.source;
      if (body?.source === 'camera' && typeof body?.capturedAt === 'string' && Number.isFinite(Date.parse(body.capturedAt))) {
        proof.capturedAt = new Date(body.capturedAt).toISOString();
      }
    }
  }
  proof.syncedAt = new Date().toISOString();
  if (!point && typeof locationError === 'string' && ['denied', 'unavailable', 'timeout', 'error'].includes(locationError)) {
    proof.locationError = locationError;
  }
  await sbInsertEvent(id, action, proof);
  if (!heartbeat) await sbSaveJob(job);
  const detail = heartbeat ? job : await sbGetDetail(job);
  const responseProof: Proof = { ...proof, image: undefined, original: undefined };
  return { status: 200, body: { job: detail, proof: responseProof } };
}
