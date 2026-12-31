'use client';

import { startTransition, useLayoutEffect, useOptimistic, useRef, useState, type PointerEvent } from 'react';
import { motion, useReducedMotion, useSpring, useTransform, useVelocity } from 'framer-motion';
import { ClipboardList, Home, Settings } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

const tabs = [
  { label: '主頁', icon: Home, href: '/driver' },
  { label: '配送單', icon: ClipboardList, href: '/driver/deliveries' },
  { label: '設定', icon: Settings, href: '/driver/settings' },
];
const spring = { stiffness: 440, damping: 34, restDelta: 0.001, restSpeed: 0.01 };
type Gesture = { id: number; start: number; origin: number; width: number; moved: boolean };

export default function DriverMobileNav({ pathname }: { pathname: string }) {
  const router = useRouter();
  const initialIndex = pathname === '/driver' ? 0 : pathname.startsWith('/driver/settings') ? 2 : 1;
  const [active, select] = useOptimistic(initialIndex);
  const reduced = useReducedMotion();
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);
  // One unit is one tab width, so the same spring works across screen sizes.
  const position = useSpring(active, spring);
  const x = useTransform(position, value => `${value * 100}%`);
  const stretch = useTransform(useVelocity(position), [-8, 0, 8], [1.06, 1, 1.06]);

  useLayoutEffect(() => {
    if (dragging) return;
    if (reduced) position.jump(active);
    else position.set(active);
  }, [active, dragging, position, reduced]);

  function begin(event: PointerEvent<HTMLAnchorElement>, index: number) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    if (index !== active) return;
    gesture.current = {
      id: event.pointerId, start: event.clientX, origin: position.get(),
      width: event.currentTarget.getBoundingClientRect().width, moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLAnchorElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    const delta = event.clientX - drag.start;
    if (!drag.moved) {
      if (Math.abs(delta) < 6) return;
      drag.moved = true;
      setDragging(true);
    }
    position.jump(Math.max(0, Math.min(tabs.length - 1, drag.origin + delta / drag.width)));
  }

  function finish(event: PointerEvent<HTMLAnchorElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    gesture.current = null;
    if (!drag.moved) return;
    suppressClick.current = true;
    setDragging(false);
    const target = Math.round(position.get());
    if (event.type !== 'pointerup' || target === active) return;
    startTransition(() => {
      select(target);
      router.push(tabs[target].href);
    });
  }

  return <footer className="tw:pointer-events-none tw:fixed tw:inset-x-0 tw:bottom-[calc(0.375rem+env(safe-area-inset-bottom))] tw:z-50 tw:flex tw:flex-col tw:items-center tw:gap-2 tw:px-4 tw:sm:hidden">
    <nav aria-label="主要導覽" className="tw:pointer-events-auto tw:w-full tw:max-w-80 tw:rounded-full tw:border tw:border-solid tw:border-primary-foreground/30 tw:bg-primary/90 tw:p-1.5 tw:shadow-lg tw:inset-shadow-2xs tw:inset-shadow-primary-foreground/20 tw:backdrop-blur-xl tw:backdrop-saturate-150">
      <div className="tw:relative tw:flex tw:touch-pan-y tw:select-none">
        <motion.span aria-hidden style={{ x, scaleX: reduced ? 1 : stretch }}
          animate={{ scale: dragging && !reduced ? 1.04 : 1, opacity: dragging ? 1 : 0.8 }}
          transition={reduced ? { duration: 0 } : { type: 'spring', ...spring }}
          className="tw:pointer-events-none tw:absolute tw:inset-y-0 tw:left-0 tw:w-1/3 tw:rounded-full tw:border tw:border-solid tw:border-primary-foreground/25 tw:bg-primary-foreground/25 tw:shadow-sm tw:inset-shadow-2xs tw:inset-shadow-primary-foreground/30" />
        {tabs.map(({ label, icon: Icon, href }, index) => (
          <Link key={href} href={href} aria-current={index === active ? 'page' : undefined}
            draggable={false} onPointerDown={event => begin(event, index)} onPointerMove={move}
            onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
            onClick={event => {
              // Pointer capture sends the click back to the original tab after a drag.
              if (suppressClick.current && event.detail !== 0) event.preventDefault();
              suppressClick.current = false;
            }}
            onNavigate={() => startTransition(() => select(index))}
            className="tw:focus-ring tw:relative tw:flex tw:min-h-11 tw:flex-1 tw:items-center tw:justify-center tw:rounded-full tw:text-sm tw:font-semibold tw:text-primary-foreground/75 tw:transition-colors tw:aria-[current=page]:text-primary-foreground tw:motion-reduce:transition-none">
            <motion.span whileTap={reduced ? undefined : { scale: 0.94 }} transition={{ type: 'spring', ...spring }}
              className="tw:flex tw:min-h-11 tw:w-full tw:items-center tw:justify-center tw:gap-2">
              <Icon aria-hidden size={19} />{label}
            </motion.span>
          </Link>
        ))}
      </div>
    </nav>
    <span className="tw:text-center tw:text-xs tw:leading-4 tw:text-muted-foreground">
      © 2026 OneFleet. All rights reserved.
    </span>
  </footer>;
}
