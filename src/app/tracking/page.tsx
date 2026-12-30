"use client";

import { FormEvent, useEffect, useState } from "react";
import { trackingStages, type StageAddresses } from "@/lib/tracking-stages";
import { Clock } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { type DailyDispatch, readDispatchData } from "@/lib/console/deliveries";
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
  addresses?: StageAddresses;
  createdAt?: string;
  updatedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  pickedUpAt?: string;
  transitStartedAt?: string;
  deliveredAt?: string;
  signedAt?: string;
};
type TrackingResponse = { job?: TrackingJob; error?: string };

const POLL_INTERVAL = 60_000;
const SIGNED_STATUS = "已完成";
const TERMINAL_STATUSES = [SIGNED_STATUS, "已取消"];
const steps = ["已安排配送", "已取貨", "運送中", "已送達", "已簽收"];

const hkDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Hong_Kong" });
function formatDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : hkDate.format(date).replace(",", "");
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

type SearchEntry = { id: string; date: string };
const HISTORY_COOKIE = "onefleet_tracking_history=";

function readHistory(): SearchEntry[] {
  try {
    const cookie = document.cookie.split(/;\s*/).find(value => value.startsWith(HISTORY_COOKIE));
    if (!cookie) return [];
    const entries: unknown = JSON.parse(decodeURIComponent(cookie.slice(HISTORY_COOKIE.length)));
    if (!Array.isArray(entries)) return [];
    return entries.filter(entry => typeof entry?.id === "string" && entry.id.trim() &&
      typeof entry.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)).slice(0, 5);
  } catch {
    return [];
  }
}

