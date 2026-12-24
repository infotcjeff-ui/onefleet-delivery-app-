"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChangeEvent,
  FormEvent,
  ReactElement,
  ReactNode,
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { AdminConsoleShell } from "@/components/layout/admin-console-shell";
import { fleetApi, fleetReturn, useFleetGuard } from "@/lib/fleet-client";
import { VehiclePicker } from "./VehiclePicker";
import styles from "./record.module.css";

export type RecordKind = "insurance" | "licence";
export type RecordValue = Record<string, unknown>;
export type InsurerOption = { id: string; name: string };

const BASE = "/onefleet-system-delivery-admin/vehicle";

const COVERAGE_TYPES = [
  { value: "COMPREHENSIVE", label: "全保" },
  { value: "THIRD_PARTY", label: "三保" },
];

const LICENCE_TYPES = [
  { value: "Vehicle Licence", label: "車輛牌照" },
  { value: "Movement Permit", label: "臨時通行證（T 牌）" },
  { value: "Closed Road Permit", label: "禁區通行證" },
];

const DOCUMENT_ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
const DOCUMENT_TYPES = ["application/pdf", "image/jpeg", "image/png"];

const KIND_LABEL: Record<RecordKind, string> = { insurance: "保險", licence: "牌簿" };

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function text(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

function amount(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function driverList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => text(item).trim()).filter(Boolean);
  if (typeof value === "string") {
    return value.split(/[,，;；\n]/).map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function toNumberOrUndefined(value: unknown): number | undefined {
  if (value === null || value === undefined || text(value).trim() === "") return undefined;
  const parsed = amount(value);
  return parsed === null ? undefined : parsed;
}

function toNumberOrNull(value: unknown): number | null {
  const parsed = toNumberOrUndefined(value);
  return parsed === undefined ? null : parsed;
}

function toTextOrNull(value: unknown): string | null {
  const trimmed = text(value).trim();
  return trimmed ? trimmed : null;
}

/* ------------------------------------------------------------------ */
/* Field level pieces                                                  */
/* ------------------------------------------------------------------ */

function Field({
  name,
  label,
  required,
  error,
  hint,
  wide,
  children,
}: {
  name?: string;
  label: string;
  required?: boolean;
  error?: string;
  hint?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const labelId = useId();
  const labelled =
    isValidElement(children) &&
    !(children.props as { "aria-label"?: string })["aria-label"] &&
    !(children.props as { "aria-labelledby"?: string })["aria-labelledby"]
      ? cloneElement(children as ReactElement<{ "aria-label"?: string }>, { "aria-label": label })
      : children;
  return (
    <div
      className={`${styles.field} ${wide ? styles.fieldWide : ""} ${error ? styles.fieldInvalid : ""}`}
      data-field={name}
    >
      <span className={styles.label} id={labelId}>
        {label}
        {required ? <span className={styles.required} aria-hidden="true">*</span> : null}
      </span>
      <div role="group" aria-labelledby={labelId} className={styles.control}>
        {labelled}
      </div>
      {hint ? <small className={styles.hint}>{hint}</small> : null}
      {error ? <span className={styles.error} role="alert">{error}</span> : null}
    </div>
  );
}

function DriverTags({
  value,
  onChange,
  error,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  error?: string;
}) {
  const [draft, setDraft] = useState("");
  function commit() {
    const name = draft.trim();
    if (!name) {
      setDraft("");
      return;
    }
    if (!value.includes(name)) onChange([...value, name]);
    setDraft("");
  }
  return (
    <div className={`${styles.tags} ${error ? styles.tagsInvalid : ""}`}>
      {value.map((name) => (
        <span className={styles.tag} key={name}>
          {name}
          <button type="button" aria-label={`移除 ${name}`} onClick={() => onChange(value.filter((item) => item !== name))}>
            ×
          </button>
        </span>
      ))}
      <input
        className={styles.tagInput}
        value={draft}
        aria-label="指定司機姓名"
        placeholder={value.length ? "新增司機姓名" : "輸入司機姓名後按 Enter"}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === "," || event.key === "，" || event.key === "Tab") {
            if (event.key === "Enter" && !draft.trim()) return;
            if (event.key !== "Tab") event.preventDefault();
            commit();
          } else if (event.key === "Backspace" && !draft && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
      />
    </div>
  );
}

function DocumentInput({
  file,
  documentId,
  documentMimeType,
  onChange,
  error,
}: {
  file?: File;
  documentId?: string;
  documentMimeType?: string;
  onChange: (file: File | null) => void;
  error?: string;
}) {
  const inputId = useId();
  const mime = file?.type || documentMimeType || "";
  const previewName = file ? file.name : documentId ? `已上載文件（${mime || "未知格式"}）` : "";
  const objectUrl = useMemo(() => (file ? URL.createObjectURL(file) : ""), [file]);
  useEffect(() => () => { if (objectUrl) URL.revokeObjectURL(objectUrl); }, [objectUrl]);
  const previewHref = objectUrl || (documentId ? `/api/fleet/media/${encodeURIComponent(documentId)}` : "");
  const isImage = mime.startsWith("image/");

  let preview: ReactNode = null;
  if (previewHref && isImage) preview = <img className={styles.previewImage} src={previewHref} alt="文件預覽" />;
  else if (previewHref) {
    preview = (
      <a className={styles.previewLink} href={previewHref} target="_blank" rel="noreferrer">
        開啟文件預覽
      </a>
    );
  }

  return (
    <div className={`${styles.document} ${error ? styles.documentInvalid : ""}`}>
      <input
        id={inputId}
        key={file ? "file" : "empty"}
        className={styles.fileInput}
        type="file"
        accept={DOCUMENT_ACCEPT}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.files?.[0] ?? null)}
      />
      <label className={styles.fileButton} htmlFor={inputId}>
        {previewName ? "更換文件" : "選擇文件"}
      </label>
      <span className={styles.fileName}>{previewName || "支援 PDF、JPG、PNG"}</span>
      {previewName ? (
        <button type="button" className={styles.linkButton} onClick={() => onChange(null)}>
          移除
        </button>
      ) : null}
      {preview}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Reusable child fields                                               */
/* ------------------------------------------------------------------ */

export function RecordFields({
  kind,
  value,
  onChange,
  insurers,
  onAddInsurer,
  errors,
}: {
  kind: RecordKind;
  value: RecordValue;
  onChange: (next: RecordValue) => void;
  insurers: InsurerOption[];
  onAddInsurer: (name: string) => Promise<InsurerOption>;
  errors: Record<string, string>;
}) {
  const [insurerQuery, setInsurerQuery] = useState("");
  const [addingInsurer, setAddingInsurer] = useState(false);
  const [insurerError, setInsurerError] = useState("");
  const namedDrivers = useMemo(() => driverList(value.namedDrivers), [value.namedDrivers]);

  const set = useCallback(
    (key: string, next: unknown) => onChange({ ...value, [key]: next }),
    [onChange, value],
  );

  const filteredInsurers = useMemo(() => {
    const query = insurerQuery.trim().toLowerCase();
    if (!query) return insurers;
    return insurers.filter((insurer) => insurer.name.toLowerCase().includes(query));
  }, [insurers, insurerQuery]);

  const selectedInsurerName = insurers.find((insurer) => insurer.id === value.insurerId)?.name || text(value.provider);

  async function addInsurer() {
    const name = insurerQuery.trim();
    if (!name || addingInsurer) return;
    setAddingInsurer(true);
    setInsurerError("");
    try {
      const created = await onAddInsurer(name);
      onChange({ ...value, insurerId: created.id, provider: created.name });
      setInsurerQuery("");
    } catch (error) {
      setInsurerError(error instanceof Error ? error.message : "新增保險公司失敗");
    } finally {
      setAddingInsurer(false);
    }
  }

  const documentField = (
    <Field
      name="documentPath"
      label={kind === "insurance" ? "保險文件" : "牌簿文件"}
      error={errors.documentPath}
      hint="PDF、JPG 或 PNG；儲存時才上載。"
      wide
    >
      <DocumentInput
        file={typeof File !== "undefined" && value.file instanceof File ? value.file : undefined}
        documentId={text(value.documentId)}
        documentMimeType={text(value.documentMimeType)}
        onChange={(file) =>
          onChange({
            ...value,
            file: file ?? undefined,
            documentId: file === null ? undefined : value.documentId,
            documentMimeType: file === null ? undefined : value.documentMimeType,
            documentPath: file === null ? null : value.documentPath,
          })
        }
        error={errors.documentPath}
      />
    </Field>
  );

  const notesField = (
    <Field name="notes" label="備註" error={errors.notes} wide>
      <textarea
        className={styles.input}
        rows={3}
        value={text(value.notes)}
        onChange={(event) => set("notes", event.target.value)}
      />
    </Field>
  );

  if (kind === "insurance") {
    return (
      <div className={styles.grid}>
        <Field name="provider" label="保險公司" required error={errors.provider || errors.insurerId}>
          <div className={styles.combo}>
            <input
              className={styles.input}
              value={insurerQuery}
              aria-label="搜尋保險公司"
              placeholder={selectedInsurerName ? `已選：${selectedInsurerName}` : "搜尋保險公司"}
              onChange={(event) => setInsurerQuery(event.target.value)}
            />
            <div className={styles.options} role="listbox" aria-label="保險公司選項">
              {filteredInsurers.map((insurer) => (
                <button
                  key={insurer.id}
                  type="button"
                  role="option"
                  aria-selected={insurer.id === value.insurerId}
                  className={`${styles.option} ${insurer.id === value.insurerId ? styles.optionActive : ""}`}
                  onClick={() => {
                    onChange({ ...value, insurerId: insurer.id, provider: insurer.name });
                    setInsurerQuery("");
                  }}
                >
                  {insurer.name}
                </button>
              ))}
              {filteredInsurers.length === 0 ? <span className={styles.optionEmpty}>沒有符合的公司</span> : null}
              {insurerQuery.trim() ? (
                <button type="button" className={styles.optionAdd} onClick={addInsurer} disabled={addingInsurer}>
                  {addingInsurer ? "新增中…" : `＋ 新增「${insurerQuery.trim()}」`}
                </button>
              ) : null}
            </div>
          </div>
          {selectedInsurerName ? (
            <span className={styles.selected}>
              已選：{selectedInsurerName}
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => onChange({ ...value, insurerId: "", provider: "" })}
              >
                清除
              </button>
            </span>
          ) : null}
          {insurerError ? <span className={styles.error} role="alert">{insurerError}</span> : null}
        </Field>

        <Field name="policyNumber" label="保單號碼" required error={errors.policyNumber}>
          <input
            className={styles.input}
            value={text(value.policyNumber)}
            onChange={(event) => set("policyNumber", event.target.value)}
          />
        </Field>

        <Field name="coverageType" label="保障類型" required error={errors.coverageType}>
          <select
            className={styles.input}
            value={text(value.coverageType)}
            onChange={(event) => set("coverageType", event.target.value)}
          >
            <option value="">請選擇</option>
            {COVERAGE_TYPES.map((item) => (
              <option key={item.value} value={item.value}>{item.label}</option>
            ))}
          </select>
        </Field>

        <Field name="startDate" label="開始日" required error={errors.startDate}>
          <input
            className={styles.input}
            type="date"
            value={text(value.startDate)}
            onChange={(event) => set("startDate", event.target.value)}
          />
        </Field>

        <Field name="endDate" label="到期日" required error={errors.endDate}>
          <input
            className={styles.input}
            type="date"
            value={text(value.endDate)}
            onChange={(event) => set("endDate", event.target.value)}
          />
        </Field>

        <Field name="premium" label="年度保費（HKD）" required error={errors.premium}>
          <input
            className={styles.input}
            inputMode="decimal"
            value={text(value.premium)}
            onChange={(event) => set("premium", event.target.value)}
          />
        </Field>

        <Field name="ncdPercentage" label="無索償折扣（NCD %）" error={errors.ncdPercentage}>
          <input
            className={styles.input}
            inputMode="numeric"
            value={text(value.ncdPercentage)}
            onChange={(event) => set("ncdPercentage", event.target.value)}
          />
        </Field>

        <Field name="excess" label="自負額（HKD）" error={errors.excess}>
          <input
            className={styles.input}
            inputMode="decimal"
            value={text(value.excess)}
            onChange={(event) => set("excess", event.target.value)}
          />
        </Field>

        <Field
          name="namedDrivers"
          label="指定司機"
          error={errors.namedDrivers}
          hint="輸入姓名後按 Enter 或逗號加入；不是司機帳戶 ID。"
          wide
        >
          <DriverTags
            value={namedDrivers}
            onChange={(next) => onChange({ ...value, namedDrivers: next })}
            error={errors.namedDrivers}
          />
        </Field>

        {documentField}
        {notesField}
      </div>
    );
  }

  return (
    <div className={styles.grid}>
      <Field name="licenceType" label="牌照類型" required error={errors.licenceType}>
        <select
          className={styles.input}
          value={text(value.licenceType)}
          onChange={(event) => set("licenceType", event.target.value)}
        >
          <option value="">請選擇</option>
          {LICENCE_TYPES.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
      </Field>

      <Field name="licenceNumber" label="牌照編號" error={errors.licenceNumber} hint="選填；沒有編號不代表刪除。">
        <input
          className={styles.input}
          value={text(value.licenceNumber)}
          onChange={(event) => set("licenceNumber", event.target.value)}
        />
      </Field>

      <Field name="issuingAuthority" label="簽發機關" error={errors.issuingAuthority}>
        <input
          className={styles.input}
          value={text(value.issuingAuthority)}
          onChange={(event) => set("issuingAuthority", event.target.value)}
        />
      </Field>

      <Field name="issueDate" label="簽發日" required error={errors.issueDate}>
        <input
          className={styles.input}
          type="date"
          value={text(value.issueDate)}
          onChange={(event) => set("issueDate", event.target.value)}
        />
      </Field>

      <Field name="expiryDate" label="到期日" required error={errors.expiryDate}>
        <input
          className={styles.input}
          type="date"
          value={text(value.expiryDate)}
          onChange={(event) => set("expiryDate", event.target.value)}
        />
      </Field>

      <Field name="fee" label="牌照費用（HKD）" error={errors.fee} hint="可留空。">
        <input
          className={styles.input}
          inputMode="decimal"
          value={text(value.fee)}
          onChange={(event) => set("fee", event.target.value)}
        />
      </Field>

      {documentField}
      {notesField}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export function validateRecord(kind: RecordKind, value: RecordValue): Record<string, string> {
  const errors: Record<string, string> = {};

  const file = value.file;
  if (file !== undefined && file !== null) {
    if (!(typeof File !== "undefined" && file instanceof File)) errors.documentPath = "文件格式無效";
    else if (!DOCUMENT_TYPES.includes(file.type)) errors.documentPath = "只支援 PDF、JPG 或 PNG";
  }

  if (kind === "insurance") {
    if (!text(value.provider).trim() && !text(value.insurerId).trim()) errors.provider = "請選擇保險公司";
    if (!text(value.policyNumber).trim()) errors.policyNumber = "請輸入保單號碼";
    if (!COVERAGE_TYPES.some((item) => item.value === text(value.coverageType))) {
      errors.coverageType = "請選擇保障類型";
    }
    if (!isDate(text(value.startDate))) errors.startDate = "請選擇開始日";
    if (!isDate(text(value.endDate))) errors.endDate = "請選擇到期日";
    if (isDate(text(value.startDate)) && isDate(text(value.endDate)) && text(value.endDate) <= text(value.startDate)) {
      errors.endDate = "到期日必須晚於開始日";
    }
    const premiumRaw = text(value.premium).trim();
    const premium = amount(value.premium);
    if (!premiumRaw) errors.premium = "請輸入年度保費";
    else if (premium === null || premium < 0) errors.premium = "保費必須為非負數";
    else if (!/^\d+(\.\d{1,2})?$/.test(premiumRaw.replace(/,/g, ""))) errors.premium = "最多兩位小數";
    if (text(value.ncdPercentage).trim()) {
      const ncd = Number(value.ncdPercentage);
      if (!Number.isInteger(ncd) || ncd < 0 || ncd > 100) errors.ncdPercentage = "NCD 必須為 0–100 的整數";
    }
    if (text(value.excess).trim()) {
      const excess = amount(value.excess);
      if (excess === null || excess < 0) errors.excess = "自負額必須為非負數";
    }
    const drivers = driverList(value.namedDrivers);
    if (new Set(drivers).size !== drivers.length) errors.namedDrivers = "司機姓名不可重複";
  } else {
    if (!LICENCE_TYPES.some((item) => item.value === text(value.licenceType))) errors.licenceType = "請選擇牌照類型";
    if (!isDate(text(value.issueDate))) errors.issueDate = "請選擇簽發日";
    if (!isDate(text(value.expiryDate))) errors.expiryDate = "請選擇到期日";
    if (isDate(text(value.issueDate)) && isDate(text(value.expiryDate)) && text(value.expiryDate) <= text(value.issueDate)) {
      errors.expiryDate = "到期日必須晚於簽發日";
    }
    if (text(value.fee).trim()) {
      const fee = amount(value.fee);
      if (fee === null || fee < 0) errors.fee = "費用必須為非負數";
    }
  }

  return errors;
}

/* ------------------------------------------------------------------ */
/* Saving                                                              */
/* ------------------------------------------------------------------ */

const pendingRequests = new Map<string, string>();
const uploadCache = new Map<string, { id: string; storagePath: string; mimeType: string }>();

function requestIdFor(kind: RecordKind, id: string | undefined, vehicleId: string): string {
  const key = `${kind}:${id ?? "new"}:${vehicleId}`;
  const existing = pendingRequests.get(key);
  if (existing) return existing;
  const created = crypto.randomUUID();
  pendingRequests.set(key, created);
  return created;
}

function cleanBody(kind: RecordKind, value: RecordValue, isCreate: boolean): RecordValue {
  const base: RecordValue = { vehicleId: text(value.vehicleId).trim() };
  const tenantId = text(value.tenantId).trim();
  if (tenantId) base.tenantId = tenantId;
  if (isCreate && value.requestId) base.requestId = value.requestId;

  if (kind === "insurance") {
    return {
      ...base,
      insurerId: toTextOrNull(value.insurerId),
      provider: text(value.provider).trim(),
      policyNumber: text(value.policyNumber).trim(),
      coverageType: text(value.coverageType),
      startDate: text(value.startDate),
      endDate: text(value.endDate),
      premium: toNumberOrNull(value.premium),
      ncdPercentage: toNumberOrNull(value.ncdPercentage),
      excess: toNumberOrNull(value.excess),
      namedDrivers: driverList(value.namedDrivers),
      notes: toTextOrNull(value.notes),
    };
  }
  return {
    ...base,
    licenceType: text(value.licenceType),
    licenceNumber: toTextOrNull(value.licenceNumber),
    issuingAuthority: toTextOrNull(value.issuingAuthority),
    issueDate: text(value.issueDate),
    expiryDate: text(value.expiryDate),
    fee: toNumberOrNull(value.fee),
    notes: toTextOrNull(value.notes),
  };
}

export async function saveRecord(kind: RecordKind, value: RecordValue, id?: string): Promise<RecordValue> {
  const vehicleId = text(value.vehicleId).trim();
  if (!vehicleId) throw Object.assign(new Error("請選擇車輛"), { field: "vehicleId" });

  const isCreate = !id;
  const requestId = value.requestId || requestIdFor(kind, id, vehicleId);

  let documentPath = text(value.documentPath) || undefined;
  const file = value.file;

  if (file !== undefined && file !== null) {
    if (!(typeof File !== "undefined" && file instanceof File)) {
      throw Object.assign(new Error("文件格式無效"), { field: "documentPath" });
    }
    const uploadKey = `${requestId}:${file.name}:${file.size}:${file.lastModified}`;
    let uploaded = uploadCache.get(uploadKey);
    if (!uploaded) {
      const form = new FormData();
      form.append("file", file);
      form.append("vehicleId", vehicleId);
      form.append("kind", kind);
      try {
        uploaded = await fleetApi<{ id: string; storagePath: string; mimeType: string }>("/api/fleet/upload", {
          method: "POST",
          body: form,
        });
        uploadCache.set(uploadKey, uploaded);
      } catch (error) {
        const message = error instanceof Error ? error.message : "文件上載失敗";
        throw Object.assign(new Error(message), { field: (error as { field?: string }).field ?? "documentPath" });
      }
    }
    documentPath = uploaded.storagePath;
  }

  const body = cleanBody(kind, { ...value, requestId }, isCreate);
  if (documentPath) body.documentPath = documentPath;
  else if (value.documentPath === null) body.documentPath = null;

  const path = id ? `/api/fleet/${kind}/${encodeURIComponent(id)}` : `/api/fleet/${kind}`;
  const saved = await fleetApi<RecordValue>(path, { method: id ? "PATCH" : "POST", body: JSON.stringify(body) });
  pendingRequests.delete(`${kind}:${id ?? "new"}:${vehicleId}`);
  return saved;
}

/* ------------------------------------------------------------------ */
/* Options                                                             */
/* ------------------------------------------------------------------ */

function useInsurers(enabled: boolean): { insurers: InsurerOption[]; loading: boolean; failed: boolean; reload: () => void } {
  const [result, setResult] = useState<{ tick: number; insurers: InsurerOption[]; failed: boolean }>({ tick: -1, insurers: [], failed: false });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    fleetApi<{ insurers?: InsurerOption[] }>("/api/fleet/options")
      .then((data) => { if (active) setResult({ tick, insurers: data?.insurers ?? [], failed: false }); })
      .catch(() => { if (active) setResult({ tick, insurers: [], failed: true }); });
    return () => { active = false; };
  }, [enabled, tick]);

  const loading = enabled && result.tick !== tick;
  return { insurers: result.insurers, loading, failed: !loading && result.failed, reload: () => setTick((value) => value + 1) };
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function RecordEditor({ kind, id }: { kind: RecordKind; id?: string }) {
  const router = useRouter();
  const label = KIND_LABEL[kind];
  const [backHref, setBackHref] = useState(`${BASE}/${kind}`);
  const [value, setValue] = useState<RecordValue>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">(id ? "loading" : "ready");
  const [loadError, setLoadError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const savedIdRef = useRef<string | undefined>(id);
  const formRef = useRef<HTMLFormElement | null>(null);

  const bypass = useFleetGuard(dirty);
  const { insurers, loading: insurersLoading, failed: insurersFailed, reload: reloadInsurers } = useInsurers(kind === "insurance");

  useEffect(() => { setBackHref(fleetReturn(`${BASE}/${kind}`)); }, [kind]);

  const leave = useCallback((href: string) => {
    bypass();
    router.replace(href);
  }, [bypass, router]);

  const cancel = useCallback(() => {
    if (dirty && typeof window !== "undefined" && !window.confirm("尚未儲存的變更將會失去，確定離開？")) return;
    leave(backHref);
  }, [backHref, dirty, leave]);


  // Load the selected record for editing.
  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoadState("loading");
    fleetApi<RecordValue>(`/api/fleet/${kind}/${encodeURIComponent(id)}`)
      .then((row) => {
        if (!active) return;
        const next: RecordValue = { ...row };
        if (kind === "insurance") next.namedDrivers = driverList(row.namedDrivers);
        setValue(next);
        savedIdRef.current = text(row.id) || id;
        setLoadState("ready");
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(error instanceof Error ? error.message : "載入紀錄失敗");
        setLoadState("error");
      });
    return () => { active = false; };
  }, [id, kind]);

  function scrollToField(name?: string) {
    if (!name || !formRef.current) return;
    const target = formRef.current.querySelector<HTMLElement>(`[data-field="${name}"]`);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.querySelector<HTMLElement>("input, select, textarea, button")?.focus({ preventScroll: true });
  }

  function change(next: RecordValue) {
    setValue(next);
    setDirty(true);
    setErrors({});
    setSubmitError("");
    setSaveFailed(false);
  }


  async function addInsurer(name: string): Promise<InsurerOption> {
    return fleetApi<InsurerOption>("/api/fleet/options", {
      method: "POST",
      body: JSON.stringify({ kind: "insurer", name }),
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || loadState !== "ready") return;

    const nextErrors = validateRecord(kind, value);
    if (!text(value.vehicleId).trim()) nextErrors.vehicleId = "請選擇車輛";
    setErrors(nextErrors);
    const firstKey = Object.keys(nextErrors)[0];
    if (firstKey) {
      scrollToField(firstKey);
      return;
    }

    setSubmitting(true);
    setSubmitError("");
    setSaveFailed(false);
    try {
      await saveRecord(kind, value, savedIdRef.current);
      setSubmitting(false);
      setDirty(false);
      leave(backHref);
    } catch (error) {
      setSubmitting(false);
      const field = (error as { field?: string }).field;
      const message = error instanceof Error ? error.message : "儲存失敗，請重試";
      if (field) {
        setErrors({ [field]: message });
        scrollToField(field);
      }
      setSubmitError(message);
      setSaveFailed(true);
    }
  }

  const title = `${id ? "編輯" : "新增"}${label}`;

  const body = (children: ReactNode) => (
    <AdminConsoleShell title={`車輛${label}`}>
      <section className={styles.page}>
        <header className={styles.heading}>
          <div>
            <nav className={styles.breadcrumb} aria-label="麵包屑">
              <button type="button" className={styles.crumbLink} onClick={cancel}>返回列表</button>
              <span aria-hidden="true">/</span>
              <Link className={styles.crumbLink} href={BASE}>車輛管理</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{title}</span>
            </nav>
            <h2>{title}</h2>
            <p>{[value.tenantName,value.licensePlate, value.policyNumber || value.licenceNumber].filter(Boolean).join(' · ')}</p>
          </div>
          {loadState==='ready' && <div className={styles.actionButtons}>
            <button type="button" className="console-button" disabled={submitting} onClick={cancel}>取消</button>
            <button type="submit" form="fleet-record-form" className="console-button console-button-primary" disabled={submitting}>{submitting?'儲存中…':'儲存'}</button>
          </div>}
        </header>
        {children}
      </section>
    </AdminConsoleShell>
  );

  if (loadState === "loading") {
    return body(<div className={styles.state} role="status">正在載入{label}紀錄…</div>);
  }

  if (loadState === "error") {
    return body(
      <div className={styles.stateError} role="alert">
        <strong>載入{label}紀錄失敗</strong>
        <p>{loadError || "請檢查連結或稍後重試。"}</p>
        <div className={styles.stateActions}>
          <button type="button" className="console-button" onClick={() => window.location.reload()}>重試</button>
          <button type="button" className="console-button console-button-primary" onClick={cancel}>返回列表</button>
        </div>
      </div>,
    );
  }

  return body(
    <form id="fleet-record-form" ref={formRef} className={styles.form} onSubmit={submit} noValidate>
      <section className={styles.section}>
        <header className={styles.sectionHeader}>
          <h3>機構及車輛</h3>
          <p>{id?'編輯時不可轉移機構或車輛。':'先選機構，再搜尋所屬車輛。'}</p>
        </header>
        <VehiclePicker value={value} locked={!!id} onChange={change} errors={errors}/>
      </section>

      <section className={styles.section}>
        <header className={styles.sectionHeader}>
          <h3>紀錄資料</h3>
          <p>{label}欄位；標 <span className={styles.required}>*</span> 者為必填。</p>
        </header>
        {insurersFailed ? (
          <div className={styles.inlineError} role="alert">
            無法載入保險公司選項。
            <button type="button" className={styles.linkButton} onClick={reloadInsurers}>重試</button>
          </div>
        ) : null}
        <RecordFields
          kind={kind}
          value={value}
          onChange={change}
          insurers={insurers}
          onAddInsurer={addInsurer}
          errors={errors}
        />
        {insurersLoading && kind === "insurance" ? <span className={styles.hint}>載入保險公司選項中…</span> : null}
      </section>

      {submitError ? <div className={styles.inlineError} role="alert">{submitError}</div> : null}
      {saveFailed ? (
        <div className={styles.inlineNotice} role="status">
          未儲存的資料仍在表單中；已上載的文件會保留，重試不會重複上載。
        </div>
      ) : null}

      <footer className={styles.actions}>
        <span className={styles.dirty}>{dirty ? "尚未儲存的變更" : "沒有未儲存的變更"}</span>
        <div className={styles.actionButtons}>
          <button type="button" className="console-button" onClick={cancel} disabled={submitting}>取消</button>
          <button type="submit" className="console-button console-button-primary" disabled={submitting}>
            {submitting ? "儲存中…" : "儲存"}
          </button>
        </div>
      </footer>
    </form>,
  );
}
