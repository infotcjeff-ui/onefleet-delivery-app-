import type { ComponentProps } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'tw:focus-ring tw:inline-flex tw:items-center tw:justify-center tw:gap-2 tw:rounded-md tw:border tw:border-solid tw:border-transparent tw:font-semibold tw:cursor-pointer tw:disabled:opacity-50 tw:disabled:cursor-not-allowed tw:motion-safe:transition-colors',
  { variants: {
    variant: {
      default: 'tw:bg-primary tw:text-primary-foreground tw:enabled:hover:bg-primary-hover',
      outline: 'tw:bg-card tw:text-primary tw:border-border tw:hover:bg-muted',
      ghost: 'tw:bg-transparent tw:text-primary tw:hover:bg-muted',
      destructive: 'tw:bg-destructive tw:text-destructive-foreground tw:hover:opacity-90',
    },
    size: {
      sm: 'tw:min-h-8 tw:px-3 tw:text-xs',
      default: 'tw:min-h-10 tw:px-4 tw:text-sm',
      lg: 'tw:min-h-12 tw:px-5 tw:text-base',
    },
  }, defaultVariants: { variant: 'default', size: 'default' } },
);

type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean };
export function Button({ asChild, type, variant, size, className, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : 'button';
  return <Comp type={asChild ? undefined : type ?? 'button'} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
