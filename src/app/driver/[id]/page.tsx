'use client';

import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConsoleToast, ConsoleToastProvider } from '@/components/layout/console-toast';
import { dispatchRequest, isPastDelivery, stages, type Detail, type Point, type Proof, type Stage } from '@/lib/driver-flow';
import { getPoint, locationReason, formatTime, MAX_PROOF_LENGTH, preparePhoto, watermarkPhoto, rememberPoint, recentPoint } from '../flow';
import { isLocalDispatch } from '@/lib/local-dispatch';
import { attachPoint, discard, drain, enqueue, entries, eventId, type ProofPayload, type QueuedProof } from '../queue';
import { useAccount, useLogoutGuard, useQueue } from '../use-proof-queue';
import { cacheJob, cachedJob } from '../offline-cache';
import { Header, Order, Evidence, ProofList } from './order';
import { Photo, Signature, type PhotoResult, type SignatureResult } from './capture';
import { typography } from './typography';
import { cn } from '@/lib/utils';
import { Progress, Shipment, ActionCard, primary, panel, type PickupItemCheck } from './delivery-cards';
import { ItemBarcodeScannerDialog } from '../barcode-scanner';

const nextStage: Partial<Record<string, Stage>> = {
  pickup: 'awaiting_transit', awaiting_transit: 'in_transit', delivery: 'signature', signature: 'completed',
};
function pendingStage(stage: Stage, actions: string[]): Stage {
  return actions.reduce<Stage>((current, action) => nextStage[action] ?? current, stage);
}

/**
 * Merges a server snapshot into the local view without ever moving backwards:
 * an optimistic stage advanced offline (or a queued event) always wins over a
 * stale GET response.
 */
function mergeDetail(server: Detail, current: Detail | null, pendingActions: string[]): Detail {
  if (isPastDelivery(server)) return server;
  let stage = server.stage;
  if (current && stages.indexOf(current.stage) > stages.indexOf(stage)) stage = current.stage;
  if (stage !== 'completed') stage = pendingStage(stage, pendingActions);
  return { ...server, stage };
}

function PastDeliveryToast() {
  return <ConsoleToastProvider position="bottom-center">
    <ConsoleToast tone="info" text="過往配送單只可查看。" />
  </ConsoleToastProvider>;
}

function StageProofs({ job, view }: { job: Detail; view: Stage }) {
  const pickup = view === 'pickup' || view === 'awaiting_transit' || (view === 'in_transit' && !job.completionPhoto && !job.events.in_transit?.image);
  const proof = pickup ? job.events.pickup : job.events.in_transit;
  const image = pickup ? job.pickupPhoto : job.completionPhoto;
  const signed = view === 'signature' && (job.events.signature?.image || job.signature);
  const started = view === 'awaiting_transit' && job.transitStartedAt;
  if (!image && !proof?.image && !signed && !started) return null;
  return <Card className={panel}>
    {started && <span className={typography.label}>開始運輸 · {formatTime(started)}</span>}
    {(image || proof?.image) && <Evidence name={pickup ? '取貨照片' : '送達照片'} proof={proof} image={image} time={pickup ? job.pickedUpAt : job.deliveredAt} />}
    {signed && <Evidence name="電子簽名" proof={job.events.signature} image={job.signature} time={job.signedAt} />}
  </Card>;
}

export default function DriverJobPage() {
  const { id } = useParams<{ id: string }>();
  return <Delivery key={id} id={id} />;
}

