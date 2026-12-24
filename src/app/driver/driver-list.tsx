'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CalendarDays, ChevronRight, ClipboardList, History, PackageOpen, Truck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { PortalShell } from '@/components/layout/portal-shell';
import { dispatchRequest, hkDate, type Job } from '@/lib/driver-flow';
import { cn } from '@/lib/utils';
import { Card, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/shared/empty-state';
import { DeliveryRow } from './delivery-row';
import { useAccount, useLogoutGuard, useQueue } from './use-proof-queue';
import { cacheList, cachedList } from './offline-cache';

type Assignments = { jobs: Job[]; driverName: string };
const list = '/driver/deliveries';
const REFRESH_MS = 8000;
const note = 'tw:text-xs tw:leading-4 tw:font-normal';

export default function DriverList({ home = false }: { home?: boolean }) {
  const account = useAccount();
  const queue = useQueue(account);
  useLogoutGuard(queue.pending);
  const [snapshot, setSnapshot] = useState<{account: string; data: Assignments}>();
  const data = snapshot?.account === account ? snapshot.data : undefined;
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [past, setPast] = useState(false);
  const today = hkDate(now);
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), home ? 1000 : 30000);
    const sync = () => setPast(!home && location.hash === '#past');
    sync();
    window.addEventListener('hashchange', sync);
    return () => { clearInterval(tick); window.removeEventListener('hashchange', sync); };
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
  }, [today, account]);
  const jobs = data?.jobs.filter(j => past ? j.dispatchDate < today : j.dispatchDate === today)
    .sort((a,b) => b.dispatchDate.localeCompare(a.dispatchDate) || a.time.localeCompare(b.time));
  const groups = new Map<string, Job[]>();
  for (const job of jobs ?? []) {
    const group = groups.get(job.dispatchDate);
    if (group) group.push(job);
    else groups.set(job.dispatchDate, [job]);
  }
  const periods = home ? [] : [
    { label: '今天', href: '#today', selected: !past, icon: CalendarDays, count: data?.jobs.filter(job => job.dispatchDate === today).length },
    { label: '過往', href: '#past', selected: past, icon: History, count: data?.jobs.filter(job => job.dispatchDate < today).length },
  ];
  const total = jobs?.filter(job => job.status !== '已取消').length ?? 0;
  const completed = jobs?.filter(job => job.stage === 'completed' && job.status !== '已取消').length ?? 0;
  return <PortalShell title="配送單" active={home ? 'home' : 'deliveries'}>
    <div className="tw:grid tw:grid-cols-1 tw:w-full tw:max-w-4xl tw:self-start tw:gap-4">
      {home && <Card className="tw:relative tw:isolate tw:overflow-hidden tw:border-none tw:bg-linear-to-br tw:from-primary tw:to-primary-hover tw:text-primary-foreground">
        <Truck aria-hidden className="tw:absolute tw:-right-3 tw:-top-4 tw:-z-10 tw:size-32 tw:opacity-10" strokeWidth={1.25} />
        <h1 className="tw:m-0 tw:mb-2 tw:text-2xl tw:wrap-anywhere">{data?.driverName ? `歡迎，${data.driverName}` : '歡迎回來'}</h1>
        <time className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:tabular-nums tw:text-accent">
          <CalendarDays aria-hidden size={16} />{today}　{now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Hong_Kong' })}
        </time>
        {!error && total > 0 && <div className="tw:mt-5 tw:grid tw:gap-2">
          <div className="tw:flex tw:justify-between tw:text-sm">
            <span>已完成 {completed} / {total} 單</span>
            <strong>{completed === total ? '今日配送已完成' : `尚餘 ${total - completed} 單`}</strong>
          </div>
          <div aria-hidden className="tw:h-1.5 tw:overflow-hidden tw:rounded-full tw:bg-primary-foreground/20">
            <div className="tw:h-full tw:rounded-full tw:bg-delivery-ring" style={{ width: `${completed / total * 100}%` }} />
          </div>
        </div>}
      </Card>}
      <section className="tw:grid tw:grid-cols-1 tw:gap-3">
        {error && jobs && <p role="status" className={cn(note, 'tw:text-warning')}>離線，顯示上次載入的配送單：{error}</p>}
        {(queue.pending > 0 || queue.authExpired) && <p role="status" className={cn(note, queue.authExpired ? 'tw:text-destructive' : 'tw:rounded-lg tw:bg-delivery-line tw:px-3 tw:py-2 tw:text-delivery')}>
          {queue.authExpired ? (queue.error || '登入已過期，請重新登入。') : `待同步 ${queue.pending} 項${queue.syncing ? '（同步中…）' : queue.online ? '' : '（離線，稍後自動重試）'}${queue.error && !queue.syncing ? ` · ${queue.error}` : ''}`}
        </p>}
        {home ? <div className="tw:flex tw:items-center tw:justify-between">
          <CardTitle className="tw:text-xl">今日配送單</CardTitle>
          <Link className="tw:focus-ring tw:flex tw:min-h-11 tw:items-center tw:gap-1 tw:text-sm tw:font-semibold tw:text-accent-foreground" href={list}>查看全部<ChevronRight aria-hidden size={16}/></Link>
        </div> : <>
          <header className="tw:flex tw:items-center tw:gap-3">
            <span className="tw:grid tw:size-11 tw:place-items-center tw:rounded-lg tw:bg-primary tw:text-primary-foreground">
              <ClipboardList aria-hidden size={22} />
            </span>
            <h1 className="tw:m-0 tw:text-2xl tw:font-bold tw:text-primary">配送單</h1>
          </header>
          <nav aria-label="配送日期" className="tw:grid tw:grid-cols-2 tw:gap-1 tw:rounded-lg tw:bg-card tw:p-1 tw:shadow-card">
            {periods.map(({ label, href, icon: Icon, selected, count }) => (
              <a key={href} href={href} aria-current={selected} className={cn(
                'tw:focus-ring tw:flex tw:min-h-11 tw:items-center tw:justify-center tw:gap-2 tw:rounded-md tw:text-base tw:font-semibold tw:no-underline',
                selected ? 'tw:bg-primary tw:text-primary-foreground' : 'tw:text-muted-foreground tw:hover:bg-muted',
              )}>
                <Icon aria-hidden size={18} />{label}
                {!error && count !== undefined && <Badge className={selected ? 'tw:bg-primary-foreground/20 tw:text-primary-foreground' : undefined}>{count}</Badge>}
              </a>
            ))}
          </nav>
        </>}
        {error && !jobs ? <p className="tw:text-destructive" role="alert">{error}</p> : !jobs ? <p role="status">載入中…</p> : !jobs.length ? (
          <Card><EmptyState icon={PackageOpen} title={past ? '暫無過往配送紀錄' : '今天暫無配送單'} /></Card>
        ) : Array.from(groups, ([date, deliveries]) => (
          <div key={date} className="tw:grid tw:grid-cols-1 tw:gap-3">
            {!home && <CardTitle className="tw:mt-1 tw:flex tw:items-center tw:gap-2 tw:text-primary">
              <CalendarDays aria-hidden size={18} />
              <time dateTime={date}>{date}</time>
              <span aria-hidden className="tw:h-px tw:flex-1 tw:bg-border" />
              <span className="tw:text-sm tw:font-medium tw:text-muted-foreground">
                {past ? `共 ${deliveries.length} 單` : `已完成 ${completed} / ${total} 單`}
              </span>
            </CardTitle>}
            <div className="tw:grid tw:grid-cols-1 tw:gap-3 tw:md:grid-cols-2">
              {deliveries.map(job => <DeliveryRow key={job.id} job={job} />)}
            </div>
          </div>
        ))}
      </section>
    </div>
  </PortalShell>;
}
