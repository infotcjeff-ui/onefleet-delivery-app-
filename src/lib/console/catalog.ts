"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cachedJson, invalidateCache, peekCached, setCached } from "@/lib/console/client-cache";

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
const catalogKey = (key: string) => `catalog:${key}`;
// Long enough to make page switches instant; mutations invalidate explicitly.
const CATALOG_TTL = 30_000;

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
    const next = JSON.stringify(rows);
    // Only broadcast real changes; otherwise listeners refresh in a loop.
    if (localStorage.getItem(key) === next) return;
    localStorage.setItem(key, next);
    window.dispatchEvent(new CustomEvent("onefleet:deliveries-updated", { detail: { key } }));
  } catch {
    /* The server copy stays authoritative when storage is unavailable. */
  }
}

async function fetchCatalog<T>(key: string, migrate: boolean): Promise<CatalogResponse<T>> {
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
  return result;
}

export function useCatalog<T extends { id: string }>(key: string, options: CatalogOptions<T> = {}) {
  const initial = peekCached<CatalogResponse<T>>(catalogKey(key), CATALOG_TTL);
  const [rows, setRows] = useState<T[]>(initial?.rows ?? []);
  const [ready, setReady] = useState(!!initial);
  const [error, setError] = useState("");
  const version = useRef<string | null>(initial?.version ?? null);
  const active = useRef(true);
  const onSaved = useRef(options.onSaved);
  onSaved.current = options.onSaved;

  const apply = useCallback((result: CatalogResponse<T>) => {
    version.current = result.version;
    setRows(result.rows);
    setError("");
    // Keep the legacy localStorage reader working without ever overwriting a
    // local copy that has not been migrated yet.
    if (result.exists && readLocal(key) === undefined) mirrorCatalog(key, result.rows);
  }, [key]);

  const load = useCallback(async (migrate: boolean, force = false) => {
    let result: CatalogResponse<T>;
    if (!force) {
      const hit = peekCached<CatalogResponse<T>>(catalogKey(key), CATALOG_TTL);
      if (hit) {
        if (active.current) apply(hit);
        return hit;
      }
    }
    result = await cachedJson(catalogKey(key), () => fetchCatalog<T>(key, migrate), CATALOG_TTL, force);
    if (!active.current) return result;
    apply(result);
    return result;
  }, [key, apply]);

  const refresh = useCallback(async (force = true) => {
    try {
      await load(true, force);
    } catch (cause) {
      if (active.current) setError(cause instanceof Error ? cause.message : "目錄資料載入失敗。");
    } finally {
      if (active.current) setReady(true);
    }
  }, [load]);

  useEffect(() => {
    active.current = true;
    const hit = peekCached<CatalogResponse<T>>(catalogKey(key), CATALOG_TTL);
    if (hit) {
      apply(hit);
      setReady(true);
      return () => { active.current = false; };
    }
    setReady(false);
    void refresh(false);
    return () => {
      active.current = false;
    };
  }, [key, refresh, apply]);

  const save = useCallback(async (next: T[]) => {
    try {
      const result = await request<CatalogResponse<T>>(`/api/catalog?key=${encodeURIComponent(key)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: next, version: version.current }),
      });
      version.current = result.version;
      setCached(catalogKey(key), result);
      setRows(result.rows);
      setError("");
      onSaved.current?.(result.rows);
      if (!onSaved.current) mirrorCatalog(key, result.rows);
      // Dispatch lists and reports read the same SQLite store; drop their cache too.
      invalidateCache("dispatch:");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "儲存失敗。";
      setError(message);
      // A conflict means someone else (or a reservation) changed the rows.
      if ((cause as Error & { status?: number }).status === 409) {
        await refresh(true);
        setError(message);
      }
      throw cause;
    }
  }, [key, refresh]);

  return { rows, ready, error, save, refresh };
}
