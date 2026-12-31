"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Boxes,
  Cloud,
  Copy,
  HardDrive,
  History,
  ImagePlus,
  Link2,
  Loader2,
  Package,
  Pencil,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  Warehouse,
  X,
} from "lucide-react";
import { AdminConsoleShell } from "@/components/layout/admin-console-shell";
import { ConsoleToast } from "@/components/layout/console-toast";
import { Ean13Barcode } from "@/components/inventory/ean13-barcode";
import { useCatalog } from "@/lib/console/catalog";
import {
  INVENTORY_BASE_PATH,
  INVENTORY_CATALOG_KEY,
  INVENTORY_CATEGORIES,
  WAREHOUSE_CATALOG_KEY,
  createInventoryId,
  deleteInventoryImageAsset,
  formatTotalWeight,
  formatWeight,
  generateEan13,
  getStockStatus,
  isLocalImageRef,
  isSupabaseInventoryImage,
  uploadInventoryImage,
  useResolvedInventoryImage,
  type InventoryRow,
  type WarehouseRow,
} from "@/lib/console/inventory";
import styles from "./inventory.module.css";

type Props = {
  mode: "create" | "view";
  itemId?: string;
  initialEdit?: boolean;
  variant?: "page" | "modal";
  onClose?: () => void;
  onSaved?: (row: InventoryRow, keepOpen: boolean) => void;
  onDeleted?: (row: InventoryRow) => void;
  externalCatalog?: ReturnType<typeof useCatalog<InventoryRow>>;
};

type FormDraft = {
  name: string;
  warehouse: string;
  type: string;
  sku: string;
  barcode: string;
  image: string;
  quantity: string;
  safety: string;
  unit: string;
  weight: string;
  note: string;
};

type TabKey = "info" | "history" | "warehouses";
type AdjustMode = "add" | "subtract" | "set";

function emptyDraft(): FormDraft {
  return {
    name: "",
    warehouse: "",
    type: "",
    sku: "",
    barcode: "",
    image: "",
    quantity: "0",
    safety: "",
    unit: "件",
    weight: "",
    note: "",
  };
}

function rowToDraft(row: InventoryRow): FormDraft {
  return {
    name: row.name ?? "",
    warehouse: row.warehouse ?? "",
    type: row.type ?? "",
    sku: row.sku ?? "",
    barcode: row.barcode ?? "",
    image: row.image ?? "",
    quantity: row.quantity !== undefined && row.quantity !== null ? String(row.quantity) : "0",
    safety: row.safety !== undefined && row.safety !== null ? String(row.safety) : "",
    unit: row.unit ?? "",
    weight: row.weight !== undefined && row.weight !== null ? String(row.weight) : "",
    note: row.note ?? "",
  };
}

