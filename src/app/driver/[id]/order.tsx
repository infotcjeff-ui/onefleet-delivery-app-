import Link from 'next/link';
import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { motion } from 'framer-motion';
import { ArrowLeft, ChevronRight, FileText, Phone, X } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Detail, Proof } from '@/lib/driver-flow';
import { formatTime, formatPoint } from '../flow';
import { Items, Telephone } from './delivery-cards';
import { typography } from './typography';

const list = '/driver/deliveries';
const icon = 'tw:size-10 tw:min-h-0 tw:rounded-full tw:p-0 tw:[@media(max-width:360px)]:size-8';
const overlay = 'tw:fixed tw:inset-0 tw:z-[99999] tw:bg-scrim/50';
const section = cn(typography.sectionTitle, "tw:m-0 tw:flex tw:items-center tw:gap-2 tw:after:h-px tw:after:flex-1 tw:after:bg-border tw:after:content-['']");

export function Header({ title }: { title: string }) {
  return <header className="tw:sticky tw:top-0 tw:z-[1100] tw:bg-card/80 tw:pt-[env(safe-area-inset-top)] tw:shadow-sm tw:backdrop-blur">
    <div className="tw:relative tw:flex tw:items-center tw:px-3 tw:py-1.5">
      <Button asChild variant="ghost" className="tw:-ml-1 tw:my-0.5 tw:min-h-9 tw:gap-1 tw:rounded-full tw:bg-delivery-line tw:px-2 tw:text-xs tw:leading-5 tw:hover:bg-delivery-active tw:hover:text-delivery-hover tw:active:scale-[.92]">
        <Link href={list}><ArrowLeft size={18} aria-hidden />返回</Link>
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
  return <section className="tw:grid tw:grid-cols-1">
    {!src && <h3 className={section}>{name}<small className={typography.label}>{timestamp}</small></h3>}
    {src ? <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="tw:focus-ring tw:flex tw:min-h-10 tw:cursor-zoom-in tw:items-center tw:gap-2 tw:rounded-md tw:border-0 tw:bg-card tw:px-1 tw:text-sm tw:text-foreground tw:hover:bg-muted">
        {!compact && <img src={src} alt="" className="tw:h-16 tw:w-20 tw:shrink-0 tw:rounded-md tw:bg-delivery-bg tw:object-contain" />}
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
    {!compact && proof?.point && <a className={cn(typography.label, 'tw:text-delivery')} target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${proof.point.lat},${proof.point.lng}`}>查看定位 · {formatPoint(proof.point)}</a>}
  </section>;
}

export function ProofList({ job, compact = false }: { job: Detail; compact?: boolean }) {
  return <>
    <Evidence name="取貨照片" proof={job.events.pickup} image={job.pickupPhoto} time={job.pickedUpAt} compact={compact} />
    <Evidence name="送達照片" proof={job.events.in_transit} image={job.completionPhoto} time={job.deliveredAt} compact={compact} />
    <Evidence name="電子簽名" proof={job.events.signature} image={job.signature} time={job.signedAt} compact={compact} />
  </>;
}

export function Order({ job }: { job: Detail }) {
  return <Dialog.Root>
    <Dialog.Trigger asChild><motion.button type="button" initial={{scale:0, opacity:0}} animate={{scale:1, opacity:1}} transition={{type:'spring', stiffness:380, damping:26}} whileTap={{scale:0.9}}
      className={cn(buttonVariants(), 'tw:fixed tw:right-3 tw:bottom-[calc(var(--bottom-nav-clearance,0px)+0.5rem)] tw:z-30 tw:rounded-full tw:bg-delivery tw:py-2 tw:px-4 tw:shadow-delivery tw:enabled:hover:bg-delivery-hover')}><FileText size={20} />訂單詳細</motion.button></Dialog.Trigger>
    <Dialog.Portal><Dialog.Overlay className={overlay} />
      <Dialog.Content asChild aria-describedby={undefined}>
        <motion.div initial={{y:20,scale:.95,opacity:0}} animate={{y:0,scale:1,opacity:1}} className="tw:fixed tw:inset-4 tw:z-[99999] tw:m-auto tw:flex tw:h-fit tw:max-h-[85vh] tw:max-w-lg tw:flex-col tw:overflow-hidden tw:rounded-xl tw:bg-card tw:shadow-xl">
          <div className="tw:flex tw:items-center tw:justify-between tw:border-0 tw:border-b tw:border-solid tw:border-border tw:px-4 tw:py-3"><Dialog.Title className="tw:m-0 tw:text-lg">訂單詳細</Dialog.Title><Close /></div>
          <div className={cn(typography.value, 'tw:grid tw:grid-cols-1 tw:gap-4 delivery-scroll tw:overflow-y-auto tw:overscroll-contain tw:p-4 tw:wrap-anywhere')}>
            <div className="tw:flex tw:justify-between tw:gap-3"><span className={cn(typography.label, 'tw:shrink-0')}>追蹤編號</span><code className={typography.value}>{job.trackingNumber || job.id}</code></div>
            <div className={typography.label}>預計配送時間 · {job.dispatchDate} {job.time}{job.plate && <span className={typography.value}> · {job.plate}</span>}</div>
            <h3 className={section}>寄件人</h3><div><span className={typography.label}>{job.sender}</span><div>{job.pickupAddress}</div><Telephone number={job.pickupPhone} /></div>
            <h3 className={section}>收件人</h3>
            <div>{job.recipient}<div>{job.address}</div>
              {job.phone?.trim() && <Button asChild variant="ghost" className="tw:mt-2 tw:rounded-full tw:bg-delivery-line tw:text-delivery">
                <a href={`tel:${job.phone.trim()}`}><Phone size={16} aria-hidden />客戶電話 {job.phone}</a>
              </Button>}
            </div>
            <h3 className={section}>配送貨品</h3>{job.items.length ? <Items job={job} /> : <span className={typography.label}>尚無貨品</span>}
            <ProofList job={job} />
          </div>
        </motion.div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