function rememberSearch(id: string) {
  try {
    const today = new Date();
    const date = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
      .map(part => String(part).padStart(2, "0")).join("-");
    const previous = readHistory().filter(entry => entry.id.toLowerCase() !== id.toLowerCase());
    const value = encodeURIComponent(JSON.stringify([{ id, date }, ...previous.slice(0, 4)]));
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${HISTORY_COOKIE}${value}; Path=/tracking; Max-Age=2592000; SameSite=Lax${secure}`;
  } catch {
    // Browsers may disable cookies; tracking must still work.
  }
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
  const [job, setJob] = useState<TrackingJob | null>(null);
  const [loading, setLoading] = useState(Boolean(routeId));
  const [error, setError] = useState("");

  useEffect(() => {
    if (!routeId) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let serverFound = false;
    setJob(null); setError(""); setLoading(true);

    const localFallback = () => {
      let rows: DailyDispatch[] = [];
      try { rows = readDispatchData().dailyDispatches; } catch { rows = []; }
      const row = findLocalDispatch(rows, decodedId);
      if (!row) return null;
      const vehicle = row.vehicleId ? readVehicles().find((item) => item.id === row.vehicleId) : undefined;
      return toTrackingJob(row, vehicle);
    };

    const load = async () => {
      const { signal } = controller;
      try {
        const response = await fetch(`/api/tracking?id=${encodeURIComponent(decodedId)}`, { cache: "no-store", signal });
        const data = await response.json() as TrackingResponse;
        if (signal.aborted) return;
        if (!response.ok && response.status !== 404) throw new Error(data.error || "查詢服務暫時無法使用。");
        if (response.ok && !data.job) throw new Error("查詢服務暫時無法使用。");
        if (response.ok) serverFound = true;
        const next = data.job ?? (serverFound ? null : localFallback());
        setJob(next);
        setError("");
        if (!next || TERMINAL_STATUSES.includes(next.status)) return;
      } catch (cause) {
        if (signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "查詢服務暫時無法使用。");
      } finally {
        if (!signal.aborted) setLoading(false);
      }
      timer = window.setTimeout(load, POLL_INTERVAL);
    };

    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [routeId, decodedId]);

  useEffect(() => {
    if (!routeId) return;
    document.title = `配送查件 · ${decodedId}`;
  }, [routeId, decodedId]);

  const [history, setHistory] = useState<SearchEntry[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  function showHistory() {
    if (!searching) setHistory(readHistory());
    setActiveIndex(-1);
  }

  function closeHistory() {
    setHistory([]);
    setActiveIndex(-1);
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void lookup(history[activeIndex]?.id ?? deliveryId.trim());
  }

  async function lookup(id: string) {
    if (!id || searching) return;
    closeHistory();
    setDeliveryId(id);
    setError("");
    function openResult() {
      rememberSearch(id);
      router.push(`/tracking/${encodeURIComponent(id)}`);
    }
    setSearching(true); setSearched(false);
    try {
      const response = await fetch(`/api/tracking?id=${encodeURIComponent(id)}&lookup=1`, { cache: "no-store" });
      if (response.ok) return openResult();
      if (response.status === 404) {
        const rows = readDispatchData().dailyDispatches;
        if (findLocalDispatch(rows, id)) return openResult();
        setSearched(true); return;
      }
      throw new Error();
    } catch {
      setError("查詢服務暫時無法使用，請稍後再試。");
    } finally {
      setSearching(false);
    }
  }


  if (!routeId) return (
    <main className="tracking-landing">
      <Image src="/onefleet.png" alt="OneFleet" width={168} height={62} priority style={{ height: "auto" }} />
      <section className="tracking-landing-content" style={{ marginTop: 22, width: "min(100%, 480px)" }}>
        <h1>即時配送追蹤</h1>
        <p>輸入你的配送追蹤編號，查看最新配送狀態</p>
        <div className="tw:relative">
          <form onSubmit={search}>
            <input id="tracking-number" aria-label="單號" value={deliveryId}
              role="combobox" aria-autocomplete="list" aria-expanded={history.length > 0}
              aria-controls={history.length ? "tracking-history" : undefined}
              aria-activedescendant={activeIndex >= 0 ? `tracking-option-${activeIndex}` : undefined}
              onFocus={showHistory} onClick={showHistory} onBlur={closeHistory}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Escape") closeHistory();
                if (event.key === "Enter" && history[activeIndex]) {
                  event.preventDefault();
                  void lookup(history[activeIndex].id);
                }
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                const entries = history.length ? history : readHistory();
                if (!entries.length || searching) return;
                event.preventDefault();
                setHistory(entries);
                const next = event.key === "ArrowDown" ? activeIndex + 1 : activeIndex <= 0 ? entries.length - 1 : activeIndex - 1;
                setActiveIndex(next % entries.length);
              }}
              onChange={(event) => { closeHistory(); setDeliveryId(event.target.value); setSearched(false); setError(""); }}
              placeholder="輸入單號" autoComplete="off" enterKeyHint="search" required />
            <button type="submit" disabled={searching}>{searching ? "查詢中…" : "搜尋"}</button>
          </form>
          {history.length > 0 && (
            <ul id="tracking-history" role="listbox" aria-label="最近查詢" onMouseDown={event => event.preventDefault()}
              className="tw:absolute tw:inset-x-0 tw:top-full tw:z-10 tw:m-0 tw:mt-2 tw:list-none tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-card tw:p-1 tw:shadow-lg">
              {history.map(({ id, date }, index) => (
                <li key={id} id={`tracking-option-${index}`} role="option" aria-selected={activeIndex === index}
                  className="tw:flex tw:min-h-11 tw:cursor-pointer tw:items-center tw:gap-2 tw:rounded-md tw:px-3 tw:text-muted-foreground tw:hover:bg-muted tw:aria-selected:bg-accent"
                  onClick={() => void lookup(id)}>
                  <span className="tw:flex-1 tw:truncate tw:text-sm tw:font-medium tw:text-primary">{id}</span>
                  <time className="tw:text-xs tw:tabular-nums" dateTime={date}>{date.replaceAll("-", "/")}</time>
                  <Clock size={16} aria-hidden="true" />
                </li>
              ))}
            </ul>
          )}
        </div>
        {searched && (
          <p role="alert" style={{ margin: "8px 0 0 4px", color: "#c62828", fontSize: 14 }}>
            查無此單號，請核對後再試。
          </p>
        )}
        {error && <p role="alert" style={{ margin: "8px 0 0 4px", color: "#c62828", fontSize: 14 }}>{error}</p>}
      </section>
      <style href="onefleet-tracking-landing" precedence="tracking">{`
        .tracking-landing {
          box-sizing: border-box;
          min-height: 100dvh;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 32px 20px;
          background: radial-gradient(ellipse at 50% 0%, #eaf4ff 0%, #f5f9ff 42%, #fff 100%);
          color: #12294b;
        }
        .tracking-landing > img {
          width: min(168px, 42vw);
          height: auto;
          margin-bottom: 24px;
        }
        .tracking-landing-content {
          box-sizing: border-box;
          padding: 30px;
          border: 1px solid #e5edf7;
          border-radius: 20px;
          background: rgba(255,255,255,.94);
          box-shadow: 0 16px 48px rgba(16,41,74,.09);
        }
        .tracking-landing-content h1 {
          margin: 0 0 8px;
          color: #10294a;
          font-size: clamp(24px, 4vw, 32px);
          font-weight: 700;
          letter-spacing: -.03em;
          text-align: center;
        }
        .tracking-landing-content > h1 + p {
          text-align: center;
        }
        .tracking-landing-content form {
          box-sizing: border-box;
          display: flex;
          gap: 10px;
          height: 56px;
          padding: 5px;
          border: 1px solid #d8e2ef;
          border-radius: 14px;
          background: white;
          box-shadow: 0 4px 16px #10294a0d;
          transition: border-color .18s ease, box-shadow .18s ease;
        }
        .tracking-landing-content form:focus-within {
          border-color: #3970c4;
          box-shadow: 0 0 0 3px #eaf2ff;
        }
        .tracking-landing-content input {
          min-width: 0;
          flex: 1;
          border: 0;
          outline: 0;
          color: #12294b;
          font-size: 16px;
          padding: 0 12px;
        }
        .tracking-landing-content input::placeholder { color: #93a1b3; }
        .tracking-landing-content form button {
          flex: none;
          min-width: 88px;
          padding: 0 18px;
          border: 0;
          color: white;
          background: #10294a;
          border-radius: 9px;
          font-size: 14px;
          font-weight: 600;
          letter-spacing: .02em;
          cursor: pointer;
          transition: background .18s ease, opacity .18s ease;
        }
        .tracking-landing-content form button:hover:not(:disabled) { background: #204675; }
        .tracking-landing-content form button:disabled { cursor: wait; opacity: .65; }
        .tracking-landing-content form button:focus-visible {
          outline: 3px solid #93c5fd;
          outline-offset: 2px;
        }
        @media (max-width: 480px) {
          .tracking-landing { padding: 24px 16px; }
          .tracking-landing-content { padding: 24px 18px; }
        }
      `}</style>
    </main>
  );

  const header = <header className="tracking-header"><Link href="/tracking" className="tracking-brand"><Image src="/onefleet.png" alt="OneFleet" width={112} height={42}/><span>配送查件</span></Link>{job && <span className="tracking-header-note">單號：{job.id}</span>}</header>;

  if (loading && !job) return (
    <main className="tracking-page tw:flex tw:flex-col">
      {header}
      <section role="status" className="tw:flex tw:flex-1 tw:flex-col tw:justify-center tw:text-center">
        <h1>正在查詢配送單…</h1>
        <p>請稍候。</p>
      </section>
    </main>
  );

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
  const stopRows = trackingStages(job);
  const lastAction = stopRows[0];
  const details = [
    job.dispatchDate || job.time ? `${job.dispatchDate}${job.dispatchDate && job.time ? " · " : ""}${job.time}` : "",
    formatDate(job.pickedUpAt),
    formatDate(job.transitStartedAt),
    formatDate(job.deliveredAt),
    formatDate(job.signedAt),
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
                </div>
                {lastAction ? (
                  <div className="tracking-stop-window">
                    {stopRows.map(({ field, label, at }) => (
                      <div key={field} className={`tracking-location-stop${field === lastAction.field ? " is-current" : ""}`}>
                        <span className="tracking-stop-label">{label}</span>
                        <div>
                          <time dateTime={at}>{formatDate(at)}</time>
                          <strong>{job.addresses?.[field] || "暫無定位資料"}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="tracking-location-empty">暫無配送操作紀錄。</p>
                )}
              </section>
            )}
          </div>
          {lastAction && <footer className="tracking-updated">配送狀態更新：{formatDate(lastAction.at)}</footer>}
        </section>
        <div className="tracking-back"><Link href="/tracking">查詢其他單號</Link></div>
      </div>
    </main>
  );
}
