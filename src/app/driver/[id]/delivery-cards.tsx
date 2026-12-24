import dynamic from 'next/dynamic';
import { Camera, Check, CheckCircle2, Clock, MapPin, Navigation, Package, Phone, Truck, UserRound } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { SectionTitle, typography } from './typography';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { stages, type Detail, type Stage } from '@/lib/driver-flow';
import type { DeliveryItem } from '@/lib/console/deliveries';
import { formatTime } from '../flow';

const RouteMap = dynamic(() => import('./route-map'), { ssr: false });
const steps = [
  ['取貨', 'PICKUP', Package], ['待配送', 'WAITING', Clock], ['配送中', 'IN TRANSIT', Truck],
  ['送達', 'DELIVERED', MapPin], ['完成', 'COMPLETED', CheckCircle2],
] as const;
export const primary = 'tw:bg-delivery tw:enabled:hover:bg-delivery-hover tw:rounded-lg tw:py-3';
export const panel = 'tw:grid tw:grid-cols-1 tw:gap-2 tw:rounded-lg tw:border-delivery-line tw:px-4 tw:py-3 tw:sm:px-4 tw:sm:py-3 tw:[@media(max-height:740px)]:py-2 tw:[@media(max-height:740px)]:gap-1';

export function Progress({ stage, view, select }: { stage: Stage; view: Stage; select: (stage: Stage) => void }) {
  const complete = stage === 'completed';
  return <nav aria-label="配送階段" className="tw:grid tw:grid-cols-5 tw:gap-1 tw:py-0.5">
    {stages.map((key, index) => {
      const [name, english, Icon] = steps[index];
      const selected = view === key;
      const reached = index <= stages.indexOf(stage);
      return <button type="button" key={key} disabled={!complete} aria-current={key === stage ? 'step' : undefined}
        aria-pressed={selected} onClick={() => select(key)} className={cn(
          'tw:focus-ring tw:flex tw:min-w-0 tw:flex-col tw:items-center tw:gap-0.5 tw:rounded-lg tw:border-0 tw:px-0 tw:py-1.5 tw:enabled:cursor-pointer tw:disabled:opacity-100',
          selected ? 'tw:bg-delivery-active tw:text-accent-foreground tw:ring-2 tw:ring-delivery-ring' : reached ? 'tw:bg-success-soft/60 tw:text-success' : 'tw:bg-delivery-bg tw:text-delivery-pending')}>
        <span className={cn('tw:grid tw:size-7 tw:place-items-center tw:rounded-full', selected ? 'tw:bg-delivery-current tw:text-card' : reached ? 'tw:bg-delivery-done tw:text-card' : 'tw:bg-border')}>
          {reached && !selected ? <Check size={20} /> : <Icon size={20} />}
        </span>
        <strong className="tw:text-sm">{key === 'completed' && complete ? '已完成' : name}</strong>
        <span lang="en" className={cn('tw:text-stage! tw:leading-3 tw:font-medium tw:whitespace-nowrap tw:max-sm:tracking-tight tw:max-[370px]:tracking-tighter', selected && 'tw:text-delivery-current', !selected && reached && 'tw:text-delivery-done')}>{english}</span>
      </button>;
    })}
  </nav>;
}

export function Items({ job }: { job: Detail }) {
  return job.items.map((item, index) => {
    // actualQuantity is supplied by the server once the pickup count differs.
    const actual = (item as DeliveryItem & { actualQuantity?: number }).actualQuantity;
    return <div key={index} className="tw:flex tw:items-center tw:gap-2 tw:rounded-lg tw:bg-delivery-bg tw:px-2 tw:py-1">
    {item.imageUrl || item.image ? (
      <img src={item.imageUrl || item.image} alt={item.name} className="tw:size-14 tw:shrink-0 tw:rounded-md tw:object-contain" />
    ) : <Package className="tw:shrink-0 tw:text-delivery-package" size={18} />}
    <span className={cn(typography.value, 'tw:flex-1')}>{item.name}{'sku' in item && typeof item.sku === 'string' && <code className={cn(typography.label, 'tw:block')}>{item.sku}</code>}</span>
    <span className={cn(typography.value, 'tw:text-right')}>× {item.quantity}{item.unit}
      {typeof actual === 'number' && actual !== item.quantity && <span className={cn(typography.label, 'tw:block tw:text-warning')}>實際 {actual}{item.unit}</span>}
    </span>
  </div>;
  });
}

export function Telephone({ number }: { number?: string }) {
  return number ? <a href={`tel:${number}`} className={cn(typography.value, 'tw:focus-ring tw:inline-flex tw:items-center tw:gap-1 tw:text-delivery')}><Phone size={15} />{number}</a> : null;
}

