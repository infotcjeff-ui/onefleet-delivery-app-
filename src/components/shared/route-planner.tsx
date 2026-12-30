import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Clock, LocateFixed, MapPin, Navigation, Route, Wand2 } from 'lucide-react';
import { DispatchCalendar } from './dispatch-calendar';
import { type MapStop } from './planner-map';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { isLocalDispatch } from '@/lib/local-dispatch';
import { fetchClientSession } from '@/lib/auth-session-client';
import { routeSchedule } from '@/lib/route-schedule';
import { hkDate } from '@/lib/driver-flow';

const PlannerMap = dynamic(() => import('./planner-map'), { ssr: false });
type Point = [number, number];
type Candidate = { label: string; point: Point; accuracy?: number };
type Job = { id: string; driver: string; date: string; address: string; label: string; version: string; sequence?: number; locked: boolean; eta?: string; point?: Point };
type Plan = { order: number[]; geometry: Point[]; seconds: number; meters: number; legs: number[] };
type Props = { initialDate: string; onSaved: (day: string) => void; setSaving: (saving: boolean) => void };
const fields = 'tw:grid tw:grid-cols-2 tw:gap-3';
const hint = 'tw:text-xs tw:text-muted-foreground tw:wrap-anywhere';
const message = (e: unknown) => e instanceof Error ? e.message : '連線失敗，請重試。';

