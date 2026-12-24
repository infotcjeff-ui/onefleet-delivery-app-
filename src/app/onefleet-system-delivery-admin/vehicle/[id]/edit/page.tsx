import VehicleEditor from "../../VehicleEditor";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <VehicleEditor id={(await params).id} />;
}
