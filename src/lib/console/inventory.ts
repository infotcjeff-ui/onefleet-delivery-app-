"use client";

import { useSyncExternalStore } from "react";

export const INVENTORY_CATALOG_KEY = "onefleet_custom_inventory";
export const WAREHOUSE_CATALOG_KEY = "onefleet_custom_warehouses";
export const INVENTORY_BASE_PATH = "/onefleet-system-delivery-admin/warehouse/inventory";
export const INVENTORY_CATEGORIES = ["包裝材料", "電子產品", "食品", "其他"] as const;

export const LOCAL_IMAGE_PREFIX = "local-img:";
const LOCAL_IMAGE_STORAGE_PREFIX = "onefleet_inventory_img:";

export type InventoryRow = {
  id: string;
  name: string;
  warehouse?: string;
  sku?: string;
  barcode?: string;
  image?: string;
  type?: string;
  quantity?: number;
  reserved?: number;
  safety?: number;
  unit?: string;
  weight?: number;
  note?: string;
  updated: string;
};

export type WarehouseRow = {
  id: string;
  name: string;
  type?: string;
  status?: string;
  address?: string;
  code?: string;
  updated?: string;
};

export function generateEan13(): string {
  const digits = ["4", "8", "9"];
  while (digits.length < 12) digits.push(String(Math.floor(Math.random() * 10)));
  const sum = digits.reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  const check = (10 - (sum % 10)) % 10;
  return `${digits.join("")}${check}`;
}

export function createInventoryId(): string {
  return `ITM-${String(Date.now()).slice(-6)}`;
}

export function getStockStatus(row: Pick<InventoryRow, "quantity" | "safety">): {
  label: "缺貨" | "低庫存" | "庫存正常";
  tone: "danger" | "warning" | "success";
} {
  const qty = Number(row.quantity ?? 0);
  const safety = row.safety !== undefined && row.safety !== null ? Number(row.safety) : undefined;
  if (qty <= 0) return { label: "缺貨", tone: "danger" };
  if (safety !== undefined && safety > 0 && qty <= safety) return { label: "低庫存", tone: "warning" };
  if (safety !== undefined && qty <= safety && safety === 0 && qty === 0) return { label: "低庫存", tone: "warning" };
  return { label: "庫存正常", tone: "success" };
}

export function isLocalImageRef(image?: string): boolean {
  return typeof image === "string" && image.startsWith(LOCAL_IMAGE_PREFIX);
}

export function isSupabaseInventoryImage(image?: string): boolean {
  return typeof image === "string" && image.includes("/storage/v1/object/public/inventory-images/");
}

function localStorageKeyForRef(ref: string): string {
  return `${LOCAL_IMAGE_STORAGE_PREFIX}${ref.slice(LOCAL_IMAGE_PREFIX.length)}`;
}

export function readLocalInventoryImage(image?: string): string | null {
  if (!image) return null;
  if (!isLocalImageRef(image)) return image;
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(localStorageKeyForRef(image));
  } catch {
    return null;
  }
}

const LOCAL_IMAGE_EVENT = "onefleet:inventory-image-updated";

function notifyLocalImageChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(LOCAL_IMAGE_EVENT));
  }
}

export function removeLocalInventoryImage(image?: string): void {
  if (!image || !isLocalImageRef(image) || typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(localStorageKeyForRef(image));
    notifyLocalImageChange();
  } catch {
    /* ignore storage cleanup failures */
  }
}

async function compressImageToDataUrl(file: File, maxDim = 800, quality = 0.82): Promise<string> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("無法讀取圖片內容。"));
      el.src = bitmapUrl;
    });
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > maxDim || height > maxDim) {
      const ratio = Math.min(maxDim / width, maxDim / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("瀏覽器不支援圖片壓縮處理。");
    ctx.drawImage(img, 0, 0, width, height);
    const outType = file.type === "image/png" ? "image/png" : "image/jpeg";
    const dataUrl = canvas.toDataURL(outType, quality);
    // Fallback to JPEG if PNG exceeds ~600 KB to protect localStorage quota.
    if (outType === "image/png" && dataUrl.length > 600_000) {
      return canvas.toDataURL("image/jpeg", 0.78);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export async function saveLocalInventoryImage(itemId: string, file: File): Promise<{ ref: string; dataUrl: string }> {
  if (typeof localStorage === "undefined") {
    throw new Error("此瀏覽器不支援 localStorage。");
  }
  const dataUrl = await compressImageToDataUrl(file);
  const key = `${LOCAL_IMAGE_STORAGE_PREFIX}${itemId}`;
  try {
    localStorage.setItem(key, dataUrl);
    notifyLocalImageChange();
  } catch {
    throw new Error("本機瀏覽器儲存空間不足，請改用較小的圖片或貼上圖片網址。");
  }
  return { ref: `${LOCAL_IMAGE_PREFIX}${itemId}`, dataUrl };
}

export async function uploadInventoryImage(
  file: File,
  itemId: string,
): Promise<{ url: string; previewUrl: string; storage: "supabase" | "local" }> {
  if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
    throw new Error("僅支援 JPG、PNG、WebP 或 GIF 圖片格式。");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("圖片檔案大小不可超過 5 MB。");
  }

  const formData = new FormData();
  formData.append("file", file);
  formData.append("itemId", itemId);

  const response = await fetch("/api/inventory-image", {
    method: "POST",
    body: formData,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error || "圖片上傳失敗，請稍後再試。");
  }

  if (data?.storage === "supabase" && typeof data?.url === "string") {
    return { url: data.url, previewUrl: data.url, storage: "supabase" };
  }

  // Local mode: persist compressed image in localStorage.
  const localKey = `${itemId}-${Date.now().toString(36)}`;
  const { ref, dataUrl } = await saveLocalInventoryImage(localKey, file);
  return { url: ref, previewUrl: dataUrl, storage: "local" };
}

export async function deleteInventoryImageAsset(image?: string): Promise<void> {
  if (!image) return;
  if (isLocalImageRef(image)) {
    removeLocalInventoryImage(image);
    return;
  }
  if (isSupabaseInventoryImage(image)) {
    await fetch("/api/inventory-image", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: image }),
    }).catch(() => undefined);
  }
}

function subscribeLocalImages(callback: () => void) {
  if (typeof window === "undefined") return () => undefined;
  const onEvent = () => callback();
  window.addEventListener(LOCAL_IMAGE_EVENT, onEvent);
  window.addEventListener("storage", onEvent);
  return () => {
    window.removeEventListener(LOCAL_IMAGE_EVENT, onEvent);
    window.removeEventListener("storage", onEvent);
  };
}

export function useResolvedInventoryImage(image?: string): string | null {
  return useSyncExternalStore(
    subscribeLocalImages,
    () => readLocalInventoryImage(image),
    () => (!image || isLocalImageRef(image) ? null : image),
  );
}

export function formatWeight(weight?: number): string {
  if (weight === undefined || weight === null || !Number.isFinite(weight)) return "未設定";
  return `${Number(weight.toFixed(4))} kg`;
}

export function formatTotalWeight(quantity?: number, weight?: number): string | null {
  if (weight === undefined || weight === null || !Number.isFinite(weight)) return null;
  const qty = Number(quantity ?? 0);
  const total = qty * weight;
  if (!Number.isFinite(total)) return null;
  return `${total.toLocaleString("zh-HK", { maximumFractionDigits: 2 })} kg`;
}
