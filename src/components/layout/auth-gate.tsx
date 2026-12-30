"use client";

import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, type ReactNode, useEffect, useState } from 'react';
import { fetchClientSession } from '@/lib/auth-session-client';

const DriverMobileNav = dynamic(() => import('./driver-mobile-nav'));
const isDriverList = (path: string) => path === '/driver' || path === '/driver/deliveries';
type VerifiedList = { path: string; account: string };
export const VerifiedDriverList = createContext<VerifiedList | null>(null);

const LOGIN_PATH = '/login';
const DRIVER_LOGIN_PATH = '/login/driver';
const DRIVER_HOME = '/driver';

type Verified = { path: string; role: 'Admin' | 'Driver'; list: VerifiedList | null };

export function AuthGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [verified, setVerified] = useState<Verified | null>(null);
  const publicPage = pathname === LOGIN_PATH || pathname === DRIVER_LOGIN_PATH || pathname === '/tracking' || pathname.startsWith('/tracking/') || pathname.startsWith('/api/');

  useEffect(() => {
    if (publicPage) return;
    const driverPage = pathname === DRIVER_HOME || /^\/driver\/[^/]+\/?$/.test(pathname);
    let active = true;
    function redirect(path: string) {
      setVerified(null);
      router.replace(path);
    }
    fetchClientSession()
      .then(session => {
        if (!active) return;
        if (!session) return redirect(driverPage ? DRIVER_LOGIN_PATH : LOGIN_PATH);
        if (session.role === 'Driver') {
          if (!driverPage) return redirect(DRIVER_HOME);
          if (isDriverList(pathname)) {
            if (!session.account) return redirect(DRIVER_LOGIN_PATH);
            setVerified({ path: pathname, role: 'Driver', list: { path: pathname, account: session.account } });
            return;
          }
        } else if (session.role !== 'Admin' || driverPage) {
          return redirect(LOGIN_PATH);
        }
        setVerified({ path: pathname, role: session.role as 'Admin' | 'Driver', list: null });
      })
      .catch(() => { if (active) redirect(LOGIN_PATH); });
    return () => { active = false; };
  }, [pathname, publicPage, router]);

  // During tab navigation only the previously verified list may remain visible.
  const list = isDriverList(pathname) ? verified?.list : null;
  const driverPage = pathname === DRIVER_HOME || /^\/driver\/[^/]+\/?$/.test(pathname);
  // Once an Admin session is verified, admin route changes must not flash a full-screen loader.
  const stillAllowed = !!verified && (verified.role === 'Admin' ? !driverPage : driverPage);
  if (!publicPage && !list && !stillAllowed && verified?.path !== pathname) return <div className="portal-loading" aria-label="載入中" />;
  return <VerifiedDriverList.Provider value={list ?? null}>
    {children}
    {list && <DriverMobileNav pathname={pathname} />}
  </VerifiedDriverList.Provider>;
}
