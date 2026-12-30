"use client";

import { useEffect } from "react";
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { LatLngExpression } from "leaflet";

type Point = { id: string; label: string; lat: number; lng: number; driver: string; status: string; plate: string };
type TrackPoint = { latitude: number; longitude: number; timestamp: string; speed: number | null };
function MapSizeFix() {
  const map = useMap();
  useEffect(() => {
    const sync = () => map.invalidateSize({ animate: false, pan: false });
    const observer = new ResizeObserver(sync);
    observer.observe(map.getContainer());
    sync();
    const raf = window.requestAnimationFrame(sync);
    const t1 = window.setTimeout(sync, 150);
    const t2 = window.setTimeout(sync, 450);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [map]);
  return null;
}
function FitPoints({ points }: { points: Point[] }) { const map = useMap(); useEffect(() => { if (points.length === 1) map.flyTo([points[0].lat, points[0].lng], 14, { duration: 0.4 }); else if (points.length > 1) map.flyToBounds(L.latLngBounds(points.map((point) => [point.lat, point.lng] as [number, number])), { padding: [35, 35], maxZoom: 14, duration: 0.4 }); }, [map, points]); return null; }
export default function OverviewMap({ points, selectedId, onSelect, simpleTiles, track }: { points: Point[]; selectedId: string; onSelect: (id: string) => void; simpleTiles: boolean; track: TrackPoint[] }) {
  const center: LatLngExpression = [22.3193, 114.1694];
  return <MapContainer center={center} zoom={11} scrollWheelZoom className="overview-leaflet"><TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url={simpleTiles ? "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png" : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"} keepBuffer={4} updateWhenIdle={false}/><MapSizeFix/><FitPoints points={points}/>
    {track.length > 1 && <Polyline positions={track.map((point) => [point.latitude, point.longitude] as [number, number])} pathOptions={{ color: "#2563eb", weight: 4, opacity: 0.82 }} />}
    {points.map((point) => <CircleMarker key={point.id} center={[point.lat, point.lng]} radius={selectedId === point.id ? 10 : 7} eventHandlers={{ click: () => onSelect(point.id) }} pathOptions={{ color: "#fff", weight: 2, fillColor: selectedId === point.id ? "#2563eb" : "#7c3aed", fillOpacity: 1 }}><Popup><strong>{point.plate} · {point.driver}</strong><br/>{point.status}<br/>{point.label}</Popup></CircleMarker>)}
  </MapContainer>;
}
