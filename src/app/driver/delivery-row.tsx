import Link from 'next/link';
import { ChevronRight, Clock3, MapPin, Package } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import type { Job } from '@/lib/driver-flow';

export function DeliveryRow({ job, preview = false }: { job: Job; preview?: boolean }) {
  const cancelled = job.status === '已取消';
  const tone = cancelled ? 'neutral' : job.stage === 'completed' ? 'success' : job.stage === 'signature' ? 'warning' : 'info';
  const label = cancelled
    ? job.status
    : job.stage === 'completed'
      ? '已完成'
      : job.stage === 'signature'
        ? '待簽收'
        : job.stage === 'in_transit'
          ? '配送中'
          : job.stage === 'awaiting_transit'
            ? '待配送'
            : job.stage === 'pickup' && job.driver
              ? '待取貨'
              : job.status;
  const accentBorder = cancelled
    ? 'tw:border-l-border tw:opacity-75'
    : job.stage === 'completed'
      ? 'tw:border-l-emerald-500'
      : job.stage === 'signature'
        ? 'tw:border-l-amber-500'
        : 'tw:border-l-primary';

  const card = (
    <Card className={`tw:grid tw:min-w-0 tw:gap-3 tw:border-l-4 ${accentBorder} tw:p-4 tw:wrap-anywhere tw:motion-safe:transition-[border-color,transform,background-color] tw:motion-safe:duration-150 tw:group-hover:border-ring tw:group-active:scale-[0.99] tw:group-active:bg-muted/30`}>
      <div className="tw:flex tw:min-w-0 tw:items-center tw:gap-2 tw:border-0 tw:border-b tw:border-solid tw:border-border tw:pb-2.5">
        <Clock3 aria-hidden size={16} className="tw:shrink-0 tw:text-primary" />
        <strong className="tw:shrink-0 tw:text-base tw:tabular-nums">{job.time}</strong>
        <span title={job.id} className="tw:min-w-0 tw:truncate tw:rounded-full tw:bg-muted tw:px-2 tw:py-0.5 tw:font-mono tw:text-xs tw:text-muted-foreground">
          <span className="tw:sr-only">配送單號：</span>{job.id}
        </span>
        {!preview && <Badge className="tw:ml-auto tw:shrink-0" tone={tone}>{label}</Badge>}
      </div>
      {job.stopSequence && !cancelled && <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
        <span className="tw:inline-flex tw:items-center tw:rounded-md tw:bg-primary/10 tw:px-2 tw:py-0.5 tw:text-xs tw:font-semibold tw:text-primary">第 {job.stopSequence} 站</span>
        {job.estimatedArrival && <span className="tw:text-xs tw:font-medium tw:tabular-nums tw:text-muted-foreground">預計 {job.estimatedArrival} 抵達</span>}
      </div>}
      {preview ? <CalendarDetails job={job} /> : <div className="tw:flex tw:items-center tw:gap-2">
        <div className="tw:grid tw:min-w-0 tw:flex-1 tw:gap-3">
          <div className="tw:flex tw:gap-2.5">
            <div className="tw:relative tw:shrink-0">
              <span aria-hidden className="tw:absolute tw:inset-x-0 tw:top-7 tw:-bottom-3 tw:mx-auto tw:w-0 tw:border-0 tw:border-l tw:border-dashed tw:border-border" />
              <span className="tw:grid tw:size-7 tw:place-items-center tw:rounded-full tw:bg-muted tw:text-muted-foreground"><Package size={15} aria-hidden /></span>
            </div>
            <div className="tw:min-w-0 tw:flex-1">
              <div className="tw:flex tw:items-baseline tw:gap-1.5">
                <span className="tw:shrink-0 tw:text-xs tw:font-medium tw:text-muted-foreground">取</span>
                <strong className="tw:min-w-0 tw:text-[15px] tw:leading-snug">{job.sender}</strong>
              </div>
              {job.pickupAddress && <div className="tw:mt-0.5 tw:text-xs tw:leading-relaxed tw:text-muted-foreground tw:sm:text-sm">{job.pickupAddress}</div>}
            </div>
          </div>
          <div className="tw:flex tw:gap-2.5">
            <span className="tw:grid tw:size-7 tw:shrink-0 tw:place-items-center tw:rounded-full tw:bg-accent tw:text-accent-foreground"><MapPin size={15} aria-hidden /></span>
            <div className="tw:min-w-0 tw:flex-1">
              <div className="tw:flex tw:items-baseline tw:gap-1.5">
                <span className="tw:shrink-0 tw:text-xs tw:font-medium tw:text-accent-foreground">送</span>
                <strong className="tw:min-w-0 tw:text-[15px] tw:leading-snug">{job.recipient}</strong>
              </div>
              <div className="tw:mt-0.5 tw:text-xs tw:leading-relaxed tw:text-muted-foreground tw:sm:text-sm">{job.address}</div>
            </div>
          </div>
        </div>
        <span className="tw:grid tw:size-8 tw:shrink-0 tw:place-items-center tw:rounded-full tw:bg-muted/70 tw:text-muted-foreground tw:motion-safe:transition-colors tw:group-hover:bg-accent tw:group-hover:text-accent-foreground">
          <ChevronRight aria-hidden size={20} />
        </span>
      </div>}
    </Card>
  );
  if (preview) return card;
  return <Link href={`/driver/${encodeURIComponent(job.id)}`} className="tw:group tw:focus-ring tw:block tw:min-w-0 tw:rounded-lg tw:no-underline">
    {card}
  </Link>;
}

function CalendarDetails({ job }: { job: Job }) {
  return <div className="tw:grid tw:min-w-0 tw:gap-2 tw:text-xs tw:leading-5 tw:text-muted-foreground">
    <div className="tw:grid tw:grid-cols-2 tw:gap-3">
      <div>
        <div className="tw:flex tw:items-start tw:gap-1">
          <span className="tw:shrink-0">取貨</span>
          <strong className="tw:text-sm tw:font-semibold tw:text-foreground">{job.sender}</strong>
        </div>
        {job.pickupAddress}
      </div>
      <div>
        <div className="tw:flex tw:items-start tw:gap-1">
          <span className="tw:shrink-0 tw:text-accent-foreground">送貨</span>
          <strong className="tw:text-sm tw:font-semibold tw:text-foreground">{job.recipient}</strong>
        </div>
        {job.address}
      </div>
    </div>
    <div className="tw:flex tw:items-start tw:gap-2 tw:rounded-md tw:bg-muted tw:px-2 tw:py-1.5">
      <Package aria-hidden size={14} className="tw:mt-0.5 tw:shrink-0" />
      <span className="tw:sr-only">貨品：</span>
      <span>{job.items.map(item => `${item.name} × ${item.quantity}${item.unit ?? ''}`).join('、') || '尚無貨品資料'}</span>
    </div>
  </div>;
}
