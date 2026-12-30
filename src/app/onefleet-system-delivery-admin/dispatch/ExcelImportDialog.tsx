"use client";

import { useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { newDeliveryId, newTemplateId, type DeliveryItem, type DeliveryTemplate } from "@/lib/console/deliveries";
import type { ResourceOption } from "./lib/dispatch-types";

type FieldKey =
  | "deliveryId"
  | "sender"
  | "recipient"
  | "address"
  | "warehouse"
  | "itemName"
  | "itemQty"
  | "itemUnit"
  | "sku";

const FIELD_META: { key: FieldKey; label: string; required?: boolean; aliases: string[] }[] = [
  { key: "deliveryId", label: "配送單 ID", aliases: ["配送單id", "配送單號", "訂單編號", "訂單id", "單號", "deliveryid", "orderid", "orderno", "dn", "deliverynote"] },
  { key: "sender", label: "寄件人 / 公司", required: true, aliases: ["寄件人", "寄件公司", "寄出", "發貨方", "sender", "shipper", "from", "sendername"] },
  { key: "recipient", label: "收件人 / 客戶", required: true, aliases: ["收件人", "客戶", "客戶名稱", "收貨人", "recipient", "customer", "consignee", "to", "receiver"] },
  { key: "address", label: "送貨地址", required: true, aliases: ["地址", "送貨地址", "收貨地址", "目的地", "address", "deliveryaddress", "destination"] },
  { key: "warehouse", label: "倉庫", aliases: ["倉庫", "取貨倉庫", "出貨倉庫", "warehouse", "depot", "warehouseid"] },
  { key: "itemName", label: "貨品名稱", aliases: ["貨品", "貨品名稱", "商品", "品名", "item", "itemname", "product", "description"] },
  { key: "itemQty", label: "數量", aliases: ["數量", "件數", "qty", "quantity", "amount", "count"] },
  { key: "itemUnit", label: "單位", aliases: ["單位", "unit", "uom"] },
  { key: "sku", label: "SKU / 條碼", aliases: ["sku", "貨號", "barcode", "條碼", "國際條碼", "itemcode"] },
];

const normalizeHeader = (header: string) => header.toLowerCase().replace(/[\s_\-()（）/]+/g, "");

function autoMapHeaders(headers: string[]): Partial<Record<FieldKey, string>> {
  const mapping: Partial<Record<FieldKey, string>> = {};
  const used = new Set<string>();

  for (const field of FIELD_META) {
    const exact = headers.find((h) => !used.has(h) && field.aliases.includes(normalizeHeader(h)));
    if (exact) {
      mapping[field.key] = exact;
      used.add(exact);
      continue;
    }
    const partial = headers.find((h) => {
      if (used.has(h)) return false;
      const norm = normalizeHeader(h);
      return field.aliases.some((alias) => alias.length >= 2 && (norm.includes(alias) || alias.includes(norm)));
    });
    if (partial) {
      mapping[field.key] = partial;
      used.add(partial);
    }
  }
  return mapping;
}

const cellText = (value: unknown) => (value == null ? "" : String(value).trim());

export function ExcelImportDialog({
  open,
  warehouses,
  customers,
  onClose,
  onImport,
}: {
  open: boolean;
  warehouses: ResourceOption[];
  customers: ResourceOption[];
  onClose: () => void;
  onImport: (rows: DeliveryTemplate[]) => Promise<boolean>;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Partial<Record<FieldKey, string>>>({});
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);

  const previewRows = useMemo(() => {
    return rawRows.map((row, index) => {
      const deliveryId = mapping.deliveryId ? cellText(row[mapping.deliveryId]) : "";
      const sender = mapping.sender ? cellText(row[mapping.sender]) : "";
      const recipient = mapping.recipient ? cellText(row[mapping.recipient]) : "";
      const address = mapping.address ? cellText(row[mapping.address]) : "";
      const warehouseText = mapping.warehouse ? cellText(row[mapping.warehouse]) : "";
      const itemName = mapping.itemName ? cellText(row[mapping.itemName]) : "";
      const itemQtyRaw = mapping.itemQty ? cellText(row[mapping.itemQty]) : "";
      const itemUnit = mapping.itemUnit ? cellText(row[mapping.itemUnit]) : "";
      const sku = mapping.sku ? cellText(row[mapping.sku]) : "";

      const matchedWarehouse = warehouseText
        ? warehouses.find((w) => w.id === warehouseText || w.name === warehouseText || w.code === warehouseText)
        : undefined;
      const matchedSender = sender
        ? customers.find((c) => c.name === sender)
        : undefined;
      const matchedRecipient = recipient
        ? customers.find((c) => c.name === recipient)
        : undefined;

      const missing: string[] = [];
      if (!sender) missing.push("寄件人");
      if (!recipient) missing.push("收件人");
      if (!address) missing.push("地址");

      const qty = Number(itemQtyRaw);
      const items: DeliveryItem[] = itemName
        ? [{
            name: itemName,
            quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
            unit: itemUnit || "件",
            ...(sku ? { sku } : {}),
          }]
        : [];

      return {
        index,
        deliveryId,
        sender,
        recipient,
        address,
        warehouseText,
        warehouseId: matchedWarehouse?.id ?? "",
        warehouseLabel: matchedWarehouse?.name || warehouseText || "—",
        senderCustomerId: matchedSender?.id,
        customerId: matchedRecipient?.id,
        items,
        missing,
        valid: missing.length === 0,
      };
    });
  }, [rawRows, mapping, warehouses, customers]);

  const validSelectedCount = selectedIndices.filter((i) => previewRows[i]?.valid).length;

  function resetState() {
    setFileName("");
    setHeaders([]);
    setRawRows([]);
    setMapping({});
    setSelectedIndices([]);
    setError("");
  }

  function handleFile(file: File | undefined) {
    if (!file) return;
    setError("");
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = new Uint8Array(event.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: "array" });
        const sheetName = workbook.SheetNames[0];
        if (!sheetName) {
          setError("Excel 檔案內沒有工作表。");
          return;
        }
        const sheet = workbook.Sheets[sheetName];
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
        if (!json.length) {
          setError("工作表內沒有資料列。");
          return;
        }
        const detectedHeaders = Object.keys(json[0]);
        const autoMapped = autoMapHeaders(detectedHeaders);
        setFileName(file.name);
        setHeaders(detectedHeaders);
        setRawRows(json);
        setMapping(autoMapped);
        setSelectedIndices(json.map((_, idx) => idx));
      } catch {
        setError("無法讀取檔案，請確認格式為 .xlsx、.xls 或 .csv。");
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function downloadTemplate() {
    const sample = [
      {
        "配送單 ID": "2026TEST01",
        "寄件人": "示範寄件公司",
        "收件人": "陳大文",
        "送貨地址": "九龍旺角彌敦道 100 號",
        "倉庫": warehouses[0]?.name ?? "",
        "貨品名稱": "標準紙箱",
        "數量": 2,
        "單位": "箱",
        "SKU": "SKU-001",
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "訂單範本");
    XLSX.writeFile(wb, "onefleet-orders-template.xlsx");
  }

  async function confirmImport() {
    const targets = selectedIndices
      .map((i) => previewRows[i])
      .filter((row): row is NonNullable<typeof row> => Boolean(row && row.valid));
    if (!targets.length) {
      setError("請至少選擇一筆資料完整的訂單。");
      return;
    }
    setImporting(true);
    setError("");
    const timestamp = new Date().toISOString();
    const templates: DeliveryTemplate[] = targets.map((row) => ({
      id: newTemplateId(),
      deliveryId: row.deliveryId || newDeliveryId(),
      warehouseId: row.warehouseId || undefined,
      inventoryIds: [],
      customerId: row.customerId,
      senderCustomerId: row.senderCustomerId,
      sender: row.sender,
      recipient: row.recipient,
      address: row.address,
      items: row.items,
      defaultDriver: "",
      defaultVehicleId: undefined,
      defaultTime: "",
      active: true,
      createdAt: timestamp,
      updatedAt: timestamp,
    }));
    const ok = await onImport(templates);
    setImporting(false);
    if (ok) {
      resetState();
      onClose();
    } else {
      setError("匯入失敗，請檢查網絡後重試。");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !importing) onClose(); }}>
      <DialogContent className="tw:max-w-5xl tw:gap-4 tw:max-h-[90vh] tw:overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="tw:flex tw:items-center tw:gap-2">
            <FileSpreadsheet size={18} />
            從 Excel 匯入訂單
          </DialogTitle>
          <DialogDescription>
            上傳 .xlsx、.xls 或 .csv 後，系統會自動對接欄位並顯示預覽。確認無誤後才正式匯入，支援多筆批次匯入。
          </DialogDescription>
        </DialogHeader>

        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="tw:hidden"
          onChange={(event) => {
            handleFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />

        {!rawRows.length ? (
          <div className="tw:grid tw:gap-4">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFile(e.dataTransfer.files?.[0]);
              }}
              className="tw:flex tw:flex-col tw:items-center tw:justify-center tw:gap-2 tw:rounded-lg tw:border-2 tw:border-dashed tw:border-border tw:bg-muted/30 tw:p-10 tw:text-center tw:cursor-pointer tw:hover:border-primary/60 tw:transition-colors"
            >
              <Upload size={28} className="tw:text-muted-foreground" />
              <strong className="tw:text-sm">點擊或拖放 Excel 檔案至此</strong>
              <span className="tw:text-xs tw:text-muted-foreground">支援 .xlsx / .xls / .csv</span>
            </button>
            <div className="tw:flex tw:justify-between tw:items-center">
              <Button type="button" variant="outline" size="sm" onClick={downloadTemplate}>
                <Download size={14} className="tw:mr-1.5" />
                下載 Excel 範本
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                取消
              </Button>
            </div>
          </div>
        ) : (
          <div className="tw:grid tw:gap-4">
            <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2 tw:rounded-md tw:bg-muted/40 tw:px-3 tw:py-2 tw:text-xs">
              <span>已讀取檔案：<strong>{fileName}</strong>（共 {rawRows.length} 筆）</span>
              <div className="tw:flex tw:gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                  重新選擇檔案
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={resetState}>
                  清除
                </Button>
              </div>
            </div>

            <div className="tw:grid tw:gap-2">
              <h4 className="tw:m-0 tw:text-xs tw:font-semibold tw:text-muted-foreground">欄位自動對接（可手動調整）</h4>
              <div className="tw:grid tw:grid-cols-2 tw:gap-2 tw:sm:grid-cols-3">
                {FIELD_META.map((field) => (
                  <label key={field.key} className="tw:grid tw:gap-1 tw:text-xs">
                    <span>
                      {field.label}
                      {field.required && <span className="tw:text-destructive"> *</span>}
                    </span>
                    <select
                      className="tw:h-8 tw:rounded-md tw:border tw:border-solid tw:border-border tw:bg-background tw:px-2 tw:text-xs"
                      value={mapping[field.key] ?? ""}
                      onChange={(e) =>
                        setMapping((prev) => ({
                          ...prev,
                          [field.key]: e.target.value || undefined,
                        }))
                      }
                    >
                      <option value="">（不匯入）</option>
                      {headers.map((header) => (
                        <option key={header} value={header}>{header}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>

            <div className="tw:overflow-x-auto tw:rounded-md tw:border tw:border-solid tw:border-border tw:max-h-72">
              <table className="tw:w-full tw:border-collapse tw:text-xs">
                <thead className="tw:sticky tw:top-0 tw:bg-muted">
                  <tr>
                    <th className="tw:p-2 tw:text-left">
                      <input
                        type="checkbox"
                        aria-label="全選可匯入資料"
                        checked={previewRows.length > 0 && selectedIndices.length === previewRows.length}
                        onChange={(e) =>
                          setSelectedIndices(e.target.checked ? previewRows.map((r) => r.index) : [])
                        }
                      />
                    </th>
                    <th className="tw:p-2 tw:text-left">#</th>
                    <th className="tw:p-2 tw:text-left">配送單 ID</th>
                    <th className="tw:p-2 tw:text-left">寄件人</th>
                    <th className="tw:p-2 tw:text-left">收件人</th>
                    <th className="tw:p-2 tw:text-left">送貨地址</th>
                    <th className="tw:p-2 tw:text-left">倉庫</th>
                    <th className="tw:p-2 tw:text-left">貨品</th>
                    <th className="tw:p-2 tw:text-left">狀態</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row) => {
                    const checked = selectedIndices.includes(row.index);
                    return (
                      <tr key={row.index} className="tw:border-0 tw:border-t tw:border-solid tw:border-border">
                        <td className="tw:p-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedIndices((prev) =>
                                e.target.checked ? [...prev, row.index] : prev.filter((i) => i !== row.index)
                              )
                            }
                          />
                        </td>
                        <td className="tw:p-2 tw:tabular-nums">{row.index + 1}</td>
                        <td className="tw:p-2 tw:font-mono">{row.deliveryId || "自動產生"}</td>
                        <td className="tw:p-2">{row.sender || "—"}</td>
                        <td className="tw:p-2">{row.recipient || "—"}</td>
                        <td className="tw:p-2">{row.address || "—"}</td>
                        <td className="tw:p-2">{row.warehouseLabel}</td>
                        <td className="tw:p-2">
                          {row.items.length
                            ? row.items.map((item) => `${item.name} × ${item.quantity}${item.unit ?? ""}`).join("、")
                            : "—"}
                        </td>
                        <td className="tw:p-2">
                          {row.valid ? (
                            <Badge tone="success">可匯入</Badge>
                          ) : (
                            <Badge tone="warning">缺：{row.missing.join("、")}</Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {error && <p className="tw:m-0 tw:text-xs tw:text-destructive" role="alert">{error}</p>}

            <footer className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2">
              <span className="tw:text-xs tw:text-muted-foreground">
                已選取 {selectedIndices.length} 筆，其中 {validSelectedCount} 筆可正式匯入
              </span>
              <div className="tw:flex tw:gap-2">
                <Button type="button" variant="outline" size="sm" disabled={importing} onClick={onClose}>
                  取消
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={importing || validSelectedCount === 0}
                  onClick={() => void confirmImport()}
                >
                  {importing ? "匯入中…" : `確定匯入 (${validSelectedCount} 筆)`}
                </Button>
              </div>
            </footer>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
