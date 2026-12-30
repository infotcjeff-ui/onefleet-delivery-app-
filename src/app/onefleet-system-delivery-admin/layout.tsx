import { AdminConsoleFrame } from "@/components/layout/admin-console-shell";

export default function DeliveryAdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminConsoleFrame>{children}</AdminConsoleFrame>;
}
