'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { Loader2, Navigation, Route } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Detail, Point } from '@/lib/driver-flow';

const RouteMap = dynamic(() => import('./route-map'), { ssr: false });

type LngLat = [number, number];

type RoutePlan = {
  origin: Point;
  destination: Point;
  route: Point[];
  meters: number;
  seconds: number;
  originLngLat: LngLat;
  destLngLat: LngLat;
};

async function locateViaOSM(address: string, signal: AbortSignal): Promise<LngLat | null> {
  const candidates = [address, address.replace(/^香港/, '').trim()].filter(Boolean);
  for (const query of candidates) {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=hk&q=${encodeURIComponent(query)}`;
      const res = await fetch(url, {
        headers: { 'Accept-Language': 'zh-HK,zh-TW,en' },
        signal,
      });
      if (!res.ok) continue;
      const list = (await res.json().catch(() => null)) as Array<{ lon?: string; lat?: string }> | null;
      const first = list?.[0];
      if (first?.lon && first?.lat) {
        const lng = Number(first.lon);
        const lat = Number(first.lat);
        if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

async function locateAddress(address: string, signal: AbortSignal): Promise<LngLat | null> {
  try {
    const res = await fetch('/api/dispatch/locate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address }),
      signal,
    });
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as { points?: Array<{ point: LngLat }> } | null;
      if (data?.points?.[0]?.point) return data.points[0].point;
    }
  } catch {
    // Fall back to OpenStreetMap Nominatim
  }
  return locateViaOSM(address, signal);
}

async function routeViaOSRM(origin: LngLat, dest: LngLat, signal: AbortSignal): Promise<{ route: Point[]; meters: number; seconds: number } | null> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${origin[0]},${origin[1]};${dest[0]},${dest[1]}?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      routes?: Array<{ geometry?: { coordinates?: LngLat[] }; distance?: number; duration?: number }>;
    } | null;
    const first = data?.routes?.[0];
    if (!first) return null;
    const coords = Array.isArray(first.geometry?.coordinates) ? first.geometry!.coordinates! : [];
    return {
      route: coords.map(([lng, lat]) => ({ lat, lng })),
      meters: first.distance ?? 0,
      seconds: first.duration ?? 0,
    };
  } catch {
    return null;
  }
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} 公尺`;
  return `${(meters / 1000).toFixed(1)} 公里`;
}

function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} 分鐘`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} 小時 ${m} 分鐘` : `${h} 小時`;
}

export default function RecommendedRoute({
  job,
  waiting,
  past,
  destination,
}: {
  job: Detail;
  waiting: boolean;
  past: boolean;
  destination?: string;
}) {
  const [plan, setPlan] = useState<RoutePlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const pickupAddress = job.pickupAddress?.trim() || '';
  const dropoffAddress = job.address?.trim() || '';
  const routePointLng = job.routePoint?.[0];
  const routePointLat = job.routePoint?.[1];

  useEffect(() => {
    if (!pickupAddress && !dropoffAddress) return;
    const controller = new AbortController();
    let active = true;

    async function load() {
      setLoading(true);
      setError('');
      try {
        const originLngLat = pickupAddress ? await locateAddress(pickupAddress, controller.signal) : null;
        const destLngLat: LngLat | null =
          typeof routePointLng === 'number' && typeof routePointLat === 'number'
            ? [routePointLng, routePointLat]
            : dropoffAddress
              ? await locateAddress(dropoffAddress, controller.signal)
              : null;

        if (!active) return;

        if (!originLngLat || !destLngLat) {
          setError('未能解析完整起終點座標，請直接使用 Google 地圖導航。');
          setPlan(null);
          return;
        }

        let route: Point[] = [];
        let meters = 0;
        let seconds = 0;

        try {
          const res = await fetch('/api/dispatch/plan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              origin: originLngLat,
              points: [destLngLat],
              optimize: false,
              roundTrip: false,
            }),
            signal: controller.signal,
          });
          if (res.ok) {
            const data = (await res.json()) as {
              geometry?: LngLat[];
              meters?: number;
              seconds?: number;
            };
            route = Array.isArray(data.geometry)
              ? data.geometry.map(([lng, lat]) => ({ lat, lng }))
              : [];
            meters = data.meters ?? 0;
            seconds = data.seconds ?? 0;
          }
        } catch {
          // Fall back to OpenStreetMap OSRM
        }

        if (!route.length) {
          const osrm = await routeViaOSRM(originLngLat, destLngLat, controller.signal);
          if (osrm) {
            route = osrm.route;
            meters = osrm.meters;
            seconds = osrm.seconds;
          }
        }

        if (!active) return;

        setPlan({
          origin: { lat: originLngLat[1], lng: originLngLat[0] },
          destination: { lat: destLngLat[1], lng: destLngLat[0] },
          route,
          meters,
          seconds,
          originLngLat,
          destLngLat,
        });
      } catch (err) {
        if (!active || (err instanceof Error && err.name === 'AbortError')) return;
        setError(err instanceof Error ? err.message : '無法取得推薦路線');
        setPlan(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [pickupAddress, dropoffAddress, routePointLng, routePointLat]);

  const showMap = Boolean(plan);
  const mapsUrl = (() => {
    const params = new URLSearchParams({ api: '1' });
    if (plan) {
      params.set('origin', `${plan.originLngLat[1]},${plan.originLngLat[0]}`);
      params.set('destination', `${plan.destLngLat[1]},${plan.destLngLat[0]}`);
      params.set('travelmode', 'driving');
    } else if (destination) {
      params.set('destination', destination);
    } else {
      return '';
    }
    return `https://www.google.com/maps/dir/?${params.toString()}`;
  })();

  return (
    <>
      {showMap && (
        <RouteMap
          points={job.track}
          origin={plan?.origin}
          destination={plan?.destination}
          route={plan?.route}
          waiting={waiting}
        />
      )}
      <dl className="tw:m-0 tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:items-start tw:gap-x-3 tw:gap-y-2 tw:py-1 tw:text-sm tw:leading-5">
        <dt className="tw:font-semibold tw:text-delivery">起點</dt>
        <dd className="tw:m-0 tw:font-normal tw:text-foreground">{job.pickupAddress || job.sender}</dd>
        <dt className="tw:font-semibold tw:text-destructive">終點</dt>
        <dd className="tw:m-0 tw:font-normal tw:text-foreground">{job.address || job.recipient}</dd>
      </dl>
      {(loading || plan || error) && (
        <div className="tw:flex tw:items-center tw:gap-2 tw:rounded-lg tw:bg-delivery-bg tw:px-3 tw:py-2 tw:text-sm">
          {loading ? (
            <>
              <Loader2 size={16} className="tw:shrink-0 tw:animate-spin tw:text-delivery" />
              <span className="tw:text-muted-foreground">正在計算最佳行車路線…</span>
            </>
          ) : plan ? (
            <>
              <Route size={16} className="tw:shrink-0 tw:text-delivery" />
              <span className="tw:font-medium tw:text-foreground">
                推薦路線：約 {formatDistance(plan.meters)}・預計 {formatDuration(plan.seconds)}
              </span>
            </>
          ) : (
            <span className="tw:text-xs tw:text-muted-foreground">{error}</span>
          )}
        </div>
      )}
      {waiting && !past && mapsUrl && (
        <Button asChild variant="ghost" className="tw:justify-self-start tw:rounded-full tw:bg-delivery-line tw:py-2 tw:font-medium">
          <a target="_blank" rel="noreferrer" href={mapsUrl}>
            <Navigation size={16} className="tw:text-delivery" />
            Google 地圖導航
          </a>
        </Button>
      )}
    </>
  );
}
