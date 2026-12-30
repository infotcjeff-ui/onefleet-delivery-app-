'use client';

import { LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { Bell, Compass, Home, Settings, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

type NavItem = { id: string; label: string; icon: LucideIcon; href?: string };
type Props = {
  items?: readonly NavItem[];
  activeTab: string;
  onTabChange?: (id: string) => void;
  labelMode?: 'always' | 'active' | 'icon';
  className?: string;
};

const defaults: NavItem[] = [
  { id: 'home', label: '首頁', icon: Home },
  { id: 'explore', label: '探索', icon: Compass },
  { id: 'notifications', label: '通知', icon: Bell },
  { id: 'settings', label: '設定', icon: Settings },
];
const spring = { type: 'spring', stiffness: 420, damping: 30 } as const;
const MotionLink = motion.create(Link);

export function FloatingBottomNav({ items = defaults, activeTab, onTabChange, labelMode = 'always', className }: Props) {
  const reduced = useReducedMotion();
  return (
    <LayoutGroup id="apple-bottom-nav">
      <div className="tw:pointer-events-none tw:fixed tw:inset-x-0 tw:bottom-[calc(1.5rem+env(safe-area-inset-bottom))] tw:z-50 tw:flex tw:justify-center tw:px-4">
      <motion.nav layoutRoot aria-label="主要導覽" className={cn(
        'tw:pointer-events-auto tw:flex tw:w-full tw:max-w-md tw:gap-1 tw:rounded-full tw:border tw:border-solid tw:border-white/40 tw:bg-white/70 tw:p-1.5 tw:shadow-[0_8px_32px_rgba(0,0,0,0.12)] tw:backdrop-blur-md tw:dark:border-white/15 tw:dark:bg-neutral-900/70',
        className,
      )}>
        {items.map(({ id, label, icon: Icon, href }) => {
          const selected = activeTab === id;
          const showLabel = labelMode === 'always' || (labelMode === 'active' && selected);
          const props = {
            'aria-label': label,
            whileTap: reduced ? undefined : 'pressed',
            className: cn(
              'tw:focus-ring tw:relative tw:isolate tw:flex tw:min-h-11 tw:min-w-0 tw:flex-1 tw:cursor-pointer tw:items-center tw:justify-center tw:gap-1 tw:rounded-full tw:border-0 tw:bg-transparent tw:p-0 tw:font-sans tw:text-sm tw:font-semibold',
              selected ? 'tw:text-primary-foreground' : 'tw:text-muted-foreground tw:dark:text-border',
              selected && labelMode === 'active' && 'tw:grow-2',
            ),
          };
          const content = <>
            {selected && <motion.span aria-hidden layoutId="active-pill" transition={spring}
              className="tw:absolute tw:inset-0 tw:-z-10 tw:rounded-full tw:bg-primary" />}
            <motion.span variants={{ pressed: { scale: 0.94 } }} transition={spring}
              className="tw:flex tw:min-w-0 tw:items-center tw:gap-1">
              <Icon aria-hidden size={19} className="tw:shrink-0" />
              {showLabel && <span className="tw:truncate">{label}</span>}
            </motion.span>
          </>;
          return href ? (
            <MotionLink key={id} href={href} {...props} aria-current={selected ? 'page' : undefined}
              onNavigate={() => onTabChange?.(id)}>{content}</MotionLink>
          ) : (
            <motion.button key={id} type="button" {...props} aria-pressed={selected}
              onClick={() => onTabChange?.(id)}>{content}</motion.button>
          );
        })}
      </motion.nav>
      </div>
    </LayoutGroup>
  );
}
