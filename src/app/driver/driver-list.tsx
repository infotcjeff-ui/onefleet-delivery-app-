'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CalendarDays, CheckCircle2, ChevronRight, History, PackageOpen, Truck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PortalShell } from '@/components/layout/portal-shell';
import { DeliveryCalendar } from './delivery-calendar';
import { dispatchRequest, hkDate, type Job } from '@/lib/driver-flow';
import { cn } from '@/lib/utils';
import { Card, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/shared/empty-state';
import { DeliveryRow } from './delivery-row';
import { useLogoutGuard, useQueue } from './use-proof-queue';
import { clearAll, drain } from './queue';
import { cacheList, cachedList } from './offline-cache';

type Assignments = { jobs: Job[]; driverName: string };
const list = '/driver/deliveries';
const REFRESH_MS = 8000;
const note = 'tw:text-xs tw:leading-4 tw:font-normal';

export default function DriverList({ home = false, account }: { home?: boolean; account: string }) {
  const queue = useQueue(account);
  useLogoutGuard(queue.pending);
  const [snapshot, setSnapshot] = useState<{account: string; data: Assignments}>();
  const data = snapshot?.account === account ? snapshot.data : undefined;
  const [error, setError] = useState('');
  const [now, setNow] = useState<Date | null>(null);
  const [tab, setTab] = useState<'today' | 'completed' | 'past'>('today');
  const activeTab = home ? 'today' : tab;
  const past = activeTab === 'past';
  const showCompleted = activeTab === 'completed';
  const today = now ? hkDate(now) : "";
  useEffect(() => {
    const initial = window.setTimeout(() => setNow(new Date()), 0);
    const tick = setInterval(() => setNow(new Date()), 30000);
    const sync = () => {
      if (home) return setTab('today');
      if (location.hash === '#completed') setTab('completed');
      else if (location.hash === '#past') setTab('past');
      else setTab('today');
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => { window.clearTimeout(initial); clearInterval(tick); window.removeEventListener('hashchange', sync); };
  }, [home]);
  useEffect(() => {
    if (!account) return;
    let live = true;
    function refresh() {
      dispatchRequest<Assignments>().then(value => {
        if (live) { setSnapshot({account,data:value}); setError(''); cacheList(account, value); }
      }).catch(e => {
        if (!live) return;
        setError(e.message);
        const cached = !navigator.onLine && cachedList(account);
        if (cached) setSnapshot({account, data:cached});
      });
    }
    refresh();
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
    function wake() { if (document.visibilityState === 'visible') refresh(); }
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', wake);
    return () => {
      live = false; clearInterval(timer);
      window.removeEventListener('focus', refresh); window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [today, account, home]);
  const isDone = (job: Job) => job.stage === 'completed' && job.status !== '已取消';
  const current = (job: Job) => job.dispatchDate === today;
  const todayAll = data?.jobs.filter(current);
  const jobs = data?.jobs
    .filter(j => showCompleted ? isDone(j) : past ? j.dispatchDate < today && !isDone(j) : current(j) && !isDone(j))
    .sort((a,b) => (past || showCompleted ? -1 : 1) * a.dispatchDate.localeCompare(b.dispatchDate) || (a.stopSequence ?? Infinity) - (b.stopSequence ?? Infinity) || a.time.localeCompare(b.time));
  const groups = new Map<string, Job[]>();
  for (const job of jobs ?? []) {
    const group = groups.get(job.dispatchDate);
    if (group) group.push(job);
    else groups.set(job.dispatchDate, [job]);
  }
  const periods = home ? [] : [
    { label: '今天', href: '#today', selected: activeTab === 'today', icon: CalendarDays, count: data?.jobs.filter(j => current(j) && !isDone(j)).length },
    { label: '已完成', href: '#completed', selected: showCompleted, icon: CheckCircle2, count: data?.jobs.filter(isDone).length },
    { label: '過往', href: '#past', selected: past, icon: History, count: data?.jobs.filter(j => j.dispatchDate < today && !isDone(j)).length },
  ];
  const total = todayAll?.filter(job => job.status !== '已取消').length ?? 0;
  const completed = todayAll?.filter(isDone).length ?? 0;
  return <PortalShell title="配送單" active={home ? 'home' : 'deliveries'}>
    <div className="tw:grid tw:w-full tw:max-w-4xl tw:grid-cols-1 tw:self-start tw:gap-4 tw:pb-4">
      {home && <Card className="tw:grid tw:grid-cols-1 tw:gap-4 tw:border-none tw:bg-linear-to-br tw:from-primary tw:to-primary-hover tw:p-4 tw:text-primary-foreground tw:shadow-md tw:sm:p-6">
        <div className="tw:flex tw:items-center tw:gap-3">
          <span className="tw:grid tw:size-12 tw:shrink-0 tw:place-items-center tw:rounded-2xl tw:bg-primary-foreground/15 tw:ring-1 tw:ring-primary-foreground/20"><Truck aria-hidden size={26} /></span>
          <div className="tw:min-w-0 tw:flex-1">
            <h1 className="tw:m-0 tw:truncate tw:text-xl tw:font-bold tw:leading-tight tw:sm:text-2xl">{data?.driverName ? `歡迎，${data.driverName}` : '歡迎回來'}</h1>
            <time className="tw:mt-1 tw:block tw:text-xs tw:tabular-nums tw:opacity-90 tw:sm:text-sm">{now ? now.toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong', month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : '載入日期…'}</time>
          </div>
        </div>
        <div className="tw:h-px tw:bg-primary-foreground/20" />
        <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3">
          <div className="tw:grid tw:min-w-0 tw:gap-0.5">
            <span className="tw:text-xs tw:font-medium tw:opacity-85">今日配送</span>
            <strong className="tw:text-xl tw:font-bold tw:leading-snug tw:tabular-nums">{error ? '同步中斷' : !jobs ? '載入中…' : !total ? '暫無配送單' : completed === total ? '全部完成' : `尚餘 ${total - completed} 單`}</strong>
          </div>
        </div>
        {!!jobs && !error && total > 0 && <div className="tw:grid tw:gap-1.5">
          <div className="tw:flex tw:justify-between tw:text-xs tw:font-medium tw:tabular-nums tw:opacity-95 tw:sm:text-sm">
            <span>已完成 {completed} / {total} 單</span>
            <span>{Math.round(completed / total * 100)}%</span>
          </div>
          <div aria-hidden className="tw:h-2.5 tw:overflow-hidden tw:rounded-full tw:bg-primary-foreground/20">
            <div className="tw:h-full tw:rounded-full tw:bg-delivery-ring tw:motion-safe:transition-[width] tw:motion-safe:duration-300" style={{ width: `${completed / total * 100}%` }} />
          </div>
        </div>}
      </Card>}
      <section className="tw:grid tw:grid-cols-1 tw:gap-3">
        {error && jobs && <p role="status" className={cn(note, 'tw:rounded-xl tw:border tw:border-warning/30 tw:bg-warning/10 tw:px-3 tw:py-2 tw:text-warning')}>離線，顯示上次載入的配送單：{error}</p>}
        {(queue.pending > 0 || queue.authExpired) && <div role="status" className={cn(note, 'tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2', queue.authExpired ? 'tw:rounded-xl tw:border tw:border-destructive/30 tw:bg-destructive/10 tw:px-3 tw:py-2 tw:text-destructive' : 'tw:rounded-xl tw:bg-delivery-line tw:px-3 tw:py-2 tw:text-delivery')}>
          <span className="tw:min-w-0 tw:flex-1">
            {queue.authExpired ? (queue.error || '登入已過期，請重新登入。') : `待同步 ${queue.pending} 項${queue.syncing ? '（同步中…）' : queue.online ? '' : '（離線，稍後自動重試）'}${queue.error && !queue.syncing ? ` · ${queue.error}` : ''}${queue.failedJobId && !queue.syncing ? `（${queue.failedJobId}）` : ''}`}
          </span>
          {!queue.authExpired && !queue.syncing && queue.error && <div className="tw:flex tw:shrink-0 tw:items-center tw:gap-1.5">
            {queue.online && <Button size="sm" variant="outline" className="tw:h-7 tw:px-2.5 tw:text-xs" onClick={() => { void drain(account); }}>重試</Button>}
            <Button size="sm" variant="outline" className="tw:h-7 tw:px-2.5 tw:text-xs" onClick={() => {
              if (!window.confirm(`仍有 ${queue.pending} 項紀錄未能同步${queue.failedJobId ? `（${queue.failedJobId}）` : ''}，清除後將不會上傳。確定要清除嗎？`)) return;
              void clearAll(account);
            }}>清除</Button>
          </div>}
        </div>}
        {home ? <div className="tw:flex tw:items-center tw:justify-between tw:gap-2 tw:pt-1">
          <div className="tw:flex tw:items-center tw:gap-2">
            <CardTitle className="tw:text-lg tw:sm:text-xl">今日配送單</CardTitle>
          </div>
          <div className="tw:flex tw:items-center tw:gap-2">
            <Link className="tw:focus-ring tw:flex tw:min-h-11 tw:items-center tw:gap-1 tw:rounded-lg tw:px-2 tw:text-sm tw:font-semibold tw:text-accent-foreground tw:active:bg-muted" href={list}>查看全部<ChevronRight aria-hidden size={16}/></Link>
          </div>
        </div> : <>
          <nav aria-label="配送日期" className="tw:sticky tw:top-0 tw:z-20 tw:grid tw:grid-cols-3 tw:gap-1 tw:rounded-xl tw:bg-card/95 tw:p-1 tw:shadow-card tw:backdrop-blur-sm">
            {periods.map(({ label, href, icon: Icon, selected, count }) => (
              <a key={href} href={href} aria-current={selected} className={cn(
                'tw:focus-ring tw:flex tw:min-h-12 tw:items-center tw:justify-center tw:gap-2 tw:rounded-lg tw:text-base tw:font-semibold tw:no-underline tw:motion-safe:transition-colors',
                selected ? 'tw:bg-primary tw:text-primary-foreground tw:shadow-sm' : 'tw:text-muted-foreground tw:hover:bg-muted tw:active:bg-muted/80',
              )}>
                <Icon aria-hidden size={18} />{label}
                {!error && count !== undefined && <Badge className={selected ? 'tw:bg-primary-foreground/20 tw:text-primary-foreground' : undefined}>{count}</Badge>}
              </a>
            ))}
          </nav>
        </>}
        {error && !jobs ? <Card className="tw:border-destructive/30 tw:bg-destructive/5 tw:p-4"><p className="tw:m-0 tw:text-sm tw:text-destructive" role="alert">{error}</p></Card> : !jobs ? <div role="status" aria-label="載入中" className="tw:grid tw:grid-cols-1 tw:gap-3 tw:md:grid-cols-2">
          {[0, 1].map(item => (
            <Card key={item} className="tw:grid tw:gap-3 tw:p-4 tw:motion-safe:animate-pulse">
              <div className="tw:flex tw:items-center tw:justify-between tw:border-0 tw:border-b tw:border-solid tw:border-border tw:pb-3">
                <div className="tw:h-5 tw:w-28 tw:rounded-md tw:bg-muted" />
                <div className="tw:h-6 tw:w-16 tw:rounded-full tw:bg-muted" />
              </div>
              <div className="tw:h-4 tw:w-2/3 tw:rounded-md tw:bg-muted" />
              <div className="tw:h-4 tw:w-4/5 tw:rounded-md tw:bg-muted" />
            </Card>
          ))}
        </div> : !jobs.length ? (
          <Card className="tw:py-6"><EmptyState icon={PackageOpen} title={showCompleted ? '暫無已完成配送單' : past ? '暫無過往配送紀錄' : home ? '今天暫無待配送單' : '今天暫無配送單'} /></Card>
        ) : Array.from(groups, ([date, deliveries]) => (
          <div key={date} className="tw:grid tw:grid-cols-1 tw:gap-3">
            {!home && <CardTitle className="tw:mt-1 tw:flex tw:items-center tw:gap-2 tw:text-base tw:text-primary">
              <CalendarDays aria-hidden size={18} className="tw:shrink-0" />
              <time dateTime={date} className="tw:tabular-nums">{date}</time>
              <span aria-hidden className="tw:h-px tw:flex-1 tw:bg-border" />
              <span className="tw:shrink-0 tw:text-xs tw:font-medium tw:tabular-nums tw:text-muted-foreground tw:sm:text-sm">
                {past ? `共 ${deliveries.length} 單` : `已完成 ${deliveries.filter(job => job.stage === 'completed').length} / ${deliveries.length} 單`}
              </span>
            </CardTitle>}
            <div className="tw:grid tw:grid-cols-1 tw:gap-3 tw:md:grid-cols-2">
              {deliveries.map(job => <DeliveryRow key={job.id} job={job} />)}
            </div>
          </div>
        ))}
      </section>
      {!home && today && data && <DeliveryCalendar today={today} jobs={data.jobs} error={error} />}
    </div>
  </PortalShell>;
}
