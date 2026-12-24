'use client';

import { useCallback, useEffect, useState } from 'react';
import { drain, subscribe, summary, type QueueSummary } from './queue';

const idle: QueueSummary = { pending: 0, syncing: false, online: true, authExpired: false };

export function useAccount() {
  const [account, setAccount] = useState('');
  useEffect(() => {
    let live = true;
    // Only the verified session may name the account: reading a remembered
    // account first would flash (and read) another user's cached data.
    fetch('/api/auth/session', { cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then((session: { account?: string } | null) => { if (live && session?.account) setAccount(session.account); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return account;
}

export function useQueue(account: string, jobId?: string) {
  const [state, setState] = useState<QueueSummary>(idle);
  const refresh = useCallback(() => {
    if (!account) return;
    summary(account, jobId).then(setState).catch(() => setState(current => ({ ...current, error: '無法讀取離線資料庫' })));
  }, [account, jobId]);
  useEffect(() => {
    if (!account) return;
    refresh();
    const unsubscribe = subscribe(refresh);
    const retry = () => { void drain(account); };
    window.addEventListener('online', retry);
    if (navigator.onLine) retry();
    const timer = setInterval(retry, 20_000);
    return () => { unsubscribe(); window.removeEventListener('online', retry); clearInterval(timer); };
  }, [account, refresh]);
  return { ...state, refresh };
}

/**
 * Warns before an action (logout, closing the tab) that would drop unsynced proofs.
 */
export function useLogoutGuard(pending: number) {
  useEffect(() => {
    if (!pending) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const click = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const button = target?.closest('button[aria-label="登出"], .console-logout, a[href*="logout"]');
      if (!button) return;
      if (!window.confirm(`仍有 ${pending} 項紀錄未同步，登出後可能遺失。確定要登出嗎？`)) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', click, true);
    return () => { window.removeEventListener('beforeunload', beforeUnload); document.removeEventListener('click', click, true); };
  }, [pending]);
}
