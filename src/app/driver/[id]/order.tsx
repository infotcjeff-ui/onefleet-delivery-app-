import Link from 'next/link';
import { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowLeft, Camera, ChevronRight, Trash2, Upload, X } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { dispatchRequest, labels, stages, type Detail, type Proof } from '@/lib/driver-flow';
import { formatTime, formatPoint } from '../flow';
import { typography } from './typography';

const list = '/driver/deliveries';
const icon = 'tw:size-10 tw:min-h-0 tw:rounded-full tw:p-0 tw:[@media(max-width:360px)]:size-8';
const overlay = 'tw:fixed tw:inset-0 tw:z-[99999] tw:bg-scrim/50';
const section = cn(typography.sectionTitle, "tw:m-0 tw:flex tw:items-center tw:gap-2 tw:after:h-px tw:after:flex-1 tw:after:bg-border tw:after:content-['']");

export function Header({ title, past }: { title: string; past: boolean }) {
  return <header className="tw:sticky tw:top-0 tw:z-[1100] tw:bg-card/80 tw:pt-[env(safe-area-inset-top)] tw:shadow-sm tw:backdrop-blur">
    <div className="tw:relative tw:flex tw:items-center tw:px-3 tw:py-1.5">
      <Button asChild variant="ghost" className="tw:-ml-1 tw:my-0.5 tw:min-h-9 tw:gap-1 tw:rounded-full tw:bg-delivery-line tw:px-2 tw:text-xs tw:leading-5 tw:hover:bg-delivery-active tw:hover:text-delivery-hover tw:active:scale-[.92]">
        <Link href={past ? `${list}#past` : list}><ArrowLeft size={18} aria-hidden />返回</Link>
      </Button>
      <h1 title={title} className="tw:pointer-events-none tw:absolute tw:top-1/2 tw:left-1/2 tw:m-0 tw:max-w-[calc(100%-10rem)] tw:-translate-1/2 tw:truncate tw:px-2 tw:font-mono tw:text-sm tw:font-semibold">{title}</h1>
    </div>
  </header>;
}

function Close() {
  return <Dialog.Close asChild><Button variant="ghost" className={icon} aria-label="關閉"><X size={20} /></Button></Dialog.Close>;
}

