"use client";

import * as Toast from "@radix-ui/react-toast";
import { CircleCheck, CircleAlert, Info, X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function ConsoleToastProvider({ children, position = 'top-right' }: {
  children: ReactNode;
  position?: 'top-right' | 'bottom-center';
}) {
  const placement = position === 'bottom-center'
    ? 'tw:bottom-[calc(var(--bottom-nav-clearance,0px)+4rem)] tw:left-1/2 tw:-translate-x-1/2'
    : 'tw:top-16 tw:right-3 tw:sm:right-6';
  return <Toast.Provider label="通知" swipeDirection="right">
    {children}
    <div className={`tw:fixed tw:z-[10000] ${placement}`}>
      <Toast.Viewport label="通知 ({hotkey})" className="tw:m-0 tw:flex tw:w-96 tw:max-w-[calc(100vw-1.5rem)] tw:list-none tw:flex-col tw:gap-2 tw:p-0" />
    </div>
  </Toast.Provider>;
}

type Props = {
  text: string;
  tone: "success" | "error" | "info";
  onDismiss?: () => void;
  onRetry?: () => void;
  testId?: string;
};

export function ConsoleToast({ text, tone, onDismiss, onRetry, testId }: Props) {
  const error = tone === "error";
  return <Toast.Root key={`${tone}:${text}`} data-testid={testId}
    duration={onRetry ? Infinity : error ? 6000 : 3200}
    onOpenChange={open => { if (!open) onDismiss?.(); }}
    className="tw:flex tw:items-center tw:gap-3 tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-card tw:py-2 tw:pr-2 tw:pl-4 tw:text-sm tw:text-card-foreground tw:shadow-lg">
    {tone === "info" && <Info aria-hidden size={18} className="tw:shrink-0 tw:text-delivery" />}
    {error && <CircleAlert aria-hidden size={18} className="tw:shrink-0 tw:text-destructive" />}
    {tone === "success" && <CircleCheck aria-hidden size={18} className="tw:shrink-0 tw:text-success" />}
    <Toast.Description className="tw:min-w-0 tw:flex-1 tw:break-words">{text}</Toast.Description>
    {onRetry && <Button size="sm" variant="outline" onClick={onRetry}>重試</Button>}
    <Toast.Close asChild><Button size="sm" variant="ghost" className="tw:px-2" aria-label="關閉提示"><X size={16} /></Button></Toast.Close>
  </Toast.Root>;
}
