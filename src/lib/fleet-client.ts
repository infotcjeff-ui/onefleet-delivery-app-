"use client";
import { useEffect, useRef } from "react";
import { invalidateCache } from "@/lib/console/client-cache";

export const fleetBase = "/onefleet-system-delivery-admin/vehicle";

/**
 * Fallback shape for JSON responses whose type the caller has not declared.
 * Fields stay untyped JSON, and object/array helpers resolve to `never`, so a
 * caller must narrow or annotate the value before relying on it.
 */
export type UntypedJson = {
  [key: string]: UntypedJson;
  (...args: never[]): never;
};

export async function fleetApi<T = UntypedJson>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (typeof init.body === "string")
    headers.set("Content-Type", "application/json");
  const result = await fetch(path, { ...init, headers, cache: "no-store" });
  const data = await result.json().catch(() => null);
  if (!result.ok || !data)
    throw Object.assign(new Error(data?.error || "請求失敗，請重新嘗試。"), {
      field: data?.field,
      status: result.status,
    });
  // Mutations must invalidate cached fleet lists/options so the next view is fresh.
  if ((init.method ?? "GET").toUpperCase() !== "GET") {
    if (path.includes("/api/fleet/upload")) invalidateCache("fleet:list:");
    else {
      invalidateCache("fleet:");
      if (path.startsWith("/api/fleet/options")) invalidateCache("fleet:options");
    }
  }
  return data;
}

export function fleetLink(path: string) {
  const target = new URL(path, location.origin);
  const back = location.pathname + location.search;
  target.searchParams.set("returnTo", back);
  try {
    sessionStorage.setItem(
      "fleet-scroll:" + back,
      String(
        document.querySelector(".console-scroll")?.scrollTop ?? window.scrollY,
      ),
    );
  } catch {}
  return target.pathname + target.search;
}
export function fleetReturn(fallback: string) {
  if (typeof window === "undefined") return fallback;
  const value = new URLSearchParams(location.search).get("returnTo");
  if (!value) return fallback;
  try {
    const url = new URL(value, location.origin);
    if (
      url.origin === location.origin &&
      (url.pathname === fleetBase || url.pathname.startsWith(fleetBase + "/"))
    )
      return url.pathname + url.search;
  } catch {}
  return fallback;
}
export function restoreFleetScroll() {
  const key = "fleet-scroll:" + location.pathname + location.search;
  let top: number;
  try {
    top = Number(sessionStorage.getItem(key));
  } catch {
    return;
  }
  if (!top) return;
  let tries = 0;
  function restore() {
    if (key !== "fleet-scroll:" + location.pathname + location.search) return;
    const el = document.querySelector(".console-scroll");
    if (el && el.scrollHeight > el.clientHeight) {
      el.scrollTop = top;
    } else if (++tries < 60) {
      requestAnimationFrame(restore);
      return;
    } else window.scrollTo(0, top);
    sessionStorage.removeItem(key);
  }
  requestAnimationFrame(restore);
}

export function useFleetGuard(dirty: boolean) {
  const bypass = useRef(false);
  useEffect(() => {
    if (!dirty) return;
    bypass.current = false;
    const original = location.href;
    const state = history.state;
    const allow = () =>
      bypass.current || window.confirm("有尚未儲存的變更，確定放棄並離開？");
    function unload(e: BeforeUnloadEvent) {
      if (!bypass.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    function click(e: MouseEvent) {
      const link = (e.target as Element)?.closest("a");
      if (
        !link ||
        link.target === "_blank" ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.button !== 0
      )
        return;
      if (!allow()) {
        e.preventDefault();
        e.stopImmediatePropagation();
      } else bypass.current = true;
    }
    function back(e: PopStateEvent) {
      if (!allow()) {
        e.stopImmediatePropagation();
        history.pushState(state, "", original);
      }
    }
    function logout(e: Event) {
      if (!allow()) e.preventDefault();
    }
    window.addEventListener("beforeunload", unload);
    window.addEventListener("popstate", back, true);
    document.addEventListener("click", click, true);
    window.addEventListener("fleet:logout", logout);
    return () => {
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("popstate", back, true);
      document.removeEventListener("click", click, true);
      window.removeEventListener("fleet:logout", logout);
    };
  }, [dirty]);
  return () => {
    bypass.current = true;
  };
}
