"use client";

import * as Toast from "@radix-ui/react-toast";
import { CircleCheck, CircleAlert, Info, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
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

const COUNTDOWN_SECONDS = 5;
const RING_RADIUS = 12;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function ConsoleToast({ text, tone, onDismiss, onRetry, testId }: Props) {
  const error = tone === "error";
  const [open, setOpen] = useState(true);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    setOpen(true);
    setStarted(false);
    const frame = requestAnimationFrame(() => setStarted(true));
    const timer = window.setTimeout(() => {
      setOpen(false);
      onDismiss?.();
    }, COUNTDOWN_SECONDS * 1000);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [tone, text, onDismiss]);

  const handleClose = () => {
    setOpen(false);
    onDismiss?.();
  };

  if (!open) return null;

  return <Toast.Root key={`${tone}:${text}`} open={open} data-testid={testId}
    duration={Infinity}
    onOpenChange={nextOpen => { if (!nextOpen) handleClose(); }}
    className="tw:flex tw:items-center tw:gap-3 tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-card tw:py-2 tw:pr-2 tw:pl-4 tw:text-sm tw:text-card-foreground tw:shadow-lg"
    style={{ backgroundColor: "#ffffff", border: "1px solid #e2e8f0" }}>
    {tone === "info" && <Info aria-hidden size={18} className="tw:shrink-0 tw:text-delivery" />}
    {error && <CircleAlert aria-hidden size={18} className="tw:shrink-0 tw:text-destructive" />}
    {tone === "success" && <CircleCheck aria-hidden size={18} className="tw:shrink-0 tw:text-success" />}
    <Toast.Description className="tw:min-w-0 tw:flex-1 tw:break-words">{text}</Toast.Description>
    {onRetry && <Button size="sm" variant="outline" onClick={onRetry}>重試</Button>}
    <Toast.Close asChild>
      <button
        type="button"
        onClick={handleClose}
        aria-label="關閉提示"
        className="tw:relative tw:inline-flex tw:h-7 tw:w-7 tw:shrink-0 tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-full tw:border-0 tw:bg-transparent tw:p-0 tw:text-slate-500 tw:hover:bg-slate-100 tw:hover:text-slate-900"
      >
        <svg
          width="28"
          height="28"
          viewBox="0 0 28 28"
          className="tw:pointer-events-none tw:absolute tw:inset-0"
          style={{ transform: "rotate(-90deg)" }}
          aria-hidden="true"
        >
          <circle
            cx="14"
            cy="14"
            r={RING_RADIUS}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth="2"
          />
          <circle
            cx="14"
            cy="14"
            r={RING_RADIUS}
            fill="none"
            stroke={error ? "#dc2626" : tone === "success" ? "#16a34a" : "#2563eb"}
            strokeWidth="2"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={started ? RING_CIRCUMFERENCE : 0}
            strokeLinecap="round"
            style={{
              transition: started ? `stroke-dashoffset ${COUNTDOWN_SECONDS}s linear` : "none",
            }}
          />
        </svg>
        <X size={14} className="tw:relative tw:z-10" />
      </button>
    </Toast.Close>
  </Toast.Root>;
}
