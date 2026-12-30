'use client';

// shadcn/ui New York Dialog, adapted for the project's prefixed Tailwind theme.
import type { ComponentProps } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { XIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export const DialogPortal = DialogPrimitive.Portal;

export function DialogOverlay({ className, ...props }: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return <DialogPrimitive.Overlay data-slot="dialog-overlay" className={cn('tw:fixed tw:inset-0 tw:z-50 tw:bg-scrim/50', className)} {...props} />;
}

export function DialogContent({ className, children, showCloseButton = true, ...props }: ComponentProps<typeof DialogPrimitive.Content> & { showCloseButton?: boolean }) {
  return <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content data-slot="dialog-content" className={cn(
      'tw:fixed tw:top-1/2 tw:left-1/2 tw:z-50 tw:grid tw:w-[calc(100%-2rem)] tw:max-w-lg tw:max-h-[calc(100dvh-2rem)] tw:-translate-x-1/2 tw:-translate-y-1/2 tw:gap-4 tw:overflow-y-auto tw:rounded-xl tw:border tw:border-solid tw:border-border tw:bg-popover tw:p-4 tw:text-popover-foreground tw:shadow-lg tw:outline-none tw:sm:p-6', className,
    )} {...props}>
      {children}
      {showCloseButton && <DialogClose aria-label="關閉" className="tw:focus-ring tw:absolute tw:top-3 tw:right-3 tw:grid tw:size-9 tw:cursor-pointer tw:place-items-center tw:rounded-md tw:border-0 tw:bg-transparent tw:text-muted-foreground tw:hover:bg-muted tw:hover:text-foreground">
        <XIcon className="tw:size-4" aria-hidden="true" />
      </DialogClose>}
    </DialogPrimitive.Content>
  </DialogPortal>;
}

export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="dialog-header" className={cn('tw:flex tw:flex-col tw:gap-2 tw:pr-10', className)} {...props} />;
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title data-slot="dialog-title" className={cn('tw:m-0 tw:text-lg tw:font-semibold', className)} {...props} />;
}

export function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description data-slot="dialog-description" className={cn('tw:m-0 tw:text-sm tw:text-muted-foreground', className)} {...props} />;
}
