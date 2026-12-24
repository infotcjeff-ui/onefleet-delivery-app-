"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminConsoleShell } from "@/components/layout/admin-console-shell";
import {
  fleetApi,
  fleetBase,
  fleetLink,
  fleetReturn,
  restoreFleetScroll,
  useFleetGuard,
} from "@/lib/fleet-client";
import { RecordFields, saveRecord, validateRecord } from "./RecordEditor";
import { fields, statuses, required, vehiclePayload } from "./vehicle-fields";
import css from "./vehicle.module.css";

type Option = { id: string; name: string };
type Row = Record<string, unknown>;
type ChildRow = Record<string, unknown> & {
  id?: string;
  requestId?: string;
  premium?: number | string | null;
  fee?: number | string | null;
  provider?: string;
  licenceType?: string;
  policyNumber?: string;
  licenceNumber?: string;
  startDate?: string;
  issueDate?: string;
  endDate?: string;
  expiryDate?: string;
  documentId?: string;
  documentPath?: string;
};
type Photo = { key: string; id?: string; file?: File; url: string };
const kinds = ["insurance", "licence"] as const;
type Kind = (typeof kinds)[number];
const tabs = ["基本", "規格", "財務", "保險", "牌簿"];
const labels = { insurance: "保單", licence: "牌簿" };
const api = "/api/fleet/";
const message = (e: unknown) =>
  e instanceof Error ? e.message : "操作失敗，請重試";
const media = (id: string) => api + "media/" + encodeURIComponent(id);
const fieldOf = (e: unknown) =>
  e instanceof Error && "field" in e ? String(e.field || "") : "";
function countryOptions() {
  const names = new Intl.DisplayNames(["zh-HK"], {
    type: "region",
    fallback: "none",
  });
  const countries = new Set<string>();
  for (const a of "ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    for (const b of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
      const name = names.of(a + b);
      if (name && a + b !== "ZZ") countries.add(name);
    }
  return [...countries].sort((a, b) => a.localeCompare(b, "zh-HK"));
}