export function Evidence({ name, proof, image, time, compact }: { name: string; proof?: Proof; image?: string; time?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const src = proof?.image || image;
  const signature = name === '電子簽名';
  const timestamp = formatTime(proof?.at || time);
  return <section className="tw:grid tw:grid-cols-1 tw:gap-2">
    {!src && <h3 className={section}>{name}<small className={typography.label}>{timestamp}</small></h3>}
    {src ? <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className={cn('tw:focus-ring tw:flex tw:min-h-10 tw:cursor-zoom-in tw:items-center tw:rounded-md tw:border-0 tw:bg-card tw:text-sm tw:text-foreground tw:hover:bg-muted', compact ? 'tw:gap-2 tw:px-1' : 'tw:gap-3 tw:p-2')}>
        {!compact && <img src={src} alt="" className={cn('tw:h-16 tw:w-20 tw:shrink-0 tw:rounded-md tw:bg-delivery-bg', signature ? 'tw:object-contain' : 'tw:object-cover')} />}
        <span className={cn('tw:flex tw:flex-1 tw:gap-1 tw:text-left', compact ? 'tw:items-center tw:justify-between' : 'tw:flex-col')}>
          <span className={typography.sectionTitle}>{name}</span>
          <time className={typography.label}>{timestamp}</time>
        </span>
        <ChevronRight size={16} aria-hidden />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="tw:fixed tw:inset-0 tw:z-[100000] tw:bg-scrim/90" />
        <Dialog.Content aria-describedby={undefined} className="tw:fixed tw:inset-4 tw:z-[100000] tw:grid tw:place-items-center" onClick={event => { if (event.target === event.currentTarget) setOpen(false); }}>
          <Dialog.Title className="tw:sr-only">{name}</Dialog.Title>
          <Dialog.Close asChild><Button aria-label="關閉圖片" variant="ghost" className="tw:absolute tw:top-0 tw:right-0 tw:bg-scrim/50 tw:text-card tw:hover:bg-scrim"><X /></Button></Dialog.Close>
          <img className={cn('tw:max-h-[calc(100dvh-2rem)] tw:max-w-full tw:object-contain', signature && 'tw:bg-card')} src={src} alt={name} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root> : <div className={cn(typography.label, 'tw:rounded-lg tw:border tw:border-dashed tw:border-border tw:p-4 tw:text-center')}>{signature ? '尚未取得客戶簽名' : `尚未上載${name}`}</div>}
    {!compact && proof?.point && <a className={cn(typography.label, 'tw:justify-self-start tw:px-2 tw:pb-1 tw:text-delivery')} target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${proof.point.lat},${proof.point.lng}`}>查看定位 · {formatPoint(proof.point)}</a>}
  </section>;
}

export function ProofList({ job, compact = false }: { job: Detail; compact?: boolean }) {
  return <>
    <Evidence name="取貨照片" proof={job.events.pickup} image={job.pickupPhoto} time={job.pickedUpAt} compact={compact} />
    <Evidence name="送達照片" proof={job.events.in_transit} image={job.completionPhoto} time={job.deliveredAt} compact={compact} />
    <Evidence name="電子簽名" proof={job.events.signature} image={job.signature} time={job.signedAt} compact={compact} />
  </>;
}

const issueTypes = ['貨品損毀', '數量不符', '收件人不在', '地址錯誤', '交通延誤', '其他'] as const;

export function Order({ job }: { job: Detail }) {
  const [open, setOpen] = useState(false);
  const [issueType, setIssueType] = useState<string>(issueTypes[0]);
  const [note, setNote] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [pendingImage, setPendingImage] = useState<string>('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const stageLabel = labels[stages.indexOf(job.stage)] ?? job.stage;
  const stationAddress = job.stage === 'pickup' ? (job.pickupAddress || job.address || '') : (job.address || '');
  const currentStation = [
    job.stopSequence ? `第 ${job.stopSequence} 站` : '',
    stageLabel,
    stationAddress,
  ].filter(Boolean).join(' · ');

  function resetForm() {
    setIssueType(issueTypes[0]);
    setNote('');
    setImages([]);
    setPendingImage('');
    setError('');
    setSubmitting(false);
    setSubmitted(false);
    if (fileRef.current) fileRef.current.value = '';
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) resetForm();
  }

  function handleFiles(files: FileList | null) {
    const file = files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPendingImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
    if (fileRef.current) fileRef.current.value = '';
  }

  function handleConfirmUpload() {
    if (!pendingImage) return;
    setImages(prev => [...prev, pendingImage]);
    setPendingImage('');
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    if (!note.trim()) {
      setError('請填寫問題說明');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const eventId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `issue-${Date.now()}`;
      await dispatchRequest(job.id, {
        action: 'issue',
        eventId,
        issueType,
        note: note.trim(),
        station: currentStation,
        images,
      });
      setSubmitted(true);
      setTimeout(() => {
        handleOpenChange(false);
      }, 900);
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失敗，請檢查網絡後重試。');
    } finally {
      setSubmitting(false);
    }
  }

  return <Dialog.Root open={open} onOpenChange={handleOpenChange}>
    <Dialog.Trigger asChild><motion.button type="button" initial={{scale:0, opacity:0}} animate={{scale:1, opacity:1}} transition={{type:'spring', stiffness:380, damping:26}} whileTap={{scale:0.9}}
      className={cn(buttonVariants(), 'tw:fixed tw:right-3 tw:bottom-[calc(var(--bottom-nav-clearance,0px)+0.5rem)] tw:z-30 tw:rounded-full tw:bg-delivery tw:py-2 tw:px-4 tw:shadow-delivery tw:enabled:hover:bg-delivery-hover')}><AlertCircle size={20} />回報問題</motion.button></Dialog.Trigger>
    <Dialog.Portal><Dialog.Overlay className={overlay} />
      <Dialog.Content asChild aria-describedby={undefined}>
        <motion.div initial={{y:20,scale:.95,opacity:0}} animate={{y:0,scale:1,opacity:1}} className="tw:fixed tw:inset-4 tw:z-[99999] tw:m-auto tw:flex tw:h-fit tw:max-h-[85vh] tw:max-w-lg tw:flex-col tw:overflow-hidden tw:rounded-xl tw:bg-card tw:shadow-xl">
          <div className="tw:flex tw:items-center tw:justify-between tw:border-0 tw:border-b tw:border-solid tw:border-border tw:px-4 tw:py-3">
            <Dialog.Title className="tw:m-0 tw:text-lg tw:font-semibold">回報問題</Dialog.Title>
            <Close />
          </div>
          {submitted ? (
            <div className="tw:grid tw:place-items-center tw:gap-2 tw:p-8 tw:text-center">
              <AlertCircle size={32} className="tw:text-delivery" />
              <div className={typography.sectionTitle}>已提交問題回報</div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className={cn(typography.value, 'tw:grid tw:grid-cols-1 tw:gap-4 delivery-scroll tw:overflow-y-auto tw:overscroll-contain tw:p-4 tw:wrap-anywhere')}>
              <div className="tw:grid tw:gap-1.5">
                <label className={typography.label} htmlFor="issue-station">當前站點</label>
                <input
                  id="issue-station"
                  type="text"
                  readOnly
                  value={currentStation}
                  className="tw:w-full tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-muted tw:px-3 tw:py-2 tw:text-base tw:sm:text-sm tw:text-foreground"
                />
              </div>

              <div className="tw:grid tw:gap-1.5">
                <label className={typography.label} htmlFor="issue-type">問題類型</label>
                <select
                  id="issue-type"
                  value={issueType}
                  onChange={e => setIssueType(e.target.value)}
                  className="tw:w-full tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-card tw:px-3 tw:py-2 tw:text-base tw:sm:text-sm tw:text-foreground"
                >
                  {issueTypes.map(type => <option key={type} value={type}>{type}</option>)}
                </select>
              </div>

              <div className="tw:grid tw:gap-1.5">
                <label className={typography.label} htmlFor="issue-note">問題說明</label>
                <textarea
                  id="issue-note"
                  rows={4}
                  value={note}
                  onChange={e => { setNote(e.target.value); if (error) setError(''); }}
                  placeholder="請輸入遇到的問題詳情…"
                  className="tw:w-full tw:resize-y tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-card tw:px-3 tw:py-2 tw:text-base tw:sm:text-sm tw:text-foreground focus:tw:outline-none focus:tw:ring-2 focus:tw:ring-delivery"
                />
              </div>

              <div className="tw:grid tw:gap-2">
                <span className={typography.label}>上載圖片（請先用相機拍照）</span>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={e => handleFiles(e.target.files)}
                  className="tw:hidden"
                />
                {pendingImage ? (
                  <div className="tw:grid tw:gap-2 tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-muted/30 tw:p-2">
                    <img src={pendingImage} alt="拍攝預覽" className="tw:max-h-48 tw:w-full tw:rounded-md tw:object-contain" />
                    <div className="tw:grid tw:grid-cols-2 tw:gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => { setPendingImage(''); fileRef.current?.click(); }}
                      >
                        重新拍攝
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleConfirmUpload}
                        className="tw:gap-1.5 tw:bg-delivery tw:text-card tw:enabled:hover:bg-delivery-hover"
                      >
                        <Upload size={14} aria-hidden />
                        確認上載
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => fileRef.current?.click()}
                    className="tw:w-full tw:gap-2 tw:border-dashed"
                  >
                    <Camera size={18} aria-hidden />
                    拍照
                  </Button>
                )}
                {images.length > 0 && (
                  <div className="tw:grid tw:grid-cols-3 tw:gap-2">
                    {images.map((src, index) => (
                      <div key={index} className="tw:relative tw:overflow-hidden tw:rounded-lg tw:border tw:border-border">
                        <img src={src} alt={`問題圖片 ${index + 1}`} className="tw:h-20 tw:w-full tw:object-cover" />
                        <button
                          type="button"
                          aria-label={`移除圖片 ${index + 1}`}
                          onClick={() => setImages(prev => prev.filter((_, i) => i !== index))}
                          className="tw:absolute tw:top-1 tw:right-1 tw:grid tw:size-6 tw:place-items-center tw:rounded-full tw:border-0 tw:bg-scrim/70 tw:text-card"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {error && <div role="alert" className={cn(typography.label, 'tw:text-destructive')}>{error}</div>}

              <div className="tw:grid tw:grid-cols-2 tw:gap-3 tw:pt-1">
                <Button type="button" variant="outline" disabled={submitting} onClick={() => handleOpenChange(false)}>取消</Button>
                <Button type="submit" disabled={submitting} className="tw:bg-delivery tw:text-card tw:enabled:hover:bg-delivery-hover">{submitting ? '提交中…' : '確定'}</Button>
              </div>
            </form>
          )}
        </motion.div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
