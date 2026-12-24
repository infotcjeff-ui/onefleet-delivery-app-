"use client";

import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";

const LOGIN_PATH = "/login";
const DRIVER_LOGIN_PATH = "/login/driver";
const DRIVER_HOME = "/driver";

export function AuthGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [verifiedPath, setVerifiedPath] = useState<string | null>(null);

  useEffect(() => {
    if (pathname === LOGIN_PATH || pathname === DRIVER_LOGIN_PATH || pathname === "/tracking" || pathname.startsWith("/tracking/") || pathname.startsWith("/api/")) return;
    const driverPage = pathname === DRIVER_HOME || /^\/driver\/[^/]+\/?$/.test(pathname);
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then(async (response) => response.ok ? await response.json() as { role?: string } : null)
      .then((session) => {
        if (!active) return;
        if (!session) {
          router.replace(driverPage ? DRIVER_LOGIN_PATH : LOGIN_PATH);
          return;
        }
        if (session.role === "Driver") {
          if (!driverPage) router.replace(DRIVER_HOME);
          else queueMicrotask(() => setVerifiedPath(pathname));
          return;
        }
        if (session.role !== "Admin" || driverPage) {
          router.replace(LOGIN_PATH);
          return;
        }
        queueMicrotask(() => setVerifiedPath(pathname));
      })
      .catch(() => { if (active) router.replace(LOGIN_PATH); });
    return () => { active = false; };
  }, [pathname, router]);

  if (pathname !== LOGIN_PATH && pathname !== DRIVER_LOGIN_PATH && pathname !== "/tracking" && !pathname.startsWith("/tracking/") && !pathname.startsWith("/api/") && verifiedPath !== pathname) return <div className="portal-loading" aria-label="載入中" />;
  return children;
}
