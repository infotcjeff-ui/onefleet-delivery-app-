'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { Search, Truck, X } from 'lucide-react';
import { loadFleet, type FleetVehicle } from '@/lib/console/vehicles';
import { DISPATCH_STATUSES, dispatchStatusClass, fetchDispatchDetail, isCompletedStatus, isPendingStatus, isTransitStatus, mergeDispatchRows, podEvidence, readLocalRows, type DispatchDetail, type DispatchRecord } from '@/lib/console/dispatch-sync';
import { dispatchRequest } from '@/lib/driver-flow';
import type { Location, Vehicle } from './home-map';
import s from './home.module.css';

const HomeMap = dynamic(() => import('./home-map'), { ssr: false, loading: () => <p className={s.empty}>載入香港地圖…</p> });
type Row = DispatchRecord;
const normalize = (value: string) => value.replace(/\s/g, '').toLowerCase();
const money = new Intl.NumberFormat('zh-HK', { style: 'currency', currency: 'HKD', currencyDisplay: 'code' });

function quantities(row: Row, unit: string) {
  const items = row.items?.filter(item => item.unit === unit);
  return items?.length ? items.reduce((total, item) => total + Number(item.quantity), 0) : '—';
}

function fields(row: Row, vehicle?: FleetVehicle) {
  return [row.id, row.dispatchDate, vehicle?.plate || row.plate, vehicle?.type, row.driver, row.pickupAddress || row.sender,
    row.address, quantities(row, '板'), quantities(row, '件'), typeof row.cod === 'number' ? money.format(row.cod) : null, row.status];
}
const columns = ['配送單號', '日期', '車牌', '車型', '司機', '起點', '終點', '板數', '件數', 'COD', '狀態'];

