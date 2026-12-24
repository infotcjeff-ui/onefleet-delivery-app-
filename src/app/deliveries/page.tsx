import HomeDashboard from '@/components/home/home-dashboard';
import { PortalShell } from '@/components/layout/portal-shell';

export default function DeliveriesPage() {
  return <PortalShell title="配送單" active="deliveries"><HomeDashboard ordersOnly /></PortalShell>;
}
