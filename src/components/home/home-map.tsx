import 'leaflet/dist/leaflet.css';
import { useEffect } from 'react';
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from 'react-leaflet';
import type { FleetVehicle } from '@/lib/console/vehicles';
import styles from './home.module.css';

export type Location = { plate: string; latitude: number; longitude: number; address: string };
export type Vehicle = FleetVehicle & { location?: Location };

function Viewport({ focus }: { focus?: Location }) {
  const map = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  useEffect(() => {
    if (focus) map.setView([focus.latitude, focus.longitude], Math.max(map.getZoom(), 15));
  }, [map, focus]);
  return null;
}

export default function HomeMap({ vehicles, selected, onSelect }: {
  vehicles: Vehicle[]; selected?: Vehicle; onSelect: (vehicle: Vehicle) => void;
}) {
  return <MapContainer className={styles.map} center={[22.35, 114.13]} zoom={10}>
    <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
    <Viewport focus={selected?.location} />
    {vehicles.map(v => v.location && <CircleMarker key={v.id} center={[v.location.latitude, v.location.longitude]}
      radius={selected?.id === v.id ? 11 : 8} pathOptions={{ color: '#fff', weight: 3, fillOpacity: 1, fillColor: selected?.id === v.id ? '#7446db' : '#285ac2' }}
      eventHandlers={{ click: () => onSelect(v) }}>
      <Tooltip key={String(selected?.id === v.id)} permanent={selected?.id === v.id} direction="top" offset={[0, -10]}>
        <strong>{v.plate}</strong> · {v.driver || '未指派'}<br />{v.type} {v.location.address}
      </Tooltip>
    </CircleMarker>)}
  </MapContainer>;
}