async function request<T>(url: string, signal: AbortSignal, body?: unknown): Promise<T> {
  const res = await fetch(url, { signal, cache: 'no-store', ...(body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : {}) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw Error(data?.error || '服務暫時未能使用，請重試。');
  return data;
}

export default function Planner({ initialDate, portal, ...props }: Props & { portal: 'admin' | 'driver' }) {
  const [month, setMonth] = useState('');
  const [pendingDate, setPendingDate] = useState('');
  const [chosen, choose] = useState('');
  const [jobs, setJobs] = useState<Job[]>();
  const [error, setError] = useState('');
  const [date, setDate] = useState(initialDate);
  const [selection, select] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    request<{ jobs: Job[] }>('/api/driver-dispatch?planner=1', controller.signal)
      .then(data => setJobs(data.jobs)).catch(e => { if (!controller.signal.aborted) setError(message(e)); });
    return () => controller.abort();
  }, []);
  if (error) return <div role="alert">{error}</div>;
  if (!jobs) return <div role="status">正在載入已指派配送單…</div>;
  const admin = portal === 'admin';
  const daily = admin ? jobs.filter(j => j.date >= initialDate) : jobs.filter(j => j.date === date);
  const groups = new Map<string, Job[]>();
  for (const job of daily) {
    const key = JSON.stringify([job.driver, isLocalDispatch(job.id)]);
    const group = groups.get(key);
    if (group) group.push(job);
    else groups.set(key, [job]);
  }
  if (admin) {
    if (!groups.size) return <div role="status">今天及往後暫無已指派的配送單，請先指派司機。</div>;
    const assigned = groups.get(selection) ?? [];
    const dates = new Map<string, Job[]>();
    for (const job of assigned) {
      const day = dates.get(job.date);
      if (day) day.push(job);
      else dates.set(job.date, [job]);
    }
    const months = [...new Set(Array.from(dates.keys(), day => day.slice(0, 7)))].sort();
    const index = Math.max(0, months.indexOf(month));
    const active = dates.get(chosen);
    const name = assigned.length ? assigned[0].driver + (isLocalDispatch(assigned[0].id) ? '（測試）' : '') : '';
    if (active) return <>
      <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2 tw:rounded-xl tw:border tw:border-border tw:bg-muted/40 tw:px-3.5 tw:py-2.5">
        <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <span className="tw:inline-flex tw:items-center tw:rounded-md tw:bg-primary/10 tw:px-2 tw:py-0.5 tw:text-xs tw:font-semibold tw:text-primary">{name}</span>
          <span className="tw:text-xs tw:font-medium tw:text-muted-foreground">{chosen}</span>
          <span className="tw:inline-flex tw:items-center tw:rounded-full tw:border tw:border-border tw:bg-background tw:px-2 tw:py-0.5 tw:text-xs tw:font-semibold">{active.length} 單</span>
        </div>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => choose('')}>重選司機或日期</Button>
      </div>
      <Editor jobs={active.sort((a,b) => (a.sequence ?? Infinity) - (b.sequence ?? Infinity))} busy={busy} setBusy={setBusy} {...props} />
    </>;
    return <div className="tw:grid tw:w-full tw:min-w-0 tw:gap-5">
      <div className="tw:grid tw:gap-2">
        <strong className="tw:text-sm tw:font-semibold">1. 選擇司機</strong>
        <Select value={selection} onValueChange={val => { if (typeof val === 'string') { select(val); setMonth(''); setPendingDate(''); } }}>
          <SelectTrigger className="tw:w-full">
            <SelectValue placeholder="請選擇已獲指派的司機">
              {selection ? `${name} · ${assigned.length} 單` : null}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Array.from(groups, ([key, group]) => (
              <SelectItem key={key} value={key}>
                {group[0].driver}{isLocalDispatch(group[0].id) ? '（測試）' : ''} · {group.length} 單
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className={`tw:grid tw:gap-3 tw:border-t tw:border-border tw:pt-4 tw:transition-opacity ${assigned.length > 0 ? '' : 'tw:pointer-events-none tw:select-none tw:opacity-45 tw:grayscale'}`}>
        <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2">
          <strong className="tw:text-sm tw:font-semibold">2. 選擇配送日期</strong>
          <div className="tw:flex tw:gap-2">
            <Button size="sm" variant="outline" disabled={!assigned.length || !index} onClick={() => setMonth(months[index - 1])}>上一個派單月</Button>
            <Button size="sm" variant="outline" disabled={!assigned.length || index >= months.length - 1} onClick={() => setMonth(months[index + 1])}>下一個派單月</Button>
          </div>
        </div>
        <DispatchCalendar today={initialDate} displayMonth={months[index] || initialDate.slice(0, 7)} selectedDate={pendingDate} selectDate={day => { setMonth(day.slice(0, 7)); setPendingDate(day); }} getDay={day => {
          const count = assigned.length ? (dates.get(day)?.length ?? 0) : 0;
          return { count, disabled: !count, description: count ? `${count} 張配送單` : '沒有派單' };
        }} />
        <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3 tw:border-t tw:border-border tw:pt-3">
          <span className={hint}>
            {!assigned.length
              ? '請先選擇司機，以檢視該司機的配送日期。'
              : pendingDate
                ? `已選擇：${pendingDate}（${dates.get(pendingDate)?.length ?? 0} 張配送單）`
                : '請先點選有單量的日期，再按「確定」進入排單。已開始配送的日期只供查閱。'}
          </span>
          <Button size="default" className="tw:min-w-28 tw:font-semibold" disabled={!assigned.length || !pendingDate || !dates.get(pendingDate)?.length} onClick={() => choose(pendingDate)}>
            確定
          </Button>
        </div>
      </div>
    </div>;
  }
  const drivers = [...groups.keys()];
  const driver = groups.has(selection) ? selection : drivers[0];
  const rows = (groups.get(driver) ?? []).sort((a,b) => (a.sequence ?? Infinity) - (b.sequence ?? Infinity));
  return <>
    <div className={fields}>
      <label className="tw:grid tw:gap-1 tw:text-xs tw:font-medium tw:text-muted-foreground">配送日期<Input type="date" disabled={busy} value={date} onChange={e => setDate(e.target.value)} /></label>
      <div className="tw:grid tw:gap-1">
        <span className="tw:text-xs tw:font-medium tw:text-muted-foreground">司機</span>
        <Select disabled={busy || !drivers.length} value={driver ?? ''} onValueChange={val => { if (typeof val === 'string') select(val); }}>
          <SelectTrigger className="tw:w-full">
            <SelectValue placeholder="未指派">
              {driver && groups.get(driver) ? `${groups.get(driver)![0].driver}${isLocalDispatch(groups.get(driver)![0].id) ? '（測試）' : ''} · ${groups.get(driver)!.length} 單${groups.get(driver)!.every(j => j.sequence) ? ' · 已排列' : ''}` : null}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Array.from(groups, ([key, group]) => (
              <SelectItem key={key} value={key}>
                {group[0].driver}{isLocalDispatch(group[0].id) ? '（測試）' : ''} · {group.length} 單{group.every(j => j.sequence) ? ' · 已排列' : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
    {!rows.length ? <div role="status">當日沒有已指派的配送單，請選擇其他日期。</div> :
      <Editor key={JSON.stringify([date, driver])} jobs={rows} setBusy={setBusy} busy={busy} {...props} />}
  </>;
}

type Locations = Record<string, { query: string; choices?: Candidate[]; index?: number }>;
function Editor({ jobs, busy, setBusy, setSaving, onSaved }: Omit<Props, 'initialDate'> & { jobs: Job[]; busy: boolean; setBusy: (value: boolean) => void }) {
  const { driver, date } = jobs[0];
  const [rows, setRows] = useState(jobs);
  const [locations, setLocations] = useState<Locations>(() => Object.fromEntries([
    ['', { query: '' }], ...jobs.map(j => [j.id, { query: j.address }]),
  ]));
  const [storageKey, setStorageKey] = useState('');
  const [origins, setOrigins] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void fetchClientSession().then(session => {
      if (!live || !session?.account) return;
      const key = `onefleet:origins:${session.account}`;
      try {
        const saved = JSON.parse(localStorage.getItem(key) || '[]');
        if (!Array.isArray(saved) || !saved.every(v => typeof v === 'string')) return;
        setStorageKey(key);
        setOrigins(saved);
        if (saved.length) setLocations(prev => prev[''].query ? prev : { ...prev, '': { query: saved[0] } });
      } catch { /* Private browsing can disable storage. */ }
    });
    return () => { live = false; };
  }, []);
  function toggleOrigin() {
    const query = locations[''].query.trim();
    if (!origins.includes(query) && !selected(locations[''])) {
      void run('正在核對香港地址…', async signal => {
        const { points } = await request<{ points: Candidate[] }>('/api/dispatch/locate', signal, { address: query });
        if (signal.aborted) return;
        if (!points.length) throw Error('未能核對香港地址，請確認街道及門牌後再儲存。');
        edit('', { query, choices: points });
        storeOrigins([query, ...origins].slice(0, 10));
      });
      return;
    }
    storeOrigins(origins.includes(query) ? origins.filter(v => v !== query) : [query, ...origins].slice(0, 10));
  }
  function storeOrigins(next: string[]) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setOrigins(next);
    } catch { setError('此瀏覽器未能儲存常用地址。'); }
  }
  const [time, setTime] = useState('09:00');
  const [stay, setStay] = useState('10');
  const [roundTrip, setRoundTrip] = useState(false);
  const [plan, setPlan] = useState<Plan>();
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const locked = date < hkDate(new Date()) || rows.some(j => j.locked) || rows.length > 20;
  const schedule = plan && routeSchedule(time, stay, rows.length, plan);
  const arrivals = schedule?.arrivals;
  const validTime = !!schedule && !schedule.crossesDay;
  function reset() { setPlan(undefined); setSelectedStopId(null); setError(''); }
  function edit(id: string, value: Locations[string]) {
    reset();
    setLocations(prev => ({ ...prev, [id]: value }));
  }
  function move(from: number, to: number) {
    const next = rows.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    setRows(next); setChanged(true); reset();
  }
  function selected(item: Locations[string]) { return item.choices?.[item.index ?? 0]; }
  async function run(label: string, task: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true); setError(''); setStatus(label);
    try { await task(controller.signal); }
    catch (e) { if (!controller.signal.aborted) setError(message(e)); }
    finally { if (!controller.signal.aborted) { setBusy(false); setStatus(''); } }
  }
  function gps() {
    void run('正在取得位置…', async signal => {
      if (!navigator.geolocation) throw Error('此裝置未能定位，請輸入出發地址。');
      const { coords } = await new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(
        resolve,
        error => reject(Error(error.code === 1 ? '請允許瀏覽器使用位置，或手動輸入出發地址。' : '無法取得目前位置，請重試或手動輸入出發地址。')),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
      ));
      const accuracy = Math.ceil(coords.accuracy);
      if (!Number.isFinite(accuracy) || accuracy > 50) {
        throw Error(`定位誤差${Number.isFinite(accuracy) ? `約 ${accuracy} 米` : '不明'}，未更新出發地點。請開啟精確定位後重試，或手動輸入地址。`);
      }
      if (signal.aborted) return;
      setStatus('正在查詢目前位置的地址…');
      const point: Point = [coords.longitude, coords.latitude];
      const { address } = await request<{ address: string }>('/api/dispatch/locate', signal, { point });
      if (!signal.aborted) edit('', { query: address, choices: [{ label: address, point, accuracy }] });
    });
  }
  function calculate(optimize: boolean) {
    reset();
    void run('正在定位地址…', async signal => {
      const ids = ['', ...rows.map(j => j.id)];
      const resolved = { ...locations };
      const cache = new Map<string, Candidate[]>();
      for (const [i, id] of ids.entries()) {
        const item = resolved[id];
        if (selected(item)) continue;
        const address = item.query.trim();
        setStatus(`正在定位 ${i + 1} / ${ids.length}…`);
        const choices: Candidate[] = cache.get(address) ??
          (await request<{ points: Candidate[] }>('/api/dispatch/locate', signal, { address })).points;
        cache.set(address, choices);
        resolved[id] = { ...item, choices };
        setLocations({ ...resolved });
        if (!choices.length) throw Error(`${i ? `第 ${i} 站` : '出發地點'}找不到相符的香港地址，請核對街道及門牌，或改用大廈名稱。`);
      }
      const [origin, ...points] = ids.map(id => selected(resolved[id])!.point);
      setStatus('正在計算道路路線…');
      const result = await request<Plan>('/api/dispatch/plan', signal, { origin, points, optimize, roundTrip });
      const orderedRows = result.order.map(i => rows[i]);
      setRows(orderedRows);
      setPlan(result);
      setChanged(true);
      setSelectedStopId(null);
    });
  }
  function save() {
    setSaving(true);
    void run('正在儲存…', async signal => {
      await request('/api/driver-dispatch', signal, { action: 'confirmRoute', driver, date,
        rows: rows.map(({ id, version }, i) => ({ id, version, eta: arrivals?.[i], point: plan ? selected(locations[id])?.point : undefined })),
      });
      onSaved(date);
    }).finally(() => setSaving(false));
  }
  function locationField(id: string, label: string) {
    const item = locations[id];
    return <div className="tw:grid tw:min-w-0 tw:gap-1">
      <Input aria-label={label} placeholder="請輸入香港地址" value={item.query} onChange={e => edit(id, { query: e.target.value })} />
      {selected(item)?.accuracy !== undefined ? <span role="status" className={hint}>
        裝置定位誤差約 {selected(item)?.accuracy} 米。地址為附近地點，請核對街道及門牌。
      </span> : !!item.choices?.length && <Select value={String(item.index ?? 0)} onValueChange={val => { if (typeof val === 'string') edit(id, { ...item, index: +val }); }}>
        <SelectTrigger aria-label={`${label}定位結果`} className="tw:w-full">
          <SelectValue>{selected(item)?.label ?? item.choices[0].label}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {item.choices.map((c, i) => <SelectItem key={i} value={String(i)}>{c.label}</SelectItem>)}
        </SelectContent>
      </Select>}
    </div>;
  }
  const mapStops: MapStop[] = plan
    ? [
        {
          id: '__origin__',
          point: selected(locations[''])!.point,
          badge: '起',
          label: '出發地點',
          address: selected(locations[''])?.label || locations[''].query,
          eta: time,
          isOrigin: true,
        },
        ...rows.map((row, i) => ({
          id: row.id,
          point: selected(locations[row.id])!.point,
          badge: String(i + 1),
          label: row.label || row.id,
          subtitle: row.id,
          address: selected(locations[row.id])?.label || row.address,
          eta: arrivals?.[i] ?? row.eta,
          isOrigin: false,
        })),
      ]
    : [];

  return <>
    {locked && <div role="status" className="tw:rounded-lg tw:border tw:border-amber-200 tw:bg-amber-50 tw:px-3 tw:py-2 tw:text-xs tw:text-amber-900">{rows.length > 20 ? '每次最多排列 20 張配送單。' : '已過期或已開始配送，僅供查閱。'}</div>}
    <fieldset disabled={busy || locked} className="tw:m-0 tw:grid tw:min-w-0 tw:grid-cols-1 tw:gap-5 tw:border-0 tw:p-0 tw:md:grid-cols-[1.08fr_0.92fr]">
      {!locked && <div className="tw:grid tw:min-w-0 tw:content-start tw:gap-3.5">
        <div className="tw:grid tw:gap-3 tw:rounded-xl tw:border tw:border-border tw:bg-muted/25 tw:p-3.5">
          <div className="tw:flex tw:items-center tw:justify-between tw:gap-2">
            <strong className="tw:flex tw:items-center tw:gap-1.5 tw:text-sm tw:font-semibold">
              <Navigation size={15} className="tw:text-teal-700" aria-hidden />
              出發地點
            </strong>
            <Button variant="ghost" size="sm" className="tw:h-7 tw:px-2 tw:text-xs" onClick={gps}><LocateFixed size={14} />目前位置</Button>
          </div>
          {locationField('', '出發地點')}
          {storageKey && <div className="tw:flex tw:items-center tw:gap-2">
            {!!origins.length && <Select value="" onValueChange={val => { if (typeof val === 'string' && val) edit('', { query: val }); }}>
              <SelectTrigger aria-label="常用出發地點" className="tw:flex-1">
                <SelectValue placeholder="常用出發地點" />
              </SelectTrigger>
              <SelectContent>
                {origins.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}
              </SelectContent>
            </Select>}
            <Button size="sm" variant="outline" className="tw:shrink-0 tw:text-xs" disabled={!locations[''].query.trim()} onClick={toggleOrigin}>
              {origins.includes(locations[''].query.trim()) ? '移除常用地址' : '儲存常用地址'}
            </Button>
          </div>}
          <div className={fields}>
            <label className="tw:grid tw:gap-1 tw:text-xs tw:font-medium tw:text-muted-foreground">出發時間<Input type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
            <label className="tw:grid tw:gap-1 tw:text-xs tw:font-medium tw:text-muted-foreground">每站停留（分鐘）<Input type="number" min={0} max={180} value={stay} onChange={e => setStay(e.target.value)} /></label>
          </div>
          <label className="tw:inline-flex tw:cursor-pointer tw:items-center tw:gap-2 tw:text-xs tw:font-medium tw:text-foreground">
            <input type="checkbox" className="tw:size-4 tw:rounded tw:accent-primary" checked={roundTrip} onChange={e => { setRoundTrip(e.target.checked); reset(); }} />
            完成後返回出發地點
          </label>
        </div>

        <div className={fields}>
          <Button disabled={!locations[''].query.trim()} onClick={() => calculate(true)} className="tw:shadow-sm"><Wand2 size={16} />自動排列</Button>
          <Button disabled={!locations[''].query.trim()} variant="outline" onClick={() => calculate(false)}>按現序計算</Button>
        </div>

        <div className="tw:text-[11px] tw:leading-relaxed tw:text-muted-foreground tw:wrap-anywhere">
          按「目前位置」會將座標交給 <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="tw:underline">© OpenStreetMap 貢獻者</a> 的 Nominatim 服務查詢附近地址。計算時會透過香港政府 ALS 及地理資訊地圖查核香港地址，並將座標交給道路服務。請核對定位結果，修改搜尋地址不會更改原單。
        </div>
      </div>}

      <div className="tw:grid tw:min-w-0 tw:content-start tw:gap-2.5">
        <div className="tw:flex tw:items-center tw:justify-between">
          <strong className="tw:flex tw:items-center tw:gap-1.5 tw:text-sm tw:font-semibold">
            <MapPin size={15} className="tw:text-primary" aria-hidden />
            配送順序
          </strong>
          <span className="tw:inline-flex tw:items-center tw:rounded-full tw:bg-muted tw:px-2.5 tw:py-0.5 tw:text-xs tw:font-semibold tw:text-muted-foreground">{rows.length} 站</span>
        </div>
        <div className="tw:grid tw:max-h-[240px] tw:grid-cols-1 tw:gap-2 tw:overflow-y-auto tw:pr-0.5">
          {rows.map((row, i) => {
            const isSelected = selectedStopId === row.id;
            return (
              <div
                key={row.id}
                onClick={() => { if (plan) setSelectedStopId(row.id); }}
                className={`tw:grid tw:gap-1.5 tw:rounded-lg tw:border tw:p-2.5 tw:transition-colors tw:wrap-anywhere ${
                  plan ? 'tw:cursor-pointer' : ''
                } ${
                  isSelected
                    ? 'tw:border-primary tw:bg-primary/5 tw:ring-1 tw:ring-primary/30'
                    : 'tw:border-border tw:bg-muted/35 hover:tw:bg-muted/60'
                }`}
              >
                <div className="tw:flex tw:items-center tw:gap-2">
                  <span
                    className="tw:inline-flex tw:size-5 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-full tw:text-[11px] tw:font-bold"
                    style={{ backgroundColor: isSelected ? '#1d4ed8' : '#1e293b', color: '#ffffff' }}
                  >
                    {i + 1}
                  </span>
                  <strong className="tw:flex-1 tw:truncate tw:text-xs">{row.label || row.id}</strong>
                  {(arrivals?.[i] || (!changed && row.eta)) && (
                    <span className="tw:inline-flex tw:shrink-0 tw:items-center tw:gap-1 tw:rounded-full tw:bg-background tw:px-2 tw:py-0.5 tw:text-[10px] tw:font-medium tw:text-foreground tw:border tw:border-border">
                      <Clock size={10} aria-hidden />
                      {arrivals?.[i] ?? row.eta}
                    </span>
                  )}
                  {!locked && <div className="tw:flex tw:gap-1" onClick={e => e.stopPropagation()}>
                    {[-1, 1].map(delta => <Button key={delta} className="tw:size-6 tw:p-0" variant="outline" aria-label={`${delta < 0 ? '上移' : '下移'}第 ${i + 1} 站`} disabled={!rows[i + delta]} onClick={() => move(i, i + delta)}>{delta < 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}</Button>)}
                  </div>}
                </div>
                <span className="tw:font-mono tw:text-[10px] tw:text-muted-foreground tw:truncate">{row.id} · {row.address}</span>
                {!locked && <div onClick={e => e.stopPropagation()}>{locationField(row.id, `第 ${i + 1} 站搜尋地址`)}</div>}
              </div>
            );
          })}
        </div>

        {plan && <div className="tw:grid tw:gap-2 tw:pt-1">
          <PlannerMap
            geometry={plan.geometry}
            stops={mapStops}
            selectedStopId={selectedStopId}
            onSelectStop={setSelectedStopId}
            height={210}
          />
          <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-1.5 tw:rounded-lg tw:border tw:border-border tw:bg-muted/40 tw:px-3 tw:py-2">
            <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-x-2.5 tw:gap-y-0.5 tw:text-xs tw:font-medium">
              <span className="tw:inline-flex tw:items-center tw:gap-1 tw:font-semibold tw:text-foreground"><Route size={13} className="tw:text-primary" aria-hidden />{(plan.meters / 1000).toFixed(1)} 公里</span>
              <span className="tw:text-muted-foreground">·</span>
              <span>行車 {Math.ceil(plan.seconds / 60)} 分鐘</span>
              {validTime && <>
                <span className="tw:text-muted-foreground">·</span>
                <span className="tw:inline-flex tw:items-center tw:gap-1 tw:text-primary"><Clock size={12} aria-hidden />預計 {schedule.finish}</span>
              </>}
            </div>
          </div>
        </div>}
      </div>
    </fieldset>
    {!locked && <div className="tw:grid tw:gap-2 tw:border-t tw:border-border tw:pt-3.5" aria-live="polite">
      {status && <span role="status" className="tw:text-xs tw:font-medium tw:text-primary">{status}</span>}
      {error && <span role="alert" className="tw:text-xs tw:font-medium tw:text-destructive">{error}</span>}
      {plan && !validTime && <span role="alert" className="tw:text-xs tw:font-medium tw:text-destructive">請設定當日可完成的出發時間及停留時間（0–180 分鐘）。</span>}
      {changed && !plan && <span className="tw:text-xs tw:text-muted-foreground">只儲存手動站序，不保留舊的預計抵達時間及導航座標。</span>}
      <Button size="lg" className="tw:w-full tw:font-semibold tw:shadow-sm" disabled={busy || !changed || (!!plan && !validTime)} onClick={save}>{plan ? '確認配送順序' : '確認手動排序'}</Button>
    </div>}
  </>;
}
