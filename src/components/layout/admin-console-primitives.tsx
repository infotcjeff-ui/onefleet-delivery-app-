import { ReactNode } from "react";

import { Badge, type Tone } from '@/components/ui/badge';
export function ConsoleCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`console-card ${className}`}>{children}</section>;
}
export function ConsolePill({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  return <Badge tone={tone}>{children}</Badge>;
}
export function ConsoleButton({ children, primary = false, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return <button {...props} className={`console-button ${primary ? "console-button-primary" : ""} ${props.className ?? ""}`}>{children}</button>;
}
