'use client';

import dynamic from 'next/dynamic';
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Route } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

const MODAL_ID = 'MODAL-SMART-ROUTE';
const Planner = dynamic(() => import('./route-planner'), { loading: () => <div role="status" className="tw:py-8 tw:text-center tw:text-muted-foreground">載入中…</div> });

export function PlannerButton({
  date,
  defaultDate,
  defaultDriver,
  onSaved,
  disabled,
  portal,
  triggerLabel = '智慧排單',
  triggerClassName,
  triggerIcon,
}: {
  portal: 'admin' | 'driver';
  date: string;
  defaultDate?: string;
  defaultDriver?: string;
  onSaved: (date: string) => void;
  disabled?: boolean;
  triggerLabel?: string;
  triggerClassName?: string;
  triggerIcon?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');
  const [copied, setCopied] = useState(false);

  function copyId() {
    void navigator.clipboard?.writeText(MODAL_ID).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  }

  return <Dialog open={open} onOpenChange={next => {
    if (saving) return;
    setOpen(next);
    if (next) setSaved('');
  }}>
    <DialogTrigger asChild><Button disabled={disabled} variant="outline" size={portal === 'driver' ? 'default' : 'sm'} className={triggerClassName ?? "tw:shrink-0 tw:whitespace-nowrap"}>{triggerIcon ?? <Route size={18} aria-hidden />}{triggerLabel}</Button></DialogTrigger>
    {saved && <small role="status" className={portal === 'admin' ? 'tw:sr-only' : 'tw:text-sm tw:col-span-full'}>{saved} 配送順序已儲存</small>}
    {open && portal === 'admin' && typeof document !== 'undefined' && createPortal(
      <button
        type="button"
        data-modal-id-badge="true"
        onMouseDown={e => e.stopPropagation()}
        onPointerDown={e => e.stopPropagation()}
        onClick={copyId}
        title="點擊複製 Modal ID"
        style={{ position: 'fixed', top: 16, left: 16, zIndex: 200, pointerEvents: 'auto', cursor: 'pointer' }}
        className="tw:inline-flex tw:items-center tw:gap-1.5 tw:rounded-md tw:border tw:border-border tw:bg-background tw:px-3 tw:py-1.5 tw:font-mono tw:text-xs tw:font-semibold tw:text-foreground tw:shadow-md tw:transition-colors hover:tw:bg-muted"
      >
        <span>{copied ? '已複製 ID' : MODAL_ID}</span>
        {copied ? <Check size={13} className="tw:text-emerald-600" aria-hidden /> : <Copy size={13} aria-hidden />}
      </button>,
      document.body,
    )}
    <DialogContent
      showCloseButton={!saving}
      onInteractOutside={e => {
        if ((e.target as HTMLElement | null)?.closest?.('[data-modal-id-badge]')) e.preventDefault();
      }}
      onPointerDownOutside={e => {
        if ((e.target as HTMLElement | null)?.closest?.('[data-modal-id-badge]')) e.preventDefault();
      }}
      className="tw:w-[min(94vw,800px)] tw:max-w-[800px] tw:grid-cols-1 tw:gap-3.5 tw:p-5 tw:text-sm"
    >
      <DialogHeader className="tw:flex tw:flex-row tw:items-start tw:justify-between tw:gap-3 tw:pr-8 tw:border-b tw:border-border tw:pb-4">
        <div className="tw:grid tw:gap-1 tw:text-left">
          <DialogTitle className="tw:flex tw:items-center tw:gap-2 tw:text-lg tw:font-semibold">
            <span className="tw:inline-flex tw:size-8 tw:items-center tw:justify-center tw:rounded-lg tw:bg-primary/10 tw:text-primary">
              <Route size={18} aria-hidden />
            </span>
            智慧排單
          </DialogTitle>
          <DialogDescription>按司機排列當日送貨順序。確認後，司機及管理員會看到相同站序。</DialogDescription>
        </div>
      </DialogHeader>
      {open && <Planner portal={portal} initialDate={date} defaultDate={defaultDate} defaultDriver={defaultDriver} setSaving={setSaving} onSaved={day => {
        setOpen(false);
        setSaved(day);
        onSaved(day);
      }} />}
    </DialogContent>
  </Dialog>;
}
