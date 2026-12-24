"use client";

import { Select as BaseSelect } from "@base-ui/react/select";
import type { ComponentProps } from "react";

export const Select = BaseSelect.Root;
export const SelectGroup = BaseSelect.Group;
export const SelectValue = BaseSelect.Value;

export function SelectTrigger({ className = "", children, ...props }: ComponentProps<typeof BaseSelect.Trigger>) {
  return <BaseSelect.Trigger className={`ui-select-trigger ${className}`} {...props}><span className="ui-select-trigger-copy">{children}</span><BaseSelect.Icon className="ui-select-chevron" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none"><path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg></BaseSelect.Icon></BaseSelect.Trigger>;
}

export function SelectContent({ className = "", children, ...props }: ComponentProps<typeof BaseSelect.Popup>) {
  return <BaseSelect.Portal><BaseSelect.Positioner className="ui-select-positioner" side="bottom" align="start" sideOffset={4} alignItemWithTrigger={false}><BaseSelect.Popup className={`ui-select-popup ${className}`} {...props}><BaseSelect.List>{children}</BaseSelect.List></BaseSelect.Popup></BaseSelect.Positioner></BaseSelect.Portal>;
}

export function SelectItem({ className = "", children, ...props }: ComponentProps<typeof BaseSelect.Item>) {
  return <BaseSelect.Item className={`ui-select-item ${className}`} {...props}><BaseSelect.ItemText>{children}</BaseSelect.ItemText><BaseSelect.ItemIndicator className="ui-select-item-indicator">✓</BaseSelect.ItemIndicator></BaseSelect.Item>;
}

export function SelectSeparator({ className = "", ...props }: ComponentProps<typeof BaseSelect.Separator>) {
  return <BaseSelect.Separator className={`ui-select-separator ${className}`} {...props} />;
}
