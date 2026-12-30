import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySession } from "@/lib/session";

export default async function FleetLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const token = (await cookies()).get("onefleet_session")?.value;
  if (!token || (await verifySession(token))?.role !== "Admin")
    redirect("/onefleet-system-admin/login");
  return children;
}
