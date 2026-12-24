import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

const tones = {
  neutral: 'tw:bg-muted tw:text-muted-foreground',
  info: 'tw:bg-accent tw:text-accent-foreground',
  success: 'tw:bg-success-soft tw:text-success',
  warning: 'tw:bg-warning-soft tw:text-warning',
  danger: 'tw:bg-destructive-soft tw:text-destructive',
};
export type Tone = keyof typeof tones;
export function Badge({ tone = 'neutral', className, ...props }: ComponentProps<'span'> & { tone?: Tone }) {
  return <span className={cn('tw:inline-flex tw:items-center tw:rounded-full tw:px-2 tw:py-1 tw:text-xs tw:font-semibold tw:whitespace-nowrap', tones[tone], className)} {...props} />;
}
