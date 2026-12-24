"use client";

import { FormEvent, useId, useState } from "react";
import { type DeliveryItem, type DeliveryTemplate, newDeliveryId, newTemplateId } from "@/lib/console/deliveries";
import type { InventoryItem, ResourceOption } from "./lib/dispatch-types";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import styles from "./dispatch.module.css";

type TemplateDraft = {
  id?: string;
  deliveryId?: string;
  warehouseId: string;
  customerId: string;
  senderAccount: string;
  sender: string;
  recipient: string;
  address: string;
  items: DeliveryItem[];
  active: boolean;
};

function toDraft(template?: DeliveryTemplate): TemplateDraft {
  return {
    id: template?.id,
    deliveryId: template?.deliveryId,
    warehouseId: template?.warehouseId ?? "",
    customerId: template?.customerId ?? "",
    senderAccount: template?.senderAccount ?? "",
    sender: template?.sender ?? "",
    recipient: template?.recipient ?? "",
    address: template?.address ?? "",
    items: template?.items ?? [],
    active: template?.active ?? true,
  };
}

export function TemplateEditorDialog({ template, users, currentAccount, warehouses, inventory, customers, onClose, onSave }: {
  template?: DeliveryTemplate;
  users: { account: string; name: string; company: string; active: number }[];
  currentAccount: string;
  warehouses: ResourceOption[];
  inventory: InventoryItem[];
  customers: ResourceOption[];
  onClose: () => void;
  onSave: (row: DeliveryTemplate) => Promise<boolean>;
}) {
  const titleId = useId();
  const [draft, setDraft] = useState<TemplateDraft>(() => ({ ...toDraft(template), senderAccount: template?.senderAccount ?? currentAccount }));
  const recipientFieldId = useId();
  const [manualRecipient, setManualRecipient] = useState(() => Boolean(template?.recipient && !template.customerId));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const editing = Boolean(template);
  function update(patch: Partial<TemplateDraft>) { setDraft((current) => ({ ...current, ...patch })); }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!draft.senderAccount || (!manualRecipient && !draft.customerId) || (manualRecipient && (!draft.recipient.trim() || !draft.address.trim())) || !draft.warehouseId) {
      setError("請填妥寄件人、收件人、地址及倉庫。");
      return;
    }
    const sender = users.find((user) => user.account === draft.senderAccount);
    const customer = customers.find((item) => item.id === draft.customerId);
    if (!sender || (!manualRecipient && !customer)) {
      setError("所選使用者或客戶已不存在，請重新選擇。");
      return;
    }
    setError("");
    setSaving(true);
    const timestamp = new Date().toISOString();
    const row: DeliveryTemplate = {
      id: draft.id ?? newTemplateId(),
      deliveryId: draft.deliveryId ?? newDeliveryId(),
      warehouseId: draft.warehouseId,
      inventoryIds: draft.items.map((item) => (item as DeliveryItem & { inventoryId?: string }).inventoryId).filter((id): id is string => Boolean(id)),
      customerId: manualRecipient ? undefined : customer?.id,
      sender: sender.company ? `${sender.name}（${sender.company}）` : sender.name,
      senderAccount: sender.account,
      recipient: manualRecipient ? draft.recipient.trim() : customer?.name ?? "",
      address: manualRecipient ? draft.address.trim() : customer?.address ?? "",
      items: draft.items,
      defaultDriver: "",
      defaultVehicleId: undefined,
      defaultTime: "",
      active: draft.active,
      createdAt: template?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    const ok = await onSave(row);
    setSaving(false);
    if (!ok) setError("儲存失敗，請檢查網絡後重試。");
  }

  const availableInventory = draft.warehouseId
    ? inventory.filter((item) => {
        const warehouse = warehouses.find((entry) => entry.id === draft.warehouseId);
        return warehouse && (item.warehouse === warehouse.id || item.warehouse === warehouse.name);
      })
    : [];
  const inventoryIds = draft.items.map((item) => (item as DeliveryItem & { inventoryId?: string }).inventoryId).filter((id): id is string => Boolean(id));

  return <div className="console-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
    <section className="console-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="template-dialog">
      <header><div><h3 id={titleId}>{editing ? "更改訂單" : "新增訂單"}</h3>{editing && <p>{`${template?.deliveryId || template?.id} · 只更新訂單主檔`}</p>}</div><button type="button" onClick={onClose} aria-label="關閉" disabled={saving}>×</button></header>
      <form onSubmit={submit} noValidate data-testid="template-form">
        <div className="create-form-grid">
          <fieldset>
            <legend>寄件人</legend>
            <label>選擇使用者<Select value={draft.senderAccount} onValueChange={(account) => {
              const user = users.find((item) => item.account === account);
              update({ senderAccount: account ?? "", sender: user ? (user.company ? `${user.name}（${user.company}）` : user.name) : "" });
            }}><SelectTrigger aria-label="選擇寄件人" data-testid="template-sender"><SelectValue placeholder="請選擇寄件人" /></SelectTrigger><SelectContent>{users.filter((user) => user.active).map((user) => <SelectItem key={user.account} value={user.account}>{user.name}{user.company ? ` · ${user.company}` : ""}</SelectItem>)}</SelectContent></Select></label>
          </fieldset>
          <fieldset>
            <legend>收件人</legend>
            <div className={styles.recipientField}>
              <div className={styles.recipientLabel}>
                <label htmlFor={recipientFieldId}>{manualRecipient ? "收件人聯絡人" : "選擇客戶"}</label>
                <button type="button" disabled={saving} onClick={() => {
                  setManualRecipient(!manualRecipient);
                  update({ customerId: "", recipient: "", address: "" });
                  setError("");
                }}>
                  {manualRecipient ? "返回選擇現有客戶" : "+ 新增收件人"}
                </button>
              </div>
              {manualRecipient ? (
                <input id={recipientFieldId} required value={draft.recipient} onChange={(event) => update({ recipient: event.target.value })} placeholder="輸入聯絡人姓名" />
              ) : (
                <Select value={draft.customerId || null} onValueChange={(value) => {
                  const customer = customers.find((item) => item.id === value);
                  update({ customerId: value ?? "", recipient: customer?.name ?? "", address: customer?.address ?? "" });
                }}>
                  <SelectTrigger id={recipientFieldId} aria-label="選擇收件人" data-testid="template-recipient">
                    <SelectValue placeholder="請選擇客戶">{customers.find((item) => item.id === draft.customerId)?.name}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__choose_customer__" disabled>請選擇客戶</SelectItem>
                    {customers.length > 0 && <SelectSeparator />}
                    {customers.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>
            {(manualRecipient || draft.customerId) && (
              <label>收件地址
                <input required={manualRecipient} readOnly={!manualRecipient} value={draft.address}
                  onChange={(event) => update({ address: event.target.value })}
                  placeholder={manualRecipient ? "輸入完整送貨地址" : "此客戶尚未設定地址"} data-testid="template-address" />
              </label>
            )}
          </fieldset>
          <fieldset>
            <legend>貨品</legend>
            <label>先選擇倉庫<Select value={draft.warehouseId} onValueChange={(warehouseId) => update({ warehouseId: warehouseId ?? "", items: [] })}><SelectTrigger aria-label="先選擇倉庫"><SelectValue placeholder="請選擇倉庫" /></SelectTrigger><SelectContent>{warehouses.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></label>
            <label>倉庫內庫存<Select multiple value={inventoryIds} onValueChange={(ids) => update({ items: ids.flatMap((id) => {
              const stock = availableInventory.find((item) => item.id === id);
              const existing = draft.items.find((item) => (item as DeliveryItem & { inventoryId?: string }).inventoryId === id);
              return stock ? [{ name: stock.name, quantity: existing?.quantity ?? 1, unit: stock.unit ?? "件", inventoryId: stock.id } as DeliveryItem] : [];
            }) })}><SelectTrigger aria-label="倉庫內庫存" data-testid="template-inventory" disabled={!draft.warehouseId}><span className="ui-select-trigger-copy">{inventoryIds.length ? `已選擇 ${inventoryIds.length} 項庫存` : draft.warehouseId ? "請選擇庫存品項" : "請先選擇倉庫"}</span></SelectTrigger><SelectContent>{availableInventory.map((item) => <SelectItem key={item.id} value={item.id}>{item.name} · 現有 {item.quantity ?? 0} {item.unit ?? ""}</SelectItem>)}</SelectContent></Select></label>
            {!availableInventory.length && draft.warehouseId && <p className={styles.assignHint}>此倉庫目前沒有庫存品項。</p>}
            {draft.items.length > 0 && <section className="template-inventory-details" aria-label="已選貨品詳細資料"><header><strong>已選貨品</strong><span>{draft.items.length} 項</span></header><div className="template-inventory-details-list">{draft.items.map((line) => {
              const stockId = (line as DeliveryItem & { inventoryId?: string }).inventoryId;
              const stock = availableInventory.find((item) => item.id === stockId);
              if (!stock) return null;
              const available = Math.max(0, (stock.quantity ?? 0) - (stock.reserved ?? 0));
              return <article key={stock.id}><div className="template-inventory-detail-heading"><strong>{stock.name}</strong><button type="button" aria-label={`移除${stock.name}`} onClick={() => update({ items: draft.items.filter((item) => (item as DeliveryItem & { inventoryId?: string }).inventoryId !== stock.id) })}>移除</button></div><dl><div><dt>SKU</dt><dd>{stock.sku || "未設定"}</dd></div><div><dt>倉庫</dt><dd>{warehouses.find((item) => item.id === draft.warehouseId)?.name ?? "—"}</dd></div><div><dt>貨品類型</dt><dd>{stock.type || "未分類"}</dd></div><div><dt>現有庫存</dt><dd>{stock.quantity ?? 0} {stock.unit ?? "件"}</dd></div><div><dt>可用庫存</dt><dd>{available} {stock.unit ?? "件"}</dd></div></dl><label>訂購數量<input type="number" min="1" max={available || undefined} value={line.quantity} onChange={(event) => { const quantity = Math.max(1, Number(event.target.value) || 1); update({ items: draft.items.map((item) => (item as DeliveryItem & { inventoryId?: string }).inventoryId === stock.id ? { ...item, quantity } : item) }); }} /></label></article>;
            })}</div></section>}
          </fieldset>
        </div>
        {error && <p className={styles.assignFormError} role="alert">{error}</p>}
        <footer>
          <button type="button" className="console-button" onClick={onClose} disabled={saving}>取消</button>
          <button type="submit" className="console-button console-button-primary" disabled={saving} data-testid="template-submit">{saving ? "儲存中…" : editing ? "儲存變更" : "建立訂單"}</button>
        </footer>
      </form>
    </section>
  </div>;
}
