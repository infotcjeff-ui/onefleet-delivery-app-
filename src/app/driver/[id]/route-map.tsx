'use client';

import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet';
import { useEffect, useMemo } from 'react';
import type { Point } from '@/lib/driver-flow';

const ROUTE_ANIMATION_CSS = `
@keyframes onefleet-route-dash {
  to {
    stroke-dashoffset: -28;
  }
}
.onefleet-route-animated {
  animation: onefleet-route-dash 1.2s linear infinite;
}
.onefleet-pin {
  background: transparent;
  border: 0;
}
`;

function createPinIcon(label: string, color: string) {
  return L.divIcon({
    className: 'onefleet-pin',
    iconSize: [28, 36],
    iconAnchor: [14, 34],
    tooltipAnchor: [0, -32],
    html: `<svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 2px 4px rgba(0,0,0,0.3))">
      <path d="M14 0C6.268 0 0 6.268 0 14c0 9.625 14 22 14 22s14-12.375 14-22C28 6.268 21.732 0 14 0Z" fill="${color}"/>
      <circle cx="14" cy="13.5" r="9.5" fill="white"/>
      <text x="14" y="17.5" text-anchor="middle" font-size="11" font-weight="700" fill="${color}" font-family="system-ui, -apple-system, sans-serif">${label}</text>
    </svg>`,
  });
}

function Fit({ points }: { points: Point[] }) {
  const map = useMap();
  useEffect(() => {
    if (!points.length) return;
    if (points.length === 1) {
      map.setView([points[0].lat, points[0].lng], 15);
      return;
    }
    map.fitBounds(points.map(({ lat, lng }): [number, number] => [lat, lng]), { padding: [28, 28], maxZoom: 16 });
  }, [map, points]);
  return null;
}

export default function RouteMap({
  points = [],
  origin,
  destination,
  route,
  waiting,
}: {
  points?: Point[];
  origin?: Point;
  destination?: Point;
  route?: Point[];
  waiting: boolean;
}) {
  const originIcon = useMemo(() => createPinIcon('起', '#2563eb'), []);
  const destIcon = useMemo(() => createPinIcon('終', '#dc2626'), []);

  const fitPoints = useMemo(() => {
    const all: Point[] = [];
    if (origin) all.push(origin);
    if (destination) all.push(destination);
    if (route?.length) all.push(...route);
    else if (points.length) all.push(...points);
    return all;
  }, [origin, destination, route, points]);

  const center = fitPoints[0] ?? { lat: 22.3193, lng: 114.1694 };

  return (
    <div className="tw:isolate tw:overflow-hidden tw:rounded-lg">
      <style>{ROUTE_ANIMATION_CSS}</style>
      <MapContainer
        className={waiting ? 'tw:h-[clamp(8rem,calc(100dvh-34rem),14rem)]' : 'tw:h-[clamp(6rem,calc(100dvh-42rem),12rem)]'}
        scrollWheelZoom={false}
        center={center}
        zoom={14}
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        />
        <Fit points={fitPoints} />
        {!!route?.length && (
          <>
            <Polyline
              positions={route}
              pathOptions={{ color: '#2563eb', weight: 6, opacity: 0.25, lineCap: 'round', lineJoin: 'round' }}
            />
            <Polyline
              positions={route}
              pathOptions={{
                color: '#2563eb',
                weight: 4,
                opacity: 0.95,
                dashArray: '8 6',
                lineCap: 'round',
                lineJoin: 'round',
                className: 'onefleet-route-animated',
              }}
            />
          </>
        )}
        {!route?.length && !!points.length && (
          <>
            <Polyline positions={points} pathOptions={{ color: '#2563eb', weight: 4, opacity: 0.85 }} />
            {!origin && <CircleMarker center={points[0]} radius={5} />}
            {!destination && <CircleMarker center={points[points.length - 1]} radius={8} pathOptions={{ color: 'var(--tw-color-destructive)' }} />}
          </>
        )}
        {origin && (
          <Marker position={origin} icon={originIcon}>
            <Tooltip direction="top">起點</Tooltip>
          </Marker>
        )}
        {destination && (
          <Marker position={destination} icon={destIcon}>
            <Tooltip direction="top">終點</Tooltip>
          </Marker>
        )}
      </MapContainer>
    </div>
  );
}
