import type { ComponentProps } from 'react';
import { CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export const typography = {
  sectionTitle: 'tw:text-sm tw:leading-5 tw:font-semibold tw:text-foreground',
  label: 'tw:text-xs tw:leading-4 tw:font-normal tw:text-delivery-label',
  value: 'tw:text-sm tw:leading-5 tw:font-medium tw:text-delivery-value',
} as const;

export function SectionTitle({ className, ...props }: ComponentProps<typeof CardTitle>) {
  return <CardTitle className={cn(typography.sectionTitle, className)} {...props} />;
}
