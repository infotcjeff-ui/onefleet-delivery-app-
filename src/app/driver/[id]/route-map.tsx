import 'leaflet/dist/leaflet.css';
import { CircleMarker, MapContainer, Polyline, TileLayer, useMap } from 'react-leaflet';
import { useEffect } from 'react';
import type { Point } from '@/lib/driver-flow';

function Fit({ points }: { points: Point[] }) {
  const map = useMap();
  useEffect(() => {
    map.fitBounds(points.map(({ lat, lng }): [number, number] => [lat, lng]), { padding: [20, 20], maxZoom: 16 });
  }, [map, points]);
  return null;
}

export default function RouteMap({ points, waiting }: { points: Point[]; waiting: boolean }) {
  return <div className="tw:isolate tw:overflow-hidden tw:rounded-lg">
    <MapContainer className={waiting ? 'tw:h-[clamp(6rem,calc(100dvh-37rem),12rem)]' : 'tw:h-[clamp(5rem,calc(100dvh-44rem),11rem)]'} scrollWheelZoom={false} center={points[0]} zoom={15}>
      <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' />
      <Fit points={points} />
      <Polyline positions={points} />
      <CircleMarker center={points[0]} radius={5} />
      <CircleMarker center={points[points.length - 1]} radius={8} />
    </MapContainer>
  </div>;
}
