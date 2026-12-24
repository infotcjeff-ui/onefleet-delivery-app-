import * as Dialog from '@radix-ui/react-dialog';
import { Camera, Maximize, X } from 'lucide-react';
import { useRef, useState, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { DeliveryItem } from '@/lib/console/deliveries';
import { preparePhoto, hkStamp, watermarkPhoto } from '../flow';
import type { ProofReceipt, ProofSource } from '../queue';
import { primary } from './delivery-cards';
import { typography } from './typography';

const photoLabel = cn(typography.label, 'tw:text-card');

export type PhotoResult = {
  image: string;
  original: string;
  source: ProofSource;
  capturedAt: string;
  /** Same instant burned into the watermark; used as the event's submittedAt. */
  submittedAt: string;
  originalCompressed: boolean;
  actualQuantities?: number[];
  reason?: string;
};

export type SignatureResult = {
  image?: string;
  receipt?: ProofReceipt;
  reason?: string;
};

type PhotoProps = {
  id: string;
  stage: string;
  pickup: boolean;
  items: DeliveryItem[];
  busy: boolean;
  error: string;
  close: () => void;
  submit: (result: PhotoResult) => void;
};
const pair = 'tw:grid tw:grid-cols-2 tw:gap-3';
const stageNames: Record<string, string> = {
  pickup: '取貨', awaiting_transit: '待配送', in_transit: '送達', signature: '簽收', completed: '完成',
};

export function Photo({ id, stage, pickup, items, busy, error, close, submit }: PhotoProps) {
  const [photo, setPhoto] = useState('');
  const [original, setOriginal] = useState('');
  const [originalCompressed, setOriginalCompressed] = useState(false);
  const [source, setSource] = useState<ProofSource>('camera');
  const [size, setSize] = useState(0);
  const [capturedAt, setCapturedAt] = useState('');
  const [processing, setProcessing] = useState(false);
  const [warning, setWarning] = useState('');
  const [actual, setActual] = useState<number[]>([]);
  const [reason, setReason] = useState('');
  const camera = useRef<HTMLInputElement>(null);
  const album = useRef<HTMLInputElement>(null);
  const locked = busy || processing;
  const expected = items.map(item => item.quantity);
  const counts = items.map((item, index) => actual[index] ?? item.quantity);
  const discrepancy = items.length > 0 && counts.some((count, index) => count !== expected[index]);
  async function choose(input: HTMLInputElement, kind: ProofSource) {
    const file = input.files?.[0];
    input.value = '';
    if (!file || locked) return;
    setProcessing(true);
    setWarning('');
    setSource(kind);
    try {
      setSize(file.size);
      const at = new Date().toISOString();
      setCapturedAt(at);
      const prepared = await preparePhoto(file);
      setOriginal(prepared.data);
      setOriginalCompressed(prepared.compressed);
      setPhoto(await watermarkPhoto(prepared.data, { id, stage: stageNames[stage] ?? stage, source: kind, time: at }));
    } catch (error) {
      setWarning(error instanceof Error ? error.message : '照片處理失敗');
    } finally { setProcessing(false); }
  }
  const compressed = photo ? Math.ceil(photo.split(',')[1].length * 0.75) : 0;
  const canSubmit = Boolean(photo) && !processing && (!discrepancy || reason.trim().length > 0);
  // Re-burns the watermark with the real submission time so the stamp always
  // matches submittedAt (album photos especially may be chosen long before).
  async function confirm() {
    if (!photo || locked) return;
    setProcessing(true);
    setWarning('');
    try {
      const submittedAt = new Date().toISOString();
      const image = await watermarkPhoto(original, { id, stage: stageNames[stage] ?? stage, source, time: source === 'camera' ? capturedAt : submittedAt });
      submit({ image, original, source, capturedAt, submittedAt, originalCompressed, actualQuantities: discrepancy ? counts : undefined, reason: discrepancy ? reason.trim() : undefined });
    } catch (error) {
      setWarning(error instanceof Error ? error.message : '照片處理失敗');
    } finally { setProcessing(false); }
  }
  return <Dialog.Root open onOpenChange={open => { if (!open && !locked) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="tw:fixed tw:inset-0 tw:z-[9999] tw:bg-scrim" />
      <Dialog.Content aria-describedby={undefined} className="tw:fixed tw:inset-0 tw:z-[9999] tw:flex tw:flex-col tw:gap-4 delivery-scroll tw:overflow-y-auto tw:bg-scrim tw:p-4 tw:text-card">
        <div className="tw:grid tw:grid-cols-[3rem_1fr_3rem] tw:items-center tw:pt-[env(safe-area-inset-top)]">
          <Button aria-label="取消拍攝" variant="ghost" disabled={locked} onClick={close} className="tw:text-card tw:hover:bg-card/20"><X /></Button>
          <Dialog.Title className="tw:m-0 tw:text-center tw:text-lg">{pickup ? '取貨' : '送達'}拍照 / 上傳</Dialog.Title>
        </div>
        <div className={cn(photoLabel, 'tw:text-center')}>照片將加上送貨單號、時間及來源浮水印；定位為選填，不影響提交。</div>
        {!window.isSecureContext && <div className={cn(typography.label, 'tw:rounded-lg tw:bg-warning-soft tw:p-3 tw:text-warning')}>目前不是安全連線，請使用 HTTPS 以啟用定位及相機。</div>}
        <div className="tw:flex tw:flex-1 tw:flex-col tw:items-center tw:justify-center tw:gap-4">
          {processing ? <span className={photoLabel} role="status">正在處理照片…</span> : photo ? <>
            <img className="tw:max-h-[52dvh] tw:w-full tw:max-w-md tw:rounded-xl tw:object-contain" src={photo} alt="照片預覽" />
            <span className={photoLabel}>{source === 'camera' ? '相機拍攝' : '相簿上載'} · {hkStamp(capturedAt)} HKT</span>
            <span className={photoLabel}>浮水印時間以確認上傳時為準。</span>
            {originalCompressed && <span className={photoLabel}>原圖過大，已壓縮備份（浮水印版本另存）。</span>}
            {compressed < size && <span className={photoLabel}>已壓縮：{Math.ceil(size / 1024)} KB → {Math.ceil(compressed / 1024)} KB</span>}
          </> : <>
            <input ref={camera} hidden type="file" accept="image/*" capture="environment" onChange={event => choose(event.currentTarget, 'camera')} />
            <input ref={album} hidden type="file" accept="image/*" onChange={event => choose(event.currentTarget, 'album')} />
            <Button aria-label="拍照" variant="outline" className="tw:size-24 tw:rounded-full tw:text-scrim" onClick={() => camera.current?.click()}><Camera size={40} /></Button>
            <span className={photoLabel}>點擊相機圖示拍照</span>
            <Button variant="ghost" className="tw:rounded-full tw:bg-card/20 tw:text-card tw:hover:bg-card/30" onClick={() => album.current?.click()}>從相簿選擇</Button>
          </>}
        </div>
        {photo && pickup && items.length > 0 && <div className="tw:grid tw:gap-2 tw:rounded-lg tw:bg-card/10 tw:p-3">
          <span className={photoLabel}>實際取貨數量（如與派單不同請填寫）</span>
          {items.map((item, index) => <label key={index} className="tw:grid tw:grid-cols-[1fr_5.5rem] tw:items-center tw:gap-2">
            <span className={typography.value}>{item.name}<span className={typography.label}> · 派單 {item.quantity}{item.unit}</span></span>
            <Input inputMode="numeric" min={0} type="number" aria-label={`${item.name} 實際數量`} value={counts[index]}
              onChange={event => setActual(current => {
                const next = items.map((row, position) => current[position] ?? row.quantity);
                next[index] = Math.min(item.quantity, Math.max(0, Math.floor(Number(event.target.value) || 0)));
                return next;
              })} />
          </label>)}
          {discrepancy && <label className="tw:grid tw:gap-1">
            <span className={photoLabel}>差異原因（必填）</span>
            <Input value={reason} maxLength={500} placeholder="例如：貨品破損，只取到部分" onChange={event => setReason(event.target.value)} />
          </label>}
        </div>}
        {(warning || (photo && error)) && <div role="alert" className={cn(typography.label, 'tw:rounded-lg tw:bg-destructive-soft tw:p-3 tw:text-destructive')}>{warning || error}</div>}
        {photo && <div className={cn(pair, 'tw:pb-[env(safe-area-inset-bottom)]')}>
          <Button variant="outline" size="lg" disabled={locked} onClick={() => { setPhoto(''); setOriginal(''); setCapturedAt(''); }}>重新拍攝</Button>
          <Button size="lg" className="tw:bg-success tw:enabled:hover:bg-success" disabled={locked || !canSubmit}
            onClick={() => void confirm()}>
            {busy ? '上傳中…' : processing ? '處理中…' : '確認上傳'}</Button>
        </div>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

type SignatureProps = { busy: boolean; error: string; close: () => void; submit: (result: SignatureResult) => void; refuse: (reason: string) => void };

const receipts: { value: ProofReceipt; label: string }[] = [
  { value: 'refused', label: '客戶拒絕簽收' },
  { value: 'unattended', label: '無人應答' },
  { value: 'agent', label: '代理簽收' },
];

export function Signature({ busy, error, close, submit, refuse }: SignatureProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<number | null>(null);
  const [drawn, setDrawn] = useState(false);
  const [full, setFull] = useState(false);
  const [receipt, setReceipt] = useState<ProofReceipt>();
  const [reason, setReason] = useState('');
  function draw(event: PointerEvent<HTMLCanvasElement>, start: boolean) {
    if (busy || (start ? pointer.current !== null || event.button !== 0 : pointer.current !== event.pointerId)) return;
    const el = event.currentTarget;
    const context = el.getContext('2d');
    if (!context) return;
    const rect = el.getBoundingClientRect();
    const x = (event.clientX - rect.left) * el.width / rect.width;
    const y = (event.clientY - rect.top) * el.height / rect.height;
    if (start) {
      el.setPointerCapture(event.pointerId);
      pointer.current = event.pointerId;
      context.beginPath();
      context.moveTo(x, y);
    } else {
      if (!event.movementX && !event.movementY && event.pointerType === 'mouse') return;
      context.lineWidth = 3;
      context.lineCap = 'round';
      context.strokeStyle = getComputedStyle(el).color;
      context.lineTo(x, y);
      context.stroke();
      setDrawn(true);
    }
  }
  function clear() {
    const el = canvas.current;
    if (el) el.getContext('2d')?.clearRect(0, 0, el.width, el.height);
    setDrawn(false);
  }
  const notes = reason.trim().length > 0;
  const canSubmit = receipt ? notes : drawn;
  function confirm() {
    if (receipt === 'refused') { refuse(reason.trim()); return; }
    submit({ image: canvas.current?.toDataURL(), receipt, reason: receipt ? reason.trim() : undefined });
  }
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) full ? setFull(false) : close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="tw:fixed tw:inset-0 tw:z-[99999] tw:bg-scrim/50 tw:backdrop-blur-sm" />
      <Dialog.Content aria-describedby={undefined} onInteractOutside={event => event.preventDefault()} className={cn('tw:fixed tw:flex tw:flex-col tw:overflow-hidden tw:bg-card tw:text-foreground tw:shadow-2xl', full ? 'tw:inset-0 tw:z-[100000]' : 'tw:inset-4 tw:z-[99999] tw:m-auto tw:h-fit tw:max-h-[92dvh] tw:max-w-lg tw:rounded-3xl')}>
        <div className="tw:flex tw:items-center tw:justify-between tw:px-6 tw:py-4">
          <Dialog.Title className="tw:m-0 tw:text-lg tw:font-semibold">客戶簽收</Dialog.Title>
          <Button variant="ghost" disabled={busy} aria-label={full ? '退出全屏' : '關閉'} onClick={() => full ? setFull(false) : close()}>{full ? '退出全屏' : <X size={20} />}</Button>
        </div>
        <div className={cn('tw:flex tw:flex-col tw:gap-3 delivery-scroll tw:overflow-y-auto tw:p-4', full ? 'tw:flex-1' : 'tw:max-h-[70vh]')}>
          {!full && <span className={cn(typography.label, 'tw:text-center')}>請收件人簽署；如無法簽收，請選擇例外情況並填寫備註。定位為選填。</span>}
          {error && <span role="alert" className={cn(typography.label, 'tw:text-destructive')}>{error}</span>}
          {!receipt && <div className={cn('tw:flex tw:shrink-0 tw:flex-col tw:rounded-lg tw:border tw:border-solid tw:border-border', full && 'tw:flex-1')}>
            <div className="tw:flex tw:justify-between">
              {!full && <Button variant="ghost" disabled={busy} onClick={() => setFull(true)}><Maximize size={16} />全屏</Button>}
              <Button variant="ghost" disabled={!drawn || busy} onClick={clear}>清除</Button>
            </div>
            <canvas aria-label="收件人簽名板" ref={canvas} width={960} height={540} className={cn('tw:block tw:w-full tw:touch-none', full ? 'tw:h-0 tw:min-h-24 tw:flex-1' : 'tw:h-[220px]')}
              onPointerDown={event => draw(event, true)} onPointerMove={event => draw(event, false)} onLostPointerCapture={() => { pointer.current = null; }} />
            {!full && <Button variant="ghost" className="tw:self-start" disabled={busy} onClick={() => setReceipt('refused')}>無法簽收？選擇例外情況</Button>}
          </div>}
          {receipt && <div className="tw:grid tw:gap-2 tw:rounded-lg tw:border tw:border-solid tw:border-border tw:p-3">
            <span className={typography.sectionTitle}>{receipts.find(row => row.value === receipt)?.label}</span>
            <div className="tw:flex tw:flex-wrap tw:gap-2">
              {receipts.map(row => <Button key={row.value} size="sm" variant={receipt === row.value ? 'default' : 'outline'} disabled={busy}
                onClick={() => setReceipt(row.value)}>{row.label}</Button>)}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setReceipt(undefined)}>改為簽名</Button>
            </div>
            <label className="tw:grid tw:gap-1">
              <span className={typography.label}>備註（必填）</span>
              <Input value={reason} maxLength={500} placeholder="例如：客戶不在家，已放管理處" onChange={event => setReason(event.target.value)} />
            </label>
          </div>}
          <div className={pair}>
            <Button variant="outline" disabled={busy} onClick={close}>返回</Button>
            <Button className={primary} disabled={busy || !canSubmit}
              onClick={confirm}>
              {busy ? '提交中…' : receipt ? '確認提交' : '確認簽署'}</Button>
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
