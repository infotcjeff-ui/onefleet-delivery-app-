'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ChevronRight, LogOut, Receipt } from 'lucide-react';
import { PortalShell } from '@/components/layout/portal-shell';
import DriverMobileNav from '@/components/layout/driver-mobile-nav';
import { Button } from '@/components/ui/button';
import { clearClientSession, fetchClientSession } from '@/lib/auth-session-client';
import { dispatchRequest } from '@/lib/driver-flow';
import { DeclarationDialog, type DeclarationItem } from './declaration-dialog';

export default function DriverSettingsPage() {
  const router = useRouter();

  const [account, setAccount] = useState('');
  const [driverName, setDriverName] = useState('');
  const [declOpen, setDeclOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const [items, setItems] = useState<DeclarationItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  useEffect(() => {
    let active = true;
    fetchClientSession()
      .then((session) => {
        if (!active || !session) return;
        setAccount(session.account);
      })
      .catch(() => {});

    dispatchRequest<{ driverName?: string }>()
      .then((data) => {
        if (!active || !data?.driverName) return;
        setDriverName(data.driverName);
      })
      .catch(() => {});

    loadDeclarations();
    return () => { active = false; };
  }, []);

  async function loadDeclarations() {
    setLoadingList(true);
    try {
      const res = await fetch('/api/declarations', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setItems(Array.isArray(data.declarations) ? data.declarations : []);
      }
    } catch {
      // keep empty list on offline/initial failure
    } finally {
      setLoadingList(false);
    }
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      clearClientSession();
      router.push('/login/driver');
    } finally {
      setLoggingOut(false);
    }
  }

  const displayName = driverName || account;

  return (
    <>
      <PortalShell title="設定" active="settings">
        <div className="tw:mx-auto tw:grid tw:w-full tw:max-w-lg tw:grid-cols-1 tw:self-start tw:gap-5 tw:pt-1 tw:pb-8">
          {/* 1. 帳戶資料 section */}
          <section aria-labelledby="account-heading" className="tw:grid tw:gap-2">
            <h2 id="account-heading" className="tw:m-0 tw:px-1 tw:text-xs tw:font-semibold tw:text-muted-foreground">
              帳戶資料
            </h2>
            <div className="tw:overflow-hidden tw:rounded-2xl tw:border tw:border-solid tw:border-border tw:bg-card tw:shadow-card">
              <div className="tw:flex tw:items-center tw:gap-3.5 tw:px-4 tw:py-4">
                <span
                  aria-hidden
                  className="tw:grid tw:size-12 tw:shrink-0 tw:place-items-center tw:rounded-full tw:bg-primary tw:text-lg tw:font-bold tw:text-primary-foreground"
                >
                  {displayName ? displayName.slice(0, 1).toUpperCase() : 'D'}
                </span>
                <div className="tw:min-w-0 tw:flex-1">
                  <p className="tw:m-0 tw:truncate tw:text-base tw:font-semibold tw:text-foreground">
                    {displayName || '載入中…'}
                  </p>
                  <p className="tw:m-0 tw:mt-0.5 tw:truncate tw:text-xs tw:text-muted-foreground">
                    司機帳戶
                  </p>
                </div>
              </div>
              <div className="tw:h-px tw:bg-border" />
              <div className="tw:flex tw:items-center tw:justify-between tw:gap-3 tw:px-4 tw:py-3 tw:text-sm">
                <span className="tw:text-muted-foreground">登入帳號</span>
                <span className="tw:truncate tw:font-medium tw:text-foreground">{account || '—'}</span>
              </div>
            </div>
          </section>

          {/* 2. 每日申報 standalone button */}
          <button
            type="button"
            onClick={() => setDeclOpen(true)}
            className="tw:focus-ring tw:flex tw:min-h-[68px] tw:w-full tw:cursor-pointer tw:items-center tw:gap-3.5 tw:rounded-2xl tw:border tw:border-solid tw:border-border tw:bg-card tw:px-4 tw:py-3.5 tw:text-left tw:shadow-card tw:transition-colors tw:hover:bg-muted/50 tw:active:bg-muted"
          >
            <span className="tw:grid tw:size-10 tw:shrink-0 tw:place-items-center tw:rounded-xl tw:bg-accent tw:text-primary">
              <Receipt aria-hidden size={20} />
            </span>
            <span className="tw:grid tw:min-w-0 tw:flex-1 tw:gap-0.5">
              <span className="tw:text-base tw:font-semibold tw:text-foreground">每日申報</span>
              <span className="tw:text-xs tw:text-muted-foreground">抄牌、買材料、入油及申報紀錄</span>
            </span>
            {!loadingList && items.length > 0 && (
              <span className="tw:shrink-0 tw:rounded-full tw:bg-muted tw:px-2.5 tw:py-1 tw:text-xs tw:font-semibold tw:tabular-nums tw:text-foreground">
                {items.length}
              </span>
            )}
            <ChevronRight aria-hidden size={18} className="tw:shrink-0 tw:text-muted-foreground" />
          </button>

          {/* 3. 登出 standalone button */}
          <button
            type="button"
            onClick={() => setLogoutConfirmOpen(true)}
            className="tw:focus-ring tw:flex tw:min-h-[52px] tw:w-full tw:cursor-pointer tw:items-center tw:justify-center tw:gap-2 tw:rounded-2xl tw:border tw:border-solid tw:border-border tw:bg-card tw:px-4 tw:text-sm tw:font-semibold tw:text-destructive tw:shadow-card tw:transition-colors tw:hover:bg-destructive-soft tw:active:bg-destructive-soft"
          >
            <LogOut aria-hidden size={17} />
            登出帳戶
          </button>
        </div>
      </PortalShell>

      <DriverMobileNav pathname="/driver/settings" />

      <DeclarationDialog
        open={declOpen}
        onOpenChange={setDeclOpen}
        driverName={displayName}
        items={items}
        loadingList={loadingList}
        onCreated={(item) => setItems((prev) => [item, ...prev])}
        onDeleted={(id) => setItems((prev) => prev.filter((item) => item.id !== id))}
      />

      <DialogPrimitive.Root open={logoutConfirmOpen} onOpenChange={setLogoutConfirmOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="tw:fixed tw:inset-0 tw:z-[60] tw:bg-scrim/45 tw:backdrop-blur-[2px]" />
          <DialogPrimitive.Content className="tw:fixed tw:top-1/2 tw:left-1/2 tw:z-[60] tw:grid tw:w-[calc(100%-2rem)] tw:max-w-xs tw:-translate-x-1/2 tw:-translate-y-1/2 tw:gap-4 tw:rounded-2xl tw:border tw:border-solid tw:border-border tw:bg-card tw:p-5 tw:text-card-foreground tw:shadow-lg tw:outline-none">
            <div className="tw:grid tw:gap-1.5 tw:text-center">
              <DialogPrimitive.Title className="tw:m-0 tw:text-base tw:font-semibold tw:text-foreground">
                確定登出？
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="tw:m-0 tw:text-xs tw:text-muted-foreground">
                登出後需要重新輸入帳號密碼才能進入司機端。
              </DialogPrimitive.Description>
            </div>
            <div className="tw:grid tw:grid-cols-2 tw:gap-2.5">
              <Button
                variant="outline"
                onClick={() => setLogoutConfirmOpen(false)}
                disabled={loggingOut}
                className="tw:rounded-xl"
              >
                取消
              </Button>
              <Button
                variant="destructive"
                onClick={handleLogout}
                disabled={loggingOut}
                className="tw:rounded-xl"
              >
                {loggingOut ? '登出中…' : '登出'}
              </Button>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
