import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

const field = 'tw:focus-ring tw:w-full tw:min-w-0 tw:min-h-10 tw:rounded-md tw:border tw:border-solid tw:border-input tw:bg-card tw:px-3 tw:text-base tw:sm:text-sm tw:text-foreground tw:placeholder:text-muted-foreground tw:disabled:bg-muted tw:disabled:cursor-not-allowed tw:aria-invalid:border-destructive';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(field, className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(field, className)} {...props} />;
}

export function DatePicker(props: Omit<ComponentProps<'input'>, 'type'>) {
  return <Input {...props} type="date" />;
}
