import { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { DispatchCalendar } from '@/components/shared/dispatch-calendar';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import type { Job } from '@/lib/driver-flow';
import { DeliveryRow } from './delivery-row';

type Props = { today: string; jobs: Job[]; error: string };

export function DeliveryCalendar(props: Props) {
  return <Dialog>
    <DialogTrigger asChild>
      <Button size="lg" aria-label="開啟配送日曆" className="tw:fixed tw:right-4 tw:bottom-[calc(5.5rem+env(safe-area-inset-bottom))] tw:z-40 tw:size-14 tw:rounded-full tw:p-0 tw:shadow-lg tw:sm:right-6 tw:sm:bottom-6">
        <CalendarDays aria-hidden size={24} />
      </Button>
    </DialogTrigger>
    <DialogContent className="tw:flex tw:flex-col tw:gap-3 tw:overflow-y-hidden tw:[@media(max-height:760px)]:gap-2 tw:[@media(max-height:760px)]:p-3 tw:[@media(max-height:760px)]:[&_.calendar-day]:h-11! tw:[@media(max-height:760px)]:[&_.calendar-day>span]:w-6!">
      <CalendarSchedule {...props} />
    </DialogContent>
  </Dialog>;
}

function CalendarSchedule({ today, jobs, error }: Props) {
  const [selection, selectDate] = useState(today);
  const selectedDate = selection < today ? today : selection;
  const month = selectedDate.slice(0, 7);
  const byDate = new Map<string, Job[]>();
  for (const job of jobs) {
    if (job.dispatchDate < today || !job.dispatchDate.startsWith(month)) continue;
    const group = byDate.get(job.dispatchDate);
    if (group) group.push(job);
    else byDate.set(job.dispatchDate, [job]);
  }
  const deliveries = (byDate.get(selectedDate) ?? []).sort((a, b) => (a.stopSequence ?? Infinity) - (b.stopSequence ?? Infinity) || a.time.localeCompare(b.time));
  function changeMonth(delta: number) {
    const [year, number] = month.split('-').map(Number);
    const first = new Date(Date.UTC(year, number - 1 + delta, 1)).toISOString().slice(0, 10);
    selectDate(first < today ? today : first);
  }
  return <>
    <DialogHeader>
      <DialogTitle>配送日曆</DialogTitle>
      <DialogDescription className="tw:[@media(max-height:640px)]:sr-only">點選日期查看當日配送單。</DialogDescription>
    </DialogHeader>
    {error && <p role="status" className="tw:text-sm tw:text-warning">顯示上次載入的配送單：{error}</p>}
    <div className="tw:flex tw:items-center tw:justify-between">
      <Button variant="outline" aria-label="上一月" disabled={month === today.slice(0, 7)} onClick={() => changeMonth(-1)}><ChevronLeft aria-hidden size={18} /></Button>
      <Button variant="ghost" onClick={() => selectDate(today)}>回到今天</Button>
      <Button variant="outline" aria-label="下一月" onClick={() => changeMonth(1)}><ChevronRight aria-hidden size={18} /></Button>
    </div>
    <div className="tw:shrink-0 tw:[@media(max-height:580px)]:hidden">
      <DispatchCalendar today={today} minDate={today} selectedDate={selectedDate} selectDate={selectDate}
        getDay={date => {
          const count = byDate.get(date)?.length ?? 0;
          return { description: `${count} 張配送單`, count };
        }} />
    </div>
    <DatePicker aria-label="配送日期" className="tw:[@media(min-height:581px)]:hidden" min={today} value={selectedDate}
      onChange={event => { if (event.target.value >= today) selectDate(event.target.value); }} />
    <DeliveryPages key={selectedDate} date={selectedDate} deliveries={deliveries} />
  </>;
}

const PAGE_SIZE = 3;

function DeliveryPages({ date, deliveries }: { date: string; deliveries: Job[] }) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(deliveries.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const start = (current - 1) * PAGE_SIZE;
  return <>
    <strong aria-live="polite" className="tw:text-base">{date} · {deliveries.length ? `共 ${deliveries.length} 單` : '當日暫無配送單'}</strong>
    {deliveries.length > 0 && <section key={current} tabIndex={0} aria-label="當日配送單"
      className="delivery-scroll tw:focus-ring tw:grid tw:min-h-0 tw:grid-cols-1 tw:auto-rows-max tw:gap-3 tw:overflow-y-auto tw:overscroll-contain tw:p-1">
      {deliveries.slice(start, start + PAGE_SIZE).map(job => <DeliveryRow key={job.id} job={job} preview />)}
    </section>}
    {pages > 1 && <nav aria-label="配送單分頁" className="tw:flex tw:shrink-0 tw:items-center tw:justify-between tw:gap-2">
      <Button size="sm" variant="outline" disabled={current === 1} onClick={() => setPage(current - 1)}>上一頁</Button>
      <span aria-live="polite" className="tw:text-xs tw:tabular-nums tw:text-muted-foreground">第 {current} / {pages} 頁</span>
      <Button size="sm" variant="outline" disabled={current === pages} onClick={() => setPage(current + 1)}>下一頁</Button>
    </nav>}
  </>;
}