export function InventoryWorkspace({
  mode,
  itemId,
  initialEdit = false,
  variant = "page",
  onClose,
  onSaved,
  onDeleted,
  externalCatalog,
}: Props) {
  const isModal = variant === "modal";
  const router = useRouter();
  const ownCatalog = useCatalog<InventoryRow>(INVENTORY_CATALOG_KEY);
  const catalog = externalCatalog ?? ownCatalog;
  const warehouses = useCatalog<WarehouseRow>(WAREHOUSE_CATALOG_KEY);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const skuInputRef = useRef<HTMLInputElement | null>(null);
  const safetyInputRef = useRef<HTMLInputElement | null>(null);
  const continueCreateRef = useRef(false);

  const [draftId, setDraftId] = useState(() => itemId ?? createInventoryId());
  const [isEditing, setIsEditing] = useState(mode === "create" || initialEdit);
  const [draft, setDraft] = useState<FormDraft>(() => emptyDraft());
  const [activeTab, setActiveTab] = useState<TabKey>("info");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlValue, setUrlValue] = useState("");
  const [message, setMessage] = useState<{ text: string; tone: "success" | "error" } | null>(null);

  // Quick modals (View mode)
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustMode, setAdjustMode] = useState<AdjustMode>("add");
  const [adjustAmount, setAdjustAmount] = useState("");
  const [printOpen, setPrintOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [quickField, setQuickField] = useState<"sku" | "safety" | null>(null);
  const [quickValue, setQuickValue] = useState("");

  // Track uploaded local images during an unsaved draft so cancel can clean them up.
  const pendingUploadRef = useRef<string | null>(null);
  const hydratedItemIdRef = useRef<string | null>(null);

  const currentItem = useMemo(
    () => (mode === "view" && itemId ? catalog.rows.find((r) => r.id === itemId) ?? null : null),
    [mode, itemId, catalog.rows],
  );

  useEffect(() => {
    if (mode === "view" && currentItem && hydratedItemIdRef.current !== currentItem.id) {
      hydratedItemIdRef.current = currentItem.id;
      setDraft(rowToDraft(currentItem));
      setDraftId(currentItem.id);
    }
  }, [mode, currentItem]);

  useEffect(() => {
    if (mode === "view" && initialEdit && currentItem) {
      setIsEditing(true);
    }
  }, [mode, initialEdit, currentItem]);

  const warehouseNames = useMemo(() => {
    const set = new Set<string>();
    for (const w of warehouses.rows) if (w.name) set.add(w.name);
    if (currentItem?.warehouse) set.add(currentItem.warehouse);
    if (draft.warehouse) set.add(draft.warehouse);
    return Array.from(set);
  }, [warehouses.rows, currentItem?.warehouse, draft.warehouse]);

  const activeData = isEditing ? draft : currentItem ? rowToDraft(currentItem) : draft;
  const resolvedImage = useResolvedInventoryImage(activeData.image || undefined);

  const numericQty = Number(activeData.quantity || 0);
  const numericSafety = activeData.safety.trim() !== "" ? Number(activeData.safety) : undefined;
  const numericWeight = activeData.weight.trim() !== "" ? Number(activeData.weight) : undefined;
  const reserved = mode === "view" ? Number(currentItem?.reserved ?? 0) : 0;
  const available = Math.max(0, numericQty - reserved);
  const totalWeightText = formatTotalWeight(
    Number.isFinite(numericQty) ? numericQty : 0,
    numericWeight !== undefined && Number.isFinite(numericWeight) ? numericWeight : undefined,
  );
  const status = getStockStatus({
    quantity: Number.isFinite(numericQty) ? numericQty : 0,
    safety: numericSafety !== undefined && Number.isFinite(numericSafety) ? numericSafety : undefined,
  });

  const displayBarcode = activeData.barcode.trim();
  const displayUnit = activeData.unit.trim() || "件";

  const storageBadge = useMemo(() => {
    if (!activeData.image) return null;
    if (isSupabaseInventoryImage(activeData.image)) return { label: "已存至 Supabase", icon: Cloud };
    if (isLocalImageRef(activeData.image)) return { label: "已存至本機瀏覽器", icon: HardDrive };
    return { label: "外部圖片網址", icon: Link2 };
  }, [activeData.image]);

  const distributedRows = useMemo(() => {
    if (!currentItem) return [];
    const skuKey = currentItem.sku?.trim().toLowerCase();
    const barcodeKey = currentItem.barcode?.trim().toLowerCase();
    return catalog.rows.filter((r) => {
      if (r.id === currentItem.id) return true;
      if (skuKey && r.sku?.trim().toLowerCase() === skuKey) return true;
      if (barcodeKey && r.barcode?.trim().toLowerCase() === barcodeKey) return true;
      return false;
    });
  }, [catalog.rows, currentItem]);

  const adjustPreviewQty = useMemo(() => {
    const base = Number(currentItem?.quantity ?? 0);
    const val = Number(adjustAmount);
    if (!adjustAmount.trim() || !Number.isFinite(val) || val < 0) return null;
    if (adjustMode === "add") return base + val;
    if (adjustMode === "subtract") return base - val;
    return val;
  }, [currentItem?.quantity, adjustAmount, adjustMode]);

  const adjustError = useMemo(() => {
    if (adjustPreviewQty === null) return "";
    if (adjustPreviewQty < 0) return "調整後庫存不可小於 0。";
    if (adjustPreviewQty < reserved) {
      return `此品項有 ${reserved} ${displayUnit} 被派單保留，數量不可低於保留量。`;
    }
    return "";
  }, [adjustPreviewQty, reserved, displayUnit]);

  function updateField<K extends keyof FormDraft>(key: K, value: FormDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  function startEdit(focusField?: "sku" | "safety") {
    if (currentItem) setDraft(rowToDraft(currentItem));
    setActiveTab("info");
    setIsEditing(true);
    setShowUrlInput(false);
    if (focusField === "sku") {
      window.setTimeout(() => skuInputRef.current?.focus(), 60);
    } else if (focusField === "safety") {
      window.setTimeout(() => safetyInputRef.current?.focus(), 60);
    }
  }

  async function cancelEdit() {
    if (pendingUploadRef.current) {
      await deleteInventoryImageAsset(pendingUploadRef.current);
      pendingUploadRef.current = null;
    }
    if (isModal) {
      onClose?.();
      return;
    }
    if (mode === "create") {
      router.push(INVENTORY_BASE_PATH);
      return;
    }
    if (currentItem) setDraft(rowToDraft(currentItem));
    setIsEditing(false);
    setShowUrlInput(false);
    if (initialEdit && itemId) {
      router.replace(`${INVENTORY_BASE_PATH}/${encodeURIComponent(itemId)}`);
    }
  }

  useEffect(() => {
    if (!isModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (adjustOpen || printOpen || deleteOpen || quickField) return;
      void cancelEdit();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setUploading(true);
    setMessage(null);
    try {
      const previousImage = isEditing ? draft.image : currentItem?.image;
      const result = await uploadInventoryImage(file, mode === "create" ? draftId : (currentItem?.id ?? draftId));

      if (mode === "view" && !isEditing && currentItem) {
        const nextRow: InventoryRow = {
          ...currentItem,
          image: result.url,
          updated: new Date().toISOString(),
        };
        await catalog.save(catalog.rows.map((r) => (r.id === currentItem.id ? nextRow : r)));
        setDraft(rowToDraft(nextRow));
        if (previousImage && previousImage !== result.url) {
          await deleteInventoryImageAsset(previousImage);
        }
        setMessage({
          text: result.storage === "supabase" ? "圖片已上傳至 Supabase 並儲存。" : "圖片已儲存至本機瀏覽器 (localStorage)。",
          tone: "success",
        });
      } else {
        if (pendingUploadRef.current && pendingUploadRef.current !== result.url) {
          await deleteInventoryImageAsset(pendingUploadRef.current);
        }
        pendingUploadRef.current = result.url;
        updateField("image", result.url);
        setMessage({
          text: result.storage === "supabase" ? "圖片已上傳至 Supabase，記得儲存資料。" : "圖片已暫存至本機瀏覽器，記得儲存資料。",
          tone: "success",
        });
      }
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "圖片上傳失敗。", tone: "error" });
    } finally {
      setUploading(false);
    }
  }

  async function applyImageUrl() {
    const trimmed = urlValue.trim();
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      setMessage({ text: "圖片網址請以 http:// 或 https:// 開頭。", tone: "error" });
      return;
    }
    if (mode === "view" && !isEditing && currentItem) {
      setSaving(true);
      try {
        const nextRow: InventoryRow = {
          ...currentItem,
          image: trimmed || undefined,
          updated: new Date().toISOString(),
        };
        await catalog.save(catalog.rows.map((r) => (r.id === currentItem.id ? nextRow : r)));
        if (currentItem.image && currentItem.image !== trimmed) {
          await deleteInventoryImageAsset(currentItem.image);
        }
        setDraft(rowToDraft(nextRow));
        setShowUrlInput(false);
        setUrlValue("");
        setMessage({ text: trimmed ? "已更新圖片網址。" : "已清除貨品圖片。", tone: "success" });
      } catch (error) {
        setMessage({ text: error instanceof Error ? error.message : "更新失敗。", tone: "error" });
      } finally {
        setSaving(false);
      }
    } else {
      updateField("image", trimmed);
      setShowUrlInput(false);
      setUrlValue("");
    }
  }

  async function handleRemoveImage() {
    if (mode === "view" && !isEditing && currentItem) {
      if (!currentItem.image) return;
      setSaving(true);
      try {
        const prev = currentItem.image;
        const nextRow: InventoryRow = { ...currentItem, image: undefined, updated: new Date().toISOString() };
        await catalog.save(catalog.rows.map((r) => (r.id === currentItem.id ? nextRow : r)));
        await deleteInventoryImageAsset(prev);
        setDraft(rowToDraft(nextRow));
        setMessage({ text: "已移除圖片。", tone: "success" });
      } catch (error) {
        setMessage({ text: error instanceof Error ? error.message : "移除圖片失敗。", tone: "error" });
      } finally {
        setSaving(false);
      }
    } else {
      if (pendingUploadRef.current) {
        await deleteInventoryImageAsset(pendingUploadRef.current);
        pendingUploadRef.current = null;
      }
      updateField("image", "");
    }
  }

  async function handleSubmit(event?: FormEvent) {
    event?.preventDefault();
    const name = draft.name.trim();
    const warehouse = draft.warehouse.trim();
    if (!name) {
      setMessage({ text: "請輸入貨品名稱。", tone: "error" });
      return;
    }
    if (!warehouse) {
      setMessage({ text: "請選擇存放倉庫。", tone: "error" });
      return;
    }
    const qty = Number(draft.quantity || 0);
    if (!Number.isFinite(qty) || qty < 0) {
      setMessage({ text: "目前數量必須為 0 以上的數字。", tone: "error" });
      return;
    }
    if (mode === "view" && qty < reserved) {
      setMessage({ text: `此品項有 ${reserved} ${displayUnit} 被派單保留，數量不可低於保留量。`, tone: "error" });
      return;
    }
    const safety = draft.safety.trim() !== "" ? Number(draft.safety) : undefined;
    if (safety !== undefined && (!Number.isFinite(safety) || safety < 0)) {
      setMessage({ text: "安全庫存量必須為 0 以上的數字。", tone: "error" });
      return;
    }
    const weight = draft.weight.trim() !== "" ? Number(draft.weight) : undefined;
    if (weight !== undefined && (!Number.isFinite(weight) || weight < 0)) {
      setMessage({ text: "單個重量必須為 0 以上的數字。", tone: "error" });
      return;
    }

    const row: InventoryRow = {
      ...(currentItem ?? {}),
      id: mode === "create" ? draftId : (currentItem?.id ?? draftId),
      name,
      warehouse,
      type: draft.type.trim() || undefined,
      sku: draft.sku.trim() || undefined,
      barcode: draft.barcode.trim() || currentItem?.barcode || generateEan13(),
      image: draft.image.trim() || undefined,
      quantity: qty,
      reserved: mode === "view" ? reserved : 0,
      safety,
      unit: draft.unit.trim() || "件",
      weight,
      note: draft.note.trim() || undefined,
      updated: new Date().toISOString(),
    };

    const previousImage = currentItem?.image;
    setSaving(true);
    setMessage(null);
    try {
      const nextRows =
        mode === "create"
          ? [row, ...catalog.rows]
          : catalog.rows.map((r) => (r.id === row.id ? row : r));
      await catalog.save(nextRows);
      pendingUploadRef.current = null;
      if (mode === "view" && previousImage && previousImage !== row.image) {
        await deleteInventoryImageAsset(previousImage);
      }
      if (mode === "create") {
        if (continueCreateRef.current) {
          continueCreateRef.current = false;
          setDraft(emptyDraft());
          setDraftId(createInventoryId());
          setMessage({ text: `已建立「${row.name}」，可繼續新增下一筆。`, tone: "success" });
          onSaved?.(row, true);
        } else if (isModal) {
          onSaved?.(row, false);
        } else {
          router.push(`${INVENTORY_BASE_PATH}/${encodeURIComponent(row.id)}`);
        }
      } else if (isModal) {
        onSaved?.(row, false);
      } else {
        setDraft(rowToDraft(row));
        setIsEditing(false);
        setMessage({ text: "已儲存庫存變更。", tone: "success" });
        if (initialEdit && itemId) {
          router.replace(`${INVENTORY_BASE_PATH}/${encodeURIComponent(itemId)}`);
        }
      }
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "儲存失敗，請稍後再試。", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmAdjust() {
    if (!currentItem || adjustPreviewQty === null || adjustError) return;
    setSaving(true);
    try {
      const nextRow: InventoryRow = {
        ...currentItem,
        quantity: adjustPreviewQty,
        updated: new Date().toISOString(),
      };
      await catalog.save(catalog.rows.map((r) => (r.id === currentItem.id ? nextRow : r)));
      setDraft(rowToDraft(nextRow));
      setAdjustOpen(false);
      setAdjustAmount("");
      setMessage({
        text: `已調整庫存：${Number(currentItem.quantity ?? 0).toLocaleString("zh-HK")} → ${adjustPreviewQty.toLocaleString("zh-HK")} ${displayUnit}`,
        tone: "success",
      });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "調整庫存失敗。", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickSave() {
    if (!currentItem || !quickField) return;
    const raw = quickValue.trim();
    const nextRow: InventoryRow = { ...currentItem, updated: new Date().toISOString() };
    if (quickField === "sku") {
      nextRow.sku = raw || undefined;
    } else {
      const num = raw === "" ? undefined : Number(raw);
      if (num !== undefined && (!Number.isFinite(num) || num < 0)) {
        setMessage({ text: "安全庫存量必須為 0 以上的數字。", tone: "error" });
        return;
      }
      nextRow.safety = num;
    }
    setSaving(true);
    try {
      await catalog.save(catalog.rows.map((r) => (r.id === currentItem.id ? nextRow : r)));
      setDraft(rowToDraft(nextRow));
      setQuickField(null);
      setQuickValue("");
      setMessage({ text: quickField === "sku" ? "已更新 SKU。" : "已更新安全庫存量。", tone: "success" });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "更新失敗。", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!currentItem || reserved > 0) return;
    setSaving(true);
    try {
      await catalog.save(catalog.rows.filter((r) => r.id !== currentItem.id));
      await deleteInventoryImageAsset(currentItem.image);
      if (isModal) {
        onDeleted?.(currentItem);
      } else {
        router.push(INVENTORY_BASE_PATH);
      }
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "刪除失敗。", tone: "error" });
      setSaving(false);
    }
  }

  function copyCode(code: string) {
    void navigator.clipboard?.writeText(code);
    setMessage({ text: `已複製條碼 ${code}`, tone: "success" });
  }

  const pageTitle = mode === "create" ? "新增庫存" : isEditing ? "編輯庫存" : currentItem?.name || "庫存詳情";
  const shellSubtitle =
    mode === "create"
      ? "建立新貨品並設定條碼與初始庫存"
      : isEditing
        ? "修改貨品資料、安全庫存與圖片"
        : "檢視貨品詳細資料、條碼與倉庫資訊";

  if (mode === "view" && catalog.ready && !currentItem) {
    const notFoundContent = (
      <div className={styles.notFoundCard}>
        <Package size={36} color="#94a3b8" />
        <h2>找不到此庫存品項</h2>
        <p>貨品編號「{itemId}」可能已被刪除，或資料尚未同步。</p>
        {isModal ? (
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => onClose?.()}>
            關閉
          </button>
        ) : (
          <Link href={INVENTORY_BASE_PATH} className={`${styles.btn} ${styles.btnPrimary}`}>
            返回庫存列表
          </Link>
        )}
      </div>
    );
    if (isModal) {
      return (
        <div
          className={styles.popupBackdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) void cancelEdit();
          }}
        >
          <div className={styles.popupDialog} style={{ maxWidth: 520 }} role="dialog" aria-modal="true">
            <div className={styles.popupBody}>{notFoundContent}</div>
          </div>
        </div>
      );
    }
    return (
      <AdminConsoleShell title="找不到貨品" eyebrow="配送單管理" subtitle="庫存詳情">
        <div className={styles.page}>{notFoundContent}</div>
      </AdminConsoleShell>
    );
  }

  const headerActions = (
    <div className={styles.actions}>
      {mode === "view" && !isEditing && currentItem && (
        <>
          <button
            type="button"
            className={styles.btn}
            onClick={() => {
              setAdjustMode("add");
              setAdjustAmount("");
              setAdjustOpen(true);
            }}
          >
            <ArrowLeftRight size={15} />
            調整庫存
          </button>
          <button type="button" className={styles.btn} onClick={() => setPrintOpen(true)}>
            <Printer size={15} />
            列印標籤
          </button>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => startEdit()}>
            <Pencil size={15} />
            編輯資料
          </button>
        </>
      )}

      {isEditing && (
        <>
          <button type="button" className={styles.btn} onClick={() => void cancelEdit()} disabled={saving}>
            取消
          </button>
          {mode === "create" && (
            <button
              type="button"
              className={styles.btn}
              disabled={saving || uploading}
              onClick={() => {
                continueCreateRef.current = true;
                void handleSubmit();
              }}
            >
              儲存並繼續新增
            </button>
          )}
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            disabled={saving || uploading || (mode === "view" && !currentItem)}
            onClick={() => {
              continueCreateRef.current = false;
              void handleSubmit();
            }}
          >
            {saving ? <Loader2 size={15} className="tw:animate-spin" /> : <Save size={15} />}
            {mode === "create" ? "建立貨品" : "儲存變更"}
          </button>
        </>
      )}

      {isModal && (
        <button
          type="button"
          className={styles.popupCloseBtn}
          aria-label="關閉視窗"
          disabled={saving}
          onClick={() => void cancelEdit()}
        >
          <X size={18} />
        </button>
      )}
    </div>
  );

  const mainContent = (
    <>
      {catalog.error && (
        <ConsoleToast
          tone="error"
          text={`資料載入失敗：${catalog.error}`}
          onRetry={() => void catalog.refresh()}
        />
      )}
      {message && <ConsoleToast {...message} onDismiss={() => setMessage(null)} />}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        hidden
        onChange={(e) => void handleFileChange(e)}
      />

      {/* Top Header (page mode) */}
      {!isModal && (
        <header className={styles.topbar}>
          <div className={styles.titleGroup}>
            <nav className={styles.breadcrumb} aria-label="麵包屑導覽">
              <Link href={INVENTORY_BASE_PATH}>庫存列表</Link>
              {activeData.type && (
                <>
                  <span className={styles.breadcrumbSep}>/</span>
                  <span>{activeData.type}</span>
                </>
              )}
              <span className={styles.breadcrumbSep}>/</span>
              <span className={styles.breadcrumbCurrent}>
                {mode === "create" ? "新增貨品" : activeData.name || currentItem?.id || "載入中…"}
              </span>
            </nav>

            <div className={styles.titleRow}>
              <h1 className={styles.title}>
                {mode === "create" ? "新增貨品" : activeData.name || currentItem?.name || "載入中…"}
              </h1>
              {mode === "view" && currentItem && !isEditing && (
                <span className={`${styles.statusBadge} ${styles[`status_${status.tone}`]}`}>
                  <span className={styles.statusDot} aria-hidden="true" />
                  {status.label}
                </span>
              )}
            </div>
          </div>

          {headerActions}
        </header>
      )}

        {/* Main 2-column Layout */}
        <div className={styles.grid}>
          {/* Left Card: Image, Barcode, Summary */}
          <aside className={`${styles.card} ${styles.leftCard}`}>
            <div className={styles.imageSection}>
              <div
                className={`${styles.imageBox} ${uploading ? "" : styles.imageBoxClickable}`}
                role="button"
                tabIndex={0}
                aria-label={resolvedImage ? "更換貨品圖片" : "上傳貨品圖片"}
                onClick={() => {
                  if (!uploading) fileInputRef.current?.click();
                }}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === " ") && !uploading) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
              >
                {resolvedImage ? (
                  <img src={resolvedImage} alt={activeData.name || "貨品圖片"} className={styles.imagePreview} />
                ) : (
                  <div className={styles.imagePlaceholder}>
                    <ImagePlus size={34} strokeWidth={1.6} />
                    <span>點擊上傳貨品圖片</span>
                    <span style={{ fontSize: 11 }}>JPG / PNG / WebP · ≤ 5 MB</span>
                  </div>
                )}
                {uploading && (
                  <div className={styles.imageUploading}>
                    <Loader2 size={22} className="tw:animate-spin" />
                    <span>上傳中…</span>
                  </div>
                )}
              </div>

              <div className={styles.imageControls}>
                <button
                  type="button"
                  className={`${styles.textAction} ${styles.textActionPrimary}`}
                  disabled={uploading || saving}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Pencil size={13} />
                  {resolvedImage ? "更換圖片" : "上傳圖片"}
                </button>
                <button
                  type="button"
                  className={styles.textAction}
                  disabled={uploading || saving}
                  onClick={() => {
                    setUrlValue(isLocalImageRef(activeData.image) ? "" : activeData.image);
                    setShowUrlInput((v) => !v);
                  }}
                >
                  <Link2 size={13} />
                  圖片網址
                </button>
                {activeData.image && (
                  <button
                    type="button"
                    className={`${styles.textAction} ${styles.textActionDanger}`}
                    disabled={uploading || saving}
                    onClick={() => void handleRemoveImage()}
                  >
                    <Trash2 size={13} />
                    移除
                  </button>
                )}
              </div>

              {storageBadge && (
                <span className={styles.storageTag}>
                  <storageBadge.icon size={11} />
                  {storageBadge.label}
                </span>
              )}

              {showUrlInput && (
                <div className={styles.urlBox}>
                  <input
                    type="url"
                    placeholder="https://example.com/image.jpg"
                    value={urlValue}
                    onChange={(e) => setUrlValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void applyImageUrl();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSmall}`}
                    onClick={() => void applyImageUrl()}
                  >
                    套用
                  </button>
                </div>
              )}
            </div>

            <hr className={styles.divider} />

            <div className={styles.barcodeSection}>
              <div className={styles.barcodeLabelRow}>
                <span>國際條碼 (EAN-13)</span>
                {displayBarcode && (
                  <button
                    type="button"
                    className={styles.iconBtn}
                    title="複製條碼"
                    aria-label="複製條碼"
                    onClick={() => copyCode(displayBarcode)}
                  >
                    <Copy size={13} />
                  </button>
                )}
              </div>
              <div className={styles.barcodeFrame}>
                {displayBarcode ? (
                  <Ean13Barcode code={displayBarcode} />
                ) : mode === "create" ? (
                  <div className={styles.barcodeEmpty}>
                    尚未填寫條碼
                    <br />
                    建立時留空將自動產生 EAN-13
                  </div>
                ) : (
                  <Ean13Barcode code={currentItem?.id || draftId} />
                )}
              </div>
            </div>

            <hr className={styles.divider} />

            {/* Read-only quick summary (single source of truth mirrors right card) */}
            <div className={styles.summaryList}>
              <div className={styles.summaryRow}>
                <span className={styles.summaryLabel}>SKU</span>
                <span className={styles.summaryValue}>
                  {activeData.sku.trim() ? (
                    <span className={styles.mono}>{activeData.sku.trim()}</span>
                  ) : (
                    <>
                      <span className={styles.summaryMuted}>未設定</span>
                      {mode === "view" && !isEditing && currentItem && (
                        <button
                          type="button"
                          className={styles.inlineChipBtn}
                          onClick={() => {
                            setQuickField("sku");
                            setQuickValue("");
                          }}
                        >
                          新增
                        </button>
                      )}
                    </>
                  )}
                </span>
              </div>

              <div className={styles.summaryRow}>
                <span className={styles.summaryLabel}>單位</span>
                <span className={styles.summaryValue}>
                  {activeData.unit.trim() ? activeData.unit.trim() : <span className={styles.summaryMuted}>未填寫</span>}
                </span>
              </div>

              <div className={styles.summaryRow}>
                <span className={styles.summaryLabel}>存放倉庫</span>
                <span className={styles.summaryValue}>
                  {activeData.warehouse.trim() ? (
                    activeData.warehouse.trim()
                  ) : (
                    <span className={styles.summaryMuted}>未選擇</span>
                  )}
                </span>
              </div>

              {mode === "view" && reserved > 0 && (
                <div className={styles.summaryRow}>
                  <span className={styles.summaryLabel}>已保留</span>
                  <span className={styles.summaryValue} style={{ color: "#b45309" }}>
                    {reserved.toLocaleString("zh-HK")} {displayUnit}
                  </span>
                </div>
              )}
            </div>
          </aside>

          {/* Right Card: KPIs + Tabs / Form */}
          <section className={`${styles.card} ${styles.rightCard}`}>
            {/* Top KPI Row */}
            <div className={styles.kpiGrid}>
              <div className={styles.kpiItem}>
                <span className={styles.kpiLabel}>現有庫存</span>
                <strong className={styles.kpiValue}>
                  {(Number.isFinite(numericQty) ? numericQty : 0).toLocaleString("zh-HK")}
                </strong>
                <span className={styles.kpiSub}>
                  <span>{displayUnit}</span>
                  {reserved > 0 && (
                    <span className={styles.kpiReserved}>
                      可用 {available.toLocaleString("zh-HK")} · 保留 {reserved.toLocaleString("zh-HK")}
                    </span>
                  )}
                </span>
              </div>

              <div className={styles.kpiItem}>
                <span className={styles.kpiLabel}>安全庫存</span>
                {numericSafety !== undefined && Number.isFinite(numericSafety) ? (
                  <>
                    <strong className={styles.kpiValue}>{numericSafety.toLocaleString("zh-HK")}</strong>
                    <span className={styles.kpiSub}>
                      <span>{displayUnit}</span>
                      {mode === "view" && !isEditing && (
                        <button
                          type="button"
                          className={styles.kpiLink}
                          onClick={() => {
                            setQuickField("safety");
                            setQuickValue(String(numericSafety));
                          }}
                        >
                          修改
                        </button>
                      )}
                    </span>
                  </>
                ) : (
                  <>
                    <strong className={`${styles.kpiValue} ${styles.kpiValueMuted}`}>未設定</strong>
                    <span className={styles.kpiSub}>
                      {mode === "view" && !isEditing ? (
                        <button
                          type="button"
                          className={styles.kpiLink}
                          onClick={() => {
                            setQuickField("safety");
                            setQuickValue("");
                          }}
                        >
                          點擊設定
                        </button>
                      ) : (
                        <span>填寫後自動提醒補貨</span>
                      )}
                    </span>
                  </>
                )}
              </div>

              <div className={styles.kpiItem}>
                <span className={styles.kpiLabel}>總重量 (估算)</span>
                {totalWeightText ? (
                  <>
                    <strong className={styles.kpiValue}>{totalWeightText}</strong>
                    <span className={styles.kpiSub}>
                      {Number(numericWeight?.toFixed(4))} kg / {displayUnit}
                    </span>
                  </>
                ) : (
                  <>
                    <strong className={`${styles.kpiValue} ${styles.kpiValueMuted}`}>未設定</strong>
                    <span className={styles.kpiSub}>需填寫單個重量</span>
                  </>
                )}
              </div>
            </div>

            {/* Tabs (View mode only) or Form Section Header (Create / Edit) */}
            {mode === "view" && !isEditing ? (
              <div className={styles.tabsBar} role="tablist" aria-label="庫存詳細分頁">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "info"}
                  className={`${styles.tabBtn} ${activeTab === "info" ? styles.tabBtnActive : ""}`}
                  onClick={() => setActiveTab("info")}
                >
                  基本資料
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "history"}
                  className={`${styles.tabBtn} ${activeTab === "history" ? styles.tabBtnActive : ""}`}
                  onClick={() => setActiveTab("history")}
                >
                  庫存異動紀錄
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "warehouses"}
                  className={`${styles.tabBtn} ${activeTab === "warehouses" ? styles.tabBtnActive : ""}`}
                  onClick={() => setActiveTab("warehouses")}
                >
                  倉庫分佈
                </button>
              </div>
            ) : (
              <div className={styles.sectionHeader}>
                <h2>基本資料</h2>
                <span>標示 * 為必填欄位，左側預覽會即時同步</span>
              </div>
            )}

            {/* Tab: Info / Edit / Create Form */}
            {(isEditing || activeTab === "info") && (
              <form onSubmit={(e) => void handleSubmit(e)}>
                <div className={styles.detailBody}>
                  {mode === "create" && warehouses.ready && warehouseNames.length === 0 && (
                    <div className={styles.warningBanner} style={{ margin: "14px 0 6px" }}>
                      尚未建立任何倉庫，請先前往{" "}
                      <Link href="/onefleet-system-delivery-admin/warehouse" style={{ color: "#1d4ed8", fontWeight: 600 }}>
                        倉庫管理
                      </Link>{" "}
                      新增倉庫再建立庫存。
                    </div>
                  )}

                  {isEditing ? (
                    <>
                      <div className={styles.detailRow}>
                        <label className={styles.detailLabel} htmlFor="inv-name">
                          貨品名稱<span className={styles.required}>*</span>
                        </label>
                        <div className={styles.fieldWrap}>
                          <input
                            id="inv-name"
                            className={styles.input}
                            value={draft.name}
                            onChange={(e) => updateField("name", e.target.value)}
                            placeholder="例如：紙箱（大）"
                            required
                          />
                        </div>
                      </div>

                      <div className={styles.detailRow}>
                        <label className={styles.detailLabel} htmlFor="inv-warehouse">
                          存放倉庫<span className={styles.required}>*</span>
                        </label>
                        <div className={styles.fieldWrap}>
                          <select
                            id="inv-warehouse"
                            className={styles.select}
                            value={draft.warehouse}
                            onChange={(e) => updateField("warehouse", e.target.value)}
                            required
                          >
                            <option value="">請選擇倉庫</option>
                            {warehouseNames.map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className={styles.detailRow}>
                        <label className={styles.detailLabel} htmlFor="inv-type">
                          分類
                        </label>
                        <div className={styles.fieldWrap}>
                          <select
                            id="inv-type"
                            className={styles.select}
                            value={draft.type}
                            onChange={(e) => updateField("type", e.target.value)}
                          >
                            <option value="">請選擇分類</option>
                            {INVENTORY_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className={styles.detailRow}>
                        <label className={styles.detailLabel} htmlFor="inv-sku">
                          SKU
                        </label>
                        <div className={styles.fieldWrap}>
                          <input
                            ref={skuInputRef}
                            id="inv-sku"
                            className={`${styles.input} ${styles.mono}`}
                            value={draft.sku}
                            onChange={(e) => updateField("sku", e.target.value)}
                            placeholder="選填，例如：BOX-L-001"
                          />
                        </div>
                      </div>

                      <div className={styles.detailRow}>
                        <label className={styles.detailLabel} htmlFor="inv-barcode">
                          國際條碼 (EAN-13)
                        </label>
                        <div className={styles.fieldWrap}>
                          <div className={styles.fieldRow}>
                            <input
                              id="inv-barcode"
                              className={`${styles.input} ${styles.mono}`}
                              value={draft.barcode}
                              onChange={(e) => updateField("barcode", e.target.value)}
                              placeholder="留空將自動產生 EAN-13"
                            />
                            <button
                              type="button"
                              className={styles.btn}
                              onClick={() => updateField("barcode", generateEan13())}
                            >
                              <RefreshCw size={13} />
                              產生
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className={styles.detailRow}>
                        <label className={styles.detailLabel} htmlFor="inv-quantity">
                          目前數量<span className={styles.required}>*</span>
                        </label>
                        <div className={styles.fieldWrap}>
                          <input
                            id="inv-quantity"
                            type="number"
                            min={reserved}
                            step="any"
                            className={styles.input}
                            value={draft.quantity}
                            onChange={(e) => updateField("quantity", e.target.value)}
                            required
                          />
                          {reserved > 0 && (
                            <span className={styles.fieldHint}>
                              目前有 {reserved} {displayUnit} 被派單保留，不可低於此數量。
                            </span>
                          )}
                        </div>
                      </div>

                      <div className={styles.detailRow}>
                        <label className={styles.detailLabel} htmlFor="inv-safety">
                          安全庫存量
                        </label>
                        <div className={styles.fieldWrap}>
                          <input
                            ref={safetyInputRef}
                            id="inv-safety"
                            type="number"
                            min={0}
                            step="any"
                            className={styles.input}
                            value={draft.safety}
                            onChange={(e) => updateField("safety", e.target.value)}
                            placeholder="選填，低於此數量會標示低庫存"
                          />
                        </div>
                      </div>

                      <div className={styles.detailRow}>
                        <label className={styles.detailLabel} htmlFor="inv-weight">
                          單個重量 (kg)
                        </label>
                        <div className={styles.fieldWrap}>
                          <input
                            id="inv-weight"
                            type="number"
                            min={0}
                            step="any"
                            className={styles.input}
                            value={draft.weight}
                            onChange={(e) => updateField("weight", e.target.value)}
                            placeholder="選填，例如：0.2"
                          />
                        </div>
                      </div>

                      <div className={styles.detailRow}>
                        <label className={styles.detailLabel} htmlFor="inv-unit">
                          計量單位
                        </label>
                        <div className={styles.fieldWrap}>
                          <input
                            id="inv-unit"
                            className={styles.input}
                            value={draft.unit}
                            onChange={(e) => updateField("unit", e.target.value)}
                            placeholder="例如：個、件、箱、kg"
                          />
                        </div>
                      </div>

                      <div className={`${styles.detailRow} ${styles.detailRowTop}`}>
                        <label className={styles.detailLabel} htmlFor="inv-note">
                          備註
                        </label>
                        <div className={styles.fieldWrap}>
                          <textarea
                            id="inv-note"
                            className={styles.textarea}
                            value={draft.note}
                            onChange={(e) => updateField("note", e.target.value)}
                            placeholder="選填，記錄尺寸、供應商或存放注意事項"
                          />
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className={styles.detailRow}>
                        <span className={styles.detailLabel}>貨品名稱</span>
                        <span className={styles.detailValue}>{currentItem?.name || "—"}</span>
                      </div>

                      <div className={styles.detailRow}>
                        <span className={styles.detailLabel}>存放倉庫</span>
                        <span className={styles.detailValue}>{currentItem?.warehouse || "—"}</span>
                      </div>

                      <div className={styles.detailRow}>
                        <span className={styles.detailLabel}>分類</span>
                        <span className={styles.detailValue}>
                          {currentItem?.type ? (
                            <span className={styles.categoryPill}>{currentItem.type}</span>
                          ) : (
                            <span className={styles.detailMuted}>未分類</span>
                          )}
                        </span>
                      </div>

                      <div className={styles.detailRow}>
                        <span className={styles.detailLabel}>國際條碼 (EAN-13)</span>
                        <span className={styles.detailValue}>
                          {currentItem?.barcode ? (
                            <>
                              <span className={styles.mono}>{currentItem.barcode}</span>
                              <button
                                type="button"
                                className={styles.iconBtn}
                                aria-label="複製條碼"
                                title="複製條碼"
                                onClick={() => copyCode(currentItem.barcode!)}
                              >
                                <Copy size={13} />
                              </button>
                            </>
                          ) : (
                            <span className={styles.detailMuted}>未設定</span>
                          )}
                        </span>
                      </div>

                      <div className={styles.detailRow}>
                        <span className={styles.detailLabel}>單個重量</span>
                        <span className={styles.detailValue}>
                          {currentItem?.weight !== undefined ? (
                            formatWeight(currentItem.weight)
                          ) : (
                            <span className={styles.detailMuted}>未填寫</span>
                          )}
                        </span>
                      </div>

                      <div className={styles.detailRow}>
                        <span className={styles.detailLabel}>計量單位</span>
                        <span className={styles.detailValue}>
                          {currentItem?.unit ? currentItem.unit : <span className={styles.detailMuted}>未填寫</span>}
                        </span>
                      </div>

                      <div className={styles.detailRow}>
                        <span className={styles.detailLabel}>備註</span>
                        <span className={styles.detailValue}>
                          {currentItem?.note ? currentItem.note : <span className={styles.detailMuted}>—</span>}
                        </span>
                      </div>

                      <div className={styles.detailRow}>
                        <span className={styles.detailLabel}>最後更新</span>
                        <span className={styles.detailValue}>
                          {currentItem?.updated ? new Date(currentItem.updated).toLocaleString("zh-HK") : "—"}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {isEditing && reserved > 0 && (
                  <p className={styles.warningBanner} role="note">
                    此品項有 {reserved} {displayUnit} 被派單保留；「已保留」數量由派單流程自動維護，不可在此修改或刪除品項。
                  </p>
                )}

                {isEditing && (
                  <footer className={styles.formFooter}>
                    {mode === "view" && currentItem && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnDanger}`}
                        disabled={reserved > 0 || saving}
                        title={reserved > 0 ? "仍有派單保留，不可刪除" : "刪除貨品"}
                        onClick={() => setDeleteOpen(true)}
                      >
                        <Trash2 size={14} />
                        刪除
                      </button>
                    )}
                    <div className={styles.formFooterRight}>
                      <button type="button" className={styles.btn} onClick={() => void cancelEdit()} disabled={saving}>
                        取消
                      </button>
                      <button
                        type="submit"
                        className={`${styles.btn} ${styles.btnPrimary}`}
                        disabled={saving || uploading}
                        onClick={() => {
                          continueCreateRef.current = false;
                        }}
                      >
                        {saving ? <Loader2 size={14} className="tw:animate-spin" /> : <Save size={14} />}
                        {mode === "create" ? "建立貨品" : "儲存變更"}
                      </button>
                    </div>
                  </footer>
                )}
              </form>
            )}

            {/* Tab: Stock Movement History */}
            {mode === "view" && !isEditing && activeTab === "history" && (
              <div className={styles.tabPanel}>
                <div className={styles.snapshotRow}>
                  <div className={styles.snapshotBox}>
                    <small>現有庫存</small>
                    <strong>
                      {Number(currentItem?.quantity ?? 0).toLocaleString("zh-HK")} {displayUnit}
                    </strong>
                  </div>
                  <div className={styles.snapshotBox}>
                    <small>派單保留</small>
                    <strong>
                      {reserved.toLocaleString("zh-HK")} {displayUnit}
                    </strong>
                  </div>
                  <div className={styles.snapshotBox}>
                    <small>最後異動時間</small>
                    <strong style={{ fontSize: 13 }}>
                      {currentItem?.updated ? new Date(currentItem.updated).toLocaleString("zh-HK") : "—"}
                    </strong>
                  </div>
                </div>
                <div className={styles.emptyPanel}>
                  <History size={28} color="#94a3b8" />
                  <strong>尚未啟用異動明細紀錄</strong>
                  <p>
                    目前系統僅保存最新庫存快照；如需完整入庫、出庫、盤點與派單扣減流水帳，需新增異動紀錄資料表後再串接此分頁。
                  </p>
                </div>
              </div>
            )}

            {/* Tab: Warehouse Distribution */}
            {mode === "view" && !isEditing && activeTab === "warehouses" && (
              <div className={styles.tabPanel}>
                <div className={styles.distTableWrap}>
                  <table className={styles.distTable}>
                    <thead>
                      <tr>
                        <th>存放倉庫</th>
                        <th>貨品編號</th>
                        <th>現有庫存</th>
                        <th>已保留</th>
                        <th>可用數量</th>
                        <th>狀態</th>
                      </tr>
                    </thead>
                    <tbody>
                      {distributedRows.map((row) => {
                        const rQty = Number(row.quantity ?? 0);
                        const rRes = Number(row.reserved ?? 0);
                        const rStatus = getStockStatus(row);
                        return (
                          <tr key={row.id}>
                            <td>
                              {row.id === currentItem?.id ? (
                                <strong>{row.warehouse || "—"}（目前）</strong>
                              ) : (
                                <Link
                                  href={`${INVENTORY_BASE_PATH}/${encodeURIComponent(row.id)}`}
                                  className={styles.distLink}
                                >
                                  {row.warehouse || "—"}
                                </Link>
                              )}
                            </td>
                            <td className={styles.mono}>{row.id}</td>
                            <td>
                              {rQty.toLocaleString("zh-HK")} {row.unit || displayUnit}
                            </td>
                            <td>{rRes.toLocaleString("zh-HK")}</td>
                            <td>{Math.max(0, rQty - rRes).toLocaleString("zh-HK")}</td>
                            <td>
                              <span className={`${styles.statusBadge} ${styles[`status_${rStatus.tone}`]}`}>
                                <span className={styles.statusDot} aria-hidden="true" />
                                {rStatus.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {distributedRows.length <= 1 && (
                  <p className={styles.fieldHint} style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 6 }}>
                    <Warehouse size={13} />
                    目前僅存放於單一倉庫。若其他倉庫有相同 SKU 或條碼的品項，會自動彙整於此。
                  </p>
                )}
              </div>
            )}
          </section>
        </div>

      {mode === "view" && currentItem && isEditing && isModal && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: -6 }}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnDanger} ${styles.btnSmall}`}
            disabled={reserved > 0 || saving}
            title={reserved > 0 ? "仍有派單保留，不可刪除" : "刪除貨品"}
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 size={13} />
            刪除貨品
          </button>
        </div>
      )}
    </>
  );

  const modals = (
    <>
        {adjustOpen && currentItem && (
          <div
            className={styles.modalBackdrop}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setAdjustOpen(false);
            }}
          >
            <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="adjust-stock-title">
              <div className={styles.modalHeader}>
                <div>
                  <h3 id="adjust-stock-title">調整庫存</h3>
                  <p>
                    {currentItem.name} · 目前 {Number(currentItem.quantity ?? 0).toLocaleString("zh-HK")} {displayUnit}
                  </p>
                </div>
                <button type="button" className={styles.iconBtn} onClick={() => setAdjustOpen(false)} aria-label="關閉">
                  <X size={18} />
                </button>
              </div>
              <div className={styles.modalBody}>
                <div className={styles.modeSegment} role="group" aria-label="調整方式">
                  {(
                    [
                      ["add", "入庫 (+)"],
                      ["subtract", "出庫 (-)"],
                      ["set", "盤點設定 (=)"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`${styles.modeSegmentBtn} ${adjustMode === key ? styles.modeSegmentBtnActive : ""}`}
                      onClick={() => setAdjustMode(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className={styles.fieldWrap} style={{ maxWidth: "none" }}>
                  <label className={styles.detailLabel} htmlFor="adjust-amount">
                    {adjustMode === "add" ? "增加數量" : adjustMode === "subtract" ? "減少數量" : "設定為新數量"}
                  </label>
                  <input
                    id="adjust-amount"
                    type="number"
                    min={0}
                    step="any"
                    autoFocus
                    className={styles.input}
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(e.target.value)}
                    placeholder="請輸入數量"
                  />
                </div>
                <div className={styles.adjustPreview}>
                  <span style={{ color: "#64748b" }}>調整後數量</span>
                  <strong>
                    {Number(currentItem.quantity ?? 0).toLocaleString("zh-HK")} →{" "}
                    {adjustPreviewQty !== null ? adjustPreviewQty.toLocaleString("zh-HK") : "—"} {displayUnit}
                  </strong>
                </div>
                {adjustError && <div className={styles.adjustError}>{adjustError}</div>}
              </div>
              <div className={styles.modalFooter}>
                <button type="button" className={styles.btn} onClick={() => setAdjustOpen(false)}>
                  取消
                </button>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  disabled={saving || adjustPreviewQty === null || Boolean(adjustError)}
                  onClick={() => void handleConfirmAdjust()}
                >
                  {saving ? <Loader2 size={14} className="tw:animate-spin" /> : null}
                  確認調整
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Quick Edit SKU / Safety */}
        {quickField && currentItem && (
          <div
            className={styles.modalBackdrop}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setQuickField(null);
            }}
          >
            <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="quick-field-title">
              <div className={styles.modalHeader}>
                <div>
                  <h3 id="quick-field-title">{quickField === "sku" ? "設定 SKU" : "設定安全庫存量"}</h3>
                  <p>{currentItem.name}</p>
                </div>
                <button type="button" className={styles.iconBtn} onClick={() => setQuickField(null)} aria-label="關閉">
                  <X size={18} />
                </button>
              </div>
              <div className={styles.modalBody}>
                <input
                  type={quickField === "safety" ? "number" : "text"}
                  min={quickField === "safety" ? 0 : undefined}
                  step={quickField === "safety" ? "any" : undefined}
                  autoFocus
                  className={`${styles.input} ${quickField === "sku" ? styles.mono : ""}`}
                  value={quickValue}
                  onChange={(e) => setQuickValue(e.target.value)}
                  placeholder={quickField === "sku" ? "例如：BOX-L-001" : "例如：100"}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleQuickSave();
                    }
                  }}
                />
              </div>
              <div className={styles.modalFooter}>
                <button type="button" className={styles.btn} onClick={() => setQuickField(null)}>
                  取消
                </button>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  disabled={saving}
                  onClick={() => void handleQuickSave()}
                >
                  儲存
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Print Label */}
        {printOpen && currentItem && (
          <div
            className={styles.modalBackdrop}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setPrintOpen(false);
            }}
          >
            <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="print-label-title">
              <div className={styles.modalHeader}>
                <div>
                  <h3 id="print-label-title">列印貨品標籤</h3>
                  <p>預覽標籤內容，點擊「立即列印」輸出。</p>
                </div>
                <button type="button" className={styles.iconBtn} onClick={() => setPrintOpen(false)} aria-label="關閉">
                  <X size={18} />
                </button>
              </div>
              <div className={styles.modalBody}>
                <div className={`${styles.labelPreviewCard} ${styles.printArea}`} data-inventory-print-label="">
                  <div className={styles.labelName}>{currentItem.name}</div>
                  <div className={styles.labelMeta}>
                    {currentItem.warehouse && <span>倉庫：{currentItem.warehouse}</span>}
                    {currentItem.sku && <span className={styles.mono}>SKU：{currentItem.sku}</span>}
                    {currentItem.unit && <span>單位：{currentItem.unit}</span>}
                  </div>
                  <Ean13Barcode code={currentItem.barcode || currentItem.sku || currentItem.id} height={68} />
                </div>
              </div>
              <div className={styles.modalFooter}>
                <button type="button" className={styles.btn} onClick={() => setPrintOpen(false)}>
                  關閉
                </button>
                <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => window.print()}>
                  <Printer size={14} />
                  立即列印
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Delete Confirmation */}
        {deleteOpen && currentItem && (
          <div
            className={styles.modalBackdrop}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setDeleteOpen(false);
            }}
          >
            <div className={styles.modal} role="alertdialog" aria-modal="true" aria-labelledby="delete-inv-title">
              <div className={styles.modalHeader}>
                <div>
                  <h3 id="delete-inv-title">確認刪除庫存</h3>
                  <p>確定要刪除「{currentItem.name}」？此操作無法復原。</p>
                </div>
                <button type="button" className={styles.iconBtn} onClick={() => setDeleteOpen(false)} aria-label="關閉">
                  <X size={18} />
                </button>
              </div>
              <div className={styles.modalFooter}>
                <button type="button" className={styles.btn} onClick={() => setDeleteOpen(false)}>
                  取消
                </button>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnDanger}`}
                  style={{ background: "#dc2626", color: "#fff", borderColor: "#dc2626" }}
                  disabled={saving}
                  onClick={() => void handleDelete()}
                >
                  <Boxes size={14} />
                  確認刪除
                </button>
              </div>
            </div>
          </div>
        )}
    </>
  );

  if (isModal) {
    return (
      <>
        <div
          className={styles.popupBackdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) void cancelEdit();
          }}
        >
          <section
            className={styles.popupDialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="inventory-popup-title"
          >
            <header className={styles.popupHeader}>
              <div className={styles.popupHeaderLeft}>
                <span className={styles.popupEyebrow}>
                  庫存列表 {activeData.type ? `/ ${activeData.type}` : ""} / {mode === "create" ? "新增貨品" : activeData.name || currentItem?.id || ""}
                </span>
                <div className={styles.titleRow}>
                  <h2 id="inventory-popup-title" className={styles.popupTitle}>
                    {mode === "create" ? "新增貨品" : `編輯：${activeData.name || currentItem?.name || ""}`}
                  </h2>
                  {mode === "view" && currentItem && (
                    <span className={`${styles.statusBadge} ${styles[`status_${status.tone}`]}`}>
                      <span className={styles.statusDot} aria-hidden="true" />
                      {status.label}
                    </span>
                  )}
                </div>
              </div>
              {headerActions}
            </header>
            <div className={styles.popupBody}>{mainContent}</div>
          </section>
        </div>
        {modals}
      </>
    );
  }

  return (
    <AdminConsoleShell title={pageTitle} eyebrow="配送單管理" subtitle={shellSubtitle}>
      <div className={styles.page}>
        {mainContent}
        {modals}
      </div>
    </AdminConsoleShell>
  );
}
