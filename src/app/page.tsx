import { PortalShell } from "@/components/layout/portal-shell";

import HomeDashboard from "@/components/home/home-dashboard";

export default function HomePage() {
  return <PortalShell title="主頁" active="home"><HomeDashboard /></PortalShell>;
}
