"use client";

import { FormEvent, useId, useMemo, useState } from "react";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { newDailyDispatchId, type DeliveryTemplate } from "@/lib/console/deliveries";
import { vehicleDispatchFields, type DispatchRecord } from "@/lib/console/dispatch-sync";
import type { FleetVehicle } from "@/lib/console/vehicles";
import {
  isRowLocked,
  type AssignJobInput,
  type AssignmentDraft,
  type DraftItem,
  type ExtendedDispatchRecord,
  type InventoryItem,
  type ResourceOption,
} from "./lib/dispatch-types";
import {
  availableQuantity,
  draftFromDeliveryItem,
  inventoryBelongsToWarehouse,
  inventoryDraft,
  itemErrorKey,
  jobErrorKey,
  manualDraft,
  validateAssignment,
} from "./lib/dispatch-validation";
import styles from "./dispatch.module.css";

export type AssignDialogProps = {
  jobs: AssignJobInput[];
  drivers: string[];
  vehicles: FleetVehicle[];
  inventory: InventoryItem[];
  warehouses: ResourceOption[];
  defaultDate: string;
  onClose: () => void;
  onSubmit: (rows: ExtendedDispatchRecord[]) => Promise<boolean>;
};

function seedDrafts(jobs: AssignJobInput[]): Record<string, AssignmentDraft> {
  return Object.fromEntries(jobs.map((job) => [job.key, {
    warehouseId: job.warehouseId ?? job.existingRow?.warehouseId ?? "",
    items: job.items.length
      ? job.items.map((item, index) => draftFromDeliveryItem(item, index))
      : [inventoryDraft()],
  }]));
}

