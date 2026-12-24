"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Catalog hook shared by the dispatch and admin CRUD screens.
 *
 * Rows live in the dispatch SQLite `catalog` table through `/api/catalog`, and
 * the key is still the historical localStorage key so the driver/tracking
 * screens keep reading their local mirror. On first load a key that exists only
 * in localStorage is migrated to the server, but the local copy is never
 * deleted. The server refuses that migration in the live environment.
 *
 * Saves are optimistic-concurrency writes: the version read with the rows is
 * sent back, and a concurrent edit or a dispatch reservation answers 409, after
 * which the rows are reloaded.
 */

export type CatalogResponse<T> = { key: string; rows: T[]; version: string | null; exists: boolean };
export type CatalogOptions<T> = {
  /** Called after a successful write, e.g. to mirror into localStorage. */
  onSaved?: (rows: T[]) => void;
};

const migrated = new Set<string>();

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.error || "目錄資料載入失敗，請稍後再試。");
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  return data as T;
}

function readLocal<T>(key: string): T[] | undefined {
  if (typeof localStorage === "undefined") return undefined;
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return undefined;
    const rows = JSON.parse(raw);
    return Array.isArray(rows) ? (rows as T[]) : undefined;
  } catch {
    return undefined;
  }
}

/** Mirror server rows back into localStorage for the screens that read it directly. */
export function mirrorCatalog<T extends { id: string }>(key: string, rows: T[]) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(rows));
    window.dispatchEvent(new CustomEvent("onefleet:deliveries-updated", { detail: { key } }));
  } catch {
    /* The server copy stays authoritative when storage is unavailable. */
  }
}

export function useCatalog<T extends { id: string }>(key: string, options: CatalogOptions<T> = {}) {
  const [rows, setRows] = useState<T[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const version = useRef<string | null>(null);
  const active = useRef(true);
  const onSaved = useRef(options.onSaved);
  onSaved.current = options.onSaved;

  const load = useCallback(async (migrate: boolean) => {
    let result = await request<CatalogResponse<T>>(`/api/catalog?key=${encodeURIComponent(key)}`);
    if (!result.exists && migrate && !migrated.has(key)) {
      migrated.add(key);
      const local = readLocal<T>(key);
      if (local?.length) {
        try {
          await request<{ migrated: string[] }>("/api/catalog", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rows: { [key]: local } }),
          });
          result = await request<CatalogResponse<T>>(`/api/catalog?key=${encodeURIComponent(key)}`);
        } catch {
          /* Migration is best-effort: keep showing the empty server catalog. */
        }
      }
    }
    if (!active.current) return result;
    version.current = result.version;
    setRows(result.rows);
    setError("");
    // Keep the legacy localStorage reader working without ever overwriting a
    // local copy that has not been migrated yet.
    if (result.exists && readLocal(key) === undefined) mirrorCatalog(key, result.rows);
    return result;
  }, [key]);

  const refresh = useCallback(async () => {
    try {
      await load(true);
    } catch (cause) {
      if (active.current) setError(cause instanceof Error ? cause.message : "目錄資料載入失敗。");
    } finally {
      if (active.current) setReady(true);
    }
  }, [load]);

  useEffect(() => {
    active.current = true;
    setReady(false);
    void refresh();
    return () => {
      active.current = false;
    };
  }, [refresh]);

  const save = useCallback(async (next: T[]) => {
    try {
      const result = await request<CatalogResponse<T>>(`/api/catalog?key=${encodeURIComponent(key)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: next, version: version.current }),
      });
      version.current = result.version;
      setRows(result.rows);
      setError("");
      onSaved.current?.(result.rows);
      if (!onSaved.current) mirrorCatalog(key, result.rows);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "儲存失敗。";
      setError(message);
      // A conflict means someone else (or a reservation) changed the rows.
      if ((cause as Error & { status?: number }).status === 409) {
        await refresh();
        setError(message);
      }
      throw cause;
    }
  }, [key, refresh]);

  return { rows, ready, error, save, refresh };
}
