"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { type DailyDispatch, ensureTrackingTestDispatch, readDispatchData } from "@/lib/console/deliveries";
import { readVehicles, type FleetVehicle } from "@/lib/console/vehicles";

/** Public tracking fields. Internal dispatch data (driver account, phone, proof images) is never sent. */
type TrackingJob = {
  id: string;
  status: string;
  sender: string;
  recipient: string;
  address: string;
  dispatchDate: string;
  time: string;
  plate?: string;
  gpsPlateNumber?: string;
  createdAt?: string;
  updatedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  pickedUpAt?: string;
  transitStartedAt?: string;
  deliveredAt?: string;
  signedAt?: string;
};
type TrackingLocation = { latitude: number; longitude: number; address: string; timestamp: number };
type TrackingResponse = { job?: TrackingJob; location?: TrackingLocation; error?: string };

const POLL_INTERVAL = 60_000;
const MAX_LOCATION_AGE = 15 * 60 * 1000;
const TERMINAL_STATUSES = ["已完成", "已取消"];
const steps = ["已安排配送", "已取貨", "運送中", "已送達", "已簽收"];

function formatDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("zh-HK", { dateStyle: "medium", timeStyle: "short", hour12: false }).format(date);
}
function statusStep(job: TrackingJob) {
  const byStatus: Record<string, number> = { "待處理": -1, "已分配": 0, "已取貨": 1, "運送中": 2, "已送達": 3, "已完成": 4 };
  return byStatus[job.status] ?? -1;
}
function statusClass(status: string) {
  if (status === "已送達" || status === "已完成") return "complete";
  if (status === "運送中") return "moving";
  if (status === "已取消") return "cancelled";
  return "";
}
function findLocalDispatch(rows: DailyDispatch[], id: string) {
  const query = id.trim().toLowerCase();
  if (!query) return undefined;
  return rows.find((row) => row && [row.id, row.templateId].some((value) => typeof value === "string" && value.trim().toLowerCase() === query));
}
function toTrackingJob(row: DailyDispatch, vehicle?: FleetVehicle): TrackingJob {
  return {
    id: row.id,
    status: row.status,
    sender: row.sender,
    recipient: row.recipient,
    address: row.address,
    dispatchDate: row.dispatchDate,
    time: row.time,
    plate: vehicle?.plate,
    gpsPlateNumber: vehicle?.gpsPlateNumber,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    pickedUpAt: row.pickedUpAt,
    transitStartedAt: row.transitStartedAt,
    deliveredAt: row.deliveredAt,
    signedAt: row.signedAt,
    completedAt: row.completedAt,
    cancelledAt: row.cancelledAt,
  };
}

