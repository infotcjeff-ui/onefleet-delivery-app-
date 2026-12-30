"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckSquare, Printer } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";
import { fetchDispatchRows, readLocalRows, type DispatchRecord } from "@/lib/console/dispatch-sync";
import { localDispatchHost } from "@/lib/local-dispatch";

type DeliveryNoteItem = DispatchRecord["items"][number] & { barcode?: string };

export default function DeliveryNotePage() {
  const params = useParams<{ id: string }>();
  const dispatchId = decodeURIComponent(params?.id ?? "");
  const [allRecords, setAllRecords] = useState<DispatchRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showPicker, setShowPicker] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const { jobs: remote } = await fetchDispatchRows();
        const local = readLocalRows();
        let sandbox: DispatchRecord[] = [];

        if (process.env.NODE_ENV === "development" && localDispatchHost(window.location.host)) {
          const res = await fetch("/api/local-dispatch", { cache: "no-store" });
          if (res.ok) {
            const data = await res.json();
            sandbox = data?.jobs ?? [];
          }
        }

        const merged = [...sandbox, ...remote, ...local].filter(
          (row, index, arr) => arr.findIndex((other) => other.id === row.id) === index
        );

        if (!active) return;
        setAllRecords(merged);
        const found = merged.find((row) => row.id === dispatchId);
        if (found) {
          setSelectedIds([found.id]);
        } else {
          setError(`找不到配送單 ${dispatchId}`);
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "載入配送單失敗");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [dispatchId]);

  const recordsToPrint = useMemo(
    () => allRecords.filter((row) => selectedIds.includes(row.id)),
    [allRecords, selectedIds]
  );

  function toggleId(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  return (
    <main className="tw:min-h-screen tw:bg-slate-100 tw:p-4 tw:sm:p-8 tw:print:bg-white tw:print:p-0">
      <div className="tw:mx-auto tw:mb-4 tw:flex tw:max-w-3xl tw:flex-wrap tw:items-center tw:justify-between tw:gap-2 tw:print:hidden">
        <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/onefleet-system-delivery-admin/dispatch">
              <ArrowLeft size={14} className="tw:mr-1.5" />
              返回派單
            </Link>
          </Button>
          {allRecords.length > 1 && (
            <Button type="button" variant="outline" size="sm" onClick={() => setShowPicker((v) => !v)}>
              <CheckSquare size={14} className="tw:mr-1.5" />
              批次選擇 ({selectedIds.length} 張)
            </Button>
          )}
        </div>
        <Button type="button" size="sm" disabled={!recordsToPrint.length} onClick={() => window.print()}>
          <Printer size={14} className="tw:mr-1.5" />
          列印送貨單{recordsToPrint.length > 1 ? ` (${recordsToPrint.length} 張)` : ""}
        </Button>
      </div>

      {showPicker && allRecords.length > 0 && (
        <section
          className="tw:mx-auto tw:mb-4 tw:max-w-3xl tw:rounded-lg tw:border tw:border-solid tw:border-slate-200 tw:p-4 tw:shadow-sm tw:print:hidden"
          style={{ backgroundColor: "#ffffff" }}
        >
          <div className="tw:mb-2 tw:flex tw:items-center tw:justify-between tw:gap-2 tw:text-xs">
            <strong>選擇要一併列印的送貨單（共 {allRecords.length} 張）</strong>
            <div className="tw:flex tw:gap-2">
              <button
                type="button"
                className="tw:cursor-pointer tw:border-0 tw:bg-transparent tw:text-primary tw:underline"
                onClick={() => setSelectedIds(allRecords.map((r) => r.id))}
              >
                全選
              </button>
              <button
                type="button"
                className="tw:cursor-pointer tw:border-0 tw:bg-transparent tw:text-slate-500 tw:underline"
                onClick={() => setSelectedIds(dispatchId ? [dispatchId] : [])}
              >
                重設為當前單
              </button>
            </div>
          </div>
          <div className="tw:grid tw:max-h-48 tw:grid-cols-1 tw:gap-1.5 tw:overflow-y-auto tw:text-xs tw:sm:grid-cols-2">
            {allRecords.map((row) => (
              <label
                key={row.id}
                className="tw:flex tw:cursor-pointer tw:items-center tw:gap-2 tw:rounded tw:border tw:border-solid tw:border-slate-200 tw:px-2.5 tw:py-1.5"
              >
                <input
                  type="checkbox"
                  checked={selectedIds.includes(row.id)}
                  onChange={() => toggleId(row.id)}
                />
                <span className="tw:font-mono tw:font-semibold">{row.id}</span>
                <span className="tw:truncate tw:text-slate-500">{row.recipient}</span>
              </label>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <article
          className="tw:mx-auto tw:max-w-3xl tw:rounded-lg tw:border tw:border-solid tw:border-slate-200 tw:p-8 tw:text-slate-900 tw:shadow-sm"
          style={{ backgroundColor: "#ffffff" }}
        >
          <p className="tw:m-0 tw:text-sm tw:text-slate-500">正在載入送貨單…</p>
        </article>
      ) : error && !recordsToPrint.length ? (
        <article
          className="tw:mx-auto tw:max-w-3xl tw:rounded-lg tw:border tw:border-solid tw:border-slate-200 tw:p-8 tw:text-slate-900 tw:shadow-sm"
          style={{ backgroundColor: "#ffffff" }}
        >
          <p className="tw:m-0 tw:text-sm tw:text-destructive">{error}</p>
        </article>
      ) : (
        <div className="tw:grid tw:gap-6 tw:print:block tw:print:gap-0">
          {recordsToPrint.map((record, pageIndex) => (
            <article
              key={record.id}
              className="tw:mx-auto tw:w-full tw:max-w-3xl tw:rounded-lg tw:border tw:border-solid tw:border-slate-200 tw:p-8 tw:text-slate-900 tw:shadow-sm tw:print:max-w-none tw:print:rounded-none tw:print:border-0 tw:print:p-6 tw:print:shadow-none"
              style={{
                backgroundColor: "#ffffff",
                pageBreakAfter: pageIndex < recordsToPrint.length - 1 ? "always" : "auto",
                breakAfter: pageIndex < recordsToPrint.length - 1 ? "page" : "auto",
              }}
            >
              <div className="tw:grid tw:gap-6">
                <header className="tw:flex tw:flex-wrap tw:items-start tw:justify-between tw:gap-4 tw:border-0 tw:border-b tw:border-solid tw:border-slate-300 tw:pb-4">
                  <div>
                    <p className="tw:m-0 tw:text-xs tw:font-semibold tw:tracking-widest tw:text-slate-500">ONEFLEET DELIVERY</p>
                    <h1 className="tw:m-0 tw:mt-1 tw:text-2xl tw:font-bold">送貨單 Delivery Note</h1>
                  </div>
                  <div className="tw:flex tw:items-center tw:gap-4">
                    <div className="tw:text-right tw:text-xs tw:leading-6">
                      <div>單號：<strong className="tw:font-mono">{record.id}</strong></div>
                      <div>派送日期：<strong>{record.dispatchDate}</strong></div>
                      <div>預計時間：<strong>{record.time || "—"}</strong></div>
                      <div>狀態：<strong>{record.status}</strong></div>
                    </div>
                    <div className="tw:flex tw:flex-col tw:items-center tw:gap-1 tw:rounded-md tw:border tw:border-solid tw:border-slate-200 tw:bg-white tw:p-1.5">
                      <QRCodeSVG value={record.id} size={72} level="M" />
                      <span className="tw:text-[10px] tw:text-slate-500">司機掃碼</span>
                    </div>
                  </div>
                </header>

                <section className="tw:grid tw:grid-cols-1 tw:gap-4 tw:text-sm tw:sm:grid-cols-2">
                  <div className="tw:rounded-md tw:border tw:border-solid tw:border-slate-200 tw:p-3">
                    <div className="tw:text-xs tw:font-semibold tw:text-slate-500">寄件方 / 取貨點</div>
                    <div className="tw:mt-1 tw:font-semibold">{record.sender || "—"}</div>
                    <div className="tw:mt-1 tw:text-xs tw:text-slate-600">{record.pickupAddress || "—"}</div>
                  </div>
                  <div className="tw:rounded-md tw:border tw:border-solid tw:border-slate-200 tw:p-3">
                    <div className="tw:text-xs tw:font-semibold tw:text-slate-500">收件方 / 送貨地址</div>
                    <div className="tw:mt-1 tw:font-semibold">{record.recipient || "—"}</div>
                    <div className="tw:mt-1 tw:text-xs tw:text-slate-600">{record.address || "—"}</div>
                  </div>
                </section>

                <section className="tw:grid tw:grid-cols-2 tw:gap-4 tw:text-xs tw:text-slate-700">
                  <div>負責司機：<strong>{record.driver || "未指派"}</strong></div>
                  <div>車牌號碼：<strong>{record.plate || "未指定"}</strong></div>
                </section>

                <section>
                  <h2 className="tw:m-0 tw:mb-2 tw:text-sm tw:font-semibold">貨品明細</h2>
                  <table className="tw:w-full tw:border-collapse tw:text-sm">
                    <thead>
                      <tr className="tw:bg-slate-100">
                        <th className="tw:border tw:border-solid tw:border-slate-300 tw:px-3 tw:py-2 tw:text-left tw:text-xs">#</th>
                        <th className="tw:border tw:border-solid tw:border-slate-300 tw:px-3 tw:py-2 tw:text-left tw:text-xs">貨品名稱</th>
                        <th className="tw:border tw:border-solid tw:border-slate-300 tw:px-3 tw:py-2 tw:text-left tw:text-xs">SKU</th>
                        <th className="tw:border tw:border-solid tw:border-slate-300 tw:px-3 tw:py-2 tw:text-left tw:text-xs">Barcode (EAN-13)</th>
                        <th className="tw:border tw:border-solid tw:border-slate-300 tw:px-3 tw:py-2 tw:text-right tw:text-xs">數量</th>
                      </tr>
                    </thead>
                    <tbody>
                      {record.items.length > 0 ? record.items.map((rawItem, idx) => {
                        const item = rawItem as DeliveryNoteItem;
                        return (
                          <tr key={`${item.name}-${idx}`}>
                            <td className="tw:border tw:border-solid tw:border-slate-300 tw:px-3 tw:py-2 tw:tabular-nums">{idx + 1}</td>
                            <td className="tw:border tw:border-solid tw:border-slate-300 tw:px-3 tw:py-2">{item.name}</td>
                            <td className="tw:border tw:border-solid tw:border-slate-300 tw:px-3 tw:py-2 tw:font-mono tw:text-xs">{item.sku || "—"}</td>
                            <td className="tw:border tw:border-solid tw:border-slate-300 tw:px-3 tw:py-2 tw:font-mono tw:text-xs">{item.barcode || "—"}</td>
                            <td className="tw:border tw:border-solid tw:border-slate-300 tw:px-3 tw:py-2 tw:text-right tw:tabular-nums">
                              {item.quantity} {item.unit || ""}
                            </td>
                          </tr>
                        );
                      }) : (
                        <tr>
                          <td colSpan={5} className="tw:border tw:border-solid tw:border-slate-300 tw:px-3 tw:py-4 tw:text-center tw:text-xs tw:text-slate-500">
                            未填寫貨品明細
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </section>

                {record.notes && (
                  <section className="tw:rounded-md tw:border tw:border-solid tw:border-slate-200 tw:bg-slate-50 tw:p-3 tw:text-xs">
                    <span className="tw:font-semibold">備註：</span>
                    <span>{record.notes}</span>
                  </section>
                )}

                <footer className="tw:mt-6 tw:grid tw:grid-cols-2 tw:gap-8 tw:pt-6 tw:text-xs">
                  <div>
                    <div className="tw:mb-10 tw:font-semibold">司機簽署（確認取貨／送達）</div>
                    <div className="tw:border-0 tw:border-t tw:border-solid tw:border-slate-400 tw:pt-1 tw:text-slate-500">簽名及日期</div>
                  </div>
                  <div>
                    <div className="tw:mb-10 tw:font-semibold">收件人簽署（確認收妥貨品）</div>
                    <div className="tw:border-0 tw:border-t tw:border-solid tw:border-slate-400 tw:pt-1 tw:text-slate-500">簽名及日期</div>
                  </div>
                </footer>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
