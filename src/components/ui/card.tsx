import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Card({ className, ...props }: ComponentProps<'section'>) {
  return <section className={cn('tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-card tw:text-card-foreground tw:shadow-card tw:p-4 tw:sm:p-5', className)} {...props} />;
}

export function CardTitle({ className, ...props }: ComponentProps<'h2'>) {
  return <h2 className={cn('tw:m-0 tw:text-base tw:font-semibold', className)} {...props} />;
}