function Filter({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
  return <label className={s.filter}><Search size={16} /><input type="search" aria-label={label} placeholder={label} value={value} onChange={e => change(e.target.value)} /></label>;
}

function Pod({ id, vehicle, close }: { id: string; vehicle?: FleetVehicle; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<DispatchDetail>();
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    let active = true;
    fetchDispatchDetail(id).then(data => { if (active) setDetail(data); }).catch(e => { if (active) setError(e instanceof Error ? e.message : '無法讀取簽收資料'); });
    return () => { active = false; };
  }, [id]);
  const evidence = podEvidence(detail);
  const images: [string, string | undefined][] = [['取貨照片', evidence.pickup], ['卸貨照片', evidence.completion], ['收貨人簽名', evidence.signature]];
  return <dialog className={s.pod} ref={dialog} onClose={close} aria-label="電子簽收單">
    <div className={s.heading}><h2>電子簽收單 POD</h2><button aria-label="關閉" onClick={() => dialog.current?.close()}><X size={20} /></button></div>
    {!detail && !error && <p>載入簽收資料…</p>}
    {error && <p role="alert">{error}</p>}
    {detail && <>
      {fields(detail as Row, vehicle).map((value, i) => <p key={columns[i]}><span>{columns[i]}</span>{value ?? '—'}</p>)}
      <p><span>取貨時間</span>{detail.pickedUpAt || detail.events?.pickup?.at ? new Date(detail.pickedUpAt || detail.events!.pickup!.at).toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong' }) : '—'}</p>
      <p><span>送達時間</span>{evidence.deliveredAt ? new Date(evidence.deliveredAt).toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong' }) : '—'}</p>
      <p><span>簽收時間</span>{evidence.signedAt ? new Date(evidence.signedAt).toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong' }) : '—'}</p>
      {images.map(([title, src]) => <section key={title}><h3>{title}</h3>{src ? <img alt={title} src={src} /> : '目前沒有可讀取的紀錄'}</section>)}
    </>}
  </dialog>;
}

const hongKongDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit' });

export default function HomeDashboard({ ordersOnly = false }: { ordersOnly?: boolean }) {
  const [period, setPeriod] = useState<'today' | 'past'>('today');
  const [fleet, setFleet] = useState<FleetVehicle[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [fleetMessage, setFleetMessage] = useState('載入車輛…');
  const [gpsError, setGpsError] = useState(false);
  const [message, setMessage] = useState('載入配送單…');
  const [vehicleQuery, setVehicleQuery] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('全部');
  const [admin, setAdmin] = useState(false);
  const [selected, select] = useState<Vehicle>();
  const [podId, setPodId] = useState<string>();

  useEffect(() => {
    fetch('/api/auth/session', { cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(session => setAdmin(session?.role === 'Admin'))
      .catch(() => setAdmin(false));
  }, []);

  useEffect(() => {
    let active = true;
    let busy = false;
    async function refresh() {
      if (busy || document.hidden) return;
      busy = true;
      const gps = ordersOnly ? null : fetch('/api/gps/locations', { cache: 'no-store' }).then(async response => {
        if (!response.ok) throw Error();
        const data = await response.json();
        if (active) { setLocations(data.locations ?? []); setGpsError(false); }
      }).catch(() => { if (active) setGpsError(true); });
      const orders = dispatchRequest<{ jobs: Row[] }>().catch(() => null).then(result => {
        if (!active) return;
        // Server is the source of truth; local-only rows are merged, never seeded.
        const merged = mergeDispatchRows(result?.jobs ?? [], readLocalRows());
        setRows(merged.sort((a, b) => (b.dispatchDate || '').localeCompare(a.dispatchDate || '') || (a.time || '').localeCompare(b.time || '')));
        setMessage(result ? '' : '同步失敗，暫只顯示本機配送單');
      });
      await Promise.allSettled([gps, orders]);
      busy = false;
    }
    function reload() {
      void loadFleet().then(data => {
        if (active) { setFleet(data); setFleetMessage(''); }
      }).catch(() => { if (active) setFleetMessage('車輛資料載入失敗'); });
      void refresh();
    }
    reload();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', reload);
    window.addEventListener('storage', reload);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', reload);
      window.removeEventListener('storage', reload);
    };
  }, [ordersOnly]);

  const positions = new Map(locations.filter(p => p.plate && (p.latitude || p.longitude)).map(p => [normalize(p.plate), p]));
  const vehicles = fleet.map(v => ({ ...v, location: positions.get(normalize(v.gpsPlateNumber || v.plate)) }));
  const visible = vehicles.filter(v => normalize(`${v.plate} ${v.driver}`).includes(normalize(vehicleQuery)));
  const byId = new Map(fleet.map(v => [v.id, v]));
  const today = hongKongDate.format(new Date());
  const orders = rows.filter(row => {
    if (ordersOnly && !(period === 'today' ? row.dispatchDate === today : row.dispatchDate < today)) return false;
    if (statusFilter !== '全部' && row.status !== statusFilter) return false;
    return normalize(fields(row, byId.get(row.vehicleId ?? '')).join(' ')).includes(normalize(query));
  });
  const stats = { pending: rows.filter(row => isPendingStatus(row.status)).length, transit: rows.filter(row => isTransitStatus(row.status)).length, done: rows.filter(row => isCompletedStatus(row.status)).length };

  return <div className={s.dashboard}>
    {!ordersOnly && <div className={s.top}>
      <section className={s.card} aria-label="香港車輛位置">
        <HomeMap vehicles={vehicles} selected={selected} onSelect={v => { select(v); setVehicleQuery(''); }} />
      </section>
      <section className={`${s.card} ${s.fleet}`}>
        <div className={s.heading}><h2>車輛監控</h2><span>{visible.length} 輛</span></div>
        <Filter label="搜尋車牌或司機" value={vehicleQuery} change={setVehicleQuery} />
        {gpsError && <p className={s.warning}>GPS 暫時無法更新{locations.length ? '，顯示上次位置' : ''}</p>}
        <div className={s.list}>
          {visible.map(v => <button key={v.id} aria-pressed={selected?.id === v.id} onClick={() => select({ ...v })}>
            <Truck size={19} /><span><strong>{v.plate}</strong> {[v.type, v.driver].filter(Boolean).join(' · ')}
              <small>{v.location ? v.location.address || '已定位' : '未定位'}</small></span>
          </button>)}
          {(fleetMessage || !visible.length) && <p className={s.empty}>{fleetMessage || (vehicleQuery ? '找不到相符車輛' : '暫無車輛')}</p>}
        </div>
      </section>
    </div>}
    <section className={s.card}>
      <div className={s.heading}><h2>配送單列表</h2><Filter label="搜尋配送單" value={query} change={setQuery} /></div>
      <div className={s.periods} role="group" aria-label="配送篩選">
        {ordersOnly && <><button type="button" aria-pressed={period === 'today'} onClick={() => setPeriod('today')}>今天</button>
        <button type="button" aria-pressed={period === 'past'} onClick={() => setPeriod('past')}>過往</button></>}
        <span aria-live="polite">待處理 {stats.pending} · 運送中 {stats.transit} · 待簽收 {rows.filter(row => row.status === '已送達').length} · 已簽收 {stats.done}</span>
        <select aria-label="狀態篩選" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          {DISPATCH_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}
        </select>
      </div>
      {message && <p className={s.warning}>{message}</p>}
      <div className={s.scroll}><table>
        <thead><tr>{[...columns, 'POD'].map(title => <th key={title}>{title}</th>)}</tr></thead>
        <tbody>{orders.map(row => <tr key={row.id}>
          {fields(row, byId.get(row.vehicleId ?? '')).map((value, i) => <td key={columns[i]}>{i === columns.length - 1 ? <span className={`status-pill ${dispatchStatusClass(row.status)}`}>{value ?? '—'}</span> : value ?? '—'}</td>)}
          <td>{isCompletedStatus(row.status) ? (admin ? <button onClick={() => setPodId(row.id)}>查看</button> : '僅管理員可查看') : '—'}</td>
        </tr>)}</tbody>
      </table></div>
      {!orders.length && !message && <p className={s.empty}>{query || statusFilter !== '全部' ? '找不到相符配送單' : '暫無配送單'}</p>}
    </section>
    {podId && <Pod id={podId} vehicle={byId.get(rows.find(row => row.id === podId)?.vehicleId ?? '')} close={() => setPodId(undefined)} />}
  </div>;
}