export default function VehicleEditor({ id }: { id?: string }) {
  const router = useRouter();
  const [version, reload] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [ready, setReady] = useState(false);
  const [row, setRow] = useState<Row>({ status: "AVAILABLE" });
  const original = useRef<Row>({});
  const [options, setOptions] = useState<{
    tenants: Option[];
    insurers: Option[];
  }>({ tenants: [], insurers: [] });
  const [countries] = useState(countryOptions);
  const [tenant, setTenant] = useState("");
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState(0);
  const [children, setChildren] = useState<Record<Kind, ChildRow[]>>({
    insurance: [],
    licence: [],
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [main, setMain] = useState("");
  const urls = useRef(new Set<string>());
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [created, setCreated] = useState("");
  const requestId = useRef("");
  const bypass = useFleetGuard(dirty || busy);
  const title = (id ? "編輯" : "新增") + "車輛";
  const kind = tab >= 3 ? kinds[tab - 3] : undefined;
  useEffect(() => {
    const set = urls.current;
    return () => {
      set.forEach((url) => URL.revokeObjectURL(url));
      set.clear();
    };
  }, []);
  useEffect(() => {
    let active = true;
    setLoadError("");
    setReady(false);
    async function load() {
      const [opts, vehicle, insurance, licence] = await Promise.all([
        fleetApi<typeof options>(api + "options"),
        id && fleetApi<Row>(api + "vehicles/" + id),
        ...kinds.map(
          (k) => !id ? {items: []} :
            fleetApi<{items: Row[]}>(`${api}${k}?vehicleId=${encodeURIComponent(id)}&all=1`),
        ),
      ]);
      if (!active) return;
      setOptions(opts);
      if (vehicle) {
        setTenant(String(vehicle.tenantName ?? ""));
        setRow(vehicle);
        original.current = vehicle;
        setPhotos(
          (Array.isArray(vehicle.photoIds) ? (vehicle.photoIds as string[]) : []).map((key: string) => ({
            id: key,
            key,
            url: media(key),
          })),
        );
        setMain(String(vehicle.mainImageId ?? ""));
        setChildren({ insurance: insurance.items, licence: licence.items });
        const initial = new URLSearchParams(location.search).get("tab");
        if (initial === "insurance" || initial === "licence")
          setTab(initial === "insurance" ? 3 : 4);
      }
      setReady(true);
      restoreFleetScroll();
    }
    load().catch((e) => {
      if (active) setLoadError(message(e));
    });
    return () => {
      active = false;
    };
  }, [id, version]);
  function go(path: string) {
    if (busy || (dirty && !confirm("放棄尚未儲存的變更並離開？"))) return;
    bypass();
    router.push(path);
  }
  function back() {
    go(fleetReturn(fleetBase));
  }
  function childPage(k: Kind, path: string) {
    const here = new URL(location.href);
    here.searchParams.set("tab", k);
    history.replaceState(history.state, "", here);
    go(fleetLink(`${fleetBase}/${k}${path}`));
  }
  function update(key: string, value: string) {
    setDirty(true);
    setRow((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: "" }));
  }
  async function addOption(type: "tenant" | "insurer", name: string) {
    const option = await fleetApi<Option>(api + "options", {
      method: "POST",
      body: JSON.stringify({ kind: type, name: name.trim() }),
    });
    const key = type === "tenant" ? "tenants" : "insurers";
    setOptions((prev) => ({
      ...prev,
      [key]: [...prev[key].filter((o) => o.id !== option.id), option],
    }));
    return option;
  }
  async function addTenant() {
    setAdding(true);
    try {
      const option = await addOption("tenant", tenant);
      setTenant(option.name);
      update("tenantId", option.id);
    } catch (e) {
      setErrors({ ...errors, tenantId: message(e) });
    } finally {
      setAdding(false);
    }
  }
  function changeChildren(k: Kind, items: ChildRow[]) {
    setDirty(true);
    setChildren({ ...children, [k]: items });
  }
  function addPhotos(files: File[]) {
    if (!files.length) return;
    if (
      files.some(
        (f) =>
          !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(
            f.type,
          ) ||
          !f.size ||
          f.size > 10 * 1024 * 1024,
      )
    ) {
      setNotice("請選擇 JPEG、PNG、WebP 或 GIF 相片，每張不可超過 10 MB。");
      return;
    }
    const added = files.map((file) => {
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      return { file, url, key: crypto.randomUUID() };
    });
    if (!photos.some((p) => p.file)) setMain(added[0].key);
    setPhotos([...photos, ...added]);
    setDirty(true);
    setNotice("");
  }
  function removePhoto(photo: Photo) {
    const next = photos.filter((p) => p !== photo);
    setPhotos(next);
    if (main === photo.key) setMain(next[0]?.key ?? "");
    if (urls.current.delete(photo.url)) URL.revokeObjectURL(photo.url);
    setDirty(true);
  }
  function errorTab(key: string) {
    if (key.startsWith("insurance:")) return 3;
    if (key.startsWith("licence:")) return 4;
    return Math.max(
      0,
      fields.findIndex((group) => group.some(([name]) => name === key)),
    );
  }
  function showErrors(problems: Record<string, string>) {
    setErrors(problems);
    const first = Object.keys(problems)[0];
    if (!first) return;
    setTab(errorTab(first));
    requestAnimationFrame(() => {
      const target =
        document.getElementById("v-" + first) ??
        document.getElementById(first.split(":").slice(0, 2).join(":"));
      target?.scrollIntoView({ block: "center" });
      (
        target?.querySelector<HTMLElement>(
          "[aria-invalid=true],input,select,textarea",
        ) ?? target
      )?.focus({ preventScroll: true });
    });
  }
  async function save() {
    if (lock.current || adding) return;
    const { body, errors: problems } = vehiclePayload(row as Record<string, string>, original.current as Record<string, string>);
    if (!id)
      for (const k of kinds)
        for (const item of children[k]) {
          if (item.id) continue;
          for (const [key, value] of Object.entries(validateRecord(k, item)))
            problems[`${k}:${item.requestId}:${key}`] = value;
        }
    showErrors(problems);
    if (Object.keys(problems).length) {
      setNotice("請修正標示的欄位。");
      return;
    }
    lock.current = true;
    setBusy(true);
    setNotice("");
    let vehicleId = id || created;
    let saved = original.current;
    try {
      if (!vehicleId) {
        requestId.current ||= crypto.randomUUID();
        saved = await fleetApi(api + "vehicles", {
          method: "POST",
          body: JSON.stringify({
            ...body,
            tenantId: row.tenantId,
            requestId: requestId.current,
          }),
        });
        vehicleId = saved.id as string;
        setCreated(vehicleId);
        original.current = saved;
      }
      const failures: string[] = [];
      const uploaded: Photo[] = [];
      for (const p of photos) {
        if (!p.id && p.file) {
          const form = new FormData();
          form.set("vehicleId", vehicleId);
          form.set("kind", "vehicles");
          form.set("file", p.file);
          try {
            const doc = await fleetApi<{id: string}>(api + "upload", {
              method: "POST",
              body: form,
            });
            uploaded.push({ ...p, id: doc.id });
          } catch (e) {
            failures.push(`${p.file.name}：${message(e)}`);
            uploaded.push(p);
          }
        } else uploaded.push(p);
      }
      setPhotos(uploaded);
      if (failures.length) {
        setTab(0);
        throw new Error("相片尚未套用，請重試：" + failures.join("；"));
      }
      const patch: Row = id || created ? body : {};
      const ids = uploaded.map((p) => p.id);
      const mainImageId = uploaded.find((p) => p.key === main)?.id ?? null;
      if (JSON.stringify(ids) !== JSON.stringify(saved.photoIds ?? []))
        patch.photoIds = ids;
      if (mainImageId !== (saved.mainImageId ?? null))
        patch.mainImageId = mainImageId;
      if (Object.keys(patch).length)
        original.current = await fleetApi(api + "vehicles/" + vehicleId, {
          method: "PATCH",
          body: JSON.stringify(patch),
        });
      if (!id) {
        const next = {
          insurance: [...children.insurance],
          licence: [...children.licence],
        };
        for (const k of kinds)
          for (const [i, item] of next[k].entries()) {
            if (item.id) continue;
            try {
              next[k][i] = await saveRecord(k, {
                ...item,
                tenantId: row.tenantId,
                vehicleId,
              });
            } catch (e) {
              failures.push(`${labels[k]} ${i + 1}：${message(e)}`);
              problems[`${k}:${item.requestId}:${fieldOf(e) || "form"}`] =
                message(e);
            }
          }
        setChildren(next);
        if (failures.length) {
          showErrors(problems);
          throw new Error("待重試：" + failures.join("；"));
        }
      }
      bypass();
      router.replace(fleetReturn(fleetBase));
    } catch (e) {
      const key = fieldOf(e);
      if (key) showErrors({ [key]: message(e) });
      setNotice(message(e));
      lock.current = false;
      setBusy(false);
    }
  }
  const actions = (
    <div className={css.actions}>
      <button
        type="button"
        className="console-button"
        disabled={busy}
        onClick={back}
      >
        取消
      </button>
      <button
        type="button"
        className="console-button console-button-primary"
        disabled={busy || adding}
        onClick={save}
      >
        {busy ? "儲存中…" : created ? "儲存並重試" : "儲存"}
      </button>
    </div>
  );
  const feedback = (
    <span role="status">
      {created &&
        `${original.current.licensePlate} 已建立。${kinds.map((k) => `${labels[k]} 已儲存 ${children[k].filter((c) => c.id).length}/${children[k].length}`).join("、")}。`}
      {notice ? (
        <strong className={css.error}>{notice}</strong>
      ) : dirty ? (
        "尚未儲存的變更"
      ) : (
        ""
      )}
    </span>
  );
  return (
    <AdminConsoleShell title={title}>
      <section className={css.editor}>
        {!ready ? (
          <div className={css.panel}>
            {loadError ? (
              <>
                <p role="alert">{loadError}</p>
                <button
                  className="console-button"
                  onClick={() => reload((v) => v + 1)}
                >
                  重試
                </button>{" "}
                <button className="console-button" onClick={back}>
                  返回列表
                </button>
              </>
            ) : (
              "載入車輛資料中…"
            )}
          </div>
        ) : (
          <>
            <header className={css.bar}>
              <div>
                <button className={css.link} disabled={busy} onClick={back}>
                  返回來源頁
                </button>{" "}
                / 車輛管理
                <h2>
                  {title} {String(row.licensePlate ?? "")}
                </h2>
                <span>
                  {[tenant, row.make, row.model].filter(Boolean).join(" · ")}
                </span>
              </div>
              {actions}
            </header>
            <fieldset disabled={busy} className={css.body}>
              <div className={css.panel}>
                <label htmlFor="v-tenantId">所屬機構 *</label>
                <div className={css.actions}>
                  <input
                    id="v-tenantId"
                    list="fleet-tenants"
                    placeholder="搜尋或輸入新機構名稱"
                    value={tenant}
                    disabled={!!id || !!created || adding}
                    onChange={(e) => {
                      setTenant(e.target.value);
                      update(
                        "tenantId",
                        options.tenants.find((t) => t.name === e.target.value)
                          ?.id ?? "",
                      );
                    }}
                  />
                  <datalist id="fleet-tenants">
                    {options.tenants.map((t) => (
                      <option key={t.id} value={t.name} />
                    ))}
                  </datalist>
                  {!id && !created && !row.tenantId && (
                    <button
                      className="console-button"
                      disabled={!tenant.trim() || adding}
                      onClick={addTenant}
                    >
                      {adding ? "新增中…" : "新增機構"}
                    </button>
                  )}
                </div>
                <span className={css.error}>{errors.tenantId}</span>
              </div>
              <nav className={css.tabs}>
                {tabs.map((name, i) => (
                  <button
                    key={name}
                    aria-current={tab === i ? "page" : undefined}
                    onClick={() => setTab(i)}
                  >
                    {name}
                    {i >= 3 && ` (${children[kinds[i - 3]].length})`}
                    {Object.keys(errors).some(
                      (key) => errors[key] && errorTab(key) === i,
                    ) && <b className={css.error}> !</b>}
                  </button>
                ))}
              </nav>
              {!kind ? (
                <div className={`${css.panel} ${css.grid}`}>
                  {fields[tab].map(([key, label, type]) => {
                    const props = {
                      id: "v-" + key,
                      value: String(row[key] ?? ""),
                      required: required.includes(key),
                      "aria-invalid": !!errors[key],
                      onChange: (
                        e: React.ChangeEvent<
                          | HTMLInputElement
                          | HTMLSelectElement
                          | HTMLTextAreaElement
                        >,
                      ) =>
                        update(
                          key,
                          type === "upper"
                            ? e.target.value.toUpperCase()
                            : e.target.value,
                        ),
                    };
                    const list =
                      key === "originCountry"
                        ? countries
                        : Array.isArray(type)
                          ? type
                          : [];
                    return (
                      <label
                        key={key}
                        className={type === "area" ? css.wide : undefined}
                      >
                        {label}
                        {props.required ? " *" : ""}
                        {key === "status" ? (
                          <select {...props}>
                            {Object.entries(statuses).map(([v, n]) => (
                              <option key={v} value={v}>
                                {n}
                              </option>
                            ))}
                          </select>
                        ) : type === "area" ? (
                          <textarea {...props} rows={4} />
                        ) : (
                          <>
                            <input
                              {...props}
                              type={
                                type === "date"
                                  ? "date"
                                  : ["money", "number", "integer"].includes(
                                        String(type),
                                      )
                                    ? "number"
                                    : "text"
                              }
                              min={key === "year" ? 1900 : 0}
                              step={
                                type === "integer"
                                  ? 1
                                  : type === "money"
                                    ? 0.01
                                    : "any"
                              }
                              list={list.length ? key : undefined}
                            />
                            {list.length > 0 && (
                              <datalist id={key}>
                                {list.map((v) => (
                                  <option value={v} key={v} />
                                ))}
                              </datalist>
                            )}
                          </>
                        )}
                        <span className={css.error}>{errors[key]}</span>
                      </label>
                    );
                  })}
                  {tab === 0 && (
                    <div className={css.wide}>
                      <label>
                        車輛相片（每張上限 10 MB）
                        <input
                          type="file"
                          multiple
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          onChange={(e) => {
                            addPhotos(Array.from(e.target.files ?? []));
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <div className={css.photos}>
                        {photos.map((p) => (
                          <article key={p.key}>
                            <a href={p.url} target="_blank" rel="noreferrer">
                              <img
                                src={p.url}
                                alt={p.file?.name || "車輛相片"}
                              />
                            </a>
                            <button
                              type="button"
                              className={css.link}
                              disabled={p.key === main}
                              onClick={() => {
                                setMain(p.key);
                                setDirty(true);
                              }}
                            >
                              {p.key === main ? "主圖" : "設為主圖"}
                            </button>{" "}
                            ·{" "}
                            <button
                              className={css.link}
                              onClick={() => removePhoto(p)}
                            >
                              移除
                            </button>
                          </article>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className={css.bar}>
                    <h3>{tabs[tab]}紀錄</h3>
                    <div className={css.actions}>
                      {id && (
                        <button
                          className="console-button"
                          onClick={() => childPage(kind, `?vehicleId=${id}`)}
                        >
                          查看全部
                        </button>
                      )}
                      <button
                        className="console-button"
                        onClick={() =>
                          id
                            ? childPage(kind, `/add?vehicleId=${id}`)
                            : changeChildren(kind, [
                                ...children[kind],
                                {
                                  requestId: crypto.randomUUID(),
                                  namedDrivers: [],
                                },
                              ])
                        }
                      >
                        ＋ 新增{labels[kind]}
                      </button>
                    </div>
                  </div>
                  {!children[kind].length && (
                    <p className={css.panel}>尚無{labels[kind]}紀錄</p>
                  )}
                  {children[kind].map((item, i) => {
                    const prefix = `${kind}:${item.requestId}:`;
                    const amount = item.premium ?? item.fee;
                    return (
                      <div
                        key={item.id ?? item.requestId}
                        className={css.panel}
                        id={kind + ":" + item.requestId}
                      >
                        {item.id ? (
                          <div className={css.bar}>
                            <div>
                              <strong>
                                {item.provider || item.licenceType} ·{" "}
                                {item.policyNumber || item.licenceNumber || "—"}
                              </strong>
                              <p>
                                {item.startDate || item.issueDate || "—"} 至{" "}
                                {item.endDate || item.expiryDate || "—"} ·{" "}
                                {amount == null
                                  ? "—"
                                  : `HK$${Number(amount).toFixed(2)}`}
                              </p>
                            </div>
                            {item.documentId ? (
                              <a
                                href={media(item.documentId)}
                                target="_blank"
                                rel="noreferrer"
                              >
                                預覽文件
                              </a>
                            ) : item.documentPath ? (
                              "文件不可用"
                            ) : (
                              "無附件"
                            )}
                            {id ? (
                              <button
                                className="console-button"
                                onClick={() =>
                                  childPage(kind, `/${item.id}/edit`)
                                }
                              >
                                編輯
                              </button>
                            ) : (
                              "已儲存"
                            )}
                          </div>
                        ) : (
                          <>
                            <div className={css.bar}>
                              <h4>
                                {labels[kind]}草稿 {i + 1}
                              </h4>
                              <button
                                className="console-button"
                                onClick={() => {
                                  if (confirm("移除此草稿？"))
                                    changeChildren(
                                      kind,
                                      children[kind].filter((c) => c !== item),
                                    );
                                }}
                              >
                                移除
                              </button>
                            </div>
                            <RecordFields
                              kind={kind}
                              value={item}
                              insurers={options.insurers}
                              onAddInsurer={(name) =>
                                addOption("insurer", name)
                              }
                              errors={Object.fromEntries(
                                Object.entries(errors)
                                  .filter(([key]) => key.startsWith(prefix))
                                  .map(([key, v]) => [
                                    key.slice(prefix.length),
                                    v,
                                  ]),
                              )}
                              onChange={(v) =>
                                changeChildren(
                                  kind,
                                  children[kind].map((c) =>
                                    c === item
                                      ? { ...v, requestId: item.requestId }
                                      : c,
                                  ),
                                )
                              }
                            />
                          </>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </fieldset>
            <footer className={`${css.bar} ${css.footer}`}>
              {feedback}
              {actions}
            </footer>
          </>
        )}
      </section>
    </AdminConsoleShell>
  );
}
