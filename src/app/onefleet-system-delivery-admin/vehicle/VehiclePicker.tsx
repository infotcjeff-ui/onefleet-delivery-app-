'use client';
import { useEffect, useState } from 'react';
import { fleetApi } from '@/lib/fleet-client';
import styles from './record.module.css';

type Option = { id:string; name:string };
type Vehicle = { id:string; tenantId:string; tenantName:string; licensePlate:string; make:string; model:string };
const label = (v:Partial<Vehicle>) => [v.licensePlate,v.make,v.model].filter(Boolean).join(' · ');
const pick = (value:unknown) => typeof value === 'string' ? value : '';

export function VehiclePicker({value,locked,onChange,errors}:{
  value:Record<string,unknown>; locked:boolean; onChange:(next:Record<string,unknown>)=>void; errors:Record<string,string>;
}) {
  const [tenants,setTenants]=useState<Option[]>([]);
  const [query,setQuery]=useState('');
  const [version,retry]=useState(0);
  const [initial,setInitial]=useState<Vehicle>();
  const [setup,setSetup]=useState<{key:string;error:string}|null>(null);
  const [vehicleResult,setVehicleResult]=useState<{key:string;items:Vehicle[];error:string}|null>(null);
  const tenantId=pick(value.tenantId) || initial?.tenantId || '';
  const vehicleId=pick(value.vehicleId) || initial?.id || '';
  const setupKey=String(version);
  const vehiclesKey=`${tenantId}:${version}`;
  const waiting=!locked && setup?.key !== setupKey;
  const vehicles=!locked && vehicleResult?.key === vehiclesKey ? vehicleResult.items : [];
  const error=(setup?.key === setupKey ? setup.error : '') || (vehicleResult?.key === vehiclesKey ? vehicleResult.error : '');
  useEffect(()=>{
    if(locked)return;
    let active=true;
    const key=String(version);
    const preselected=new URLSearchParams(location.search).get('vehicleId');
    Promise.all([
      fleetApi<{tenants:Option[]}>('/api/fleet/options'),
      preselected && !value.tenantId ? fleetApi<Vehicle>('/api/fleet/vehicles/'+encodeURIComponent(preselected)):undefined
    ]).then(([opts,vehicle])=>{
      if(!active)return;
      setTenants(opts.tenants);
      const tenant=opts.tenants.find(t=>t.id===new URLSearchParams(location.search).get('tenantId'));
      if(!vehicle && !value.tenantId && tenant) onChange({...value,tenantId:tenant.id,tenantName:tenant.name});
      if(vehicle){setInitial(vehicle);onChange({...value,vehicleId:vehicle.id,licensePlate:vehicle.licensePlate,tenantId:vehicle.tenantId,tenantName:vehicle.tenantName,requestId:crypto.randomUUID()});}
      setSetup({key,error:''});
    }).catch(e=>{if(active)setSetup({key,error:e.message});});
    return ()=>{active=false;};
  },[locked,version]);
  useEffect(()=>{
    if(locked||!tenantId)return;
    let active=true;
    const key=`${tenantId}:${version}`;
    fleetApi<{items:Vehicle[]}>('/api/fleet/vehicles?all=1&tenantId='+encodeURIComponent(tenantId))
      .then(({items})=>{if(active)setVehicleResult({key,items,error:''});})
      .catch(e=>{if(active)setVehicleResult({key,items:[],error:e.message});});
    return ()=>{active=false;};
  },[locked,tenantId,version]);
  const select=(tenant:string,vehicle:string)=>{
    setInitial(undefined);setQuery('');
    onChange({...value,tenantId:tenant,vehicleId:vehicle,licensePlate:vehicles.find(v=>v.id===vehicle)?.licensePlate,tenantName:tenants.find(t=>t.id===tenant)?.name,
      documentPath:undefined,documentId:undefined,documentMimeType:undefined,file:undefined,requestId:crypto.randomUUID()});
  };
  const filtered=vehicles.filter(v=>v.id===vehicleId||label(v).toLowerCase().includes(query.trim().toLowerCase()));
  return <div className={styles.grid}>
    <label data-field="tenantId">所屬機構 *
      {locked?<input className={styles.input} readOnly value={pick(value.tenantName)}/>:<select className={styles.input} disabled={waiting} value={tenantId} onChange={e=>select(e.target.value,'')}>
        <option value="">{waiting?'載入中…':'請選擇機構'}</option>{tenants.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
      </select>}
      {errors.tenantId&&<span className={styles.inlineError}>{errors.tenantId}</span>}
    </label>
    {!locked&&<label>搜尋車輛<input type="search" className={styles.input} disabled={!tenantId||waiting} placeholder="車牌、品牌或型號" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
    <label data-field="vehicleId">車輛 *
      {locked?<input className={styles.input} readOnly value={label({licensePlate:pick(value.licensePlate),make:pick(value.make),model:pick(value.model)})}/>:<select className={styles.input} value={vehicleId} disabled={!tenantId||waiting} onChange={e=>select(tenantId,e.target.value)}>
        <option value="">{tenantId&&!filtered.length?'沒有相符車輛':'請選擇車輛'}</option>
        {filtered.map(v=><option key={v.id} value={v.id}>{label(v)}</option>)}
      </select>}
      {errors.vehicleId&&<span className={styles.inlineError}>{errors.vehicleId}</span>}
    </label>
    {error&&<div role="alert" className={styles.inlineError}>{error} <button type="button" className="console-button" onClick={()=>retry(i=>i+1)}>重試</button></div>}
  </div>;
}