export default function TrackingPage() {
  const params = useParams<{ id?: string[] }>();
  const router = useRouter();
  const routeId = params.id?.join("/") ?? "";
  let decodedId = routeId;
  try { decodedId = routeId ? decodeURIComponent(routeId) : ""; } catch { decodedId = routeId; }
  const [deliveryId, setDeliveryId] = useState("");
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [serverJob, setServerJob] = useState<TrackingJob | null>(null);
  const [localJob, setLocalJob] = useState<TrackingJob | null>(null);
  const [location, setLocation] = useState<TrackingLocation | null>(null);
  const [loading, setLoading] = useState(Boolean(routeId));
  const [error, setError] = useState("");
  const [storageError, setStorageError] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const serverFound = useRef(false);
  const stopped = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!routeId) return;
    let active = true;
    serverFound.current = false;
    stopped.current = false;
    setServerJob(null); setLocalJob(null); setLocation(null); setError(""); setLoading(true);

    const localFallback = () => {
      try { ensureTrackingTestDispatch(routeId); setStorageError(false); }
      catch { setStorageError(true); }
      let rows: DailyDispatch[] = [];
      try { rows = readDispatchData().dailyDispatches; } catch { rows = []; }
      const row = findLocalDispatch(rows, decodedId);
      if (!row) return null;
      const vehicle = row.vehicleId ? readVehicles().find((item) => item.id === row.vehicleId) : undefined;
      return toTrackingJob(row, vehicle);
    };

    const load = async () => {
      try {
        const response = await fetch(`/api/tracking?id=${encodeURIComponent(decodedId)}`, { cache: "no-store" });
        if (!active) return;
        if (response.ok) {
          const data = await response.json() as TrackingResponse;
          if (!data.job) throw new Error("查詢服務暫時無法使用。");
          serverFound.current = true;
          setServerJob(data.job);
          setLocalJob(null);
          setLocation(data.location ?? null);
          setError("");
          if (TERMINAL_STATUSES.includes(data.job.status)) {
            stopped.current = true;
            if (timer.current) window.clearInterval(timer.current);
          }
          return;
        }
        if (response.status === 404) {
          // Only fall back to local/test data when the server has never found this job.
          if (serverFound.current) return;
          const fallback = localFallback();
          if (fallback) setLocalJob(fallback);
          else setLocalJob(null);
          setLocation(null);
          setError("");
          return;
        }
        const data = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(data?.error || "查詢服務暫時無法使用。");
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "查詢服務暫時無法使用。");
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    timer.current = window.setInterval(() => { if (!stopped.current) void load(); }, POLL_INTERVAL);
    const clock = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => { active = false; window.clearInterval(timer.current); window.clearInterval(clock); };
  }, [routeId, decodedId]);

  useEffect(() => {
    if (!routeId) return;
    document.title = `配送查件 · ${decodedId}`;
  }, [routeId, decodedId]);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = deliveryId.trim();
    if (!id || searching) return;
    setSearching(true); setSearched(false); setStorageError(false);
    try {
      const response = await fetch(`/api/tracking?id=${encodeURIComponent(id)}`, { cache: "no-store" });
      if (response.ok) { router.push(`/tracking/${encodeURIComponent(id)}`); return; }
      if (response.status === 404) {
        try { ensureTrackingTestDispatch(id); } catch { setStorageError(true); }
        const rows = readDispatchData().dailyDispatches;
        if (findLocalDispatch(rows, id)) { router.push(`/tracking/${encodeURIComponent(id)}`); return; }
        setSearched(true); return;
      }
      throw new Error();
    } catch {
      setError("查詢服務暫時無法使用，請稍後再試。");
    } finally {
      setSearching(false);
    }
  }

  const job = serverJob ?? localJob;

  if (!routeId) return (
    <main className="tracking-landing">
      <Image src="/onefleet.png" alt="OneFleet" width={168} height={62} priority style={{ height: "auto" }} />
      <section className="tracking-landing-content" style={{ marginTop: 22, width: "min(100%, 480px)" }}>
        <p>輸入你的單號查詢資料</p>
        <form onSubmit={search}>
          <input id="tracking-number" aria-label="單號" value={deliveryId}
            onChange={(event) => { setDeliveryId(event.target.value); setSearched(false); setError(""); }}
            placeholder="輸入單號" autoComplete="off" enterKeyHint="search" required />
          <button type="submit" disabled={searching}>{searching ? "查詢中…" : "搜尋"}</button>
        </form>
        {searched && (
          <p role="alert" style={{ margin: "8px 0 0 4px", color: "#c62828", fontSize: 14 }}>
            {storageError ? "無法儲存測試單，請檢查瀏覽器儲存空間。" : "查無此單號，請核對後再試。"}
          </p>
        )}
        {error && <p role="alert" style={{ margin: "8px 0 0 4px", color: "#c62828", fontSize: 14 }}>{error}</p>}
      </section>
      <style jsx>{`
        .tracking-landing-content form {
          height: 56px;
          padding: 5px;
          border-radius: 14px;
          box-shadow: 0 4px 16px #10294a0d;
        }
        .tracking-landing-content form:focus-within {
          border-color: #3970c4;
          box-shadow: 0 0 0 3px #eaf2ff;
        }
        .tracking-landing-content input { font-size: 16px; padding: 0 12px; }
        .tracking-landing-content form button {
          background: #10294a;
          border-radius: 9px;
          font-size: 14px;
          letter-spacing: .06em;
        }
        .tracking-landing-content form button:hover { background: #204675; }
      `}</style>
    </main>
  );

  const header = <header className="tracking-header"><Link href="/tracking" className="tracking-brand"><Image src="/onefleet.png" alt="OneFleet" width={112} height={42}/><span>配送查件</span></Link>{job && <span className="tracking-header-note">單號：{job.id}</span>}</header>;

  if (loading && !job) return <main className="tracking-page">{header}<section className="tracking-not-found"><h1>正在查詢配送單…</h1><p>請稍候。</p></section></main>;

  if (!job) return (
    <main className="tracking-page">
      {header}
      <section className="tracking-not-found">
        <h1>{error ? "查詢服務暫時無法使用" : "找不到此配送單"}</h1>
        <p>{error || "請檢查單號是否正確。"}</p>
        <Link href="/tracking">返回查件</Link>
      </section>
    </main>
  );

  const cancelled = job.status === "已取消";
  const step = statusStep(job);
  const animateNext = !cancelled && job.status !== "待處理" && step < steps.length - 1;
  const activeLocation = job.status === "運送中" && location && now - location.timestamp <= MAX_LOCATION_AGE ? location : undefined;
  const details = [
    job.dispatchDate || job.time ? `${job.dispatchDate}${job.dispatchDate && job.time ? " · " : ""}${job.time}` : "",
    formatDate(job.pickedUpAt),
    formatDate(job.transitStartedAt),
    formatDate(job.deliveredAt),
    formatDate(job.signedAt || job.completedAt),
  ];
  const waiting = [details[0] || "時間未定", "等待取貨", "等待出發", "尚未送達", "等待簽收"];

  return (
    <main className="tracking-page">
      {header}
      <div className="tracking-content">
        <section className="tracking-result" aria-live="polite">
          <div className="tracking-result-header">
            <div><span className="tracking-overline">配送單</span><h1>{job.id}</h1></div>
            <span className={`tracking-status ${statusClass(job.status)}`}>{job.status}</span>
          </div>
          <div className="tracking-route-summary">
            <div><small>寄件地址</small><strong>{job.sender || "未提供"}</strong></div>
            <span aria-hidden="true">→</span>
            <div><small>送達地址</small><strong>{job.address || "未提供"}</strong></div>
          </div>
          {cancelled ? (
            <section className="tracking-section tracking-cancelled">
              <h2>此配送單已取消</h2>
              <p>如需協助，請聯絡寄件人重新安排配送。</p>
              {job.cancelledAt && <small>取消時間：{formatDate(job.cancelledAt)}</small>}
            </section>
          ) : (
            <section className="tracking-section">
              <h2>配送進度</h2>
              <div className="tracking-progress" aria-label={`目前狀態：${job.status}`}>
                {steps.map((title, index) => (
                  <article
                    key={title}
                    className={`tracking-event ${index <= step ? "reached" : index === step + 1 && animateNext ? "upcoming" : ""}`}
                    aria-current={index === step ? "step" : undefined}
                  >
                    <span className="tracking-event-marker" aria-hidden="true">{index <= step ? "✓" : index + 1}</span>
                    <div><strong>{index === 0 && step < 0 ? "等待安排" : title}</strong><small>{index <= step ? details[index] || "尚未記錄" : waiting[index]}</small></div>
                  </article>
                ))}
              </div>
            </section>
          )}
          <div className="tracking-details">
            <section className="tracking-section">
              <h2>配送資料</h2>
              <dl className="tracking-data">
                <div><dt>收件人</dt><dd>{job.recipient || "未提供"}</dd></div>
                <div><dt>預計配送時間</dt><dd>{job.dispatchDate || job.time ? `${job.dispatchDate}${job.dispatchDate && job.time ? " · " : ""}${job.time}` : "未提供"}</dd></div>
                <div><dt>配送車輛</dt><dd>{job.plate || "尚未指派"}</dd></div>
              </dl>
            </section>
            {!cancelled && (
              <section className="tracking-section tracking-location-section">
                <div className="tracking-location-title">
                  <h2>車輛位置</h2>
                  <span className={activeLocation ? "location-fresh" : "location-muted"}>{activeLocation ? "最新位置" : "暫無最新位置"}</span>
                </div>
                {activeLocation ? (
                  <div className="tracking-location">
                    <span className="tracking-pin" aria-hidden="true">⌖</span>
                    <div>
                      <strong>{activeLocation.address || "位置地址未提供"}</strong>
                      <small>更新時間：{formatDate(new Date(activeLocation.timestamp).toISOString())} · 約 {Math.max(0, Math.floor((now - activeLocation.timestamp) / 60_000))} 分鐘前</small>
                    </div>
                    <a href={`https://www.google.com/maps?q=${activeLocation.latitude},${activeLocation.longitude}`} target="_blank" rel="noreferrer">查看地圖 ↗</a>
                  </div>
                ) : (
                  <p className="tracking-location-empty">
                    {job.status === "運送中" ? "車輛位置未有 15 分鐘內的新紀錄。" : "GPS 車輛位置只在配送中提供。"}
                  </p>
                )}
                <p className="tracking-location-note">GPS 位置最多顯示 15 分鐘內的紀錄。</p>
              </section>
            )}
          </div>
          {job.updatedAt && <footer className="tracking-updated">配送狀態更新：{formatDate(job.updatedAt)}</footer>}
        </section>
        <div className="tracking-back"><Link href="/tracking">查詢其他單號</Link></div>
      </div>
    </main>
  );
}
