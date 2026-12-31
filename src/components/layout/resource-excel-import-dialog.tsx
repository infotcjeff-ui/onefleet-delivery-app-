"use client";

import { useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";

export type ResourceFieldDef = {
  key: string;
  label: string;
  type: "text" | "select" | "warehouse" | "number" | "tel" | "url" | "email";
  options?: string;
  required?: boolean;
};

export type ResourceKind = "warehouse" | "inventory" | "customers";

const FIELD_ALIASES: Record<string, string[]> = {
  name: ["名稱", "倉庫名稱", "貨品名稱", "客戶名稱", "品名", "商品", "name", "title", "itemname", "warehousename", "customername"],
  type: ["類型", "倉庫類型", "分類", "客戶類型", "類別", "type", "category"],
  status: ["狀態", "營運狀態", "status", "state"],
  address: ["地址", "公司地址", "送貨地址", "倉庫地址", "address", "location"],
  manager: ["負責人", "聯絡人", "主管", "manager", "contact", "owner"],
  phone: ["電話", "聯絡電話", "手機", "phone", "tel", "mobile"],
  code: ["代碼", "倉庫代碼", "編號", "code", "warehousecode"],
  warehouse: ["倉庫", "存放倉庫", "所屬倉庫", "warehouse", "depot"],
  sku: ["sku", "貨號", "商品編號", "itemcode"],
  barcode: ["條碼", "國際條碼", "ean13", "ean", "barcode"],
  image: ["圖片", "圖片網址", "貨品圖片", "貨品圖片網址", "image", "imageurl", "img", "photo"],
  quantity: ["數量", "目前數量", "庫存數量", "qty", "quantity", "stock", "amount"],
  safety: ["安全庫存", "安全庫存量", "最低庫存", "safety", "safetystock", "minstock"],
  unit: ["單位", "計量單位", "unit", "uom"],
  email: ["電郵", "電子郵件", "email", "mail"],
  note: ["備註", "說明", "note", "notes", "remark", "remarks"],
};

const normalizeHeader = (header: string) => header.toLowerCase().replace(/[\s_\-()（）/]+/g, "");

function autoMapHeaders(headers: string[], fields: ResourceFieldDef[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  const used = new Set<string>();

  for (const field of fields) {
    const aliases = [
      normalizeHeader(field.key),
      normalizeHeader(field.label),
      ...(FIELD_ALIASES[field.key] ?? []).map(normalizeHeader),
    ];

    const exact = headers.find((h) => !used.has(h) && aliases.includes(normalizeHeader(h)));
    if (exact) {
      mapping[field.key] = exact;
      used.add(exact);
      continue;
    }

    const partial = headers.find((h) => {
      if (used.has(h)) return false;
      const norm = normalizeHeader(h);
      return aliases.some((alias) => alias.length >= 2 && (norm.includes(alias) || alias.includes(norm)));
    });
    if (partial) {
      mapping[field.key] = partial;
      used.add(partial);
    }
  }

  return mapping;
}

const cellText = (value: unknown) => (value == null ? "" : String(value).trim());

export function ResourceExcelImportDialog({
  open,
  kind,
  title,
  fields,
  warehouseNames = [],
  onClose,
  onImport,
}: {
  open: boolean;
  kind: ResourceKind;
  title: string;
  fields: ResourceFieldDef[];
  warehouseNames?: string[];
  onClose: () => void;
  onImport: (rows: Record<string, string | number | undefined>[]) => Promise<boolean>;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);

  const previewRows = useMemo(() => {
    return rawRows.map((row, index) => {
      const values: Record<string, string | number | undefined> = {};
      const missing: string[] = [];
      const warnings: string[] = [];

      for (const field of fields) {
        const col = mapping[field.key];
        const raw = col ? cellText(row[col]) : "";

        if (field.type === "number") {
          if (raw === "") {
            values[field.key] = undefined;
          } else {
            const num = Number(raw);
            values[field.key] = Number.isFinite(num) && num >= 0 ? num : undefined;
          }
        } else {
          values[field.key] = raw;
        }

        if (field.required && (values[field.key] === undefined || values[field.key] === "")) {
          missing.push(field.label);
        }

        if (
          kind === "inventory" &&
          field.key === "warehouse" &&
          raw &&
          warehouseNames.length > 0 &&
          !warehouseNames.includes(raw)
        ) {
          warnings.push(`找不到倉庫「${raw}」`);
        }
      }

      return {
        index,
        values,
        missing,
        warnings,
        valid: missing.length === 0,
      };
    });
  }, [rawRows, mapping, fields, kind, warehouseNames]);

  const validSelectedCount = selectedIndices.filter((i) => previewRows[i]?.valid).length;
  const mappedCount = fields.filter((f) => Boolean(mapping[f.key])).length;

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
        const autoMapped = autoMapHeaders(detectedHeaders, fields);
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
    const sampleRow: Record<string, string | number> = {};
    for (const field of fields) {
      if (field.type === "select" && field.options) {
        sampleRow[field.label] = field.options.split(",")[0] ?? "";
      } else if (field.type === "warehouse") {
        sampleRow[field.label] = warehouseNames[0] ?? "";
      } else if (field.type === "number") {
        sampleRow[field.label] = field.key === "quantity" ? 10 : 5;
      } else if (field.key === "unit") {
        sampleRow[field.label] = "件";
      } else if (field.key === "barcode") {
        sampleRow[field.label] = "";
      } else {
        sampleRow[field.label] = `示範${field.label}`;
      }
    }
    const ws = XLSX.utils.json_to_sheet([sampleRow]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `${title}範本`);
    XLSX.writeFile(wb, `onefleet-${kind}-template.xlsx`);
  }

  async function confirmImport() {
    const targets = selectedIndices
      .map((i) => previewRows[i])
      .filter((row): row is NonNullable<typeof row> => Boolean(row && row.valid));

    if (!targets.length) {
      setError(`請至少選擇一筆必填欄位完整的${title}資料。`);
      return;
    }

    setImporting(true);
    setError("");
    const ok = await onImport(targets.map((row) => row.values));
    setImporting(false);
    if (ok) {
      resetState();
      onClose();
    } else {
      setError("匯入失敗，請檢查網絡後重試。");
    }
  }

  const allSelected = previewRows.length > 0 && selectedIndices.length === previewRows.length;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !importing) { resetState(); onClose(); } }}>
      <DialogContent className="tw:max-w-5xl tw:gap-4 tw:max-h-[90vh] tw:overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="tw:flex tw:items-center tw:gap-2">
            <FileSpreadsheet size={18} />
            從 Excel 匯入{title}
          </DialogTitle>
          <DialogDescription>
            僅會對接目前{title}表單存在的欄位（共 {fields.length} 個欄位），其他欄位將自動忽略。確認預覽資料無誤後，按「確定新增」完成匯入。
          </DialogDescription>
        </DialogHeader>

        <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3 tw:rounded-xl tw:border tw:border-dashed tw:border-border tw:bg-muted/30 tw:p-4">
          <div className="tw:flex tw:items-center tw:gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="tw:hidden"
              onChange={(e) => {
                handleFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()}>
              <Upload size={15} />
              {fileName ? "重新選擇檔案" : "選擇 Excel / CSV"}
            </Button>
            {fileName ? (
              <span className="tw:text-sm tw:text-foreground">
                已載入：<strong>{fileName}</strong>（{rawRows.length} 筆，已對接 {mappedCount}/{fields.length} 欄）
              </span>
            ) : (
              <span className="tw:text-sm tw:text-muted-foreground">支援 .xlsx、.xls、.csv 格式</span>
            )}
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={downloadTemplate}>
            <Download size={14} />
            下載{title}範本
          </Button>
        </div>

        {error && (
          <div className="tw:rounded-lg tw:border tw:border-red-200 tw:bg-red-50 tw:px-3 tw:py-2 tw:text-sm tw:text-red-700" role="alert">
            {error}
          </div>
        )}

        {headers.length > 0 && (
          <>
            <div className="tw:space-y-2">
              <h4 className="tw:text-sm tw:font-semibold">欄位對接（僅限目前表單欄位）</h4>
              <div className="tw:grid tw:grid-cols-1 tw:gap-2 tw:sm:grid-cols-2 tw:lg:grid-cols-3">
                {fields.map((field) => (
                  <label key={field.key} className="tw:flex tw:flex-col tw:gap-1 tw:text-xs">
                    <span className="tw:font-medium tw:text-muted-foreground">
                      {field.label}
                      {field.required && <span className="tw:ml-1 tw:text-red-500">*</span>}
                    </span>
                    <select
                      value={mapping[field.key] ?? ""}
                      onChange={(e) => setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      className="tw:h-9 tw:rounded-md tw:border tw:border-border tw:bg-background tw:px-2 tw:text-sm"
                    >
                      <option value="">（不對接）</option>
                      {headers.map((header) => (
                        <option key={header} value={header}>{header}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>

            <div className="tw:space-y-2">
              <div className="tw:flex tw:items-center tw:justify-between">
                <h4 className="tw:text-sm tw:font-semibold">匯入預覽與檢查</h4>
                <span className="tw:text-xs tw:text-muted-foreground">
                  已選 {selectedIndices.length} / {previewRows.length} 筆（可新增 {validSelectedCount} 筆）
                </span>
              </div>
              <div className="tw:max-h-72 tw:overflow-auto tw:rounded-lg tw:border tw:border-border">
                <table className="tw:w-full tw:border-collapse tw:text-left tw:text-xs">
                  <thead className="tw:sticky tw:top-0 tw:bg-muted">
                    <tr>
                      <th className="tw:p-2">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={(e) => setSelectedIndices(e.target.checked ? previewRows.map((_, i) => i) : [])}
                          aria-label="全選"
                        />
                      </th>
                      <th className="tw:p-2">狀態</th>
                      {fields.map((field) => (
                        <th key={field.key} className="tw:whitespace-nowrap tw:p-2">{field.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((row) => {
                      const checked = selectedIndices.includes(row.index);
                      return (
                        <tr key={row.index} className="tw:border-t tw:border-border/70">
                          <td className="tw:p-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedIndices((prev) =>
                                  e.target.checked ? [...prev, row.index] : prev.filter((i) => i !== row.index)
                                )
                              }
                              aria-label={`選擇第 ${row.index + 1} 筆`}
                            />
                          </td>
                          <td className="tw:whitespace-nowrap tw:p-2">
                            {row.valid ? (
                              row.warnings.length > 0 ? (
                                <Badge tone="warning" title={row.warnings.join("；")}>
                                  提醒
                                </Badge>
                              ) : (
                                <Badge tone="success">
                                  可新增
                                </Badge>
                              )
                            ) : (
                              <Badge tone="danger" title={`缺少：${row.missing.join("、")}`}>
                                缺少：{row.missing.join("、")}
                              </Badge>
                            )}
                          </td>
                          {fields.map((field) => (
                            <td key={field.key} className="tw:max-w-[160px] tw:truncate tw:p-2">
                              {row.values[field.key] !== undefined && row.values[field.key] !== ""
                                ? String(row.values[field.key])
                                : "—"}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        <div className="tw:flex tw:items-center tw:justify-end tw:gap-2 tw:pt-2">
          <Button type="button" variant="outline" onClick={() => { resetState(); onClose(); }} disabled={importing}>
            取消
          </Button>
          <Button type="button" onClick={() => void confirmImport()} disabled={importing || validSelectedCount === 0}>
            {importing ? "新增中…" : `確定新增${validSelectedCount > 0 ? ` (${validSelectedCount})` : ""}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