export function AssignDispatchDialog({ jobs, drivers, vehicles, inventory: catalogInventory, warehouses, defaultDate, onClose, onSubmit }: AssignDialogProps) {
  // Adjustments replace the job's own reservation rather than consuming it twice.
  const inventory = useMemo(() => {
    const own = new Map<string, number>();
    for (const job of jobs) for (const item of job.existingRow?.items ?? []) {
      if (item.inventoryId) own.set(item.inventoryId, (own.get(item.inventoryId) ?? 0) + item.quantity);
    }
    return catalogInventory.map(stock => ({...stock, reserved: Math.max(0, (stock.reserved ?? 0) - (own.get(stock.id) ?? 0))}));
  }, [catalogInventory, jobs]);
  const titleId = useId();
  const first = jobs[0];
  const isBatch = jobs.length > 1;
  const locked = jobs.some((job) => job.existingRow && isRowLocked(job.existingRow));
  const [driver, setDriver] = useState(first?.existingRow?.driver ?? first?.driver ?? "");
  const [vehicleId, setVehicleId] = useState(first?.existingRow?.vehicleId ?? first?.vehicleId ?? "");
  const [dispatchDate, setDispatchDate] = useState(first?.existingRow?.dispatchDate ?? defaultDate);
  const [time, setTime] = useState(first?.existingRow?.time ?? first?.time ?? "09:00");
  const [notes, setNotes] = useState(first?.existingRow?.notes ?? first?.notes ?? "");
  const [drafts, setDrafts] = useState<Record<string, AssignmentDraft>>(() => seedDrafts(jobs));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  // Keep the same IDs if the server committed but the response was lost.
  const [newIds] = useState(() => new Map(jobs.map(job => [job.key, newDailyDispatchId()])));

  const activeDrivers = useMemo(() => [...new Set(drivers.filter(Boolean))], [drivers]);
  const totalUnits = jobs.reduce((sum, job) => sum + (drafts[job.key]?.items.length ?? 0), 0);

  function updateDraft(jobKey: string, update: (draft: AssignmentDraft) => AssignmentDraft) {
    setDrafts((current) => ({ ...current, [jobKey]: update(current[jobKey] ?? { warehouseId: "", items: [] }) }));
  }

  function updateItem(jobKey: string, itemKey: string, patch: Partial<DraftItem>) {
    updateDraft(jobKey, (draft) => ({ ...draft, items: draft.items.map((item) => item.key === itemKey ? { ...item, ...patch } : item) }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || locked) return;
    const result = validateAssignment({ jobs, drafts, driver, drivers: activeDrivers, inventory, warehouses });
    if (!result.ok) {
      setFieldErrors(result.fieldErrors);
      setFormError(result.formError);
      return;
    }
    setFieldErrors({});
    setFormError("");
    setSaving(true);
    const vehicle = vehicles.find((item) => item.id === vehicleId);
    const timestamp = new Date().toISOString();
    const rows: ExtendedDispatchRecord[] = result.jobs.map(({ job, warehouseId, items }) => {
      const previous = job.existingRow;
      const previousItems = previous?.items ?? [];
      const snapshotItems = items.map((item) => {
        const match = previousItems.find((old) => old.name === item.name);
        return match ? { ...item, actualQuantity: (match as { actualQuantity?: number }).actualQuantity, image: match.image, imageUrl: match.imageUrl } : item;
      });
      const base: ExtendedDispatchRecord = {
        id: previous?.id ?? newIds.get(job.key)!,
        templateId: job.templateId,
        dispatchDate,
        sender: previous?.sender ?? job.sender,
        recipient: previous?.recipient ?? job.recipient,
        address: previous?.address ?? job.address,
        items: snapshotItems,
        inventoryIds: items.flatMap((item) => item.inventoryId ? [item.inventoryId] : []),
        driver,
        vehicleId: vehicleId || undefined,
        time,
        status: "已分配",
        createdAt: previous?.createdAt ?? timestamp,
        updatedAt: timestamp,
        warehouseId,
        notes: notes.trim() || undefined,
        pickupAddress: warehouses.find((warehouse) => warehouse.id === warehouseId)?.address ?? previous?.pickupAddress,
        ...vehicleDispatchFields(vehicle),
      };
      const merged = previous ? { ...previous, ...base } : base;
      // Never let an assignment edit wipe pickup / delivery evidence.
      if (previous?.pickedUpAt) merged.pickedUpAt = previous.pickedUpAt;
      if (previous?.status && isRowLocked(previous)) merged.status = previous.status;
      else if (previous?.status === "已取消") merged.status = previous.status;
      return merged;
    });
    const ok = await onSubmit(rows);
    setSaving(false);
    if (!ok) setFormError("儲存失敗，請檢查網絡後重試。已保留你輸入的內容。");
  }

  return <div className="console-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
    <section className="console-modal assign-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="assign-dialog">
      <header>
        <div>
          <h3 id={titleId}>{isBatch ? `批次指派 ${jobs.length} 張配送單` : "指派司機"}</h3>
          <p>{isBatch ? `${jobs.length} 張配送單 · ` : `${first?.deliveryId || first?.templateId} · `}司機必填，車輛及日期時間可調整。</p>
        </div>
        <button type="button" onClick={onClose} aria-label="關閉指派表單" disabled={saving}>×</button>
      </header>
      <form onSubmit={submit} noValidate data-testid="assign-form">
        <div className={styles.assignFormGrid}>
          <fieldset className={styles.assignPanel}>
            <legend className={styles.assignLegend}>派送安排</legend>
            <label className={styles.assignField}><span>司機<span className={styles.requiredMark} aria-hidden="true">＊</span></span>
              <select name="driver" value={driver} onChange={(event) => setDriver(event.target.value)} aria-invalid={Boolean(fieldErrors.driver)} aria-describedby={fieldErrors.driver ? "assign-driver-error" : undefined} required data-testid="assign-driver">
                <option value="">請選擇司機</option>
                {activeDrivers.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            {fieldErrors.driver && <p className={styles.fieldError} id="assign-driver-error" role="alert">{fieldErrors.driver}</p>}
            {!activeDrivers.length && <p className={styles.assignWarning} role="status">目前沒有啟用中的司機，請先到使用者管理啟用司機帳號。</p>}
            <label className={styles.assignField}>車輛（選填）
              <select name="vehicleId" value={vehicleId} onChange={(event) => setVehicleId(event.target.value)} data-testid="assign-vehicle">
                <option value="">不指定車輛</option>
                {vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.plate} · {vehicle.model}</option>)}
              </select>
            </label>
            <div className={styles.assignDateTime}>
              <label className={styles.assignField}>派送日期<input name="dispatchDate" type="date" value={dispatchDate} onChange={(event) => setDispatchDate(event.target.value)} required data-testid="assign-date"/></label>
              <label className={styles.assignField}>時間<input name="time" type="time" value={time} onChange={(event) => setTime(event.target.value)} required data-testid="assign-time"/></label>
            </div>
            <label className={styles.assignField}>備註（選填）<textarea name="notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="例如：管理員備註、特別指示" data-testid="assign-notes"/></label>
          </fieldset>

          <fieldset className={styles.assignPanel}>
            <legend className={styles.assignLegend}>貨品{isBatch ? ` · ${jobs.length} 張單` : ""}</legend>
            {locked && <p className={styles.assignWarning} role="alert"><AlertTriangle size={13}/> 已取貨的派單不可再修改。</p>}
            <div className={styles.assignJobs}>
              {jobs.map((job, index) => {
                const draft = drafts[job.key] ?? { warehouseId: "", items: [] };
                const warehouse = warehouses.find((item) => item.id === draft.warehouseId);
                const warehouseError = fieldErrors[jobErrorKey(job.key, "warehouse")];
                const itemsError = fieldErrors[jobErrorKey(job.key, "items")];
                return <article className={styles.assignJob} key={job.key} data-testid={`assign-job-${index}`}>
                  <header>
                    <strong>{job.deliveryId || job.templateId}</strong>
                    <small>{job.sender} → {job.recipient}</small>
                    <span>{job.address}</span>
                  </header>
                  <label>倉庫
                    <select name="warehouseId" value={draft.warehouseId} onChange={(event) => updateDraft(job.key, (current) => ({ ...current, warehouseId: event.target.value }))} aria-invalid={Boolean(warehouseError)} aria-describedby={warehouseError ? `warehouse-error-${job.key}` : undefined} data-testid={`assign-warehouse-${index}`}>
                      <option value="">請選擇倉庫</option>
                      {warehouses.map((item) => <option key={item.id} value={item.id}>{item.name}{item.address ? ` · ${item.address}` : ""}</option>)}
                    </select>
                  </label>
                  {warehouseError && <p className={styles.fieldError} id={`warehouse-error-${job.key}`} role="alert">{warehouseError}</p>}
                  {warehouse && <p className={styles.assignHint}>取貨地址：{warehouse.address || "倉庫未登記地址"}</p>}
                  <div className={styles.assignItems}>
                    {draft.items.map((item, itemIndex) => {
                      const stock = inventory.find((entry) => entry.id === item.inventoryId);
                      const options = inventory.filter((entry) => !warehouse || inventoryBelongsToWarehouse(entry, warehouse));
                      const error = fieldErrors[itemErrorKey(job.key, item.key)];
                      const errorId = `item-error-${job.key}-${item.key}`;
                      return <div className={`${styles.assignItem} ${error ? styles.hasError : ""}`} key={item.key} data-testid={`assign-item-${index}-${itemIndex}`}>
                        {item.source === "inventory" ? <>
                          <select aria-label="庫存品項" value={item.inventoryId ?? ""} onChange={(event) => updateItem(job.key, item.key, { inventoryId: event.target.value })} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} data-testid={`assign-item-select-${index}-${itemIndex}`}>
                            <option value="">選擇庫存品項</option>
                            {options.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · 可用 {availableQuantity(entry)} {entry.unit ?? ""}{entry.sku ? ` · ${entry.sku}` : ""}</option>)}
                          </select>
                          <input aria-label="數量" type="number" min={1} step={1} inputMode="numeric" value={item.quantity} onChange={(event) => updateItem(job.key, item.key, { quantity: event.target.value })} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} data-testid={`assign-item-qty-${index}-${itemIndex}`}/>
                          <span className={styles.assignUnit}>{stock?.unit ?? "件"}</span>
                        </> : <>
                          <input aria-label="手動貨品名稱" placeholder="貨品名稱" value={item.name} onChange={(event) => updateItem(job.key, item.key, { name: event.target.value })} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} data-testid={`assign-item-name-${index}-${itemIndex}`}/>
                          <input aria-label="數量" type="number" min={1} step={1} inputMode="numeric" value={item.quantity} onChange={(event) => updateItem(job.key, item.key, { quantity: event.target.value })} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} data-testid={`assign-item-qty-${index}-${itemIndex}`}/>
                          <input aria-label="單位" placeholder="件" value={item.unit ?? ""} onChange={(event) => updateItem(job.key, item.key, { unit: event.target.value })}/>
                        </>}
                        <button type="button" className={styles.assignItemRemove} aria-label="移除貨品" onClick={() => updateDraft(job.key, (current) => ({ ...current, items: current.items.filter((entry) => entry.key !== item.key) }))}><Trash2 size={13}/></button>
                        {error && <p className={styles.fieldError} id={errorId} role="alert">{error}</p>}
                      </div>;
                    })}
                  </div>
                  {itemsError && <p className={styles.fieldError} role="alert">{itemsError}</p>}
                  <div className={styles.assignItemActions}>
                    <button type="button" onClick={() => updateDraft(job.key, (current) => ({ ...current, items: [...current.items, inventoryDraft()] }))}><Plus size={12}/> 庫存品項</button>
                    <button type="button" onClick={() => updateDraft(job.key, (current) => ({ ...current, items: [...current.items, manualDraft()] }))}><Plus size={12}/> 手動貨品</button>
                  </div>
                </article>;
              })}
            </div>
          </fieldset>
        </div>
        {formError && <p className={styles.assignFormError} role="alert" data-testid="assign-error">{formError}</p>}
        <footer>
          <span className={styles.assignSummary}>{jobs.length} 張單 · {totalUnits} 個貨品項目</span>
          <button type="button" className="console-button" onClick={onClose} disabled={saving}>取消</button>
          <button type="submit" className="console-button console-button-primary" disabled={saving || locked || !activeDrivers.length} data-testid="assign-submit">{saving ? "儲存中…" : isBatch ? `確認指派 ${jobs.length} 張` : "確認指派"}</button>
        </footer>
      </form>
    </section>
  </div>;
}

export type { DispatchRecord };

export function jobFromTemplate(template: DeliveryTemplate): AssignJobInput {
  return {
    key: `job-${template.id}`,
    templateId: template.id,
    deliveryId: template.deliveryId,
    sender: template.sender,
    recipient: template.recipient,
    address: template.address,
    warehouseId: template.warehouseId,
    items: template.items,
    inventoryIds: template.inventoryIds,
    time: template.defaultTime || "09:00",
    driver: template.defaultDriver || "", 
    vehicleId: template.defaultVehicleId,
  };
}

export function jobFromRow(row: ExtendedDispatchRecord): AssignJobInput {
  return {
    key: `row-${row.id}`,
    templateId: row.templateId,
    deliveryId: row.id,
    sender: row.sender,
    recipient: row.recipient,
    address: row.address,
    warehouseId: row.warehouseId,
    items: row.items,
    inventoryIds: row.inventoryIds,
    time: row.time,
    driver: row.driver,
    vehicleId: row.vehicleId,
    existingRow: row,
  };
}
