import type { LucideIcon } from 'lucide-react';

export function EmptyState({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description?: string }) {
  return <div role="status" className="tw:flex tw:flex-col tw:items-center tw:gap-2 tw:py-8 tw:text-center tw:text-sm tw:text-muted-foreground">
    <span className="tw:grid tw:size-12 tw:place-items-center tw:rounded-full tw:bg-muted tw:text-primary"><Icon aria-hidden size={24} /></span>
    <strong className="tw:text-base tw:font-semibold tw:text-foreground">{title}</strong>
    {description && <span>{description}</span>}
  </div>;
}
