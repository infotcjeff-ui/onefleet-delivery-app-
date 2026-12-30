import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useState } from 'react';
import { divIcon, type LatLngTuple } from 'leaflet';
import { MapContainer, Marker, Polyline, TileLayer, useMap } from 'react-leaflet';
import { Maximize2, MapPin, Clock, X } from 'lucide-react';

export type MapStop = {
  id: string;
  point: LatLngTuple;
  badge: string;
  label: string;
  subtitle?: string;
  address: string;
  eta?: string;
  isOrigin?: boolean;
};

const latLng = ([lng, lat]: LatLngTuple): LatLngTuple => [lat, lng];

function MapController({
  path,
  selectedStop,
  fitVersion,
}: {
  path: LatLngTuple[];
  selectedStop?: MapStop;
  fitVersion: number;
}) {
  const map = useMap();

  useEffect(() => {
    const syncAndFit = () => {
      map.invalidateSize({ animate: false });
      if (path.length > 0) {
        map.fitBounds(path, { padding: [32, 32], maxZoom: 16, animate: false });
      }
    };
    syncAndFit();
    const raf = requestAnimationFrame(syncAndFit);
    const t1 = window.setTimeout(syncAndFit, 150);
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    observer.observe(map.getContainer());
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      observer.disconnect();
    };
  }, [map, path, fitVersion]);

  useEffect(() => {
    if (!selectedStop) return;
    map.stop();
    map.setView(latLng(selectedStop.point), 15, { animate: false });
  }, [map, selectedStop]);

  return null;
}

function createPinIcon(badge: string, isOrigin: boolean, isSelected: boolean) {
  const size = isSelected ? 34 : 28;
  const bg = isOrigin ? '#0f766e' : isSelected ? '#1d4ed8' : '#1e293b';
  const ring = isSelected ? '0 0 0 4px rgba(29,78,216,0.28), 0 6px 14px rgba(15,23,42,0.35)' : '0 3px 8px rgba(15,23,42,0.28)';
  const fontSize = badge.length > 1 ? 11 : 13;

  return divIcon({
    className: '',
    html: `<div style="
      width:${size}px;
      height:${size}px;
      border-radius:9999px;
      background:${bg};
      color:#ffffff;
      border:2.5px solid #ffffff;
      box-shadow:${ring};
      display:flex;
      align-items:center;
      justify-content:center;
      font-weight:700;
      font-size:${fontSize}px;
      line-height:1;
      font-family:system-ui,-apple-system,sans-serif;
      transition:transform 0.15s ease;
      cursor:pointer;
      user-select:none;
      outline:none;
    ">${badge}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export default function PlannerMap({
  geometry,
  stops,
  selectedStopId,
  onSelectStop,
  height = 220,
}: {
  geometry: LatLngTuple[];
  stops: MapStop[];
  selectedStopId: string | null;
  onSelectStop: (id: string | null) => void;
  height?: number;
}) {
  const path = useMemo(() => geometry.map(latLng), [geometry]);
  const selectedStop = stops.find(s => s.id === selectedStopId);
  const [fitVersion, setFitVersion] = useState(0);

  function handleFitAll() {
    setFitVersion(v => v + 1);
    onSelectStop(null);
  }

  return (
    <div className="tw:relative tw:overflow-hidden tw:rounded-xl tw:border tw:border-border tw:shadow-sm">
      <MapContainer
        center={path[0]}
        zoom={12}
        scrollWheelZoom={true}
        style={{ height, width: '100%' }}
        className="tw:isolate tw:w-full"
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        />
        <MapController path={path} selectedStop={selectedStop} fitVersion={fitVersion} />
        <Polyline positions={path} pathOptions={{ color: '#ffffff', weight: 6, opacity: 0.85 }} />
        <Polyline positions={path} pathOptions={{ color: '#1e3a5f', weight: 3.5, opacity: 0.95 }} />
        {stops.map(stop => (
          <Marker
            key={stop.id}
            position={latLng(stop.point)}
            title={stop.isOrigin ? '出發地點' : `第 ${stop.badge} 站：${stop.label}`}
            zIndexOffset={stop.id === selectedStopId ? 1000 : stop.isOrigin ? 500 : 100}
            icon={createPinIcon(stop.badge, !!stop.isOrigin, stop.id === selectedStopId)}
            eventHandlers={{
              click: () => onSelectStop(stop.id),
            }}
          />
        ))}
      </MapContainer>

      <button
        type="button"
        onClick={handleFitAll}
        title="顯示全線"
        className="tw:absolute tw:top-2.5 tw:right-2.5 tw:z-[400] tw:inline-flex tw:cursor-pointer tw:items-center tw:gap-1 tw:rounded-lg tw:border tw:border-border/80 tw:bg-background/95 tw:px-2.5 tw:py-1.5 tw:text-xs tw:font-medium tw:text-foreground tw:shadow-sm tw:backdrop-blur tw:transition-colors hover:tw:bg-muted"
      >
        <Maximize2 size={13} aria-hidden />
        <span>顯示全線</span>
      </button>

      {selectedStop && (
        <div
          role="region"
          aria-label="已選站點詳情"
          className="tw:absolute tw:inset-x-2.5 tw:bottom-2.5 tw:z-[400] tw:grid tw:gap-1.5 tw:rounded-xl tw:border tw:border-border tw:bg-background/95 tw:p-3 tw:shadow-lg tw:backdrop-blur"
        >
          <div className="tw:flex tw:items-start tw:justify-between tw:gap-2">
            <div className="tw:flex tw:min-w-0 tw:items-center tw:gap-2">
              <span
                className="tw:inline-flex tw:size-6 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-full tw:text-xs tw:font-bold"
                style={{ backgroundColor: selectedStop.isOrigin ? '#0f766e' : '#1d4ed8', color: '#ffffff' }}
              >
                {selectedStop.badge}
              </span>
              <strong className="tw:truncate tw:text-sm tw:font-semibold tw:text-foreground">
                {selectedStop.label}
              </strong>
              {selectedStop.eta && (
                <span className="tw:inline-flex tw:shrink-0 tw:items-center tw:gap-1 tw:rounded-full tw:bg-primary/10 tw:px-2 tw:py-0.5 tw:text-[11px] tw:font-medium tw:text-primary">
                  <Clock size={11} aria-hidden />
                  預計 {selectedStop.eta}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleFitAll}
              aria-label="關閉站點詳情"
              className="tw:inline-flex tw:size-6 tw:shrink-0 tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-md tw:text-muted-foreground tw:transition-colors hover:tw:bg-muted hover:tw:text-foreground"
            >
              <X size={14} aria-hidden />
            </button>
          </div>
          {selectedStop.subtitle && (
            <div className="tw:truncate tw:font-mono tw:text-[11px] tw:text-muted-foreground">
              {selectedStop.subtitle}
            </div>
          )}
          <div className="tw:flex tw:items-start tw:gap-1.5 tw:text-xs tw:text-foreground/90">
            <MapPin size={13} className="tw:mt-0.5 tw:shrink-0 tw:text-muted-foreground" aria-hidden />
            <span className="tw:wrap-anywhere">{selectedStop.address}</span>
          </div>
        </div>
      )}
    </div>
  );
}