export function NavigationLink({ address }: { address?: string }) {
  return address ? <Button asChild variant="ghost" className="tw:justify-self-start tw:rounded-full tw:bg-delivery-line tw:py-2 tw:font-medium">
    <a target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`}><Navigation size={16} className="tw:text-delivery" />Google 地圖導航</a>
  </Button> : null;
}

export function Shipment({ job, view }: { job: Detail; view: Stage }) {
  const pickup = view === 'pickup' || view === 'awaiting_transit';
  const address = pickup ? job.pickupAddress : job.address;
  const waiting = view === 'awaiting_transit';
  const history = [ ['取貨', job.pickedUpAt], ['開始運輸', job.transitStartedAt], ['送達', job.deliveredAt], ['簽收', job.signedAt || job.completedAt] ];
  return <>
    {job.driver && <Card className={cn(panel, 'tw:flex tw:items-center tw:flex-wrap')}>
      <span className="tw:grid tw:size-7 tw:place-items-center tw:rounded-full tw:bg-delivery-active tw:text-delivery"><UserRound size={20} /></span>
      <div className="tw:flex tw:flex-1 tw:flex-wrap tw:items-center tw:gap-x-2"><span className={typography.label}>已指派司機</span><span className={typography.value}>{job.driverName || job.driver}</span></div>
      <Telephone number={job.driverPhone} />
    </Card>}
    {(view === 'pickup' || view === 'completed') && <Card className={panel}>
      <SectionTitle>貨品資料</SectionTitle>
      {(job.sender || job.pickupAddress) && <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-x-2 tw:rounded-lg tw:bg-delivery-bg tw:px-2 tw:py-1">
        <span className={typography.label}>取貨倉庫 / 出貨地</span>
        <span className={typography.label}>{job.sender || job.pickupAddress}</span>
        {job.sender && job.pickupAddress && <span className={typography.label}>{job.pickupAddress}</span>}
      </div>}
      <Items job={job} />
    </Card>}
    <Card className={panel}>
      <SectionTitle>{pickup ? '取貨' : view === 'signature' ? '客戶簽收' : '送達'}</SectionTitle>
      {address && <div className={cn(typography.value, 'tw:flex tw:gap-2')}><MapPin className="tw:shrink-0 tw:text-delivery" size={20} />{address}</div>}
      <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-1">
        <div className={cn(pickup ? typography.label : typography.value, 'tw:flex tw:flex-wrap tw:items-center tw:gap-2')}>{pickup ? job.sender : job.recipient}<Telephone number={pickup ? job.pickupPhone : job.phone} /></div>
        <NavigationLink address={address} />
      </div>
    </Card>
    {(waiting || view === 'in_transit' || view === 'completed') && <Card className={panel}>
      <div className="tw:flex tw:items-center tw:justify-between"><SectionTitle>配送路線</SectionTitle>
        {waiting ? <Badge tone="warning">待出發</Badge> : view === 'completed' ? <Badge tone="success">已完成</Badge> : <Badge tone="info">配送中</Badge>}
      </div>
      {!!job.track?.length && <RouteMap points={job.track} waiting={waiting} />}
      <div className={cn(typography.value, 'tw:grid tw:grid-cols-2 tw:gap-2')}>
        <span><span className={typography.label}>起點 · </span>{job.pickupAddress || job.sender}</span>
        <span><span className={typography.label}>終點 · </span>{job.address || job.recipient}</span>
      </div>
      {waiting && <NavigationLink address={job.address} />}
      {!waiting && <><SectionTitle>配送歷程</SectionTitle>
        <div className="tw:grid tw:grid-cols-2 tw:gap-x-2 tw:gap-y-1 tw:sm:grid-cols-4">
          {history.map(([name, time]) => time && <div key={name} className={typography.label}>
            {name}<time className="tw:block" dateTime={time}>{formatTime(time)}</time>
          </div>)}
        </div>
      </>}
    </Card>}
  </>;
}

export function ActionCard({ stage, busy, error, beat, onAction }: { stage: Stage; busy: boolean; error: string; beat: string; onAction: () => void }) {
  if (stage === 'completed' || stage === 'signature') return null;
  const waiting = stage === 'awaiting_transit';
  const name = stage === 'pickup' ? '取貨' : '送達';
  return <Card className={panel}>
    <SectionTitle className="tw:flex tw:items-center tw:gap-2">{waiting ? <Truck size={20} /> : <Camera size={20} />}{waiting ? '準備出發' : name}</SectionTitle>
    <span className={typography.label}>{waiting ? '確認送達地址後開始運輸，沒有定位也可繼續。' : stage === 'pickup' ? '抵達取貨點後拍照，系統會記錄時間，定位可用時一併保存。' : '配送期間請保持頁面開啟以更新 GPS，抵達後請拍照確認送達。'}</span>
    {stage === 'in_transit' && <span role="status" className={typography.label}>{beat}</span>}
    {error && <span role="alert" className={cn(typography.label, 'tw:text-destructive')}>{error}</span>}
    <Button size="lg" className={primary} disabled={busy} onClick={onAction}>{busy ? '處理中…' : waiting ? '開始運輸' : `拍照確認${name}`}</Button>
  </Card>;
}
