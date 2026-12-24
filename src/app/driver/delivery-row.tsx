import Link from 'next/link';
import { ChevronRight, Clock3, MapPin, Package } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import type { Job } from '@/lib/driver-flow';

export function DeliveryRow({ job }: { job: Job }) {
  const cancelled = job.status === '已取消';
  const tone = cancelled ? 'neutral' : job.stage === 'completed' ? 'success' : job.stage === 'signature' ? 'warning' : 'info';
  const label = cancelled ? job.status : job.stage === 'signature' ? '待簽收' : job.stage === 'pickup' && job.driver ? '待取貨' : job.status;

  return <Link href={`/driver/${encodeURIComponent(job.id)}`} className="tw:focus-ring tw:block tw:min-w-0 tw:rounded-lg tw:no-underline">
    <Card className="tw:grid tw:gap-3 tw:wrap-anywhere tw:motion-safe:transition-colors tw:motion-safe:duration-200 tw:motion-safe:ease-in-out tw:hover:border-ring">
      <div className="tw:flex tw:min-w-0 tw:items-center tw:gap-2 tw:border-0 tw:border-b tw:border-solid tw:border-border tw:pb-3">
        <Clock3 aria-hidden size={16} className="tw:shrink-0 tw:text-primary" />
        <strong className="tw:shrink-0 tw:text-base tw:tabular-nums">{job.time}</strong>
        <span title={job.id} className="tw:min-w-0 tw:truncate tw:rounded-full tw:bg-muted tw:px-2 tw:py-1 tw:font-mono tw:text-xs tw:text-muted-foreground">
          <span className="tw:sr-only">配送單號：</span>{job.id}
        </span>
        <Badge className="tw:ml-auto tw:shrink-0" tone={tone}>{label}</Badge>
      </div>
      <div className="tw:flex tw:items-center tw:gap-2">
        <div className="tw:grid tw:min-w-0 tw:flex-1 tw:gap-3">
          <div className="tw:flex tw:gap-2">
            <div className="tw:relative tw:shrink-0">
              <span aria-hidden className="tw:absolute tw:inset-x-0 tw:top-7 tw:-bottom-3 tw:mx-auto tw:w-0 tw:border-0 tw:border-l tw:border-dashed tw:border-border" />
              <span className="tw:grid tw:size-7 tw:place-items-center tw:rounded-full tw:bg-muted tw:text-muted-foreground"><Package size={16} aria-hidden /></span>
            </div>
            <div><strong className="tw:text-base">{job.sender}</strong>
              {job.pickupAddress && <div className="tw:text-sm tw:text-muted-foreground">{job.pickupAddress}</div>}
            </div>
          </div>
          <div className="tw:flex tw:gap-2">
            <span className="tw:grid tw:size-7 tw:shrink-0 tw:place-items-center tw:rounded-full tw:bg-accent tw:text-accent-foreground"><MapPin size={16} aria-hidden /></span>
            <div><strong className="tw:text-base">{job.recipient}</strong>
              <div className="tw:text-sm tw:text-muted-foreground">{job.address}</div>
            </div>
          </div>
        </div>
        <span className="tw:grid tw:size-8 tw:shrink-0 tw:place-items-center tw:rounded-full tw:bg-muted tw:text-muted-foreground">
          <ChevronRight aria-hidden size={20} />
        </span>
      </div>
    </Card>
  </Link>;
}