function Delivery({ id }: { id: string }) {
  const account = useAccount();
  const queue = useQueue(account, id);
  useLogoutGuard(queue.pending);
  const [job, setJob] = useState<Detail | null>(null);
  const jobRef = useRef<Detail | null>(null);
  const [loadError, setLoadError] = useState('');
  const [revision, retry] = useState(0);
  const [view, setView] = useState<Stage>();
  const [modal, setModal] = useState<'photo' | 'confirm' | 'signature' | 'pickupConfirm'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [beat, setBeat] = useState('等待定位上報…');
  const [checkedItems, setCheckedItems] = useState<Record<number, PickupItemCheck>>({});
  const [scanIndex, setScanIndex] = useState<number | null>(null);
  const photoIndexRef = useRef<number | null>(null);
  const itemPhotoRef = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  // Latest prefetched GPS fix; submit reads it synchronously and never waits.
  const located = useRef<{ point?: Point; error?: string }>({});
  const prefetching = useRef<Promise<void> | null>(null);

  function applyJob(next: Detail | null) { jobRef.current = next; setJob(next); }

  function prefetchPoint() {
    if (prefetching.current) return prefetching.current;
    const run = getPoint()
      .then(point => { located.current = { point }; rememberPoint(point); })
      .catch(reason => { located.current = { error: locationReason(reason) ?? 'error' }; })
      .finally(() => { prefetching.current = null; });
    prefetching.current = run;
    return run;
  }
  // Synchronous read of an already prefetched fix: submit never awaits GPS.
  function currentFix() {
    const point = located.current.point ?? recentPoint();
    return point ? { point } : located.current;
  }

  async function pendingActions() {
    if (!account) return [] as string[];
    return (await entries(account, id).catch(() => [])).map(row => row.action);
  }

  useEffect(() => {
    // Wait for the verified session before fetching or reading any cache.
    if (!account) return;
    let live = true;
    setLoadError('');
    dispatchRequest<Detail>(id).then(async data => {
      if (!live) return;
      const merged = mergeDetail(data, jobRef.current, await pendingActions());
      if (!live) return;
      applyJob(merged);
      cacheJob(account, merged);
    }).catch(reason => {
      if (!live) return;
      // Offline: open the last snapshot seen on this device for this account.
      const cached = cachedJob(account, id);
      if (cached) applyJob(cached); else setLoadError(reason.message || '無法載入配送單。');
    });
    return () => { live = false; };
  }, [id, revision, account]);

  const past = !!job && isPastDelivery(job);
  const checkStorageKey = job ? `driver-pickup-checks:${job.id}` : '';
  useEffect(() => {
    if (!checkStorageKey) return;
    try {
      const raw = window.sessionStorage.getItem(checkStorageKey);
      if (raw) setCheckedItems(JSON.parse(raw) as Record<number, PickupItemCheck>);
    } catch { /* ignore storage errors */ }
  }, [checkStorageKey]);

  function markItemChecked(index: number, entry: PickupItemCheck) {
    setCheckedItems(prev => {
      const next = { ...prev, [index]: entry };
      if (checkStorageKey) {
        try { window.sessionStorage.setItem(checkStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
      }
      return next;
    });
  }

  async function handleItemPhotoFile(files: FileList | null) {
    const file = files?.[0];
    const index = photoIndexRef.current;
    photoIndexRef.current = null;
    if (itemPhotoRef.current) itemPhotoRef.current.value = '';
    if (!file || index === null || !file.type.startsWith('image/')) return;
    const at = new Date().toISOString();
    try {
      const prepared = await preparePhoto(file);
      const image = await watermarkPhoto(prepared.data, {
        id: jobRef.current?.trackingNumber || jobRef.current?.id || id,
        stage: '取貨',
        source: 'camera',
        time: at,
      });
      markItemChecked(index, { method: 'photo', at, image });
    } catch (reason) {
      if (!/^image\/(jpeg|png)$/.test(file.type)) {
        setError(reason instanceof Error ? reason.message : '照片格式不支援，請重新拍攝。');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && reader.result.length <= MAX_PROOF_LENGTH) {
          markItemChecked(index, { method: 'photo', at, image: reader.result });
        } else {
          setError('照片檔案過大，請重新拍攝。');
        }
      };
      reader.readAsDataURL(file);
    }
  }

  const allItemsChecked = !job || job.items.length === 0 || job.items.every((_, idx) => Boolean(checkedItems[idx]));
  const scanItem = scanIndex !== null && job?.items[scanIndex]
    ? (job.items[scanIndex] as {
        name: string;
        sku?: string;
        barcode?: string;
        quantity?: number;
        unit?: string;
        image?: string;
        imageUrl?: string;
      })
    : null;
  useEffect(() => {
    if (!job || past) return;
    // Reload the server stage when an open delivery passes Hong Kong midnight.
    const expires = Date.parse(`${job.dispatchDate}T00:00:00+08:00`) + 86_400_000;
    if (!Number.isFinite(expires)) return;
    const check = () => {
      if (Date.now() >= expires) { close(); setView(undefined); retry(value => value + 1); }
    };
    const timer = setTimeout(check, Math.min(expires - Date.now(), 2_147_483_647));
    document.addEventListener('visibilitychange', check);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', check); };
  }, [job?.dispatchDate, past]);

  // Prefetch a fix on mount and at every stage so a submit never awaits GPS.
  useEffect(() => {
    if (past || !job || job.stage === 'completed') return;
    void prefetchPoint();
  }, [job?.stage, past]);

  useEffect(() => {
    if (past || job?.stage !== 'in_transit') return;
    let live = true;
    let pending = false;
    // Background GPS is optional: failures never block a stage or the UI.
    async function send() {
      if (!live || pending || document.hidden || submitting.current || !navigator.onLine) return;
      pending = true;
      setBeat('正在更新定位…');
      try {
        const point = await getPoint();
        rememberPoint(point);
        located.current = { point };
        if (!live || submitting.current || !jobRef.current || isPastDelivery(jobRef.current)) return;
        const { proof } = await dispatchRequest<{proof: Proof}>(id, { action: 'location', point });
        if (!live) return;
        setJob(current => {
          if (current?.stage !== 'in_transit') return current;
          const next = { ...current, last: proof, track: [...(current.track ?? []), point] };
          jobRef.current = next;
          return next;
        });
        setBeat(`定位已更新 ${formatTime(proof.at)}`);
      } catch (reason) {
        // A failed background point never blocks a stage; it is only reported
        // on the in-transit card.
        if (live) setBeat(reason instanceof Error ? reason.message : '定位更新失敗');
      } finally { pending = false; }
    }
    void send();
    const timer = setInterval(send, 30_000);
    document.addEventListener('visibilitychange', send);
    return () => { live = false; clearInterval(timer); document.removeEventListener('visibilitychange', send); };
  }, [id, job?.stage, past]);

  function close() { setModal(undefined); setError(''); }

  // Reopening a delivery restores the stage implied by proofs still waiting in
  // IndexedDB, so an offline advance survives a reload.
  useEffect(() => {
    if (!account || !jobRef.current) return;
    let live = true;
    entries(account, id)
      .then(rows => {
        if (!live || !rows.length || !jobRef.current || isPastDelivery(jobRef.current) || jobRef.current.stage === 'completed') return;
        applyJob({ ...jobRef.current, stage: pendingStage(jobRef.current.stage, rows.map(row => row.action)) });
      })
      .catch(() => {});
    return () => { live = false; };
  }, [account, id, job?.id]);

  async function discardStuck() {
    if (!account || !window.confirm(`有 ${queue.pending} 項紀錄未能同步，放棄後將不會上傳。確定要放棄嗎？`)) return;
    for (const row of await entries(account, id)) await discard(account, row.seq);
    queue.refresh();
    retry(value => value + 1);
  }

  function onSynced(synced: Detail) {
    applyJob(synced);
    cacheJob(account, synced);
    setBeat('已同步');
    // Keep the optimistic stage if later events are still queued.
    entries(account, id)
      .then(rows => {
        if (!rows.length || !jobRef.current) return;
        applyJob({ ...jobRef.current, stage: pendingStage(jobRef.current.stage, rows.map(row => row.action)) });
      })
      .catch(() => {});
  }

  /**
   * Durably queues a proof in IndexedDB, advances the screen only after the
   * write commits, then replays the queue in order when online. GPS comes from
   * the prefetched fix: this never waits for a location.
   */
  async function submit(payload: Omit<ProofPayload, 'action' | 'eventId' | 'submittedAt'> & { action: string; submittedAt?: string }) {
    if (!jobRef.current || isPastDelivery(jobRef.current) || submitting.current || jobRef.current.stage === 'completed' || !account) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const fix: { point?: Point; error?: string } = payload.point ? { point: payload.point } : currentFix();
      located.current = {};
      void prefetchPoint();
      const event: ProofPayload = {
        ...payload,
        point: fix.point,
        locationError: fix.point ? undefined : fix.error ?? 'timeout',
        eventId: eventId(),
        submittedAt: payload.submittedAt ?? new Date().toISOString(),
      };
      // A deleted sandbox batch must never be replayed from the offline queue.
      if (isLocalDispatch(id)) {
        const result = await dispatchRequest<{ job: Detail }>(id, event);
        applyJob(result.job);
        if (payload.action === 'refusal') setError(`客戶拒絕簽名：${payload.reason}`);
        setModal(payload.action === 'delivery' ? 'confirm' : undefined);
        window.scrollTo(0, 0);
        return;
      }
      const queued = await enqueue(account, id, event, jobRef.current.dispatchDate);
      const current = jobRef.current;
      if (payload.action === 'refusal') {
        setError(`客戶拒絕簽名：${payload.reason}。配送狀態維持已送達，訂單不會標示為已完成或已簽收。`);
      }
      if (current) {
        const next = { ...current, stage: nextStage[payload.action] ?? current.stage };
        applyJob(next);
        cacheJob(account, next);
      }
      setModal(payload.action === 'delivery' ? 'confirm' : undefined);
      window.scrollTo(0, 0);
      queue.refresh();
      const sync = () => drain(account, (synced, row: QueuedProof) => { if (row.jobId === id) onSynced(synced); }).then(async () => {
        // Once nothing is left for this job, adopt the server's detail, but
        // never let it roll the stage back.
        if ((await entries(account, id)).length) return;
        const fresh = await dispatchRequest<Detail>(id).catch(() => null);
        if (fresh) {
          const merged = mergeDetail(fresh, jobRef.current, []);
          applyJob(merged);
          cacheJob(account, merged);
        }
      });
      if (fix.point) void sync();
      else void prefetchPoint().then(async () => {
        // Background only: attach the fix to the queued event (same order) and
        // then replay, so the submitter never waited for GPS.
        await attachPoint(account, queued.seq, located.current.point, located.current.error).catch(() => {});
        located.current = {};
        await sync();
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '操作失敗，請重試。');
    } finally { submitting.current = false; setBusy(false); }
  }

  function photo(result: PhotoResult) {
    const current = jobRef.current;
    if (!current) return;
    void submit({
      action: current.stage === 'in_transit' ? 'delivery' : current.stage,
      capturedAt: result.capturedAt,
      submittedAt: result.submittedAt,
      source: result.source,
      image: result.image,
      original: result.original,
      actualQuantities: result.actualQuantities,
      reason: result.reason,
    });
  }

  function signature(result: SignatureResult) {
    void submit({ action: 'signature', image: result.image, receipt: result.receipt, reason: result.reason });
  }

  function refuseSignature(reason: string) {
    void submit({ action: 'refusal', reason });
    setModal(undefined);
  }

  const displayed = view ?? job?.stage;
  const capture = { busy, error, close };
  const sync = queue.pending ? `待同步 ${queue.pending} 項${queue.syncing ? '（同步中…）' : queue.online ? '' : '（離線）'}${queue.error && !queue.syncing ? ` · ${queue.error}` : ''}` : '';
  return <div data-delivery-detail className="tw:min-h-dvh tw:bg-delivery-bg tw:text-foreground tw:[--bottom-nav-clearance:env(safe-area-inset-bottom,0px)]">
    <Header past={past} title={job?.trackingNumber || job?.id || id} />
    <main className="tw:grid tw:grid-cols-1 tw:gap-3 tw:px-3 tw:pt-3 tw:[@media(max-height:740px)]:gap-2 tw:pb-[calc(var(--bottom-nav-clearance)+4rem)] tw:sm:px-5 tw:wrap-anywhere">
      {sync && <div role="status" className={cn(typography.label, 'tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:rounded-lg tw:bg-delivery-line tw:px-3 tw:py-2 tw:text-delivery')}>
        <span className="tw:flex-1">{sync}</span>
        {queue.error && !queue.syncing && !queue.authExpired && <Button size="sm" variant="outline" onClick={discardStuck}>放棄並重新載入</Button>}
      </div>}
      {queue.authExpired && <div role="alert" className={cn(typography.label, 'tw:rounded-lg tw:bg-destructive-soft tw:p-3 tw:text-destructive')}>{queue.error || '登入已過期，請重新登入。'}</div>}
      {loadError ? <Card role="alert" className="tw:grid tw:gap-3"><span className={cn(typography.label, 'tw:text-destructive')}>{loadError}</span><Button onClick={() => retry(value => value + 1)}>重新載入</Button></Card> : !job || !displayed ? <span role="status" className={typography.label}>載入配送單…</span> : <>
        <Progress stage={job.stage} view={displayed} select={setView} />
        <Shipment
          job={job}
          view={displayed}
          past={past}
          checks={checkedItems}
          onScanItem={displayed === 'pickup' && !past ? (index) => setScanIndex(index) : undefined}
          onPhotoItem={displayed === 'pickup' && !past ? (index) => {
            photoIndexRef.current = index;
            itemPhotoRef.current?.click();
          } : undefined}
        />
        <input
          ref={itemPhotoRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="tw:hidden"
          onChange={(e) => handleItemPhotoFile(e.target.files)}
        />
        <ItemBarcodeScannerDialog
          open={scanIndex !== null}
          onOpenChange={(next) => { if (!next) setScanIndex(null); }}
          item={scanItem}
          onMatched={(code) => {
            if (scanIndex !== null) {
              markItemChecked(scanIndex, { method: 'scan', at: new Date().toISOString(), code });
            }
          }}
        />
        {displayed !== 'completed' && <StageProofs job={job} view={displayed} />}
        {displayed === 'completed' && <Card className={panel}><ProofList job={job} compact /></Card>}
        <Order job={job} />
        {past ? <PastDeliveryToast /> : <>
        {job.stage === 'signature' && <Button size="lg" className={primary} onClick={() => setModal('signature')}>打開電子簽名視窗</Button>}
        <ActionCard stage={job.stage} busy={busy} error={modal ? '' : error} beat={sync || beat} allChecked={allItemsChecked}
          onAction={() => {
            if (job.stage === 'pickup') setModal('pickupConfirm');
            else if (job.stage === 'awaiting_transit') void submit({ action: 'awaiting_transit' });
            else setModal('photo');
          }} />
        {modal === 'pickupConfirm' && <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
          <Dialog.Portal>
            <Dialog.Overlay className="tw:fixed tw:inset-0 tw:z-[99999] tw:bg-scrim/50" />
            <Dialog.Content aria-describedby={undefined} className="tw:fixed tw:inset-4 tw:z-[99999] tw:m-auto tw:grid tw:h-fit tw:max-w-sm tw:gap-5 tw:rounded-xl tw:bg-card tw:p-5 tw:shadow-xl">
              <Dialog.Title className="tw:m-0 tw:text-center tw:text-lg">確定所有貨品已確認取貨？</Dialog.Title>
              <div className="tw:grid tw:grid-cols-2 tw:gap-3">
                <Button variant="outline" size="lg" disabled={busy} onClick={close}>取消</Button>
                <Button className={primary} size="lg" disabled={busy} onClick={() => {
                  const firstPhoto = Object.values(checkedItems).find(item => item.image);
                  void submit({
                    action: 'pickup',
                    capturedAt: firstPhoto?.at ?? new Date().toISOString(),
                    source: firstPhoto ? 'camera' : undefined,
                    image: firstPhoto?.image,
                  });
                }}>
                  {busy ? '處理中…' : '確定'}
                </Button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>}
        {modal === 'confirm' && <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
          <Dialog.Portal>
            <Dialog.Overlay className="tw:fixed tw:inset-0 tw:z-[99999] tw:bg-scrim/50" />
            <Dialog.Content aria-describedby={undefined} className="tw:fixed tw:inset-4 tw:z-[99999] tw:m-auto tw:grid tw:h-fit tw:max-w-sm tw:gap-5 tw:rounded-xl tw:bg-card tw:p-5 tw:shadow-xl">
              <Dialog.Title className="tw:m-0 tw:text-center tw:text-lg">是否進行簽署？</Dialog.Title>
              <div className="tw:grid tw:grid-cols-2 tw:gap-3">
                <Button variant="outline" size="lg" onClick={close}>暫不簽署（維持已送達）</Button>
                <Button className={primary} size="lg" onClick={() => setModal('signature')}>進行簽署</Button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>}
        {modal === 'photo' && <Photo {...capture} id={job.trackingNumber || job.id} stage={job.stage} pickup={job.stage === 'pickup'} items={job.items} submit={photo} />}
        {modal === 'signature' && <Signature {...capture} submit={signature} refuse={refuseSignature} />}
        </>}
      </>}
    </main>
  </div>;
}
